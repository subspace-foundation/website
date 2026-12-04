#!/usr/bin/env python3
"""Build the Open SubSpace website into dist/.

Standard library only (Python 3.11+). Usage:

    python3 build.py                      # fetch each pack source at its pinned rev
    python3 build.py --source DIR         # use a local checkout for every source instead
    python3 build.py --out DIR            # write somewhere other than dist/

The Packs page is made from the pack zips the sources hold. Each zip is checked
the way a client checks it (manifest fields, every file listed with the right
SHA-256) and the build stops on the first bad pack, so the site never offers a
pack a client would refuse.
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
import tomllib
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from string import Template

from tools import luals_api

ROOT = Path(__file__).resolve().parent
ORG = "https://github.com/subspace-foundation"

PACK_ID = re.compile(r"^[a-z0-9._-]{1,64}$")
VERSION = re.compile(r"^\d+\.\d+\.\d+$")
SHA256 = re.compile(r"^[0-9a-f]{64}$")


class PackError(Exception):
    """A pack the site must not list."""


@dataclass
class Pack:
    pack_id: str
    version: str
    api_version: int
    name: str
    description: str
    authors: list[str]
    license: str
    zip_name: str
    size: int
    sha256: str
    unpacked: int
    scripts: list[str] = field(default_factory=list)
    sounds: list[str] = field(default_factory=list)
    assets: list[str] = field(default_factory=list)
    ship_sheets: int = 0
    about: str = ""
    source_url: str = ""
    source_name: str = ""

    @property
    def download(self) -> str:
        return f"{self.pack_id}-{self.version}.zip"

    def to_json(self) -> dict:
        return {
            "pack_id": self.pack_id,
            "version": self.version,
            "api_version": self.api_version,
            "name": self.name,
            "description": self.description,
            "about": self.about,
            "authors": self.authors,
            "license": self.license,
            "size": self.size,
            "unpacked_size": self.unpacked,
            "sha256": self.sha256,
            "download": f"/packs/files/{self.download}",
            "source": self.source_url,
            "contains": {
                "scripts": self.scripts,
                "sounds": self.sounds,
                "assets": self.assets,
                "ship_sheets": self.ship_sheets,
            },
        }


# ---------------------------------------------------------------- reading packs


def read_pack(zip_path: Path) -> Pack:
    """Read and check one pack zip. Raises PackError naming the problem."""
    data = zip_path.read_bytes()
    try:
        zf = zipfile.ZipFile(zip_path)
    except zipfile.BadZipFile as e:
        raise PackError(f"{zip_path.name}: not a zip ({e})") from None
    with zf:
        names = [i.filename for i in zf.infolist() if not i.is_dir()]
        if "manifest.toml" not in names:
            raise PackError(f"{zip_path.name}: no manifest.toml")
        try:
            m = tomllib.loads(zf.read("manifest.toml").decode("utf-8"))
        except (UnicodeDecodeError, tomllib.TOMLDecodeError) as e:
            raise PackError(f"{zip_path.name}: manifest.toml does not parse ({e})") from None

        def need(key, kind):
            if key not in m:
                raise PackError(f"{zip_path.name}: manifest has no {key}")
            if not isinstance(m[key], kind) or isinstance(m[key], bool):
                raise PackError(f"{zip_path.name}: manifest {key} has the wrong type")
            return m[key]

        pack_id = need("pack_id", str)
        if not PACK_ID.match(pack_id):
            raise PackError(f"{zip_path.name}: invalid pack_id {pack_id!r}")
        version = need("version", str)
        if not VERSION.match(version):
            raise PackError(f"{zip_path.name}: invalid version {version!r}")
        api_version = need("api_version", int)
        name = need("name", str)
        description = m.get("description", "")
        authors = m.get("authors", [])
        license_ = m.get("license", "")
        if not isinstance(description, str) or not isinstance(license_, str):
            raise PackError(f"{zip_path.name}: description and license must be text")
        if not isinstance(authors, list) or not all(isinstance(a, str) for a in authors):
            raise PackError(f"{zip_path.name}: authors must be a list of text")

        files = m.get("files")
        if not isinstance(files, dict):
            raise PackError(f"{zip_path.name}: manifest.toml has no [files] table")
        in_zip = sorted(n for n in names if n != "manifest.toml")
        for p in in_zip:
            if p not in files:
                raise PackError(f"{zip_path.name}: {p} is in the pack but not listed in [files]")
        unpacked = zf.getinfo("manifest.toml").file_size
        for p, want in sorted(files.items()):
            if not isinstance(want, str) or not SHA256.match(want):
                raise PackError(f"{zip_path.name}: [files] entry {p!r} is not a SHA-256")
            if p not in names:
                raise PackError(f"{zip_path.name}: {p} is listed in [files] but missing")
            body = zf.read(p)
            unpacked += len(body)
            if hashlib.sha256(body).hexdigest() != want:
                raise PackError(f"{zip_path.name}: {p} does not match its hash in [files]")

    sheets = m.get("ship_sheet", [])
    return Pack(
        pack_id=pack_id,
        version=version,
        api_version=api_version,
        name=name,
        description=description,
        authors=authors,
        license=license_,
        zip_name=zip_path.name,
        size=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
        unpacked=unpacked,
        scripts=[p for p in in_zip if p.startswith("scripts/")],
        sounds=[p for p in in_zip if p.startswith("sounds/")],
        assets=[p for p in in_zip if p.startswith("assets/")],
        ship_sheets=len(sheets) if isinstance(sheets, list) else 0,
    )


def readme_blurbs(text: str) -> dict[str, str]:
    """Map pack name -> text from bullets like `- **Name**: text` (continued on indented lines)."""
    out: dict[str, str] = {}
    cur = None
    for line in text.splitlines():
        m = re.match(r"^- \*\*(.+?)\*\*:\s*(.*)$", line)
        if m:
            cur = m.group(1)
            out[cur] = m.group(2).strip()
        elif cur and line.startswith("  ") and line.strip():
            out[cur] += " " + line.strip()
        else:
            cur = None
    return out


def fetch_source(src: dict, cache: Path) -> Path:
    """Shallow, sparse fetch of one source at its pinned rev; reused when already there."""
    rev = src["rev"]
    if not re.fullmatch(r"[0-9a-f]{40}", rev):
        raise SystemExit(f"source {src['name']!r}: rev must be a full 40-character commit")
    paths = {src["path"]}
    if src.get("readme"):
        paths.add(str(Path(src["readme"]).parent))
    if src.get("templates"):
        paths.add(src["templates"])
    if src.get("luals"):
        paths.add(src["luals"])
    paths = sorted(paths)
    # The folder names the rev and the paths, so adding a path fetches again.
    key = hashlib.sha256("\n".join(paths).encode()).hexdigest()[:8]
    dest = cache / re.sub(r"[^A-Za-z0-9_.-]", "_", src["name"]) / f"{rev}-{key}"
    if (dest / ".done").exists():
        return dest
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)

    def git(*args):
        subprocess.run(["git", "-C", str(dest), *args], check=True, stdout=subprocess.DEVNULL)

    git("init", "-q")
    git("remote", "add", "origin", src["repo"])
    git("sparse-checkout", "set", "--no-cone", *[f"/{p}/" for p in paths])
    git("fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", rev)
    git("checkout", "-q", "FETCH_HEAD")
    (dest / ".done").write_text(rev)
    return dest


def collect_templates(sources: list[dict], local: Path | None, cache: Path) -> dict[str, dict[str, str]]:
    """Pack templates for the creator: {template name: {pack path: text}} from each source's
    `templates` folder (oss-pack's own templates), so the creator starts packs the same way."""
    out: dict[str, dict[str, str]] = {}
    for src in sources:
        if not src.get("templates"):
            continue
        base = local if local else fetch_source(src, cache)
        folder = base / src["templates"]
        if not folder.is_dir():
            raise PackError(f"source {src['name']!r}: no templates folder {src['templates']}")
        for t in sorted(d for d in folder.iterdir() if d.is_dir()):
            files = {}
            for f in sorted(t.rglob("*")):
                if f.is_file() and not f.name.startswith("."):
                    files[f.relative_to(t).as_posix()] = f.read_text("utf-8")
            out[t.name] = files
    return out


def collect_api(sources: list[dict], local: Path | None, cache: Path) -> dict:
    """The creator's API list from the first source with `luals` stubs; empty if none has them."""
    for src in sources:
        if src.get("luals"):
            base = local if local else fetch_source(src, cache)
            try:
                return luals_api.build_api(base / src["luals"])
            except (OSError, ValueError) as e:
                raise PackError(f"source {src['name']!r}: {e}") from None
    return {"versions": [], "entries": []}


def collect_packs(sources: list[dict], local: Path | None, cache: Path) -> list[tuple[Pack, Path]]:
    found: list[tuple[Pack, Path]] = []
    seen: dict[str, str] = {}
    for src in sources:
        base = local if local else fetch_source(src, cache)
        folder = base / src["path"]
        zips = sorted(folder.glob("*.zip"))
        if not zips:
            raise PackError(f"source {src['name']!r}: no pack zips in {src['path']}")
        blurbs = {}
        if src.get("readme") and (base / src["readme"]).exists():
            blurbs = readme_blurbs((base / src["readme"]).read_text("utf-8"))
        for z in zips:
            p = read_pack(z)
            if p.pack_id in seen:
                raise PackError(f"{p.pack_id} is offered twice ({seen[p.pack_id]} and {z.name})")
            seen[p.pack_id] = z.name
            about = blurbs.get(p.name, "")
            if blurbs and not about:
                print(f"warning: {src['readme']} has no bullet for {p.name!r}", file=sys.stderr)
            p.about = about[:1].upper() + about[1:]
            p.source_name = src["name"]
            if (folder / z.stem).is_dir():
                p.source_url = f"{src['repo']}/tree/{src['rev']}/{src['path']}/{z.stem}"
            else:
                p.source_url = f"{src['repo']}/blob/{src['rev']}/{src['path']}/{z.name}"
            found.append((p, z))
    found.sort(key=lambda t: t[0].name.lower())
    return found


# ---------------------------------------------------------------- pages


def esc(s) -> str:
    return html.escape(str(s), quote=True)


def human_size(n: int) -> str:
    if n < 1024:
        return f"{n} B"
    if n < 1024 * 1024:
        return f"{n / 1024:.1f} KiB"
    return f"{n / (1024 * 1024):.1f} MiB"


def plural(n: int, word: str) -> str:
    return f"{n} {word}" + ("" if n == 1 else "s")


def contents_line(p: Pack) -> str:
    parts = []
    if p.scripts:
        parts.append(plural(len(p.scripts), "script"))
    if p.sounds:
        parts.append(plural(len(p.sounds), "sound"))
    if p.ship_sheets:
        parts.append(plural(p.ship_sheets, "ship sheet"))
    other = len(p.assets) - p.ship_sheets
    if other > 0:
        parts.append(plural(other, "other asset"))
    return ", ".join(parts) or "manifest only"


INLINE_CODE = re.compile(r"`([^`]+)`")
INLINE_LINK = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")


def inline_md(text: str) -> str:
    """Escape, then allow `code` only. Markdown links become their text (their targets are repo-relative)."""
    text = INLINE_LINK.sub(lambda m: m.group(1), text)
    out, last = [], 0
    for m in INLINE_CODE.finditer(text):
        out.append(esc(text[last:m.start()]))
        out.append(f"<code>{esc(m.group(1))}</code>")
        last = m.end()
    out.append(esc(text[last:]))
    return "".join(out)


def pack_card(p: Pack) -> str:
    about = f'<p class="about">{inline_md(p.about)}</p>' if p.about else ""
    authors = ", ".join(p.authors) or "unknown"
    return f"""<article class="pack" id="{esc(p.pack_id)}">
  <header>
    <h2>{esc(p.name)}</h2>
    <span class="ver">{esc(p.version)}</span>
  </header>
  <p class="desc">{esc(p.description)}</p>
  {about}
  <dl>
    <dt>Pack id</dt><dd><code>{esc(p.pack_id)}</code></dd>
    <dt>Contains</dt><dd>{esc(contents_line(p))}</dd>
    <dt>Size</dt><dd>{esc(human_size(p.size))} zipped, {esc(human_size(p.unpacked))} unpacked</dd>
    <dt>Licence</dt><dd>{esc(p.license or "not stated")}</dd>
    <dt>Authors</dt><dd>{esc(authors)}</dd>
    <dt>SHA-256</dt><dd><code class="hash">{esc(p.sha256)}</code></dd>
  </dl>
  <p class="actions">
    <a class="button" href="/packs/files/{esc(p.download)}" download>Download</a>
    <a href="{esc(p.source_url)}">Source</a>
  </p>
</article>"""


def render(template: str, title: str, active: str, body: str) -> str:
    base = Template((ROOT / "templates" / "base.html").read_text("utf-8"))
    nav = []
    for href, label in (("/", "Home"), ("/packs/", "Packs"), ("/create/", "Create"), ("/docs/", "Docs")):
        cur = ' aria-current="page"' if href == active else ""
        nav.append(f'<a href="{href}"{cur}>{label}</a>')
    page = Template((ROOT / "templates" / template).read_text("utf-8")).substitute(body=body, org=ORG)
    return base.substitute(title=esc(title), nav="\n      ".join(nav), main=page, org=ORG)


def packs_body(packs: list[Pack], sources: list[dict]) -> str:
    cards = "\n".join(pack_card(p) for p in packs)
    srcs = ", ".join(
        f'<a href="{esc(s["repo"])}/tree/{esc(s["rev"])}/{esc(s["path"])}">{esc(s["name"])}</a> '
        f'at <code>{esc(s["rev"][:7])}</code>'
        for s in sources
    )
    return f"""<p class="lede">{plural(len(packs), "pack")}, from {srcs}. Each download is the exact zip a zone
serves; its SHA-256 is the pack's identity, so a zone that pins it gets these bytes and no others.
A machine-readable list is at <a href="/packs/packs.json">packs.json</a>.</p>
<div class="packs">
{cards}
</div>"""


def check_links(out: Path) -> None:
    """Every local href/src in the built pages must exist."""
    bad = []
    for page in out.rglob("*.html"):
        for ref in re.findall(r'(?:href|src)="(/[^"#?]*)', page.read_text("utf-8")):
            target = out / ref.lstrip("/")
            if ref.endswith("/"):
                target = target / "index.html"
            if not target.exists():
                bad.append(f"{page.relative_to(out)} -> {ref}")
    if bad:
        raise SystemExit("broken local links:\n  " + "\n  ".join(bad))


def safe_to_replace(out: Path) -> None:
    """Refuse to delete anything but an earlier build (or an empty folder)."""
    o = out.resolve()
    if o == ROOT or o in ROOT.parents or o == Path.home():
        raise SystemExit(f"refusing to replace {out}: not a build output folder")
    if any(o.iterdir()) and not (o / "packs" / "packs.json").exists():
        raise SystemExit(f"refusing to replace {out}: it has files and is not an earlier build")


def build(out: Path, local: Path | None = None, sources_file: Path | None = None,
          cache: Path | None = None) -> list[Pack]:
    sources = tomllib.loads((sources_file or ROOT / "sources.toml").read_text("utf-8"))["pack_source"]
    found = collect_packs(sources, local, cache or ROOT / ".cache")
    packs = [p for p, _ in found]

    if out.exists():
        safe_to_replace(out)
        shutil.rmtree(out)
    (out / "packs" / "files").mkdir(parents=True)
    (out / "docs").mkdir()
    (out / "create").mkdir()
    shutil.copytree(ROOT / "static", out / "static")

    (out / "index.html").write_text(render("home.html", "Open SubSpace", "/", ""), "utf-8")
    (out / "docs" / "index.html").write_text(render("docs.html", "Docs - Open SubSpace", "/docs/", ""), "utf-8")
    (out / "packs" / "index.html").write_text(
        render("packs.html", "Packs - Open SubSpace", "/packs/", packs_body(packs, sources)), "utf-8")
    (out / "create" / "index.html").write_text(
        render("create.html", "Create a pack - Open SubSpace", "/create/", ""), "utf-8")
    (out / "create" / "templates.json").write_text(
        json.dumps(collect_templates(sources, local, cache or ROOT / ".cache"), indent=2) + "\n", "utf-8")
    (out / "create" / "api.json").write_text(
        json.dumps(collect_api(sources, local, cache or ROOT / ".cache"), indent=2) + "\n", "utf-8")
    (out / "404.html").write_text(render("404.html", "Not found - Open SubSpace", "", ""), "utf-8")
    for p, z in found:
        shutil.copyfile(z, out / "packs" / "files" / p.download)
    (out / "packs" / "packs.json").write_text(
        json.dumps({"packs": [p.to_json() for p in packs]}, indent=2) + "\n", "utf-8")
    check_links(out)
    return packs


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=ROOT / "dist")
    ap.add_argument("--source", type=Path, help="local checkout to read every source's path from")
    args = ap.parse_args(argv)
    try:
        packs = build(args.out, args.source)
    except PackError as e:
        print(f"build stopped: {e}", file=sys.stderr)
        return 1
    except subprocess.CalledProcessError as e:
        print(f"build stopped: fetching a pack source failed ({' '.join(e.cmd)})", file=sys.stderr)
        return 1
    print(f"built {args.out} with {plural(len(packs), 'pack')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
