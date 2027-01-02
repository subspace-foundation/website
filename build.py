#!/usr/bin/env python3
"""Build the Foundation website (Open SubSpace) into dist/.

Standard library only (Python 3.11+). Usage:

    python3 build.py                      # fetch each pack source at its pinned rev
    python3 build.py --source DIR         # use a local checkout for every source instead
    python3 build.py --out DIR            # write somewhere other than dist/

    python3 build.py --releases FILE      # read the release check from a JSON file, not GitHub
    python3 build.py --client-web DIR     # add the client's browser build (oss-client web/build.sh)
                                          # for the pack creator's live stage, at /create/client/

The home page and the Packs pages are made from the pack zips the sources hold.
Each zip is checked the way a client checks it (manifest fields, every file listed
with the right SHA-256) and the build stops on the first bad pack, so the site never
offers a pack a client would refuse. Those are the only checks the build runs: it
does not check scripts against the API or run them, so the pages do not claim that.
"""

from __future__ import annotations

import argparse
import hashlib
import html
import io
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import tomllib
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from string import Template
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from tools import luals_api

ROOT = Path(__file__).resolve().parent
ORG = "https://github.com/subspace-foundation"
# Featured on home as a zone built from packs. It gets its own domain later: change it here.
WORMHOLE_URL = "https://wormhole.subspacefoundation.com/"
WORMHOLE_PORT = 5400  # where desktop clients connect, on the same host
# The name Wormhole gives itself in zone_info. Its zone id lives only in the site service's database,
# so pages find the zone by this name when they run: My zones (#zone-name=) among your zones, and
# Wormhole's page among the arena directory's entries.
WORMHOLE_NAME = "Wormhole"
WORMHOLE_PAGE = "/zones/wormhole/"
# The Dare zone's own arena editor and game-mode creator, served by that zone on this host (/arena/*).
DARE_ARENA_EDITOR = "/arena/me#overview"
# The packs Wormhole serves, from its live deploy record (/play/deploy.json, read 2026-12-06).
# A pack with a page here is linked; any other is named in plain text.
WORMHOLE_PACKS = ["arena-clock", "chimes", "voice-menu", "big-ship", "kill-streak", "lighting"]

PACK_ID = re.compile(r"^[a-z0-9._-]{1,64}$")
VERSION = re.compile(r"^\d+\.\d+\.\d+$")
SHA256 = re.compile(r"^[0-9a-f]{64}$")
# Each pack gets the page /packs/<pack_id>/, so these ids would clash with the list's own files.
RESERVED_IDS = {"files", "index.html", "packs.json"}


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
    files: list[tuple[str, int, str]] = field(default_factory=list)  # (path, bytes, sha256)
    scripts: list[str] = field(default_factory=list)
    sounds: list[str] = field(default_factory=list)
    assets: list[str] = field(default_factory=list)
    ship_sheets: int = 0
    sheet_assets: list[str] = field(default_factory=list)  # pack paths of the ship sheet pictures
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
        file_rows = []
        for p, want in sorted(files.items()):
            if not isinstance(want, str) or not SHA256.match(want):
                raise PackError(f"{zip_path.name}: [files] entry {p!r} is not a SHA-256")
            if p not in names:
                raise PackError(f"{zip_path.name}: {p} is listed in [files] but missing")
            body = zf.read(p)
            unpacked += len(body)
            if hashlib.sha256(body).hexdigest() != want:
                raise PackError(f"{zip_path.name}: {p} does not match its hash in [files]")
            file_rows.append((p, len(body), want))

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
        files=file_rows,
        scripts=[p for p in in_zip if p.startswith("scripts/")],
        sounds=[p for p in in_zip if p.startswith("sounds/")],
        assets=[p for p in in_zip if p.startswith("assets/")],
        ship_sheets=len(sheets) if isinstance(sheets, list) else 0,
        sheet_assets=[s["asset"] for s in sheets if isinstance(s, dict) and s.get("asset") in files]
        if isinstance(sheets, list) else [],
    )


def readme_blurbs(text: str) -> dict[str, str]:
    """Map pack name -> text from bullets like `- **Name**: text` (continued on indented lines).
    A note in brackets after the name, `- **Name** (a showcase pack): text`, is not part of the text."""
    out: dict[str, str] = {}
    cur = None
    for line in text.splitlines():
        m = re.match(r"^- \*\*(.+?)\*\*(?: \([^)]*\))?:\s*(.*)$", line)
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
    if src.get("classic_tiles"):
        paths.add(str(Path(src["classic_tiles"]).parent))
    paths.update(src.get("extra_paths", []))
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
    return {"versions": [], "entries": [], "options": []}


def collect_classic_tiles(sources: list[dict], local: Path | None, cache: Path) -> bytes | None:
    """Continuum's classic tileset (tiles.bm2) for the map editor, from the first source that names
    one (`classic_tiles`). Not this project's work: it is copied into the build, never committed here.
    None (the editor then draws flat colours) when no source names it or the file is missing."""
    for src in sources:
        if src.get("classic_tiles"):
            base = local if local else fetch_source(src, cache)
            f = base / src["classic_tiles"]
            if not f.is_file():
                print(f"warning: source {src['name']!r} has no {src['classic_tiles']}; "
                      "the map editor draws flat colours", file=sys.stderr)
                return None
            data = f.read_bytes()
            if data[:2] != b"BM":
                raise PackError(f"source {src['name']!r}: {src['classic_tiles']} is not a BMP")
            return data
    return None


CLASSIC_TILESETS_LABEL = "Classic community tilesets (rights unverified)"


def build_classic_tilesets(conf: dict, folder: Path | None, cache: Path, out: Path,
                           require: bool = False) -> bool:
    """The Classic community tilesets (static/tiles/classic.js, docs/classic-tilesets.md), copied into
    `out` (dist only). Their art is never kept in this repository: sources.toml's [classic_tilesets]
    pins the private repository that holds them (repo, rev, path: the folder tools/classic_tilesets.mjs
    wrote, with index.json), or `folder` is a local copy of that folder. With neither, or when the pin
    can't be fetched (public CI has no access), the build skips them with a warning and the pickers show
    no such group; with `require` (the Hub's deploy) it stops instead, so a deploy never drops them
    unnoticed. A folder that is there but malformed stops the build. True when they were copied."""
    src = conf.get("classic_tilesets")
    if folder is None and src:
        for k in ("repo", "rev", "path"):
            if not isinstance(src.get(k), str) or not src[k]:
                raise PackError(f"sources.toml [classic_tilesets] needs {k}")
        try:
            folder = fetch_source({"name": "classic tilesets", **src}, cache) / src["path"]
        except subprocess.CalledProcessError:
            if require:
                raise PackError("classic tilesets: the pinned repository couldn't be fetched "
                                "(--require-classic-tilesets)") from None
            print("warning: the classic tilesets' repository couldn't be fetched; "
                  "this build has no Classic community tilesets", file=sys.stderr)
            return False
    if folder is None:
        if require:
            raise PackError("classic tilesets: no source (sources.toml [classic_tilesets] or --classic-tilesets), "
                            "and --require-classic-tilesets was given")
        print("note: no classic tilesets source; this build has no Classic community tilesets", file=sys.stderr)
        return False
    if not folder.is_dir():
        raise PackError(f"classic tilesets: no folder {folder}")
    try:
        index = json.loads((folder / "index.json").read_text("utf-8"))
    except (OSError, ValueError) as e:
        raise PackError(f"classic tilesets: no readable index.json in {folder} ({e})") from None
    sheets = index.get("sheets") if isinstance(index, dict) else None
    if index.get("collection") != CLASSIC_TILESETS_LABEL or not isinstance(sheets, list) or not sheets:
        raise PackError("classic tilesets: index.json is not the Classic community tilesets' index")
    files = {"index.json": (folder / "index.json").read_bytes()}
    for s in sheets:
        sid = s.get("id") if isinstance(s, dict) else None
        if not isinstance(sid, str) or not re.fullmatch(r"[a-z0-9-]{1,40}", sid):
            raise PackError(f"classic tilesets: bad sheet id {sid!r}")
        bmp, lay = folder / f"{sid}.bmp", folder / f"{sid}.json"
        if not bmp.is_file() or not lay.is_file():
            raise PackError(f"classic tilesets: {sid}.bmp or {sid}.json is missing")
        data = bmp.read_bytes()
        if (data[:2] != b"BM" or int.from_bytes(data[18:22], "little") != 304
                or abs(int.from_bytes(data[22:26], "little", signed=True)) != 160 or data[28] != 8):
            raise PackError(f"classic tilesets: {sid}.bmp is not an 8-bit 304 x 160 tileset")
        try:
            j = json.loads(lay.read_text("utf-8"))
        except ValueError:
            raise PackError(f"classic tilesets: {sid}.json is not JSON") from None
        if j.get("collection") != CLASSIC_TILESETS_LABEL or "licence" in j or not j.get("credit"):
            raise PackError(f"classic tilesets: {sid}.json lacks the collection, its credit, or has a licence")
        files[f"{sid}.bmp"] = data
        files[f"{sid}.json"] = lay.read_bytes()
    out.mkdir(parents=True, exist_ok=True)
    for name, data in files.items():
        (out / name).write_bytes(data)
    return True


CLASSIC_OBJECTS = ("over1", "over2", "over3", "over4", "over5")


def collect_classic_objects(sources: list[dict], local: Path | None, cache: Path) -> dict[str, bytes]:
    """Continuum's classic map-object sprites (over1.bm2 ... over5.bm2: asteroids, the space station and
    the wormhole) for the map editor, from the folder of the first source's `classic_tiles`. They are
    PNG inside, so they are served as over1.png ... over5.png. Not this project's work: copied into the
    build, never committed here. Any that are missing or not a PNG are left out, and the editor draws
    its own sprites (static/map/objects.js) for those."""
    for src in sources:
        if src.get("classic_tiles"):
            base = local if local else fetch_source(src, cache)
            folder = (base / src["classic_tiles"]).parent
            found = {}
            for name in CLASSIC_OBJECTS:
                f = folder / f"{name}.bm2"
                if f.is_file() and f.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n":
                    found[name] = f.read_bytes()
            if len(found) < len(CLASSIC_OBJECTS):
                print(f"warning: source {src['name']!r} has {len(found)} of the {len(CLASSIC_OBJECTS)} classic "
                      "object sprites; the map editor draws its own for the rest", file=sys.stderr)
            return found
    return {}


# The classic sheets My Armory shows as each sheet's Default (static/armory/api.js KINDS, and ships).
CLASSIC_GRAPHICS = ("bullets", "bombs", "mines", "shrapnel", "repel", "rocket", "prizes", "powerb", "flag",
                    "goal", "explode0", "explode1", "explode2", "empburst", "warp", "warppnt", "exhaust",
                    "shield", "super", "over1", "over2", "over3", "over4", "over5", "wall", "gradient",
                    "hlthbar", "engyfont", "icons", "icondoor", "tallfont", "colors", "ships")


def collect_classic_graphics(sources: list[dict], local: Path | None, cache: Path) -> dict[str, bytes]:
    """The game's own graphics for My Armory's Default cards (ASSET_POLICY.md: classic art on the site,
    not in this repository), from the folder of the first source's `classic_tiles`, as file name
    -> bytes: each sheet as <name>.png or <name>.bmp by what it holds, plus index.json mapping each
    name to its file. Not this project's work: copied into the build, never committed here. A sheet
    that is missing or neither PNG nor BMP is left out, and the Armory shows the base set's or none."""
    for src in sources:
        if src.get("classic_tiles"):
            base = local if local else fetch_source(src, cache)
            folder = (base / src["classic_tiles"]).parent
            if not folder.is_dir():
                return {}
            by_name = {f.name.lower(): f for f in folder.iterdir() if f.is_file()}
            found, index = {}, {}
            for name in CLASSIC_GRAPHICS:
                f = by_name.get(f"{name}.bm2")
                data = f.read_bytes() if f else b""
                ext = "png" if data[:8] == b"\x89PNG\r\n\x1a\n" else "bmp" if data[:2] == b"BM" else None
                if ext:
                    found[f"{name}.{ext}"] = data
                    index[name] = f"{name}.{ext}"
            if len(index) < len(CLASSIC_GRAPHICS):
                print(f"warning: source {src['name']!r} has {len(index)} of the {len(CLASSIC_GRAPHICS)} classic "
                      "graphics My Armory shows; the rest show the base set's or none", file=sys.stderr)
            if index:
                found["index.json"] = (json.dumps({"collection": "The game's own graphics", "sheets": index},
                                                  indent=2) + "\n").encode()
            return found
    return {}


def collect_packs(sources: list[dict], local: Path | None, cache: Path) -> list[tuple[Pack, Path]]:
    found: list[tuple[Pack, Path]] = []
    seen: dict[str, str] = {}
    for src in sources:
        base = local if local else fetch_source(src, cache)
        folder = base / src["path"]
        zips = sorted(folder.glob("*.zip"))
        if "packs" in src:
            wanted = set(src["packs"])
            missing = sorted(wanted - {z.stem for z in zips})
            if missing:
                raise PackError(f"source {src['name']!r}: no zip for {', '.join(missing)} in {src['path']}")
            zips = [z for z in zips if z.stem in wanted]
        if not zips:
            raise PackError(f"source {src['name']!r}: no pack zips in {src['path']}")
        blurbs = {}
        # A source that names its packs (as the real ones do) must describe each in its README; one that
        # lists a whole folder only warns.
        strict = "packs" in src
        if src.get("readme"):
            if (base / src["readme"]).is_file():
                blurbs = readme_blurbs((base / src["readme"]).read_text("utf-8"))
            elif strict:
                raise PackError(f"source {src['name']!r}: no {src['readme']} at its rev")
        for z in zips:
            p = read_pack(z)
            if p.pack_id in RESERVED_IDS:
                raise PackError(f"{z.name}: pack_id {p.pack_id!r} is a name the site uses for its own files")
            if p.pack_id in seen:
                raise PackError(f"{p.pack_id} is offered twice ({seen[p.pack_id]} and {z.name})")
            seen[p.pack_id] = z.name
            about = blurbs.get(p.name, "")
            # a pack with no bullet (even in a README with none at all) would be listed with no About
            if src.get("readme") and not about:
                if strict:
                    raise PackError(f"{src['readme']} has no \"- **{p.name}**: ...\" bullet for {z.name}")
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


# ---------------------------------------------------------------- feature bundles
#
# Official feature bundles (spec feature-bundle): a server module and the client pack it talks to,
# installed by a zone owner as one thing. Each `[[features]]` entry in sources.toml is built at its
# pinned rev with `oss-pack feature build` (or is a prebuilt bundle there) and checked with `oss-pack
# feature check`, its signature against `[feature_catalogue] keys`. Any failure stops the build.
# The signatures are made offline by the maintainer (`oss-pack feature sign`) and kept in this
# repository's `features/`: a bundle builds byte for byte the same, so its signature stays good.

FEATURE_FILE = re.compile(r"^([a-z0-9._-]{1,64})-(\d+\.\d+\.\d+)\.feature\.zip$")
SIG_TEXT = re.compile(r"^feature-bundle-signature 1\nkey ([0-9a-f]{64})\nsig ([0-9a-f]{128})\n$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")
FEATURE_RESERVED = {"files", "features.json", "index.html"}
# Older versions of a feature may be listed too (each its own pinned, checked [[features]] entry): the
# newest is the one offered; the older ones give only their settings schema and [migrate] to the
# newest's entry, so My zones can configure an older installed version and say what an update changes.
MAX_OLDER_VERSIONS = 16
MAX_VERSIONS_JSON = 64 * 1024
# What features.json passes on of each [[setting]] (oss-pack has checked the manifest).
SETTING_KEYS = ("key", "type", "label", "help", "group", "default", "advanced", "show_if",
                "min", "max", "unit", "choices", "path")
SIGNATURES = ROOT / "features"
SCOPE_WORDS = {
    ("arena",): "In the arenas you choose",
    ("zone",): "In the whole zone, new arenas too",
    ("arena", "zone"): "In the whole zone, or in the arenas you choose",
}


@dataclass
class Feature:
    feature_id: str
    version: str
    name: str
    summary: str
    license: str
    authors: list[str]
    homepage: str
    zip_name: str
    size: int
    sha256: str
    module: dict | None  # {"id", "version", "api"}
    pack: dict | None  # {"id", "version", "sha256", "cosmetic", "name", "size", "api_version"}
    requires: dict
    uses: dict
    readme: str = ""
    changelog: str = ""  # CHANGELOG.md, as text; the Update step on My zones shows the newer entries
    migrate: dict = field(default_factory=dict)  # {version: {"rename": {old: new}, "drop": [key]}}
    versions: dict = field(default_factory=dict)  # older version -> {"settings", "migrate", "owner", "pack_settings", "look"}, newest first
    owner: dict | None = None  # [owner], {"settings": {key: {"min", "max", "choices"}}}, or None: staff only
    pack_settings: dict = field(default_factory=dict)  # [pack_settings], key -> {"type", "from", "choices"} or {"type", "min", "max"}
    signature: str = ""  # the signature file's text; "" in an --unsigned build
    key: str = ""  # the publisher key that signed it
    # The pack's own signature (feature-bundle 0.13.0), as text; "" for none: the one the bundle
    # carries, or, for a bundle that doesn't (one kept as it was signed, or a prebuilt one), the one
    # in features/ that is published beside it once it verifies (beside_pack_signature).
    pack_signature: str = ""
    source_url: str = ""
    source_name: str = ""
    look: dict | None = None
    variant_images: dict = field(default_factory=dict)

    @property
    def sig_name(self) -> str:
        return f"{self.feature_id}-{self.version}.feature.sig"

    @property
    def pack_sig_name(self) -> str:
        return f"{self.pack['id']}-{self.pack['version']}.pack.sig"

    def to_json(self, origin: str) -> dict:
        """The entry in features.json: what tools and the site service read (site-service docs/api.md)."""
        return {
            "id": self.feature_id,
            "version": self.version,
            "name": self.name,
            "summary": self.summary,
            "license": self.license,
            "authors": self.authors,
            "homepage": self.homepage or None,
            "url": f"{origin}/features/files/{self.zip_name}",
            "sha256": self.sha256,
            "size": self.size,
            "signature": self.signature,
            "publisher_key": self.key or None,
            # The pack's own signature, published beside the bundle
            # (/features/files/<pack id>-<version>.pack.sig): the one it carries, or the verified one
            # from features/ for a kept or prebuilt bundle that doesn't; null when there is none.
            "pack_signature": self.pack_signature or None,
            "module": {"id": self.module["id"], "api": self.module["api"]} if self.module else None,
            # The module's [[setting]] tables, for the Add form on My zones (spec lua-server-api,
            # "Settings schema"); the zone checks the values again before it installs.
            "settings": self.module["settings"] if self.module else [],
            "pack": {k: self.pack[k] for k in ("id", "version", "sha256", "cosmetic", "size")} if self.pack else None,
            "requires": self.requires,
            "uses": self.uses,
            # How settings move on an update ([migrate], spec feature-bundle), and the changelog as
            # text: the Update step on My zones previews both. The zone applies [migrate] itself.
            "migrate": self.migrate,
            "changelog": self.changelog,
            # Older versions the catalogue has built and checked: their settings, for a zone that runs one.
            "versions": self.versions,
            # [owner] (spec feature-bundle, "Owner"): which settings an arena's owner, and its
            # co-moderators, may set and within what limits; null for a feature only staff install.
            "owner": self.owner,
            # [pack_settings] ("Pack choices"): each choice the zone passes to the pack, with the
            # pack's layouts as its choices ({"id", "name", "description"}, the default first).
            "pack_settings": self.pack_settings,
            **({"look": self.look} if self.look else {}),
            "page": f"/features/{self.feature_id}/",
            "source": self.source_url,
        }


def _text_list(v, what: str) -> list[str]:
    if not isinstance(v, list) or not all(isinstance(x, str) for x in v):
        raise PackError(f"{what} must be a list of text")
    return v


def read_bundle(zip_path: Path) -> Feature:
    """What the pages show from a bundle `oss-pack feature check` has passed: its manifests, its
    pack and its README. Only reads; the checks are oss-pack's."""
    m = FEATURE_FILE.match(zip_path.name)
    if not m:
        raise PackError(f"{zip_path.name}: not named <id>-<version>.feature.zip")
    data = zip_path.read_bytes()
    with zipfile.ZipFile(zip_path) as zf:
        names = set(zf.namelist())
        try:
            ft = tomllib.loads(zf.read("feature.toml").decode("utf-8"))
        except (KeyError, UnicodeDecodeError, tomllib.TOMLDecodeError) as e:
            raise PackError(f"{zip_path.name}: feature.toml does not read ({e})") from None
        if (ft.get("id"), ft.get("version")) != (m.group(1), m.group(2)):
            raise PackError(f"{zip_path.name}: feature.toml says {ft.get('id')} {ft.get('version')}")
        module = None
        if ft.get("module"):
            mt = tomllib.loads(zf.read("server/module.toml").decode("utf-8"))
            module = {"id": mt["id"], "version": mt["version"], "api": mt["api"],
                      "settings": [{k: s[k] for k in SETTING_KEYS if k in s} for s in mt.get("setting", [])]}
        pack = None
        pack_signature = ""
        look, images = None, {}
        layouts: list[dict] = []
        if isinstance(ft.get("pack"), dict):
            pt = ft["pack"]
            inner = [n for n in names if n.startswith("pack/") and n.endswith(".zip")]
            if len(inner) != 1:
                raise PackError(f"{zip_path.name}: expected one pack zip in pack/")
            body = zf.read(inner[0])
            with tempfile.TemporaryDirectory() as t:
                pz = Path(t) / Path(inner[0]).name
                pz.write_bytes(body)
                p = read_pack(pz)
            with zipfile.ZipFile(io.BytesIO(body)) as inner_zip:
                manifest = tomllib.loads(inner_zip.read("manifest.toml").decode("utf-8"))
                layouts = pack_layouts(manifest)
                look, images = pack_look(manifest, inner_zip, ft["id"], zip_path.name)
                if len(body) > 2_621_440 and (not pt.get("cosmetic") or "game_hud" in manifest):
                    print(f"warning: {zip_path.name}: {p.pack_id} is {len(body)} bytes, over 2.5 MiB", file=sys.stderr)
            pack = {"id": pt["id"], "version": pt["version"], "sha256": pt["sha256"],
                    "cosmetic": bool(pt.get("cosmetic", False)), "name": p.name, "size": len(body),
                    "api_version": p.api_version}
            carried = f"pack/{pt['id']}-{pt['version']}.pack.sig"
            if carried in names:
                try:
                    pack_signature = zf.read(carried).decode("utf-8")
                except UnicodeDecodeError:
                    raise PackError(f"{zip_path.name}: {carried} is not a pack signature file") from None
        texts = {}
        for name in ("README.md", "CHANGELOG.md"):
            try:
                texts[name] = zf.read(name).decode("utf-8") if name in names else ""
            except UnicodeDecodeError as e:
                raise PackError(f"{zip_path.name}: {name} is not UTF-8 ({e})") from None
        readme, changelog = texts["README.md"], texts["CHANGELOG.md"]
    migrate = {}
    for ver, step in sorted((ft.get("migrate") or {}).items()):
        if not isinstance(step, dict):
            raise PackError(f"{zip_path.name}: [migrate] {ver} is not a table")
        migrate[ver] = {"rename": dict(step.get("rename") or {}), "drop": _text_list(step.get("drop", []), f"[migrate] {ver} drop")}
    req = ft.get("requires", {})
    uses = ft.get("uses", {})
    ledger = uses.get("ledger")
    return Feature(
        feature_id=ft["id"],
        version=ft["version"],
        name=ft["name"],
        summary=ft["summary"],
        license=ft["license"],
        authors=_text_list(ft.get("authors", []), "authors"),
        homepage=ft.get("homepage", ""),
        zip_name=zip_path.name,
        size=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
        module=module,
        pack=pack,
        requires={"server_api": req.get("server_api"), "client_api": req.get("client_api"),
                  "server": req.get("server", []), "features": req.get("features", [])},
        uses={
            "ledger": None if ledger is None else {
                "earn_per_player_hour": ledger.get("earn_per_player_hour", 0),
                "spend_per_player_hour": ledger.get("spend_per_player_hour", 0),
                "items": ledger.get("items", []),
                "items_per_player_hour": ledger.get("items_per_player_hour", 0),
            },
            "store": uses.get("store", "none"),
            "scope": uses.get("scope", ["zone", "arena"]),
        },
        readme=readme,
        changelog=changelog,
        migrate=migrate,
        owner=owner_table(ft.get("owner"), zip_path.name),
        look=look, variant_images=images,
        pack_signature=pack_signature,
        pack_settings=pack_choices(ft.get("pack_settings"), layouts, zip_path.name),
    )


def pack_layouts(manifest: dict) -> list[dict]:
    """A pack's [[layout]] list (spec pack-format, "Layouts"), the default first. A list that breaks
    a rule offers no layouts at all, as the spec says, so it is []."""
    v = manifest.get("layout")
    if v is None or not isinstance(v, list) or not 1 <= len(v) <= 16:
        return []
    out, seen = [], set()
    for t in v:
        if not isinstance(t, dict):
            return []
        lid, name, desc = t.get("id"), t.get("name"), t.get("description")
        if not (isinstance(lid, str) and re.fullmatch(r"[a-z0-9_-]{1,32}", lid) and lid not in seen
                and isinstance(name, str) and 1 <= len(name) <= 64
                and isinstance(desc, str) and 1 <= len(desc) <= 280):
            return []
        seen.add(lid)
        out.append({"id": lid, "name": name, "description": desc})
    return out


LOOK_MESSAGES = {
    "variant_type": 'variant must be a list of tables, each with the text fields set, id, name and dir.',
    "variant_count": 'variant must list 1 to 128 variants.',
    "variant_missing": 'variant {i} is missing the field "{f}".',
    "variant_set": 'variant {i} set "{v}" is not valid: use lowercase letters, digits or "_", starting with a letter (at most 24).',
    "variant_sets": 'variant {i} set "{v}" would be a ninth set: a pack has at most 8.',
    "variant_id": 'variant {i} id "{v}" is not valid: use lowercase letters, digits, "_" or "-" (at most 32).',
    "variant_duplicate": 'variant {i} id "{v}" is already used by an earlier variant of set "{s}".',
    "variant_set_full": 'variant {i} would be the 17th variant of set "{v}": a set has at most 16.',
    "variant_length": 'variant {i} {f} must be {lo} to {hi} characters long.',
    "variant_dir": 'variant {i} dir "{v}" is not a folder of the pack.',
    "variant_preview": 'variant {i} preview "{v}" is not a .png file of the pack.',
    "setting_type": 'setting must be a list of tables, each with the text fields key, type and name.',
    "setting_count": 'setting must list 1 to 32 settings.',
    "setting_missing": 'setting {i} is missing the field "{f}".',
    "setting_key": 'setting {i} key "{v}" is not valid: use lowercase letters, digits or "_", starting with a letter (at most 24).',
    "setting_duplicate": 'setting {i} key "{v}" is already used by an earlier setting.',
    "setting_kind": 'setting {i} type "{v}" is not a setting type.',
    "setting_length": 'setting {i} {f} must be {lo} to {hi} characters long.',
    "setting_player": 'setting {i} player may be true only on a color, bool, scale or volume setting.',
    "setting_per_team": 'setting {i} per_team must be a whole number from 1 to 8, on a color, bool, int or number setting.',
    "setting_range": 'setting {i} {f} is not valid for a {t} setting.',
    "setting_from": 'setting {i} from "{v}" names no variant set of the pack.',
    "setting_default": 'setting {i} default is not a valid value for it.',
    "setting_show_if": 'setting {i} show_if must name another setting that is a bool, choice or variant, and one of its values.',
}
LOOK_KEY = r"[a-z][a-z0-9_]{0,23}"
LOOK_ID = r"[a-z0-9_-]{1,32}"
LOOK_INTEGER = r"-?(?:0|[1-9][0-9]*)"


def look_color(v):
    if isinstance(v, str) and re.fullmatch(r"#[0-9A-Fa-f]{6}(?:[0-9A-Fa-f]{2})?", v):
        return v.upper()


def look_number(v, places):
    return type(v) in (int, float) and abs(v) <= 10**9 and round(v, places) == v


def look_scalar(s, variants, v):
    """Check and normalise one typed value, shared by defaults, show_if and store values."""
    t = s["type"]
    if t == "color":
        color = look_color(v)
        if not s["palette"] or color in s["palette"]:
            return color
    elif t == "text" and isinstance(v, str) and len(v.encode()) <= s["max"]:
        plain = v
        for token in s["tokens"]:
            plain = plain.replace("{" + token + "}", " ")
        if not re.search(r"[\x00-\x1f\x7f-\x9f{}]", plain):
            return v
    elif t == "int" and type(v) is int and s["min"] <= v <= s["max"] and (v - s["min"]) % s["step"] == 0:
        return v
    elif t in ("number", "scale") and look_number(v, 6 if t == "number" else 2) and s["min"] <= v <= s["max"]:
        return v
    elif t == "volume" and type(v) is int and 0 <= v <= 100:
        return v
    elif t == "bool" and type(v) is bool:
        return v
    elif t == "choice" and any(c["id"] == v for c in s["choices"]):
        return v
    elif t == "variant" and any(c["set"] == s["from"] and c["id"] == v for c in variants):
        return v
    elif t == "anchor" and isinstance(v, dict):
        a, x, y = v.get("anchor"), v.get("dx", 0), v.get("dy", 0)
        if (isinstance(a, str) and re.fullmatch("[tmb][lcr]", a)
                and all(type(n) is int and abs(n) <= 200 for n in (x, y))):
            return {"anchor": a, "dx": x, "dy": y}


def read_look_value(setting, variants, text):
    """Read the pack settings store's text form. None means use the default."""
    def parse(v):
        t = setting["type"]
        if t == "bool":
            v = {"0": False, "1": True}.get(v)
        elif t in ("int", "volume") and re.fullmatch(LOOK_INTEGER, v):
            v = int(v)
        elif t == "number" and len(v) <= 16 and re.fullmatch(LOOK_INTEGER + r"(?:\.[0-9]{1,6})?", v):
            v = float(v)
        elif t == "scale" and re.fullmatch(r"[0-9]+(?:\.[0-9]{1,2})?", v):
            v = float(v)
        elif t == "anchor":
            parts = v.split(",")
            if len(parts) == 1:
                v = {"anchor": v}
            elif len(parts) == 3 and all(re.fullmatch(LOOK_INTEGER, n) for n in parts[1:]):
                v = {"anchor": parts[0], "dx": int(parts[1]), "dy": int(parts[2])}
        return look_scalar(setting, variants, v)

    if len(text.encode()) > 135:
        return None
    if not setting["per_team"]:
        return parse(text)
    values = [parse(part) for part in text.split(";")]
    if len(values) == setting["per_team"] and None not in values:
        return values


class LookProblem(ValueError):
    def __init__(self, code, i=None, f=None, **args):
        table = code.split("_")[0]
        self.problem = {"code": code, "where": f"{table}.{i}.{f}" if i else table,
                        "message": LOOK_MESSAGES[code].format(i=i, f=f, **args)}


def look_rows(table, rows, fields, limit):
    if rows is None:
        return []
    if not isinstance(rows, list) or any(
            not isinstance(row, dict) or any(k in row and type(row[k]) is not t for k, t in fields.items())
            for row in rows):
        raise LookProblem(table + "_type")
    if not 1 <= len(rows) <= limit:
        raise LookProblem(table + "_count")
    return rows


def look_path(path):
    return len(path) <= 128 and all(p not in (".", "..") and re.fullmatch(r"[a-z0-9._-]+", p)
                                   for p in path.split("/"))


def look_variants(rows, files):
    fields = dict.fromkeys(("set", "id", "name", "description", "dir", "preview"), str)
    sets, out = {}, []
    for i, row in enumerate(look_rows("variant", rows, fields, 128), 1):
        for f in fields:
            if f not in row:
                if f in ("description", "preview"):
                    continue
                raise LookProblem("variant_missing", i, f)
            v = row[f]
            if f == "set":
                if not re.fullmatch(LOOK_KEY, v):
                    raise LookProblem("variant_set", i, f, v=v)
                ids = sets.setdefault(v, set())
                if len(sets) > 8:
                    raise LookProblem("variant_sets", i, f, v=v)
            elif f == "id":
                if not re.fullmatch(LOOK_ID, v):
                    raise LookProblem("variant_id", i, f, v=v)
                if v in ids:
                    raise LookProblem("variant_duplicate", i, f, v=v, s=row["set"])
                ids.add(v)
                if len(ids) > 16:
                    raise LookProblem("variant_set_full", i, f, v=row["set"])
            elif f in ("name", "description"):
                limit = 64 if f == "name" else 280
                if not 1 <= len(v) <= limit:
                    raise LookProblem("variant_length", i, f, lo=1, hi=limit)
            elif f == "dir" and not (look_path(v) and any(p.startswith(v + "/") for p in files)):
                raise LookProblem("variant_dir", i, f, v=v)
            elif f == "preview" and not (look_path(v) and v.endswith(".png") and v in files):
                raise LookProblem("variant_preview", i, f, v=v)
        out.append({k: row.get(k) for k in fields})
    return out


def look_range(row, s, i, variants):
    """Fill in the type's range keys and return its implicit default, if any."""
    t = s["type"]

    def check(key, valid):
        if not valid:
            raise LookProblem("setting_range", i, key, t=t)

    if t == "color":
        palette = row.get("palette")
        if palette is not None:
            check("palette", isinstance(palette, list) and 1 <= len(palette) <= 32)
            palette = [look_color(c) for c in palette]
            check("palette", None not in palette and len(set(palette)) == len(palette))
        s["palette"] = palette
    elif t == "text":
        n, tokens = row.get("max", 32), row.get("tokens", [])
        check("max", type(n) is int and 1 <= n <= 64)
        check("tokens", isinstance(tokens, list) and all(x in ("team", "player", "score") for x in tokens)
              and len(set(tokens)) == len(tokens))
        s.update(max=n, tokens=tokens)
    elif t in ("int", "number", "scale"):
        lo, hi = {"int": (-2147483648, 2147483647), "number": (-10**9, 10**9), "scale": (0.5, 2.0)}[t]
        for key, fallback in (("min", lo), ("max", hi)):
            v = row.get(key, fallback)
            check(key, type(v) is int if t == "int" else look_number(v, 2 if t == "scale" else 6))
            check(key, lo <= v <= hi and (key == "min" or v >= s["min"]))
            s[key] = v
        if t == "scale":
            return 1.0
        step, unit = row.get("step", 1 if t == "int" else None), row.get("unit")
        if step is not None:
            check("step", (type(step) is int if t == "int" else look_number(step, 6)) and step > 0)
        check("unit", unit is None or isinstance(unit, str) and 1 <= len(unit.encode()) <= 16)
        s.update(step=step, unit=unit)
    elif t == "choice":
        if "choices" not in row:
            raise LookProblem("setting_missing", i, "choices")
        choices = row["choices"]
        check("choices", isinstance(choices, list) and 1 <= len(choices) <= 16)
        s["choices"] = []
        for c in choices:
            check("choices", isinstance(c, dict) and isinstance(c.get("id"), str) and re.fullmatch(LOOK_ID, c["id"])
                  and isinstance(c.get("name"), str) and 1 <= len(c["name"]) <= 64
                  and all(x["id"] != c["id"] for x in s["choices"]))
            s["choices"].append({"id": c["id"], "name": c["name"]})
        return choices[0]["id"]
    elif t == "variant":
        if "from" not in row:
            raise LookProblem("setting_missing", i, "from")
        s["from"] = row["from"]
        check("from", isinstance(s["from"], str))
        for v in variants:
            if v["set"] == s["from"]:
                return v["id"]
        raise LookProblem("setting_from", i, "from", v=s["from"])
    elif t == "bool":
        return False
    elif t == "volume":
        return 100


def look_settings(rows, variants):
    fields = dict(key=str, type=str, name=str, group=str, help=str, player=bool, per_team=int, show_if=dict)
    by_key = {}
    for i, row in enumerate(look_rows("setting", rows, fields, 32), 1):
        s = {k: row.get(k) for k in fields}
        key, t = s["key"], s["type"]
        if key is None:
            raise LookProblem("setting_missing", i, "key")
        if not re.fullmatch(LOOK_KEY, key):
            raise LookProblem("setting_key", i, "key", v=key)
        if key in by_key:
            raise LookProblem("setting_duplicate", i, "key", v=key)
        if t is None:
            raise LookProblem("setting_missing", i, "type")
        if t not in ("color", "text", "int", "number", "bool", "choice", "variant", "anchor", "scale", "volume"):
            raise LookProblem("setting_kind", i, "type", v=t)
        if "name" not in row:
            raise LookProblem("setting_missing", i, "name")
        for f, limit in (("name", 64), ("group", 32), ("help", 200)):
            if f in row and not 1 <= len(row[f]) <= limit:
                raise LookProblem("setting_length", i, f, lo=1, hi=limit)
        s["player"] = row.get("player", False)
        if s["player"] and t not in ("color", "bool", "scale", "volume"):
            raise LookProblem("setting_player", i, "player")
        teams = s["per_team"]
        if teams is not None and (not 1 <= teams <= 8 or t not in ("color", "bool", "int", "number")):
            raise LookProblem("setting_per_team", i, "per_team")
        implicit = look_range(row, s, i, variants)
        default = row.get("default", implicit)
        if default is None:
            raise LookProblem("setting_missing", i, "default")
        values = default if teams and isinstance(default, list) else [default] * (teams or 1)
        values = [look_scalar(s, variants, v) for v in values]
        if len(values) != (teams or 1) or None in values:
            raise LookProblem("setting_default", i, "default")
        s["default"] = values if teams else values[0]
        by_key[key] = s
    for i, s in enumerate(by_key.values(), 1):
        cond = s["show_if"]
        if cond is not None:
            key = cond.get("key")
            other = by_key.get(key) if isinstance(key, str) else None
            if (not other or other is s or other["per_team"] or other["type"] not in ("bool", "choice", "variant")
                    or look_scalar(other, variants, cond.get("equals")) is None):
                raise LookProblem("setting_show_if", i, "show_if")
            s["show_if"] = {"key": key, "equals": cond["equals"]}
    return list(by_key.values())


def load_look(setting, variant, files):
    problems, variants, settings = [], [], []
    try:
        variants = look_variants(variant, files)
    except LookProblem as e:
        problems.append(e.problem)
    try:
        settings = look_settings(setting, variants)
    except LookProblem as e:
        problems.append(e.problem)
    return {"variants": variants, "settings": settings, "problems": problems}


def check_feature_id(feature_id, what):
    if not isinstance(feature_id, str) or not PACK_ID.fullmatch(feature_id):
        raise PackError(f"{what}: invalid feature id {feature_id!r}")
    if feature_id in FEATURE_RESERVED or feature_id.startswith("."):
        raise PackError(f"{what}: id {feature_id!r} is a name the site uses for its own files"
                        " or starts with a dot")


def pack_look(manifest, archive, feature_id, what):
    look = load_look(manifest.get("setting"), manifest.get("variant"), manifest["files"])
    problems = look.pop("problems")
    for p in problems:
        print(f"{what}: {p['code']} at {p['where']}: {p['message']}", file=sys.stderr)
    if problems or not any(look.values()):
        return None, {}

    images = {}
    check_feature_id(feature_id, what)
    base = Path("static/shots/variants") / feature_id
    for v in look["variants"]:
        path = v["preview"]
        stem = base / v["set"] / v["id"]
        if path:
            supplied = {}
            for key, suffix, width, height in (("preview", "", 1280, 720), ("thumb", "-thumb", 320, 180)):
                name = path[:-4] + suffix + ".png"
                if name not in manifest["files"]:
                    continue
                data = archive.read(name)
                # Check only IHDR here. The client's PNG decoder catches a corrupt body.
                if (len(data) < 33 or not data.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")
                        or struct.unpack_from(">II", data, 16) != (width, height)):
                    print(f"{what}: {name} must be a {width}x{height} PNG", file=sys.stderr)
                    break
                supplied[key] = (f"/{stem}{suffix}.png", data)
            else:
                for key, (url, data) in supplied.items():
                    images[url] = data
                    v[key] = url
                continue
        # The Hub may have recorded a still. With no URL the picker shows the name.
        v["preview"] = None
        for ext in ("png", "jpg"):
            if (ROOT / f"{stem}.{ext}").is_file():
                v["preview"] = f"/{stem}.{ext}"
                if (ROOT / f"{stem}-thumb.{ext}").is_file():
                    v["thumb"] = f"/{stem}-thumb.{ext}"
                break
    return look, images


def write_variant_stills(f, out):
    check_feature_id(f.feature_id, "variant preview")
    for url, data in f.variant_images.items():
        dest = inside(out, url.lstrip("/"), "variant preview")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)


def owner_table(v, what: str) -> dict | None:
    """[owner] as features.json carries it: {"settings": {key: {min?, max?, choices?}}}, the keys as
    the manifest writes them, or None when the bundle has none. oss-pack has checked it against the
    module and the pack; this only keeps the members the spec defines."""
    if v is None:
        return None
    if not isinstance(v, dict) or not isinstance(v.get("settings", {}), dict):
        raise PackError(f"{what}: [owner] is not a table with a settings table")
    settings = {}
    for key, limits in sorted(v.get("settings", {}).items()):
        if not isinstance(limits, dict):
            raise PackError(f"{what}: [owner] settings {key} is not a table")
        settings[key] = {m: limits[m] for m in ("min", "max", "choices") if m in limits}
    return {"settings": settings}


def pack_choices(v, layouts: list[dict], what: str) -> dict:
    """[pack_settings] as features.json carries it: key -> {"type", "from", "choices"} for the
    layout, with the pack's layouts as the choices, and (feature-bundle 0.7.0) {"type": "point"} or
    {"type": "path", "min", "max"}, the defaults 2 and 64 filled in, for a place on the arena's map.
    oss-pack has checked the table, that a layout choice names the pack's layouts and that the pack
    offers some."""
    if v is None:
        return {}
    if not isinstance(v, dict):
        raise PackError(f"{what}: [pack_settings] is not a table")
    out = {}
    for key, entry in sorted(v.items()):
        kind = entry.get("type") if isinstance(entry, dict) else None
        if kind == "point":
            out[key] = {"type": "point"}
            continue
        if kind == "path":
            lo, hi = entry.get("min", 2), entry.get("max", 64)
            if not all(isinstance(n, int) and not isinstance(n, bool) and 2 <= n <= 64 for n in (lo, hi)) or lo > hi:
                raise PackError(f"{what}: [pack_settings] {key} is a path of 2 to 64 tiles, min at most max")
            out[key] = {"type": "path", "min": lo, "max": hi}
            continue
        if (kind, entry.get("from") if isinstance(entry, dict) else None) != ("choice", "layouts"):
            raise PackError(f"{what}: [pack_settings] {key} is not a choice from the pack's layouts, a point or a path")
        if not layouts:
            raise PackError(f"{what}: [pack_settings] {key} takes the pack's layouts, but it offers none")
        out[key] = {"type": "choice", "from": "layouts", "choices": layouts}
    return out


def find_oss_pack(given: str | None) -> str:
    """oss-pack, from --oss-pack, OSS_PACK or the PATH."""
    path = given or os.environ.get("OSS_PACK") or shutil.which("oss-pack")
    if not path or not Path(path).is_file():
        raise PackError("the feature bundles need oss-pack: pass --oss-pack, set OSS_PACK, or put it on the PATH "
                        "(build it from oss-client at [oss_pack] rev: cargo build --release -p oss-pack)")
    return path


def have_oss_pack(given: str | None) -> bool:
    path = given or os.environ.get("OSS_PACK") or shutil.which("oss-pack")
    return bool(path) and Path(path).is_file()


def run_oss_pack(oss_pack: str, args: list, what: str) -> None:
    r = subprocess.run([oss_pack, *map(str, args)], capture_output=True, text=True)
    if r.returncode != 0:
        lines = (r.stderr.strip() or r.stdout.strip() or f"exit {r.returncode}").splitlines()
        # oss-pack's error line, which ends with its [code], when an indented hint follows it (a hint
        # may name a table in brackets, such as [uses]); else the last line
        coded = [ln for ln in lines if not ln[:1].isspace() and re.search(r"\[[a-z_]+\]\s*$", ln)]
        raise PackError(f"{what}: {(coded or lines)[-1].strip()}")


REV40 = re.compile(r"[0-9a-f]{40}")
HALF_KEYS = {"repo", "rev", "path"}


def safe_rel(p, what: str) -> str:
    """A relative path that stays where it is read from: no absolute path, no `..`, no backslash."""
    if not isinstance(p, str) or not p or p.startswith("/") or "\\" in p or ":" in p.split("/")[0] \
            or any(c in ("", ".", "..") for c in p.rstrip("/").split("/")):
        raise PackError(f"{what}: {p!r} is not a plain relative path")
    return p.rstrip("/")


def inside(base: Path, rel: str, what: str) -> Path:
    """base/rel, which must stay inside base once links are followed."""
    full = (base / rel).resolve()
    if full != base.resolve() and base.resolve() not in full.parents:
        raise PackError(f"{what}: {rel} leads outside its source")
    return full


def no_links(path: Path, what: str) -> None:
    """Refuse a symbolic link anywhere at or under `path`: a copy would follow it and put files from
    outside the pinned source into the bundle."""
    if path.is_symlink():
        raise PackError(f"{what}: {path.name} is a symbolic link")
    if path.is_dir():
        for root, dirs, files in os.walk(path, followlinks=False):
            for n in dirs + files:
                if (Path(root) / n).is_symlink():
                    rel = (Path(root) / n).relative_to(path).as_posix()
                    raise PackError(f"{what}: {rel} is a symbolic link; a source may not hold any")


ORG_REPO = re.compile(r"https://github\.com/subspace-foundation/[A-Za-z0-9._-]+")


def assembled(e: dict) -> bool:
    """The form whose halves come from their own repositories: the bundle's own files in this
    repository's features/<folder>, `module` and `pack` each {repo, rev, path}."""
    return isinstance(e.get("module"), dict) or isinstance(e.get("pack"), dict)


def feature_paths(e: dict) -> list[str]:
    """The paths of a source a `[[features]]` entry needs fetched."""
    if e.get("bundle"):
        return [str(Path(e["bundle"]).parent)]
    out = [e["folder"]]
    if e.get("pack"):
        out.append(e["pack"] if not e["pack"].endswith(".zip") else str(Path(e["pack"]).parent))
    return out


def check_feature_entry(e: dict) -> None:
    if assembled(e):
        return check_assembled_entry(e)
    allowed = {"name", "repo", "rev", "folder", "pack", "bundle"}
    unknown = sorted(set(e) - allowed)
    if unknown:
        raise PackError(f"feature {e.get('name', '?')!r}: unknown key {unknown[0]}")
    for k in ("name", "repo", "rev"):
        if not isinstance(e.get(k), str) or not e[k]:
            raise PackError(f"feature {e.get('name', '?')!r}: needs {k}")
    if bool(e.get("folder")) == bool(e.get("bundle")):
        raise PackError(f"feature {e['name']!r}: give either folder (with pack, if it has one) or bundle")
    if e.get("bundle") and e.get("pack"):
        raise PackError(f"feature {e['name']!r}: a prebuilt bundle already holds its pack")
    for k in ("folder", "pack", "bundle"):
        if e.get(k):
            safe_rel(e[k], f"feature {e['name']!r} {k}")


def check_assembled_entry(e: dict) -> None:
    name = e.get("name")
    if not isinstance(name, str) or not name:
        raise PackError("feature '?': needs name")
    what = f"feature {name!r}"
    unknown = sorted(set(e) - {"name", "folder", "module", "pack"})
    if unknown:
        raise PackError(f"{what}: unknown key {unknown[0]} (a feature whose halves come from their own "
                        "repositories gives module and pack as { repo, rev, path }, and no repo or rev of its own)")
    folder = safe_rel(e.get("folder"), f"{what} folder")
    if not folder.startswith("features/") or folder.count("/") != 1:
        raise PackError(f"{what}: folder must be a folder in this repository's features/, like features/escort")
    for half in ("module", "pack"):
        h = e.get(half)
        if h is None:
            continue
        if not isinstance(h, dict) or set(h) != HALF_KEYS:
            raise PackError(f"{what}: {half} must be {{ repo, rev, path }}")
        if not isinstance(h["repo"], str) or not ORG_REPO.fullmatch(h["repo"]):
            raise PackError(f"{what}: {half} repo must be a repository of https://github.com/subspace-foundation/")
        if not isinstance(h["rev"], str) or not REV40.fullmatch(h["rev"]):
            raise PackError(f"{what}: {half} rev must be a full 40-character commit")
        safe_rel(h["path"], f"{what} {half} path")


def assemble_feature(e: dict, local: Path | None, cache: Path, staging: Path, tool: str,
                     signatures: Path) -> tuple[Path, str]:
    """Build an assembled entry: feature.toml, README.md and CHANGELOG.md from this repository's
    features/<folder>, module.toml, main.lua and scripts/ from the module's source, the pack from its
    own. Returns the bundle (in `staging`) and the address it is shown as built from."""
    what = f"feature {e['name']!r}"
    mine = inside(signatures.parent, e["folder"], what)
    no_links(mine, what)
    if not (mine / "feature.toml").is_file():
        raise PackError(f"{what}: no feature.toml in {e['folder']}")
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        work = t / Path(e["folder"]).name
        work.mkdir()
        for name in ("feature.toml", "README.md", "CHANGELOG.md"):
            if (mine / name).is_file():
                shutil.copyfile(mine / name, work / name)
        shown = ""
        if e.get("module"):
            mod, shown = fetch_half(e, "module", local, cache)
            no_links(mod, f"{what} module")
            if not (mod / "module.toml").is_file() or not (mod / "main.lua").is_file():
                raise PackError(f"{what}: the module at {e['module']['path']} has no module.toml and main.lua")
            for name in ("module.toml", "main.lua"):
                shutil.copyfile(mod / name, work / name)
            if (mod / "scripts").is_dir():
                shutil.copytree(mod / "scripts", work / "scripts", symlinks=False)
        args = ["feature", "build", work, "-o", t / "out"]
        (t / "out").mkdir()
        if e.get("pack"):
            pack, pack_shown = fetch_half(e, "pack", local, cache)
            no_links(pack, f"{what} pack")
            shown = shown or pack_shown
            args += ["--pack", pack]
        built = build_bundle(tool, args, t / "out", what, signatures)
        bundle = staging / built.name
        shutil.copyfile(built, bundle)
    return bundle, shown


def built_pack(bundle: Path) -> tuple[str, str] | None:
    """The (id, version) of the pack a bundle carries, from the `pack` table `feature build` filled in."""
    with zipfile.ZipFile(bundle) as zf:
        ft = tomllib.loads(zf.read("feature.toml").decode("utf-8"))
    pk = ft.get("pack")
    return (pk["id"], pk["version"]) if isinstance(pk, dict) else None


def signs(tool: str, sig: Path, bundle: Path) -> bool:
    """Whether a .feature.sig signs exactly these bytes, whoever's key it names (trust is checked later)."""
    m = SIG_TEXT.match(sig.read_text("utf-8"))
    if not m:
        return False
    r = subprocess.run([tool, "feature", "check", str(bundle), "--sig", str(sig), "--trust", m.group(1)],
                       capture_output=True, text=True)
    return r.returncode == 0


def build_bundle(tool: str, args: list, out: Path, what: str, signatures: Path) -> Path:
    """Run `oss-pack feature build` (args write into the empty folder `out`) and return its bundle.
    When features/ has the pack's own signature, `<pack id>-<version>.pack.sig`, the bundle is built
    again carrying it (`--pack-sig`, feature-bundle 0.13.0); oss-pack refuses one that does not verify
    against that pack's archive (`bad_signature`, `bad_signature_file`). Without one the bundle is the
    same, byte for byte, as before.

    A bundle signed before its pack's signature was (its .feature.sig signs the bundle without it)
    stays as it was signed: published versions keep their bytes, which zones pin, when a newer bundle
    with the same pack brings the pack's signature. The build says so; a new version carries it."""
    def one(at: Path) -> Path:
        built = list(at.glob("*.feature.zip"))
        if len(built) != 1:
            raise PackError(f"{what}: oss-pack feature build wrote {len(built)} bundles")
        return built[0]
    run_oss_pack(tool, args, f"{what}: oss-pack feature build")
    plain = one(out)
    pk = built_pack(plain)
    sig = signatures / f"{pk[0]}-{pk[1]}.pack.sig" if pk else None
    if sig is None or not sig.is_file():
        return plain
    carrying_out = out.parent / f"{out.name}-carrying"
    carrying_out.mkdir()
    o = args.index("-o")
    carrying_args = [*args[:o + 1], carrying_out, *args[o + 2:], "--pack-sig", sig]
    run_oss_pack(tool, carrying_args, f"{what}: oss-pack feature build with features/{sig.name}")
    carrying = one(carrying_out)
    own = signatures / (plain.name.removesuffix(".zip") + ".sig")
    if own.is_file() and not signs(tool, own, carrying) and signs(tool, own, plain):
        print(f"note: features/{own.name} signs {plain.name} without features/{sig.name}, so it is published "
              f"as it was signed, without the pack's signature; its next version carries it", file=sys.stderr)
        return plain
    return carrying


def fetch_half(e: dict, half: str, local: Path | None, cache: Path) -> tuple[Path, str]:
    """Fetch one half of an assembled entry; its path inside the fetched tree, and where it is shown."""
    h = e[half]
    path = h["path"]
    where = path if not path.endswith(".zip") else str(Path(path).parent)
    base = local if local else fetch_source({"name": f"{e['name']} {half}", "repo": h["repo"], "rev": h["rev"],
                                            "path": where}, cache)
    full = inside(base, path, f"feature {e['name']!r} {half}")
    if not full.exists():
        raise PackError(f"feature {e['name']!r}: no {path} in {h['repo']} at {h['rev'][:7]}")
    return full, f"{h['repo']}/tree/{h['rev']}/{path}"


def entry_sources(e: dict) -> list[tuple[str, str, str]]:
    """(label, repo, rev) of each repository an entry is built from."""
    if assembled(e):
        return [(f"{e['name']} {half}", e[half]["repo"], e[half]["rev"]) for half in ("module", "pack") if e.get(half)]
    return [(e["name"], e["repo"], e["rev"])]


def collect_features(cat: dict, entries: list[dict], local: Path | None, cache: Path, oss_pack: str | None,
                     unsigned: bool = False, signatures: Path = SIGNATURES,
                     staging_name: str = "features") -> list[tuple[Feature, Path]]:
    """Build and check every `[[features]]` entry. Returns each feature and its bundle (in `cache`)."""
    if not entries:
        return []
    keys = cat.get("keys", [])
    if not isinstance(keys, list) or not all(isinstance(k, str) and HEX64.match(k.lower()) for k in keys):
        raise PackError("[feature_catalogue] keys must be a list of 64-digit hex public keys")
    keys = [k.lower() for k in keys]
    if not keys and not unsigned:
        raise PackError("[feature_catalogue] keys is empty: no signature could be trusted")
    tool = find_oss_pack(oss_pack)
    staging = cache / staging_name
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir(parents=True)
    found: list[tuple[Feature, Path]] = []
    seen: dict[str, str] = {}
    for e in entries:
        if "auto_pack" in e:
            bundle, source_url = assemble_pack_only(e, staging, tool, signatures)
            found.append(check_built(e, bundle, source_url, tool, keys, unsigned, signatures, seen))
            continue
        check_feature_entry(e)
        if assembled(e):
            bundle, source_url = assemble_feature(e, local, cache, staging, tool, signatures)
            found.append(check_built(e, bundle, source_url, tool, keys, unsigned, signatures, seen))
            continue
        if not re.fullmatch(r"[0-9a-f]{40}", e["rev"]):
            raise PackError(f"feature {e['name']!r}: rev must be a full 40-character commit")
        if local:
            base = local
        else:
            paths = feature_paths(e)
            base = fetch_source({"name": e["name"], "repo": e["repo"], "rev": e["rev"], "path": paths[0],
                                 "extra_paths": paths[1:]}, cache)
        what = f"feature {e['name']!r}"
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            if e.get("bundle"):
                src_zip = inside(base, e["bundle"], what)
                if not src_zip.is_file():
                    raise PackError(f"{what}: no {e['bundle']} at its rev")
                bundle = staging / src_zip.name
                shutil.copyfile(src_zip, bundle)
                source_url = f"{e['repo']}/blob/{e['rev']}/{e['bundle']}"
            else:
                folder = inside(base, e["folder"], what)
                if not (folder / "feature.toml").is_file():
                    raise PackError(f"{what}: no feature.toml in {e['folder']} at its rev")
                no_links(folder, what)
                # build writes the pack's hash into feature.toml, so it builds a copy
                work = t / folder.name
                shutil.copytree(folder, work)
                args = ["feature", "build", work, "-o", t / "out"]
                (t / "out").mkdir()
                if e.get("pack"):
                    if not inside(base, e["pack"], what).exists():
                        raise PackError(f"{what}: no {e['pack']} at its rev")
                    no_links(inside(base, e["pack"], what), what)
                    args += ["--pack", base / e["pack"]]
                built = build_bundle(tool, args, t / "out", what, signatures)
                bundle = staging / built.name
                shutil.copyfile(built, bundle)
                source_url = f"{e['repo']}/tree/{e['rev']}/{e['folder']}"
        found.append(check_built(e, bundle, source_url, tool, keys, unsigned, signatures, seen))
    return newest_with_history(found)


def beside_pack_signature(tool: str, bundle: Path, f: Feature, keys: list[str], signatures: Path,
                          what: str) -> str:
    """The pack's signature in features/ for a bundle that doesn't carry it (one kept as it was
    signed, or a prebuilt one): it is published beside the bundle all the same, once it verifies
    against the archive in the bundle's pack/ with a key in [feature_catalogue] keys. "" for none."""
    sig = signatures / f.pack_sig_name
    if not sig.is_file():
        return ""
    name = f.pack_sig_name.removesuffix(".pack.sig")
    with tempfile.TemporaryDirectory() as t:
        archive = Path(t) / f"{name}.zip"
        with zipfile.ZipFile(bundle) as zf:
            archive.write_bytes(zf.read(f"pack/{name}.zip"))
        args = ["pack", "verify", archive, "--sig", sig]
        for k in keys:
            args += ["--trust", k]
        run_oss_pack(tool, args, f"{what}: oss-pack pack verify of features/{sig.name}")
    return sig.read_text("utf-8")


def check_built(e: dict, bundle: Path, source_url: str, tool: str, keys: list[str], unsigned: bool,
                signatures: Path, seen: dict) -> tuple[Feature, Path]:
    """Check a built bundle (its signature too, unless unsigned) and read it."""
    what = f"feature {e['name']!r}"
    m = FEATURE_FILE.match(bundle.name)
    if not m:
        raise PackError(f"{what}: {bundle.name} is not named <id>-<version>.feature.zip")
    sig = signatures / f"{m.group(1)}-{m.group(2)}.feature.sig"
    if unsigned:
        run_oss_pack(tool, ["feature", "check", bundle], f"{what}: oss-pack feature check")
        sig_text, key = "", ""
    else:
        if not sig.is_file():
            raise PackError(f"{what}: no signature features/{sig.name} (sign the bundle this build makes "
                            f"with oss-pack feature sign and commit the .sig)")
        sig_text = sig.read_text("utf-8")
        sm = SIG_TEXT.match(sig_text)
        if not sm:
            raise PackError(f"{what}: features/{sig.name} is not a feature-bundle signature file")
        key = sm.group(1)
        args = ["feature", "check", bundle, "--sig", sig]
        for k in keys:
            args += ["--trust", k]
        run_oss_pack(tool, args, f"{what}: oss-pack feature check")
    f = read_bundle(bundle)
    if f.pack_signature and keys:
        # oss-pack has checked it against the pack's archive with the key it names; a zone that runs
        # only signed packs' scripts trusts the publisher's keys, so the site does too
        args = ["pack", "verify", bundle]
        for k in keys:
            args += ["--trust", k]
        run_oss_pack(tool, args, f"{what}: oss-pack pack verify of the pack signature it carries")
    elif f.pack and keys:
        f.pack_signature = beside_pack_signature(tool, bundle, f, keys, signatures, what)
    f.signature, f.key = sig_text, key
    f.source_url, f.source_name = source_url, e["name"]
    check_feature_id(f.feature_id, bundle.name)
    at = (f.feature_id, f.version)
    if at in seen:
        raise PackError(f"{f.feature_id} {f.version} is offered twice ({seen[at]} and {e['name']})")
    seen[at] = e["name"]
    return f, bundle


# Pack-only candidates (spec feature-bundle 0.3.0): every published pack that no listed feature
# carries is also built as a bundle of that pack alone, with nothing for the server to run, so it can
# be signed with sign-features and added to a zone. Its feature.toml is made from the pack's manifest
# here, the same text on every build, so the bundle builds byte for byte the same and its signature
# stays good. One whose .sig is in features/ is published like a [[features]] entry; the rest are
# built and checked on every build and published only by an --unsigned one.

def pack_only_entries(found: list[tuple[Pack, Path]], listed: list[Feature]) -> list[dict]:
    """An entry for each published pack that no listed feature (signed or candidate) carries."""
    carried = {f.pack["id"] for f in listed if f.pack}
    ids = {f.feature_id for f in listed}
    out = []
    for p, zip_path in sorted(found, key=lambda t: t[0].pack_id):
        if p.pack_id in carried:
            continue
        if p.pack_id in ids:
            raise PackError(f"pack {p.pack_id}: no listed feature carries it, and its pack-only feature would "
                            f"take the id {p.pack_id}, which a listed feature already has; carry the pack in that "
                            "feature, or give the feature another id")
        out.append({"name": f"{p.pack_id} (pack only)", "auto_pack": p, "auto_zip": zip_path})
    return out


def toml_str(v: str) -> str:
    """A TOML basic string: JSON's escapes are TOML's."""
    return json.dumps(v)


def one_line_summary(text: str, top: int = 200) -> str:
    """A feature summary (1–200 characters) from a pack description: the whole of it if it fits, else
    its first sentence if that fits, else cut at a word and ended with an ellipsis. The README keeps the
    whole description."""
    text = " ".join(text.split())
    if len(text) <= top:
        return text
    m = re.match(r"(.+?[.!?])(?:\s|$)", text)
    if m and len(m.group(1)) <= top:
        return m.group(1)
    cut = text[:top - 1]
    return (cut.rsplit(" ", 1)[0] if " " in cut else cut).rstrip(" ,;:") + "…"


def pack_only_toml(p: Pack) -> str:
    """The feature.toml of a pack-only candidate, from the pack's manifest. Raises PackError when the
    manifest cannot make a valid one, naming the field."""
    what = f"pack {p.pack_id}: its pack-only feature"
    summary = one_line_summary(p.description)
    for field_name, v, top in (("name", p.name, 64), ("summary (the pack's description)", summary, 200),
                               ("license", p.license, 64)):
        if not 1 <= len(v) <= top:
            raise PackError(f"{what} needs a {field_name} of 1 to {top} characters; the pack's is {len(v)}")
    if len(p.authors) > 16 or any(not 1 <= len(a) <= 64 for a in p.authors):
        raise PackError(f"{what} takes at most 16 authors of 1 to 64 characters each, as the pack lists them")
    lines = [f"id = {toml_str(p.pack_id)}", f"version = {toml_str(p.version)}", f"name = {toml_str(p.name)}",
             f"summary = {toml_str(summary)}", f"license = {toml_str(p.license)}",
             "authors = [" + ", ".join(toml_str(a) for a in p.authors) + "]"]
    if re.fullmatch(r"https?://\S{1,248}", p.source_url or ""):
        lines.append(f"homepage = {toml_str(p.source_url)}")
    return "\n".join(lines) + "\n"


def pack_only_readme(p: Pack, zip_path: Path) -> bytes:
    """The pack's own README.md, or two lines from its manifest when it has none."""
    with zipfile.ZipFile(zip_path) as zf:
        if "README.md" in zf.namelist():
            return zf.read("README.md")
    return f"# {p.name}\n\n{' '.join(p.description.split())}\n".encode("utf-8")


def assemble_pack_only(e: dict, staging: Path, tool: str, signatures: Path) -> tuple[Path, str]:
    """Build a pack-only candidate: the generated feature.toml and README.md, and the pack's zip."""
    p: Pack = e["auto_pack"]
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        work = t / p.pack_id
        work.mkdir()
        (work / "feature.toml").write_text(pack_only_toml(p), "utf-8")
        (work / "README.md").write_bytes(pack_only_readme(p, e["auto_zip"]))
        (t / "out").mkdir()
        built = build_bundle(tool, ["feature", "build", work, "-o", t / "out", "--pack", e["auto_zip"]],
                             t / "out", f"pack {p.pack_id}: its pack-only feature", signatures)
        bundle = staging / built.name
        shutil.copyfile(built, bundle)
    return bundle, p.source_url


def same_packs_as_published(features: list[Feature], packs: list[Pack]) -> None:
    """A bundle whose pack the site also publishes (the same pack id) must carry exactly that pack:
    the same version and the same bytes, so a player who has one has the other."""
    published = {p.pack_id: p for p in packs}
    for f in features:
        p = f.pack and published.get(f.pack["id"])
        if p and (f.pack["version"], f.pack["sha256"]) != (p.version, p.sha256):
            raise PackError(
                f"{f.feature_id} {f.version}: its pack {p.pack_id} {f.pack['version']} (sha256 {f.pack['sha256'][:12]}) "
                f"is not the one the site publishes, {p.version} (sha256 {p.sha256[:12]}); pin the same zip at the "
                "same rev as its pack source")


def version_key(v: str) -> tuple[int, ...]:
    return tuple(int(x) for x in v.split("."))


def newest_with_history(found: list[tuple[Feature, Path]]) -> list[tuple[Feature, Path]]:
    """One entry per feature id: its newest version, with each older version's settings and [migrate]
    in `versions` (newest first). Only the newest bundle is published."""
    by_id: dict[str, list[tuple[Feature, Path]]] = {}
    for f, z in found:
        by_id.setdefault(f.feature_id, []).append((f, z))
    out = []
    for fid, group in by_id.items():
        group.sort(key=lambda t: version_key(t[0].version), reverse=True)
        newest, zip_path = group[0]
        older = group[1:]
        if len(older) > MAX_OLDER_VERSIONS:
            raise PackError(f"{fid}: {len(older)} older versions listed; keep at most {MAX_OLDER_VERSIONS}")
        # Older packs may reuse a variant id for different art.
        for f, _ in older:
            if f.variant_images:
                for v in f.look["variants"]:
                    for key in ("preview", "thumb"):
                        url = v.get(key)
                        if url in f.variant_images:
                            dest = url.replace(f"/variants/{fid}/", f"/variants/{fid}/{f.version}/")
                            newest.variant_images[dest] = f.variant_images[url]
                            v[key] = dest
        newest.versions = {
            f.version: {"settings": f.module["settings"] if f.module else [], "migrate": f.migrate,
                        "owner": f.owner, "pack_settings": f.pack_settings, **({"look": f.look} if f.look else {})}
            for f, _ in older
        }
        size = len(json.dumps(newest.versions).encode())
        # The current look lives outside versions. Drop historical looks oldest first.
        for entry in reversed(newest.versions.values()):
            if size <= MAX_VERSIONS_JSON:
                break
            if "look" in entry:
                del entry["look"]
                size = len(json.dumps(newest.versions).encode())
        if size > MAX_VERSIONS_JSON:
            raise PackError(f"{fid}: the older versions' settings come to {size} bytes in features.json; "
                            f"keep at most {MAX_VERSIONS_JSON} (list fewer older versions)")
        out.append((newest, zip_path))
    out.sort(key=lambda t: t[0].name.lower())
    return out


# ---------------------------------------------------------------- feature pages


def md_blocks(text: str, limit: int = 40) -> str:
    """A README as plain paragraphs, lists and headings, every bit of text escaped (inline_md)."""
    out, para, items = [], [], []

    def flush():
        if para:
            out.append(f"<p>{inline_md(' '.join(para))}</p>")
            para.clear()
        if items:
            out.append("<ul>" + "".join(f"<li>{inline_md(i)}</li>" for i in items) + "</ul>")
            items.clear()

    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("```"):
            flush()
        elif s.startswith("#"):
            flush()
            out.append(f"<h3>{inline_md(s.lstrip('#').strip())}</h3>")
        elif s.startswith(("- ", "* ")):
            if para:
                flush()
            items.append(s[2:])
        elif items and line.startswith("  "):
            items[-1] += " " + s
        else:
            if items:
                flush()
            para.append(s)
    flush()
    return "".join(out[:limit])


def amount(n: int) -> str:
    return f"{n:,}"


def uses_lines(f: Feature) -> list[str]:
    """What the feature may do in the zone, in plain words: a limit the zone enforces (spec [uses])."""
    u = f.uses
    lines = []
    led = u["ledger"]
    if led is None:
        lines.append("Never touches players’ balances or items in the zone’s ledger.")
    else:
        earn, spend = led["earn_per_player_hour"], led["spend_per_player_hour"]
        lines.append(f"Can pay each player up to {amount(earn)} an hour from the zone’s ledger." if earn
                     else "Never pays players from the zone’s ledger.")
        lines.append(f"Can take up to {amount(spend)} an hour from each player." if spend
                     else "Never takes anything from players’ balances.")
        if led["items"]:
            names = ", ".join(f"<code>{esc(i)}</code>" for i in led["items"])
            n = led["items_per_player_hour"]
            lines.append(f"Can give or take the items {names}, at most {plural(n, 'item')} per player an hour.")
        else:
            lines.append("Never gives or takes items.")
    lines.append("Keeps its own saved data in the zone." if u["store"] == "module" else "Keeps no saved data.")
    lines.append(esc(SCOPE_WORDS.get(tuple(sorted(u["scope"])), ", ".join(u["scope"]))) + ".")
    return lines


def needs_rows(f: Feature, ids: set[str]) -> list[tuple[str, str]]:
    r = f.requires
    rows = []
    if r["server_api"]:
        rows.append(("Server API", f"<code>{esc(r['server_api'])}</code>"))
    if r["client_api"]:
        rows.append(("Client API", f"<code>{esc(r['client_api'])}</code>"))
    for c in r["server"]:
        name, _, n = c.partition(">=")
        rows.append(("Zone has", f"<code>{esc(name)}</code>" + (f", version {esc(n)} or newer" if n else "")))
    for req in r["features"]:
        i = next((k for k, ch in enumerate(req) if ch in "<>="), len(req))
        fid, rng = req[:i], req[i:]
        name = f'<a class="link" href="{BUNDLES_PAGE}{esc(fid)}/">{esc(fid)}</a>' if fid in ids else f"<code>{esc(fid)}</code>"
        rows.append(("Bundle", name + (f" <code>{esc(rng)}</code>" if rng else "")))
    return rows


def players_line(f: Feature) -> str:
    if not f.pack:
        return "Nothing to download: it runs on the zone only."
    kind = "cosmetic, players can turn it off" if f.pack["cosmetic"] else "not cosmetic"
    return f"The pack {esc(f.pack['name'])}, {esc(human_size(f.pack['size']))}, {kind}"


def feature_kind(f: Feature) -> str:
    if f.module and f.pack:
        return "Server module and client pack"
    return "Server module" if f.module else "Client pack"


FEATURE_HEAD = ('<div class="fhead" aria-hidden="true"><span></span><span>Bundle</span>'
                '<span>Players get</span></div>')

# The game mode pictures the game mode wizard shows (static/mode-pictures.js PICTURES), by feature id.
MODE_PICTURES = {"foundation.ctf": "ctf", "foundation.duel": "duel", "foundation.hold-base": "hold-base",
                 "foundation.escort": "escort"}


def feature_preview(f: Feature, packs: dict[str, Pack]) -> str:
    """A feature's picture in the list: its pack's preview as /packs/ draws it, else its game mode's
    picture, else the plain game mode picture. The version is on the feature's own page."""
    carried = packs.get(f.pack["id"]) if f.pack else None
    if carried is not None:
        return preview_canvas(carried)
    name = MODE_PICTURES.get(f.feature_id, "mode")
    return (f'<img class="thumb shot" src="/static/modes/{name}.svg" width="160" height="90" alt="" '
            'loading="lazy" decoding="async">')


def feature_row(f: Feature, packs: dict[str, Pack] | None = None) -> str:
    gets = (f"{human_size(f.pack['size'])} pack" + (" · cosmetic" if f.pack["cosmetic"] else "")) if f.pack else "Nothing"
    return f"""<div class="pitem"><div class="frow">
  {feature_preview(f, packs or {})}
  <div class="prow-main">
    <h3><a class="prow-link" href="{BUNDLES_PAGE}{esc(f.feature_id)}/">{esc(f.name)}</a><span class="pid">{esc(f.feature_id)}</span></h3>
    <p class="line">{esc(f.summary)}</p>
    <p class="meta"><span class="kinds">{esc(feature_kind(f))}</span> · {esc(", ".join(f.authors) or "unknown")} · {esc(f.license)}</p>
  </div>
  <span class="c"><span class="k">Players get </span>{esc(gets)}</span>
  {add_box(f, inline=True) if f.signature else ""}
</div></div>"""


def features_body(features: list[Feature], packs: list[Pack] | None = None) -> str:
    by_id = {p.pack_id: p for p in packs or []}
    if features:
        rows = (f'<div class="plist flist">\n{FEATURE_HEAD}\n' + "\n".join(feature_row(f, by_id) for f in features)
                + "\n</div>")
    else:
        rows = ('<div class="empty"><p>No official bundles yet. The first ones are being made from the halves '
                'that already exist: a server module and the pack that shows it.</p></div>')
    return f"""<h2 class="sr-only">All bundles</h2>
<div class="list-bar"><span class="list-end"><span class="result-count">{plural(len(features), "bundle")}</span></span></div>
{rows}
<p class="list-note">Every bundle here is checked and signed by the Foundation, and a zone installs only bundles signed
by a key it trusts. A machine-readable list is at <a class="link" href="/features/features.json">features.json</a>.</p>"""


def add_box(f: Feature, intro: str = "", inline: bool = False) -> str:
    """The Add to my zone box: static/add-to-zone.js puts the button in it. The page holds only the
    bundle's id and name, never anything about a person. Without the script it says where else to go.
    `inline`: the small one under a row of the Bundles list (website#328), whose page link stays."""
    if inline:
        return (f'<div class="add-zone add-zone-inline" data-add-feature="{esc(f.feature_id)}" '
                f'data-name="{esc(f.name)}"></div>')
    lead = f'<p class="add-zone-intro">{intro}</p>' if intro else ""
    return (f'<div class="add-zone" data-add-feature="{esc(f.feature_id)}" data-name="{esc(f.name)}">{lead}'
            '<p class="add-zone-nojs hint">To add it to a zone you run, open the zone on '
            '<a class="link" href="/zones/">My zones</a> and pick it on its Bundles tab.</p></div>')


def no_bundle_note(p: Pack) -> str:
    """A pack no signed feature carries: why it has no Add to my zone, and what to do instead."""
    return ('<p class="add-zone-none hint">This pack is not in a signed bundle yet, so it cannot be '
            'added to a zone from here: zones install only bundles signed by a key they trust. A zone\'s '
            'operator can still download the zip and list the pack in the zone\'s configuration.</p>')


def pack_carriers(features: list[Feature]) -> dict[tuple[str, str], Feature]:
    """(pack id, version) → the signed feature that carries that pack, the first by feature id when
    several do. Unsigned features are left out: no zone would install them."""
    out: dict[tuple[str, str], Feature] = {}
    for f in sorted(features, key=lambda f: f.feature_id):
        if f.signature and f.pack:
            out.setdefault((f.pack["id"], f.pack["version"]), f)
    return out


# One template for every feature page and pack page (website#107), so a visitor can skim it: the
# name and one line, the thing in play, then beside it the action and a few key facts; the long
# text, the checks and the hashes are under "More about", closed. LISTINGS has each page's line and
# its "Adds" fact, written for that skim; a page not listed falls back to the summary it was given.
LISTINGS = {
    "foundation.voice-menu": ("Press V, then two letters: a voice line to everyone or to your team.",
                              "A V menu of chat lines, with spoken clips"),
    "example.kill-streak": ("A banner and a rising tone each time you chain kills without dying.",
                            "A streak banner, a tone, and !streak in chat"),
    "example.arena-clock": ("A small panel: your time in this arena and the players in view.",
                            "One HUD panel; F9 hides it"),
    "example.big-ship": ("A bigger ship: 56-pixel frames for a 28-pixel hull.",
                         "One ship sheet, for a zone to give a ship"),
    "example.chimes": ("A short tone when you enter an arena, change ship or spot a player.",
                       "Three tones, nothing on screen"),
    "example.lighting": ("Shots, bombs and explosions light up the walls around them.",
                         "The client's lighting, at its default levels"),
    "foundation.control-deck": ("Build your own HUD: a reticle, a compass and a speed bar, set in one window.",
                                "A settings window on F9 and three HUD pieces, saved"),
    "foundation.arena-board": ("A live scoreboard, with markers and edge arrows for flags and balls.",
                               "Team scores, top pilots, markers and goal banners"),
    "foundation.fireworks": ("Fireworks where ships die, a shield bubble round your team, and trails.",
                             "Kill fireworks with callouts, a team bubble, ship trails"),
    "foundation.soundtrack": ("Arena music that crossfades, and kill sounds that climb with your streak.",
                              "Two music tracks, kill sounds, a now-playing window"),
    "foundation.round-hud": ("Timed rounds: a countdown, a round clock, team score bars and a winner.",
                             "A round HUD, or the zone's own timer and scores"),
    "foundation.name-fx": ("Flames, frost, lightning and more on a player's name, for the whole arena to see.",
                           "Six name effects a zone hands out"),
    "foundation.ctf": ("Capture the flag: bring their flag home while yours is safe.",
                       "A game mode on the zone, and its HUD"),
    "foundation.escort": ("Escort the beacon through its checkpoints, or hold it off until time runs out.",
                          "A game mode on the zone, and its HUD"),
    "foundation.hold-base": ("Hold the base: your team scores while only your ships are inside.",
                             "A game mode on the zone, and its HUD"),
    "foundation.duel": ("Duel: a rated one against one with a few lives each; your record is kept.",
                        "A rated game mode on the zone, with each player's record"),
    "foundation.base-duel": ("Base duel: break into the other team's base, or wipe them out, to win.",
                             "A game mode on the zone"),
    "foundation.time-trial": ("Race the clock through the arena's course, against a ghost of your best lap.",
                              "A course on the arena's map, and its HUD"),
}


def page_line(thing_id: str, fallback: str) -> str:
    return LISTINGS[thing_id][0] if thing_id in LISTINGS else fallback


def signer(key: str, signers: dict[str, str]) -> str:
    """Who signed, by name: [feature_catalogue] signers maps a trusted key to its holder's name.
    A key with no name shows as its short fingerprint."""
    name = signers.get(key)
    if name:
        return f'<span class="signer" title="Key {esc(key)}">{esc(name)}</span>'
    return f'<code title="{esc(key)}">{esc(short_hash(key))}</code>'


def listing_media(thing_id: str, p: Pack | None) -> tuple[str, str]:
    """(the picture at the top, a demo to try further down). A recording from the game comes first;
    without one, the pack's demo drawn in the page (said to be one), or its sketch."""
    if thing_id in SHOTS:
        name, cap = SHOTS[thing_id]
        if thing_id in CLIPS:
            inner = (f'<video class="thumb shot clip" src="/static/shots/{name}.mp4" poster="/static/shots/{name}.jpg" '
                     f'width="1280" height="720" controls muted preload="none" playsinline></video>'
                     + (preview_sound_key(p.name if p is not None else thing_id, motion=False) if shot_has_sound(name) else ""))
        else:
            inner = (f'<img class="thumb shot" src="/static/shots/{name}.jpg" width="1280" height="720" '
                     f'alt="{esc(cap)}" decoding="async">')
        top = (f'<figure class="pack-preview lst-shot"><div class="pack-stage">{inner}</div>'
               f'<figcaption class="stage-cap">{esc(cap)}</figcaption></figure>')
        return top, (pack_demo(p, "Try it here") if p is not None else "")
    if p is None:
        return "", ""
    if p.pack_id in DEMOS:
        return pack_demo(p), ""
    return (f'<figure class="pack-preview"><div class="pack-stage">{preview_canvas(p, large=True)}</div>'
            f'<figcaption class="stage-cap">{stage_caption(p)}</figcaption></figure>'), ""


def listing_page(*, crumb: tuple[str, str], name: str, line: str, note: str, media: tuple[str, str],
                 action: str, facts: list[tuple[str, str]], tech: list[tuple[str, str]], more: str,
                 label: str) -> str:
    top, demo = media
    fact_rows = "".join(f"<dt>{a}</dt><dd>{b}</dd>" for a, b in facts)
    tech_rows = "".join(f"<dt>{a}</dt><dd>{b}</dd>" for a, b in tech)
    return f"""<div class="wrap">
<nav class="crumb" aria-label="Breadcrumb"><a href="{crumb[1]}">{crumb[0]}</a><span aria-hidden="true">/</span>{esc(name)}</nav>

<div class="pack-grid lst">
  <div class="pack-main">
    <div class="pack-intro">
      <h1 class="h1 pack-title">{esc(name)}</h1>
      <p class="pack-line">{esc(line)}</p>
      {note}
      {top}
    </div>

    <div class="pack-rest">
      {demo}
      <details class="lst-more">
        <summary><span class="h2">More about {esc(name)}</span><span class="aside">what it does in full, and the checks</span></summary>
        {more}
      </details>
    </div>
  </div>

  <aside class="facts" aria-label="{label}">
    {action}
    <dl class="dl key-facts">{fact_rows}</dl>
    <details class="lst-tech"><summary>Technical details</summary><dl class="dl">{tech_rows}</dl></details>
  </aside>
</div>
</div>"""


def copy_row(label: str, value: str) -> tuple[str, str]:
    return (label, f'<span class="hash"><code title="{esc(value)}">{esc(short_hash(value) if len(value) == 64 else value)}</code>'
                   f'<button type="button" class="copy" data-copy="{esc(value)}">Copy</button></span>')


def feature_page(f: Feature, ids: set[str], signers: dict[str, str] | None = None,
                 packs: dict[str, Pack] | None = None) -> str:
    signers = signers or {}
    readme = f.readme
    first = readme.lstrip().split("\n", 1)
    if first[0].startswith("#") and first[0].lstrip("#").strip() == f.name:
        readme = first[1] if len(first) > 1 else ""  # the page's own title already says it
    about = f'<div class="prose about">{md_blocks(readme)}</div>' if readme.strip() else ""
    uses = "".join(f"<li>{line}</li>" for line in uses_lines(f))
    needs = needs_rows(f, ids)
    needs_html = ('<dl class="dl needs feat-body">' + "".join(f"<dt>{a}</dt><dd>{b}</dd>" for a, b in needs)
                  + "</dl>") if needs else '<div class="prose feat-body"><p>Nothing beyond a zone that installs bundles.</p></div>'
    authors = ", ".join(f.authors) or "unknown"
    if f.signature:
        sig_check = (f'<details class="check check-ok"><summary>{CHECK_ICON}<span class="name">Signature</span>'
                     f'<span class="msg">Signed by {signer(f.key, signers)}</span></summary>'
                     f'<div class="check-detail"><p>Checked against the publisher keys this site trusts. A zone installs '
                     f'it only if its own <code>[Features] Keys</code> has this key.</p>'
                     f'<p><code>{esc(f.key)}</code></p></div></details>')
        sig_link = f'<a class="arrow-link" href="/features/files/{esc(f.sig_name)}" download>Signature file <span aria-hidden="true">→</span></a>'
    else:
        sig_check = (f'<details class="check check-warn"><summary>{CHECK_ICON}<span class="name">Signature</span>'
                     f'<span class="msg"><span class="state">Not signed</span>a local build</span></summary>'
                     f'<div class="check-detail"><p>This site was built with <code>--unsigned</code>. Zones refuse '
                     f'unsigned bundles.</p></div></details>')
        sig_link = ""
    if f.pack_signature:
        sig_link += (f'<a class="arrow-link" href="/features/files/{esc(f.pack_sig_name)}" download>'
                     f'Pack signature file <span aria-hidden="true">→</span></a>')
    if f.pack:
        players = (f"<p>Players who join get the pack <b>{esc(f.pack['name'])}</b> "
                   f"(<code>{esc(f.pack['id'])}</code> {esc(f.pack['version'])}), {esc(human_size(f.pack['size']))}, "
                   f"for client pack API {f.pack['api_version']}.</p>")
        players += ("<p>It is cosmetic: it only changes how players look, and each player can turn it off.</p>"
                    if f.pack["cosmetic"] else "<p>It is not cosmetic: it is part of how the bundle plays.</p>")
        gets = f"A {esc(human_size(f.pack['size']))} pack when they join" + (
            ", and can turn it off" if f.pack["cosmetic"] else "")
    else:
        players = "<p>Nothing: the bundle runs on the zone only, and players download nothing.</p>"
        gets = "Nothing to download"
    more = f"""{f'<section class="pack-sec" aria-labelledby="about"><div class="sec-head"><h2 class="h2" id="about">About</h2></div>{about}</section>' if about else ""}

      <section class="pack-sec" aria-labelledby="players">
        <div class="sec-head"><h2 class="h2" id="players">What players get</h2></div>
        <div class="prose feat-body">{players}</div>
      </section>

      <section class="pack-sec" aria-labelledby="uses">
        <div class="sec-head"><h2 class="h2" id="uses">What it may do</h2><span class="aside">the zone holds it to this</span></div>
        <ul class="uses feat-body">{uses}</ul>
      </section>

      <section class="pack-sec" aria-labelledby="needs">
        <div class="sec-head"><h2 class="h2" id="needs">What it needs</h2></div>
        {needs_html}
      </section>

      <section class="pack-sec" id="checks" aria-labelledby="checks-h">
        <div class="sec-head"><h2 class="h2" id="checks-h">Checks</h2><span class="aside">for {esc(f.version)}</span></div>
        <p class="checked-line">Built and checked when this site was built, with <code>oss-pack feature check</code>: the checks a zone runs before it installs a bundle.</p>
        <div class="checks">
          <details class="check check-ok"><summary>{CHECK_ICON}<span class="name">Bundle</span><span class="msg">Layout, manifests and pack pass, scripts compile</span></summary>
            <div class="check-detail"><p>The archive, <code>feature.toml</code>, the module manifest and the embedded pack, in the spec’s order.</p></div></details>
          {sig_check}
          <details class="check check-ok"><summary>{CHECK_ICON}<span class="name">Bundle hash</span><span class="msg"><code>{esc(short_hash(f.sha256))}</code></span></summary>
            <div class="check-detail"><p>SHA-256 of the bundle. A zone installs exactly these bytes, or nothing.</p></div></details>
        </div>
        <p class="checked-note">The build does not run the module. Whether it can run in your zone shows on <a class="link" href="/zones/">My zones</a>.</p>
      </section>"""
    action = (f'{add_box(f) if f.signature else ""}'
              f'<a class="btn {"btn-secondary" if f.signature else "btn-primary"}" href="/features/files/{esc(f.zip_name)}" download>'
              f'{DOWNLOAD_ICON}<span>Download bundle · {esc(human_size(f.size))}</span></a>{sig_link}')
    facts = [("Adds", esc(LISTINGS[f.feature_id][1]) if f.feature_id in LISTINGS else esc(feature_kind(f))),
             ("Install", "Zone owners, from My zones" if f.signature else "Not yet: it is not signed"),
             ("Players get", gets),
             ("Version", f'<span class="v">{esc(f.version)}</span>')]
    if f.signature:
        facts.append(("Signed by", signer(f.key, signers)))
    tech = [("Contains", esc(feature_kind(f)))]
    if f.module:
        tech.append(("Module", f'<code>{esc(f.module["id"])}</code> <span class="sub">· server API {esc(f.module["api"])}</span>'))
    tech += [("Licence", esc(f.license)), copy_row("SHA-256", f.sha256)]
    if f.signature:
        tech.append(copy_row("Key", f.key))
    tech += [copy_row("Bundle id", f.feature_id), ("Author" if len(f.authors) == 1 else "Authors", esc(authors))]
    if f.homepage:
        tech.append(("Homepage", f'<a class="link" href="{esc(f.homepage)}">{esc(urlsplit(f.homepage).netloc or f.homepage)} ↗</a>'))
    tech.append(("Source", f'<a class="link" href="{esc(f.source_url)}">{esc(f.source_name)} ↗</a>'))
    pack = (packs or {}).get(f.pack["id"]) if f.pack else None
    if pack is not None and pack.version != f.pack["version"]:
        pack = None
    top, demo = listing_media(f.pack["id"] if f.pack else f.feature_id, pack)
    return listing_page(crumb=("Bundles", BUNDLES_PAGE), name=f.name, line=page_line(f.feature_id, f.summary),
                        note="", media=(top, layouts_section(f) + demo),
                        action=action, facts=facts, tech=tech, more=more, label="Bundle facts")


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


# Drawn previews (static/site.js THUMBS) for the pack lists; any other pack gets one by what it holds.
PREVIEWS = {
    "example.arena-clock": "clock",
    "example.big-ship": "ship",
    "example.chimes": "wave",
    "example.kill-streak": "streak",
    "foundation.voice-menu": "menu",
    "example.zone-commands": "cmds",
}


# Each HUD layout's still, recorded in game (website#165, docs/design/hud-layout-picker.md):
# static/shots/layouts/<feature id>/<layout id>.jpg (1280x720) and <layout id>-thumb.jpg (320x180).
# features.json gives them as each layout choice's `preview` and `thumb`, for My zones' picker; the
# feature's page shows them. A published feature whose owners may pick a layout needs both for each
# layout they may pick, or the build stops: that is the Hub's check of what owners are offered.
# A feature built unsigned, to try it locally, is not held to it.
LAYOUT_SHOTS = ROOT / "static" / "shots" / "layouts"


def layout_entry(pack_settings: dict) -> dict | None:
    """The `layout` pack choice of a [pack_settings] as features.json carries it, or None."""
    for key, e in (pack_settings or {}).items():
        if key.lower() == "layout" and isinstance(e, dict) and e.get("from") == "layouts":
            return e
    return None


def add_layout_stills(f: "Feature", shots: Path | None = None) -> None:
    shots = shots or LAYOUT_SHOTS
    """Gives each layout choice of `f` (and of its older versions) the stills the Hub has for it."""
    for ps in [f.pack_settings] + [v.get("pack_settings") or {} for v in f.versions.values()]:
        e = layout_entry(ps)
        for c in (e or {}).get("choices", []):
            for kind, suffix in (("preview", ""), ("thumb", "-thumb")):
                if (shots / f.feature_id / f"{c['id']}{suffix}.jpg").is_file():
                    c[kind] = f"/static/shots/layouts/{f.feature_id}/{c['id']}{suffix}.jpg"


def missing_layout_stills(f: "Feature", shots: Path | None = None) -> list[str]:
    """The stills a feature's owners would be offered without: for each layout its [owner] lets them
    pick (all of the pack's, unless it names `choices`), when it lets them pick the layout at all."""
    shots = shots or LAYOUT_SHOTS
    e = layout_entry(f.pack_settings)
    owner = (f.owner or {}).get("settings") or {}
    lim = next((v for k, v in owner.items() if k.lower() == "layout"), None)
    if e is None or lim is None:
        return []
    allowed = {c.lower() for c in lim.get("choices", [])} if isinstance(lim, dict) and lim.get("choices") else None
    missing = []
    for c in e.get("choices", []):
        if allowed is not None and c["id"].lower() not in allowed:
            continue
        for suffix in ("", "-thumb"):
            rel = f"static/shots/layouts/{f.feature_id}/{c['id']}{suffix}.jpg"
            if not (shots / f.feature_id / f"{c['id']}{suffix}.jpg").is_file():
                missing.append(rel)
    return missing


def check_layout_stills(features: list["Feature"], shots: Path | None = None) -> None:
    """Stops the build when a signed feature, one zones may install, lacks a still of a layout its
    owners may pick. An unsigned build, for trying a bundle locally, is not stopped."""
    missing = [m for f in features if f.signature for m in missing_layout_stills(f, shots)]
    if missing:
        raise PackError("HUD layouts owners may pick need a still recorded in game: " + ", ".join(missing))


def layouts_section(f: "Feature") -> str:
    """The feature page's Layouts: each of its pack's layouts, with its still when the Hub has one."""
    e = layout_entry(f.pack_settings)
    choices = (e or {}).get("choices", [])
    if len(choices) < 2:
        return ""
    cards = []
    for i, c in enumerate(choices):
        pic = (f'<img src="{esc(c["preview"])}" width="1280" height="720" alt="" loading="lazy" decoding="async">'
               if c.get("preview") else "")
        tag = '<span class="lay-tag">Default</span>' if i == 0 else ""
        cards.append(f'<figure class="lay-card">{pic}<figcaption><span class="lay-name">{esc(c["name"])}</span>{tag}'
                     f'<span class="lay-desc">{esc(c.get("description", ""))}</span></figcaption></figure>')
    owners = ("An arena's owner picks one for their arena on My zones." if f.owner and any(
        k.lower() == "layout" for k in (f.owner.get("settings") or {})) else "A zone's staff pick one for each arena.")
    return (f'<section class="pack-sec lay" aria-labelledby="layouts"><div class="sec-head"><h2 class="h2" id="layouts">'
            f'HUD layouts</h2><span class="aside">{esc(owners)}</span></div><div class="lay-grid">{"".join(cards)}</div>'
            f'<p class="lay-note">Recorded in game. Each is drawn by the bundle\'s own pack; picking one changes only which.</p></section>')


# Pictures recorded in game, in static/shots/: <name>.jpg (16:9, the pack page) and, unless the lists
# draw the pack's demo instead, <name>-thumb.jpg (160x90, the lists), with the pack page's caption.
SHOTS = {
    "example.kill-streak": ("kill-streak", "The banner for a third kill in a row"),
    "foundation.control-deck": ("control-deck", "The window's widgets setting up the HUD"),
    "foundation.arena-board": ("arena-board", "The board, markers and edge arrows, with pretend players"),
    "foundation.fireworks": ("fireworks", "The preview show, with its sounds"),
    "foundation.soundtrack": ("soundtrack", "Event sounds, then the music crossfading and fading out"),
    "foundation.round-hud": ("round-hud", "A preview round, countdown to winner, with its sounds"),
    "foundation.name-fx": ("name-fx", "One name wearing each of the six effects in turn"),
}

# The Pack API 2 demos (oss-client's examples/README.md has what each shows). Each also has a clip
# recorded in game, static/shots/<name>.mp4 (960x540, its still as the poster), that the pack page
# plays under its demo when asked: no autoplay, so no sound unasked. The lists draw their demo.
API2_DEMOS = ["control-deck", "arena-board", "fireworks", "soundtrack", "round-hud"]
CLIPS = {f"foundation.{slug}": slug for slug in API2_DEMOS}
# Name Effects has a clip too (website#176, the maintainer's pick): one pilot's name wearing each of
# the six effects for 3 s, flames, electric, frost, orbit, sparkles, smoke, an 18 s loop. Recorded in
# game at the client's normal size from the pack as merged, re-recorded from 1.4.1 (oss-client#399, #403,
# website#281; docs/recording-shots.md has how): 640x360 game pixels, each one doubled to 1280x720
# so the video's colour sampling keeps the effects sharp. Home plays it on its card at 640x360, one screen pixel
# for each of the game's; it is not an API 2 demo.
CLIPS["foundation.name-fx"] = "name-fx"
# Packs listed for home's showcase alone (sources.toml), apart from Wormhole's and the API 2 demos.
SHOWCASE_PACKS = ["name-fx"]
IS_API2_DEMO = {f"foundation.{slug}" for slug in API2_DEMOS}
API2_NOTE = "A Pack API 2 demo: it needs the current SubSpace Foundation Client."


# Packs with a demo (static/site.js SCENES): drawn the way the pack's own script or look file draws,
# with the client's font and panel, timed as the script times it. Lists show packs in FEATURED order.
DEMOS = {
    "example.kill-streak": ("killstreak", "Drawn from the pack's script"),
    "foundation.voice-menu": ("voicemenu", "Drawn from the pack's script, with two of its clips"),
    "example.arena-clock": ("clock", "Drawn from the pack's script"),
    "example.big-ship": ("bigship", "The pack's own ship sheet, turning"),
    "example.lighting": ("lighting", "Drawn from the pack's look file"),
    "example.chimes": ("chimes", "Sound only: the pack's three tones"),
    "foundation.control-deck": ("controldeck", "Drawn from the pack's script"),
    "foundation.arena-board": ("arenaboard", "Drawn from the pack's script, with its pretend players"),
    "foundation.fireworks": ("fireworks", "Drawn from the pack's script: its preview show"),
    "foundation.soundtrack": ("soundtrack", "Drawn from the pack's script, without its sound"),
    "foundation.round-hud": ("roundhud", "Drawn from the pack's script: its short preview round"),
}

# Home's pack menu: one short line each, a hub's label rather than the manifest's sentence.
SHORT_LINES = {
    "example.kill-streak": "A banner and a rising tone for kills in a row",
    "foundation.voice-menu": "Quick voice lines from the keyboard, with clips",
    "example.arena-clock": "Time in the arena, players in view",
    "example.big-ship": "A bigger hull in 56-pixel frames",
    "example.lighting": "Shots, bombs and ships light the walls",
    "example.chimes": "A tone on entry, ship change and contact",
    "foundation.control-deck": "A window of widgets that sets up your own HUD",
    "foundation.arena-board": "Scores, pilots, flags and balls from the game state",
    "foundation.fireworks": "Fireworks where ships die, a shield bubble and trails",
    "foundation.soundtrack": "Music that crossfades, and sounds that follow the fight",
    "foundation.round-hud": "Timed rounds: countdown, clock, team bars, a winner",
    "foundation.name-fx": "Flames on players' names, for the whole arena to see",
}

# The Packs page's default order, "Featured": the liveliest packs first. Packs not listed come
# after it, by name. The Sort menu also offers Name and Smallest first.
FEATURED = [
    "foundation.fireworks", "foundation.round-hud", "foundation.arena-board", "foundation.soundtrack",
    "foundation.control-deck", "foundation.name-fx", "example.kill-streak", "foundation.voice-menu",
    "example.lighting", "example.big-ship", "example.arena-clock", "example.chimes",
]


def featured(packs: list[Pack]) -> list[Pack]:
    """Packs in the FEATURED order, then the rest by name."""
    return sorted(packs, key=lambda p: (FEATURED.index(p.pack_id) if p.pack_id in FEATURED else len(FEATURED),
                                        p.name.lower()))


def short_line(p: Pack) -> str:
    """One plain line for lists and the pack page's intro; the manifest's own sentence is in Checks."""
    return SHORT_LINES.get(p.pack_id, p.description)


SOUND_FILE = re.compile(r"^sounds/([A-Za-z0-9_-]{1,64}\.(?:wav|ogg))$")
# Clips in a subfolder that a demo plays (the rest stay in the zip): copied next to the page by
# their own name. Voice Menu's demo says "Hi!" (V G H) and "Defend the base!" (V D B).
DEMO_CLIPS = {"foundation.voice-menu": ["sounds/voice1/gh.wav", "sounds/voice1/db.wav"]}


def demo_sounds(p: Pack) -> dict[str, str]:
    """The sounds copied next to the pack's page: file name -> path in the pack."""
    out = {}
    for path in p.sounds:
        m = SOUND_FILE.match(path)
        if m:
            out[m.group(1)] = path
    for path in DEMO_CLIPS.get(p.pack_id, []):
        name = path.rsplit("/", 1)[-1]
        if path in p.sounds and SOUND_FILE.match(f"sounds/{name}"):
            out.setdefault(name, path)
    return out


def sound_urls(p: Pack) -> dict[str, str]:
    """The pack's sounds, copied next to its page so its demo can play them: name -> URL."""
    return {name.rsplit(".", 1)[0]: f"{pack_url(p)}sounds/{name}" for name in demo_sounds(p)}


def stage_caption(p: Pack) -> str:
    if p.pack_id in SHOTS:
        return esc(SHOTS[p.pack_id][1])
    if sheet_url(p):
        return "The pack's ship sheet, turning through its 40 frames"
    return "A sketch drawn in the page, not a recording"


def preview(p: Pack) -> str:
    if p.pack_id in PREVIEWS:
        return PREVIEWS[p.pack_id]
    if p.ship_sheets:
        return "ship2"
    if p.sounds and not p.scripts:
        return "wave2"
    return "panel"


def short_hash(h: str) -> str:
    return f"{h[:8]}…{h[-8:]}"


def pack_url(p: Pack) -> str:
    return f"/packs/{p.pack_id}/"


SHEET_EXT = re.compile(r"\.(png|gif|bmp|webp|jpe?g)$", re.I)


def sheet_asset(p: Pack) -> str:
    """The pack path of its first ship sheet picture, or "" if it has none."""
    return next((a for a in p.sheet_assets if SHEET_EXT.search(a)), "")


def sheet_url(p: Pack) -> str:
    """Where that picture is copied, next to the pack's page, for its preview and demo."""
    a = sheet_asset(p)
    return f"{pack_url(p)}sheet.{SHEET_EXT.search(a).group(1).lower()}" if a else ""


def preview_canvas(p: Pack, cls: str = "thumb", large: bool = False) -> str:
    if large and p.pack_id in CLIPS:
        name = CLIPS[p.pack_id]
        return (f'<video class="{cls} shot clip" src="/static/shots/{name}.mp4" poster="/static/shots/{name}.jpg" '
                f'width="1280" height="720" controls muted preload="none" playsinline></video>'
                + (preview_sound_key(p.name, motion=False) if shot_has_sound(name) else ""))
    drawn = p.pack_id in DEMOS and DEMOS[p.pack_id][0] != "chimes"
    if p.pack_id in SHOTS and not (drawn and p.pack_id in CLIPS):
        name = SHOTS[p.pack_id][0] + ("" if large else "-thumb")
        size = 'width="1280" height="720"' if large else 'width="160" height="90"'
        return f'<img class="{cls} shot" src="/static/shots/{name}.jpg" {size} alt="" loading="lazy" decoding="async">'
    if drawn:
        return f'<canvas class="{cls}" {demo_attrs(p)} aria-hidden="true"></canvas>'
    sheet = sheet_url(p)
    extra = f' data-sheet="{esc(sheet)}"' if sheet else ""
    return f'<canvas class="{cls}" data-thumb="{preview(p)}"{extra} aria-hidden="true"></canvas>'


ROW_HEAD = ('<div class="phead" aria-hidden="true"><span></span><span>Pack</span><span>Version</span>'
            '<span>API</span><span class="r">Size</span></div>')


def api2_tag(p: Pack) -> str:
    return '<span class="tag">API 2 demo</span>' if p.pack_id in IS_API2_DEMO else ""


def pack_row(p: Pack, rank: int = 0) -> str:
    """One row of a pack list, `rank` its place in the featured order. The name is the link; site.js
    makes the whole row open it."""
    authors = ", ".join(p.authors) or "unknown"
    search = " ".join([p.name, p.pack_id, p.description, p.about, authors, contents_line(p)]).lower()
    return f"""<div class="pitem" data-name="{esc(p.name.lower())}" data-size="{p.size}" data-rank="{rank}" data-search="{esc(search)}"><div class="prow">
  {preview_canvas(p)}
  <div class="prow-main">
    <h3><a class="prow-link" href="{pack_url(p)}">{esc(p.name)}</a>{api2_tag(p)}<span class="pid">{esc(p.pack_id)}</span></h3>
    <p class="line">{esc(short_line(p))}</p>
    <p class="meta"><span class="kinds">{esc(contents_line(p))}</span> · {esc(authors)} · {esc(p.license or "licence not stated")}</p>
  </div>
  <span class="c c-ver"><span class="k">Version </span>{esc(p.version)}</span>
  <span class="c c-api"><span class="k">API </span>{p.api_version}</span>
  <span class="c c-sz r"><span class="k">Size </span>{esc(human_size(p.size))}</span>
</div></div>"""


def pack_list(packs: list[Pack], list_id: str = "") -> str:
    attr = f' id="{list_id}"' if list_id else ""
    return f'<div class="plist"{attr}>\n{ROW_HEAD}\n' + "\n".join(pack_row(p, i) for i, p in enumerate(packs)) + "\n</div>"


SEARCH_ICON = ('<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.75" fill="none" '
               'stroke="currentColor" stroke-width="1.6"/><path d="M13 13l4 4" stroke="currentColor" '
               'stroke-width="1.6" stroke-linecap="round"/></svg>')
CHECK_ICON = ('<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" '
              'stroke="currentColor" stroke-opacity=".45"/><path d="M5.2 8.2l1.9 1.9 3.8-4" fill="none" '
              'stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>')
DOWNLOAD_ICON = ('<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8.5M4.5 7.2L8 10.7l3.5-3.5M3 13.5h10" '
                 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" '
                 'stroke-linejoin="round"/></svg>')


ARROW = ('<svg class="go" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8M6.5 2.5 10 6l-3.5 3.5" '
         'fill="none" stroke="currentColor" stroke-width="1.5"/></svg>')
# Sound on previews (website#229): every preview that can make sound carries its own key, in the same
# corner of its stage, and a key controls only its own preview (static/preview-sound.js). These scenes
# play sounds (static/site.js SCENES, the ones with a tone or clip event); the rest are silent.
SOUND_SCENES = {"killstreak", "voicemenu", "chimes", "fireworks", "roundhud"}
# An MP4's sound track: a handler box ('hdlr', version and flags, pre_defined) of type 'soun'.
MP4_SOUND = re.compile(rb"hdlr.{8}soun", re.S)


def clip_has_sound(path: Path) -> bool:
    """Whether a recorded clip has an audio track, read from the MP4 itself."""
    try:
        return bool(MP4_SOUND.search(path.read_bytes()))
    except OSError:
        return False


def shot_has_sound(name: str) -> bool:
    return clip_has_sound(ROOT / "static" / "shots" / f"{name}.mp4")


def demo_has_sound(p: Pack) -> bool:
    return p.pack_id in DEMOS and DEMOS[p.pack_id][0] in SOUND_SCENES and bool(sound_urls(p))


def preview_sound_key(label: str, motion: bool = True) -> str:
    """The sound key over a preview. `motion`: the preview plays only with motion (a drawn demo, an
    autoplaying clip), so the key is hidden when the reader asks for reduced motion."""
    return (f'<button type="button" class="pv-sound" aria-pressed="false" aria-label="Sound for {esc(label)}"'
            f'{" data-motion" if motion else ""}>{SPEAKER_ICON}</button>')


def demo_attrs(p: Pack) -> str:
    """The data a demo needs: its scene, the pack's sheet and sounds (copied next to its page)."""
    scene, label = DEMOS[p.pack_id]
    attrs = f'data-demo="{scene}" data-label="{esc(label)}"'
    if sheet_url(p):
        attrs += f' data-sheet="{esc(sheet_url(p))}"'
    sounds = sound_urls(p)
    if sounds:
        attrs += f' data-sounds="{esc(json.dumps(sounds, separators=(",", ":")))}"'
    return attrs


# Home (website#137, the maintainer's review of #108): the pack system shown one example at a time,
# the two best features, the creator suite, then the door to a zone. Picked by id; one that isn't
# published is left out.
# The pack system, one striking example at a time: id, heading (its selling point), and the note that
# follows it. The notes between them tell what packs are and why they matter. The voice menu, then the
# kill streak, as #137 had them; then Name Effects with its different effects (website#176).
HOME_SHOWCASE = [
    ("foundation.voice-menu", "Every zone, its own game",
     ("Custom HUDs, menus, sounds and lighting", "Skins and name effects", "New and classic game modes")),
    ("example.kill-streak", "Play anywhere, play faster",
     ("Play right in your browser", "Faster position updates", "In-game bot management")),
    ("foundation.name-fx", "Built on solid ground",
     ("ASSS compatible", "Rust client, core and server", "Signed bundles, sandboxed scripts")),
]
# The two best features and what each does for a zone, in plain words.
HOME_FEATURES = ["foundation.round-hud", "foundation.arena-board"]
HOME_FEATURE_LINES = {
    "foundation.round-hud": "Timed rounds with a countdown, team scores and a winner on screen. Switch it on and "
                            "your arena runs matches by itself.",
    "foundation.arena-board": "A live scoreboard, with markers that point players to the flags and the ball. "
                              "Everyone knows where the action is.",
}
# The creator suite's tools: name, what it makes, ready or coming, and its picture (a file in static/,
# or the name of a drawing in CREATOR_ART). The tiles aren't links; the section's heading is.
CREATOR_TOOLS = [
    ("Map editor", "Generates a whole arena for you, with walls that snap to the tiles", True, "/static/home/maps.png"),
    ("Tileset", "Generated tile art that joins up and snaps to the map", True, "/static/home/tiles.png"),
    ("Game mode creator", "An easy wizard: pick the mode and choose everything in your browser", True,
     "/static/home/game-modes.png"),
    ("Bots", "Bot management in the game: add, steer and set bots from inside your zone", True, "bots"),
    ("Shipset and graphics generator", "Generates a ship set and its graphics for you, not a pick of pre-made ones",
     True, "/static/home/ships.png"),
    ("Packs and scripts", "Put it together, check it and share it", True, "/static/shots/fireworks.jpg"),
    ("Armory and Foundry", "Where all of this is managed: save to your collection, and browse what other players "
     "share", True, "armory"),
]
# Where each tile goes: its own part of the creator suite. Tools with no page yet stay unlinked; the
# ship generator goes to the Ship Lab, the game mode wizard to My arenas (an arena's Game mode tab),
# and the Armory and Foundry to the player's Armory, which links the Foundry.
CREATOR_LINKS = {
    "Map editor": "/create/map/",
    "Tileset": "/create/tiles/",
    "Game mode creator": "/my-arenas/",
    "Shipset and graphics generator": "/create/lab/",
    "Packs and scripts": "/create/#pack",
    "Armory and Foundry": "/armory/",
}
# The tile shown across the whole last row: the place the other tools' work is kept.
CREATOR_WIDE = "Armory and Foundry"
# Pictures that are screenshots of the site itself, drawn smooth rather than as pixel art: the game
# mode wizard's menu (on an arena's Game mode tab, Add).
CREATOR_SHOTS = {"/static/home/game-modes.png"}
# Small drawings for the tools that have no picture of their own.
CREATOR_ART = {
    # a collection: a shelf of saved items (a ship, a map, a flag, a sound) with one starred, and a
    # shared item arriving from another player
    "armory": ('<svg class="ct-art" viewBox="0 0 160 120" aria-hidden="true">'
               '<g fill="none" stroke="#46e0ee" stroke-width="1.6" opacity=".85">'
               '<rect x="14" y="22" width="30" height="30" rx="3"/><rect x="50" y="22" width="30" height="30" rx="3"/>'
               '<rect x="14" y="60" width="30" height="30" rx="3"/><rect x="50" y="60" width="30" height="30" rx="3"/></g>'
               '<path d="M29 30 l7 14 l-7 -4 l-7 4z" fill="#e8ecf2"/>'
               '<g stroke="#e8ecf2" stroke-width="2" fill="none"><path d="M57 29h6v6h6v6h6M57 41v6h6"/></g>'
               '<g fill="#ffb050"><path d="M25 66v18"/><path d="M25 66h10l-3 4 3 4h-10z"/></g>'
               '<path d="M25 66v18" stroke="#ffb050" stroke-width="2"/>'
               '<g stroke="#46e0ee" stroke-width="3" stroke-linecap="round"><path d="M57 79v-6M62 82v-12M67 79v-6M72 81v-10"/></g>'
               '<path d="M80 18l2.4 5 5.4.6-4 3.7 1.1 5.3-4.9-2.7-4.9 2.7 1.1-5.3-4-3.7 5.4-.6z" fill="#ffb050"/>'
               '<rect x="104" y="40" width="40" height="40" rx="4" fill="none" stroke="#ffb050" stroke-width="2" stroke-dasharray="4 4"/>'
               '<path d="M124 50 l9 18 l-9 -5 l-9 5z" fill="#ffb050"/>'
               '<path d="M100 60 H 86" stroke="#ffb050" stroke-width="2" stroke-dasharray="3 4"/>'
               '<path d="M90 55 l-5 5 l5 5" fill="none" stroke="#ffb050" stroke-width="2"/></svg>'),
    "bots": ('<svg class="ct-art" viewBox="0 0 160 120" aria-hidden="true">'
             '<path d="M20 96 C 50 20, 110 20, 140 90" fill="none" stroke="#46e0ee" stroke-width="2" stroke-dasharray="5 6" opacity=".7"/>'
             '<g fill="#e8ecf2"><path d="M38 62 l8 -14 l8 14 l-8 -4z"/><path d="M76 34 l8 -14 l8 14 l-8 -4z"/>'
             '<path d="M116 52 l8 -14 l8 14 l-8 -4z" fill="#ffb050"/></g>'
             '<g fill="#46e0ee"><circle cx="20" cy="96" r="4"/><circle cx="140" cy="90" r="4"/></g></svg>'),
}
SPEAKER_ICON = ('<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" '
                'stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/>'
                '<path class="on" d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'
                '<path class="off" d="M16 9l6 6M22 9l-6 6"/></svg>')


def creator_tiles() -> str:
    """The creator suite's tools as tiles: a picture, a Ready or Coming badge, a name and a line."""
    out = []
    for name, line, ready, pic in CREATOR_TOOLS:
        badge = ('<span class="ct-tag ct-ready">Ready</span>' if ready else '<span class="ct-tag ct-soon">Coming</span>')
        shot = ' class="ct-shot"' if pic in CREATOR_SHOTS else ""
        art = CREATOR_ART.get(pic) or f'<img{shot} src="{esc(pic)}" alt="" loading="lazy">'
        cls = ("ct" if ready else "ct ct-off") + (" ct-wide" if name == CREATOR_WIDE else "")
        li = ' class="ct-wide-li"' if name == CREATOR_WIDE else ""
        inner = f'<div class="ct-pic">{art}{badge}</div><b>{esc(name)}</b><small>{esc(line)}</small>'
        href = CREATOR_LINKS.get(name)
        tile = (f'<a class="{cls} ct-link" href="{esc(href)}">{inner}</a>' if href else f'<div class="{cls}">{inner}</div>')
        out.append(f'<li{li}>{tile}</li>')
    return f'<ul class="ct-grid">{"".join(out)}</ul>'


def home_card(name: str, line: str, href: str, go: str, p: Pack | None) -> str:
    """A pack or feature with its live preview: the pack's demo, drawn in the page; its recording's
    still where there is no demo. `sound`: a key over the preview that turns its sounds on."""
    if p is not None and p.pack_id in DEMOS and DEMOS[p.pack_id][0] != "chimes":
        # no label over it: no home preview has one (website#281)
        stage = f'<canvas {demo_attrs(p)} aria-hidden="true"></canvas>'
    elif p is not None and p.pack_id in SHOTS:
        stage = f'<img src="/static/shots/{SHOTS[p.pack_id][0]}.jpg" alt="" loading="lazy">'
    else:
        stage = ""
    key = preview_sound_key(p.name) if p is not None and stage.startswith("<canvas") and demo_has_sound(p) else ""
    return (f'<li class="hc"><div class="stage hc-stage">{stage}{key}</div>'
            f'<div class="hc-body"><b>{esc(name)}</b><p>{esc(line)}</p>'
            f'<a class="arrow-link" href="{esc(href)}">{esc(go)} <span aria-hidden="true">→</span></a></div></li>')


def home_stage(p: Pack) -> str:
    """A pack's live preview (its demo, drawn in the page), else its recording's still; with a sound key
    over it when it can make sound."""
    key = ""
    if p.pack_id in DEMOS and DEMOS[p.pack_id][0] != "chimes":
        # no label over it (website#281): the card's words say what it is
        stage = f'<canvas {demo_attrs(p)} aria-hidden="true"></canvas>'
        key = preview_sound_key(p.name) if demo_has_sound(p) else ""
    elif p.pack_id in CLIPS:
        # The recording, at the game's own size (640x360 CSS pixels, one per game pixel): a narrower
        # card shows its middle rather than shrinking it. Muted, and started by the script, never by
        # the browser: home-clip.js plays it while it is on screen, and not under reduced motion.
        name = CLIPS[p.pack_id]
        # WebM first (as the hero's), for browsers without H.264; the MP4 the pack page plays after it.
        stage = (f'<video class="hs-clip" poster="/static/shots/{name}.jpg" '
                 f'width="640" height="360" muted loop playsinline disablepictureinpicture preload="none" '
                 f'aria-label="{esc(SHOTS[p.pack_id][1]) if p.pack_id in SHOTS else esc(p.name)}">'
                 f'<source src="/static/shots/{name}.webm" type="video/webm">'
                 f'<source src="/static/shots/{name}.mp4" type="video/mp4"></video>')
        # under reduced motion it gets the browser's controls, so its key stays
        key = preview_sound_key(p.name, motion=False) if shot_has_sound(name) else ""
    elif p.pack_id in SHOTS:
        stage = f'<img src="/static/shots/{SHOTS[p.pack_id][0]}.jpg" alt="" loading="lazy">'
    else:
        return ""
    return f'<div class="stage hs-stage">{stage}{key}</div>'


def home_body(packs: list[Pack], features: list["Feature"] | None = None) -> str:
    """Home's steps before the door: the pack system one example at a time, the two best features, and
    the creator suite."""
    by_id = {p.pack_id: p for p in packs}
    shows = []
    for i, head, note in HOME_SHOWCASE:
        p = by_id.get(i)
        if not p:
            continue
        shows.append(f'<li class="hs">{home_stage(p)}'
                     f'<div class="hs-body"><h3 class="h3">{esc(head)}</h3><ul class="hs-points">{"".join(f"<li>{esc(x)}</li>" for x in note)}</ul>'
                     f'<a class="arrow-link" href="{esc(pack_url(p))}">{esc(p.name)} <span aria-hidden="true">→</span></a></div></li>')
    feats = {f.feature_id: f for f in features or []}
    feat_cards = []
    for i in HOME_FEATURES:
        f = feats.get(i)
        if not f:
            continue
        carried = by_id.get(f.pack["id"]) if f.pack else None
        feat_cards.append(home_card(f.name, HOME_FEATURE_LINES[i], f"{BUNDLES_PAGE}{f.feature_id}/", "See the bundle", carried))
    n = plural(len(packs), "pack")
    packs_sec = f"""
<section class="section wrap home-step" aria-labelledby="home-packs">
  <div class="section-head"><h2 class="h2 home-h" id="home-packs">The zone sends the game.</h2></div>
  <ul class="hs-list">{"".join(shows)}</ul>
  <p class="home-more"><a class="arrow-link" href="/packs/">All {n} <span aria-hidden="true">→</span></a></p>
</section>""" if shows else ""
    feats_sec = f"""
<section class="section wrap home-step" aria-labelledby="home-features">
  <div class="section-head"><h2 class="h2" id="home-features">Bundles: a new game mode in one step</h2></div>
  <p class="home-lead">Add a bundle to your zone or arena in one step, change it from your browser, and switch it off
    just as easily. Every bundle is reviewed and signed, so it's safe to run.</p>
  <ul class="hc-grid hc-two">{"".join(feat_cards)}</ul>
  <p class="home-more"><a class="arrow-link" href="{BUNDLES_PAGE}">All bundles <span aria-hidden="true">→</span></a></p>
</section>""" if feat_cards else ""
    return f"""{packs_sec}{feats_sec}
<section class="section wrap home-step home-create" id="create" aria-labelledby="home-create">
  <div class="section-head"><h2 class="h2 home-h" id="home-create"><a class="home-h-link" href="/create/">Creator suite</a> for anything for your arena or zone</h2></div>
  <p class="home-lead">Everything you need to build and run a zone. New to packs? Start with the
    <a class="link" href="/docs/manual/">Pack Manual</a>.</p>
  {creator_tiles()}
</section>"""



def packs_body(packs: list[Pack], sources: list[dict]) -> str:
    srcs = ", ".join(
        f'<a class="link" href="{esc(s["repo"])}/tree/{esc(s["rev"])}/{esc(s["path"])}">{esc(s["name"])}</a> '
        f'at <code>{esc(s["rev"][:7])}</code>'
        for s in sources
    )
    total = plural(len(packs), "pack")
    return f"""<h2 class="sr-only">All packs</h2>
<div class="list-bar">
  <label class="sort list-tools" hidden><span>Sort</span>
    <span class="select-wrap"><select class="select" id="sort">
      <option value="featured">Featured</option>
      <option value="name">Name</option>
      <option value="size">Smallest first</option>
    </select></span>
  </label>
  <span class="list-end"><span class="result-count" id="result-count" aria-live="polite">{total}</span></span>
</div>
{pack_list(featured(packs), "pack-list")}
<div class="empty" id="empty" hidden>
  <p id="empty-q">No packs match.</p>
  <div class="acts">
    <button type="button" class="btn btn-secondary btn-sm" id="clear">Clear the search</button>
    <a class="arrow-link" href="/create/">Make it yourself <span aria-hidden="true">→</span></a>
  </div>
</div>
<p class="list-note">From {srcs}. Each download is the exact zip a zone serves; its SHA-256 is the pack's
identity, so a zone that pins it gets these bytes and no others. A machine-readable list is at
<a class="link" href="/packs/packs.json">packs.json</a>.</p>"""


def facts_list(rows) -> str:
    return '<ul class="timing">' + "".join(f"<li><span>{a}</span><span>{b}</span></li>" for a, b in rows) + "</ul>"


def steps_list(rows) -> str:
    return ('<ol class="keysteps">' + "".join(
        f'<li data-key="{esc(k)}"><span class="kbd">{esc(k)}</span><b>{b}</b><small>{sm}</small></li>'
        for k, b, sm in rows) + "</ol>")


# What each demo's side panel says, from the pack's script or look file (oss-client examples/).
def demo_side(p: Pack) -> str:
    scene, label = DEMOS[p.pack_id]
    head = f'<h2 class="h2" id="demo-h">How it plays</h2><p class="cap">{esc(label)}</p>'
    if scene == "killstreak":
        return head + facts_list((
            ("On a 2nd kill in a row", "Pops in, no fade"),
            ("Holds", "3 s"),
            ("“Your streak is over”", "2 s"),
            ("Then", "Cuts out, no fade"),
            ("Tone", "Rises with each kill, from the 2nd"),
        ))
    if scene == "voicemenu":
        return (head.replace("How it plays", "Keys") + steps_list((
            ("V", "Opens the menu", "When the chat line is empty"),
            ("G", "Global", "Lines everyone hears"),
            ("H", "“Hi!”", "Sent as your own chat; pack holders hear the clip"),
            ("V", "Opens it again", ""),
            ("D", "Defend", "Lines your team hears"),
            ("B", "“Defend the base!”", "To your team"),
        )) + '<p class="cap">Needs a zone running the <code>voice</code> module. Voice generated with ElevenLabs.</p>'
)
    if scene == "clock":
        return head + facts_list((
            ("Title", "The arena’s name"),
            ("Here", "Time in this arena"),
            ("In view", "Other players on screen"),
            ("Key", '<span class="kbd">F9</span>&nbsp; hides and shows it'),
        ))
    if scene == "bigship":
        return head + facts_list((("Sheet", "10 × 4 frames"), ("Frame", "56 px"), ("Script", "None")))
    if scene == "lighting":
        return head + facts_list((
            ("Surfaces", "60%"),
            ("Bullets", "26 px, 45%"),
            ("Bombs", "68 px, 85%"),
            ("Explosions", "up to 112 px, 100%"),
            ("Ships", "30 px, 12%"),
        )) + '<button type="button" class="btn btn-secondary btn-sm light-key" aria-pressed="true"><span>Lighting: on</span></button>'
    if scene == "chimes":
        return head + facts_list((
            ("Entering an arena", "Three rising notes"),
            ("Your ship changes", "Two notes"),
            ("A player comes into view", "A blip, at most once a second"),
        )) + '<p class="cap">Click a tone to hear it.</p>'
    if scene == "controldeck":
        return (head + steps_list((
            ("F9", "Opens the window", "The first free of F9, F10 and F11"),
            ("Click", "Toggles", "Reticle, compass and speed bar, round your ship"),
            ("Drag", "Sliders", "Reticle size 0.6 to 1.6, and its glow"),
            ("Type", "Callsign", "Up to 16 letters, over the reticle"),
            ("Pick", "Theme", "Neon, Ember, Mint, Violet or Mono"),
            ("Save", "Keeps it", "<code>oss.save</code>; Reset goes back to the defaults"),
            ("F9", "Closes it", "So do its close key and its title bar's fold"),
        )))
    if scene == "arenaboard":
        return head + facts_list((
            ("Board", "Team scores, team sizes, top six pilots"),
            ("Scores", "The zone’s, or points added up per team"),
            ("In view", "Ships on screen, split by team"),
            ("Flag or ball on screen", "A marker"),
            ("Off screen", "An arrow at the edge, pointing at it"),
            ("Goal, flag game won", "A banner"),
            ("Colours", "Yellow yours, blue the others’"),
            ("Key", '<span class="kbd">F9</span>&nbsp; pretend players, flags and a ball'),
        ))
    if scene == "fireworks":
        return head + facts_list((
            ("A kill on screen", "A rocket where the ship died"),
            ("Rocket", "Climbs 0.7 s, a glowing tail"),
            ("Burst", "Stars that fall, sparks that do not"),
            ("Ring and callout", "1.6 s"),
            ("Your own kills", "Burst gold"),
            ("Shield bubble", "Under your team’s ships, pulsing"),
            ("Trails", "Behind the ships on screen"),
            ("Key", '<span class="kbd">F9</span>&nbsp; a show of five rockets'),
        ))
    if scene == "soundtrack":
        return head + facts_list((
            ("Music", "Arena and Drift, looping"),
            ("At the start", "Fades in"),
            ("Another track", "Crossfades"),
            ("Music off", "Fades out"),
            ("Your kills", "A pluck, a tone higher each in a row"),
            ("Third kill on", "A fanfare; dying stops it"),
            ("Others’ kills", "A blip from where the ship died"),
            ("Key", '<span class="kbd">F9</span>&nbsp; a pretend run of events'),
        )) + '<p class="cap">Silent here: the recording below has the music.</p>'
    if scene == "roundhud":
        return head + facts_list((
            ("Warm-up", "10 s, then 3, 2, 1, GO"),
            ("Round", "2 minutes; a kill scores for its team"),
            ("Each point", "A “+1” rises from the bar"),
            ("Last 10 s", "The clock turns red, a tick a second"),
            ("Then", "The winner, 6 s, and the next warm-up"),
            ("Zone timer or scores", "Shown in place of its own"),
            ("Key", '<span class="kbd">F9</span>&nbsp; a short preview round'),
        ))
    return head


CHIMES = (("arena", "Arena", "You enter"), ("ship", "Ship", "Your ship changes"), ("contact", "Contact", "A player in view"))


def demo_stage(p: Pack, cls: str = "") -> str:
    """The stage a demo plays on. Chimes is sound only, so its stage is its three tones as keys."""
    if DEMOS[p.pack_id][0] == "chimes":
        urls = sound_urls(p)
        keys = "".join(f'<button type="button" class="wav" data-wav="{esc(urls[k])}" data-tone="{k}"><span>{label}</span><canvas aria-hidden="true"></canvas>'
                       f"<small>{sub}</small></button>" for k, label, sub in CHIMES if k in urls)
        key = preview_sound_key(p.name) if demo_has_sound(p) else ""
        return f'<div class="stage chimes{cls}" {demo_attrs(p)}><div class="wavs">{keys}</div>{key}</div>'
    key = preview_sound_key(p.name) if demo_has_sound(p) else ""
    return f'<div class="stage{cls}"><canvas {demo_attrs(p)} aria-hidden="true"></canvas>{key}</div>'


def pack_demo(p: Pack, title: str = "") -> str:
    if p.pack_id not in DEMOS:
        return ""
    head = f'<h2 class="h2 pk-demo-title">{esc(title)}</h2>' if title else ""
    return f"""{head}<section class="pk-demo" aria-labelledby="demo-h">
  <div class="pk-stage">{demo_stage(p)}<div class="tl" aria-hidden="true"></div></div>
  <div class="pk-side">{demo_side(p)}</div>
</section>"""


def pack_page(p: Pack, carrier: Feature | None = None, signers: dict[str, str] | None = None) -> str:
    """`carrier`: the signed feature that carries this pack, whose Add to my zone the page shows."""
    signers = signers or {}
    authors = ", ".join(p.authors) or "unknown"
    about = f'<div class="prose about"><p>{inline_md(p.about)}</p></div>' if p.about else ""
    file_rows = "".join(
        f'<tr><td><code>{esc(path)}</code></td><td class="r">{esc(human_size(size))}</td>'
        f'<td><code title="{esc(h)}">{esc(short_hash(h))}</code></td></tr>'
        for path, size, h in p.files)
    n_files = plural(len(p.files), "file")
    manifest_rows = "".join(f"<tr><td>{k}</td><td>{esc(v)}</td></tr>" for k, v in (
        ("pack_id", p.pack_id), ("version", p.version), ("api_version", p.api_version), ("name", p.name),
        ("description", p.description or "none"), ("license", p.license or "not stated"), ("authors", authors)))
    more = f"""{f'<section class="pack-sec" aria-labelledby="about"><div class="sec-head"><h2 class="h2" id="about">About</h2></div>{about}</section>' if about else ""}

      <section class="pack-sec" id="checks" aria-labelledby="checks-h">
        <div class="sec-head"><h2 class="h2" id="checks-h">Checks</h2><span class="aside">for {esc(p.version)}</span></div>
        <p class="checked-line">Checked when this site was built, the way SubSpace Foundation Client checks a pack it downloads.</p>
        <div class="checks">
          <details class="check check-ok"><summary>{CHECK_ICON}<span class="name">Manifest</span><span class="msg">Required fields present, API {p.api_version}</span></summary>
            <div class="check-detail"><table class="ftable">{manifest_rows}</table></div></details>
          <details class="check check-ok"><summary>{CHECK_ICON}<span class="name">Files</span><span class="msg">{n_files}, every SHA-256 matches</span></summary>
            <div class="check-detail"><table class="ftable">{file_rows}</table></div></details>
          <details class="check check-ok"><summary>{CHECK_ICON}<span class="name">Pack hash</span><span class="msg"><code>{esc(short_hash(p.sha256))}</code></span></summary>
            <div class="check-detail"><p>SHA-256 of the zip. A zone that serves this pack pins exactly this value, so players get the same bytes.</p></div></details>
        </div>
        <p class="checked-note">The build does not run the scripts. Try a pack with <code>oss-pack run</code> or in a local zone; <a class="link" href="/docs/">Docs</a> has how.</p>
      </section>"""
    box = (add_box(carrier, f'It comes with the bundle <a class="link" href="{BUNDLES_PAGE}{esc(carrier.feature_id)}/">'
                            f'{esc(carrier.name)}</a>: adding it to a zone adds the bundle.')
           if carrier else no_bundle_note(p))
    action = (f'{box}<a class="btn {"btn-secondary" if carrier else "btn-primary"}" href="/packs/files/{esc(p.download)}" download>'
              f'{DOWNLOAD_ICON}<span>Download zip · {esc(human_size(p.size))}</span></a>')
    facts = [("Adds", esc(LISTINGS[p.pack_id][1]) if p.pack_id in LISTINGS else esc(contents_line(p))),
             ("Install", (f'Zone owners, with the bundle <a class="link" href="{BUNDLES_PAGE}{esc(carrier.feature_id)}/">'
                          f'{esc(carrier.name)}</a>') if carrier else "Zone operators, in the zone’s configuration"),
             ("Players get", f"A {esc(human_size(p.size))} download when they join"),
             ("Version", f'<span class="v">{esc(p.version)}</span> <span class="sub">· pack API {p.api_version}</span>')]
    if carrier and carrier.key:
        facts.append(("Signed by", signer(carrier.key, signers)))
    tech = [("Size", f'{esc(human_size(p.size))} <span class="sub">· {esc(human_size(p.unpacked))} unpacked</span>'),
            ("Contains", esc(contents_line(p))),
            ("Licence", esc(p.license or "not stated")),
            copy_row("SHA-256", p.sha256), copy_row("Pack id", p.pack_id),
            ("Author" if len(p.authors) == 1 else "Authors", esc(authors)),
            ("Source", f'<a class="link" href="{esc(p.source_url)}">{esc(p.source_name)} ↗</a>')]
    note = f'<p class="api2-note">{esc(API2_NOTE)}</p>' if p.pack_id in IS_API2_DEMO else ""
    return listing_page(crumb=("Packs", "/packs/"), name=p.name, line=page_line(p.pack_id, short_line(p)),
                        note=note, media=listing_media(p.pack_id, p), action=action, facts=facts, tech=tech,
                        more=more, label="Pack facts")


def wormhole_band(packs: list[Pack]) -> str:
    """Home's featured zone: the game's own wormhole, turning, with Wormhole's facts and a way in."""
    by_slug = {p.pack_id.rsplit(".", 1)[-1]: p for p in packs}
    names = []
    for slug in WORMHOLE_PACKS:
        p = by_slug.get(slug)
        names.append(f'<a class="link" href="/packs/{esc(p.pack_id)}/">{esc(p.name)}</a>' if p
                     else f'{esc(slug.replace("-", " ").capitalize())} <span class="sub">(no page here yet)</span>')
    host = urlsplit(WORMHOLE_URL).hostname
    addr = f"{host}:{WORMHOLE_PORT}"
    return f"""<div class="guest">
    <div class="guest-mark">
      <h3 class="wormhole-logo"><span class="wormhole-mark" aria-hidden="true"></span><span class="wormhole-word">Wormhole</span></h3>
    </div>
    <div class="guest-body">
      <p class="guest-lede">An open zone: pick a name and play in your browser, or connect a desktop client. It runs SubSpace&nbsp;Foundation&nbsp;Server.</p>
      <dl class="dl guest-dl">
        <dt>Packs</dt><dd>{", ".join(names)}</dd>
        <dt>Desktop clients</dt><dd class="hash"><code>{esc(addr).replace(".", ".<wbr>")}</code><button type="button" class="copy" data-copy="{esc(addr)}">Copy</button></dd>
      </dl>
      <p class="guest-actions"><a class="btn btn-primary" href="{esc(WORMHOLE_URL)}">Play Wormhole <span aria-hidden="true">↗</span></a><a class="arrow-link" href="{WORMHOLE_PAGE}">About Wormhole <span aria-hidden="true">→</span></a></p>
    </div>
  </div>"""


def wormhole_arenas_href() -> str:
    """My arenas, for Wormhole: your arenas there, and its Start an arena form (my-arenas.js finds the
    zone by its name, and says so when none of yours has it)."""
    return "/my-arenas/#" + urlencode({"zone-name": WORMHOLE_NAME})


def build_arena_picker() -> str:
    """Create's "Build an arena": pick the zone, and each choice says what you can do there."""
    return f"""<section class="build-arena" id="build-arena" aria-labelledby="build-arena-h">
  <div class="build-arena-head">
    <h2 class="h2" id="build-arena-h">Build an arena</h2>
    <p class="lede">An arena of your own, with your map, your settings and a game mode. Pick the zone it lives in.</p>
  </div>
  <ul class="zone-pick">
    <li class="zone-choice">
      <a class="zone-choice-link" href="{esc(wormhole_arenas_href())}" data-zone="wormhole" data-your-arena="{esc(WORMHOLE_NAME)}">
        <span class="zone-choice-name">Wormhole</span>
        <span class="zone-choice-what">Request an arena and set it up in My arenas; it runs game modes from the signed bundle catalogue.</span>
        <span class="zone-choice-go">Build in Wormhole <span aria-hidden="true">→</span></span>
      </a>
      <a class="link zone-choice-about" href="{WORMHOLE_PAGE}">About Wormhole</a>
    </li>
    <li class="zone-choice">
      <a class="zone-choice-link" href="{esc(DARE_ARENA_EDITOR)}" data-zone="dare">
        <span class="zone-choice-name">Dare zone</span>
        <span class="zone-choice-what">Open the zone's own arena editor; it has its own game-mode creator.</span>
        <span class="zone-choice-go">Build in the Dare zone <span aria-hidden="true">→</span></span>
      </a>
      <span class="badge tool-signin">Sign in</span>
    </li>
  </ul>
</section>"""


def wormhole_page() -> dict[str, str]:
    """The parts of Wormhole's own page (templates/wormhole.html): what it is, its open arenas, its
    rules for arenas, and how to join."""
    host = urlsplit(WORMHOLE_URL).hostname
    addr = f"{host}:{WORMHOLE_PORT}"
    return {"wormhole_url": esc(WORMHOLE_URL), "addr": esc(addr), "addr_wbr": esc(addr).replace(".", ".<wbr>"),
            "zone_name": esc(WORMHOLE_NAME), "owned": esc(wormhole_arenas_href()), "all_arenas": "/arenas/"}


# The packs the hero recording shows at work (tools/hero/make-hero.sh has the cuts), in order.
# The page no longer names them (the lead: no note under the hero); the recording stays as it is.
HERO_PACKS = ["lighting", "kill-streak"]


# ---------------------------------------------------------------- downloads

# The programs on /download/, from each repository's latest GitHub release. Their asset names never
# change between releases (each repository's .github/workflows/release.yml), so a button links to
# releases/latest/download/<name> and the page needs no edit for a new version. The build only
# asks which of those files the latest release has, so a button appears only for a file that is
# really there: before the first release the page says so instead.
PRODUCTS = (
    # (key, repository, asset prefix, name)
    ("client", "oss-client", "subspace-foundation-client", "SubSpace Foundation Client"),
    ("server", "oss-server", "subspace-foundation-server", "SubSpace Foundation Server"),
)
PLATFORMS = (
    # (asset suffix, os key, button label, small print)
    ("windows-x64.zip", "windows", "Windows", "64-bit, Windows 10 or newer"),
    ("macos-arm64.tar.gz", "macos", "Mac · Apple Silicon", "M1 or newer"),
    ("macos-x64.tar.gz", "macos", "Mac · Intel", "Intel processor"),
    ("linux-x64.tar.gz", "linux", "Linux", "x86-64, glibc 2.35 or newer"),
)
OSES = (("windows", "Windows"), ("macos", "macOS"), ("linux", "Linux"))
SUMS = "SHA256SUMS.txt"
SUM_LINE = re.compile(r"^([0-9a-f]{64}) [ *]([^/\\\s][^/\\]*)$")
TAG_IN_URL = re.compile(r"/releases/download/([^/]+)/")


class ReleaseError(Exception):
    """The release check could not get an answer, so the page is not built on a guess."""


@dataclass
class Release:
    repo: str
    tag: str = ""  # "" before the first release
    sums: dict[str, str] = field(default_factory=dict)  # asset name -> SHA-256

    def url(self, asset: str) -> str:
        return f"{ORG}/{self.repo}/releases/latest/download/{asset}"


def parse_sums(text: str) -> dict[str, str]:
    """`sha256sum` output: one `<hash>  <name>` per line. Anything else is refused."""
    out = {}
    for n, line in enumerate(text.splitlines(), 1):
        if not line.strip():
            continue
        m = SUM_LINE.match(line.rstrip("\r"))
        if not m:
            raise ReleaseError(f"{SUMS} line {n} is not '<sha256>  <name>': {line[:80]!r}")
        out[m.group(2)] = m.group(1)
    return out


def fetch_release(repo: str, opener=urlopen) -> Release:
    """Ask GitHub for the latest release's checksum file. No release yet: GitHub answers 404."""
    url = Release(repo).url(SUMS)
    try:
        with opener(Request(url, headers={"User-Agent": "foundation-site-build"}), timeout=30) as r:
            final, text = r.geturl(), r.read(1 << 20).decode("utf-8")
    except HTTPError as e:
        if e.code == 404:
            return Release(repo)
        raise ReleaseError(f"{url}: HTTP {e.code}") from None
    except (URLError, TimeoutError, UnicodeDecodeError) as e:
        raise ReleaseError(f"{url}: {e}") from None
    m = TAG_IN_URL.search(final)
    if not m:
        raise ReleaseError(f"{url} did not lead to a release download ({final})")
    return Release(repo, m.group(1), parse_sums(text))


def load_releases(path: Path) -> dict[str, Release]:
    """A saved answer, for building offline: {"oss-client": {"tag": "v0.1.0", "sums": {...}}, ...}."""
    data = json.loads(path.read_text("utf-8"))
    return {repo: Release(repo, d.get("tag", ""), dict(d.get("sums", {}))) for repo, d in data.items()}


def os_tag(os_key: str) -> str:
    return f' data-os="{os_key}"'


def download_buttons(key: str, rel: Release, prefix: str, name: str) -> str:
    """One product's buttons, one per platform, or the honest state when the files are not there."""
    rows = []
    for suffix, os_key, label, small in PLATFORMS:
        asset = f"{prefix}-{suffix}"
        if asset in rel.sums:
            rows.append(f"""<li class="dl-item"{os_tag(os_key)}>
  <a class="btn btn-primary dl-btn" href="{esc(rel.url(asset))}">{DOWNLOAD_ICON}{esc(label)}</a>
  <p class="dl-meta"><span>{esc(small)}</span> · <code>{esc(asset)}</code></p>
</li>""")
        else:
            why = "Not in this release" if rel.tag else "Not released yet"
            rows.append(f"""<li class="dl-item"{os_tag(os_key)}>
  <span class="btn btn-secondary dl-btn" aria-disabled="true">{esc(label)} · {why}</span>
  <p class="dl-meta"><span>{esc(small)}</span></p>
</li>""")
    if rel.tag:
        state = (f'<p class="dl-state">Version <span class="v">{esc(rel.tag)}</span> · '
                 f'<a class="link" href="{ORG}/{rel.repo}/releases/latest">Release notes</a> · '
                 f'<a class="link" href="{esc(rel.url(SUMS))}">Checksums ({SUMS})</a></p>')
    else:
        state = ('<p class="dl-state"><span class="badge badge-warn">Not released yet</span> '
                 f'The first release of {esc(name)} is being prepared. The buttons work as soon as it is out.</p>')
    return f'<ul class="dl-list" id="dl-{key}">\n' + "\n".join(rows) + f"\n</ul>\n{state}"


def download_page(releases: dict[str, Release]) -> dict[str, str]:
    """The parts of templates/download.html that depend on the release check."""
    parts = {}
    for key, repo, prefix, name in PRODUCTS:
        parts[f"{key}_downloads"] = download_buttons(key, releases.get(repo, Release(repo)), prefix, name)
    released = all(releases.get(repo, Release(repo)).tag for _, repo, _, _ in PRODUCTS)
    parts["release_note"] = "" if released else (
        '<p class="notice dl-notice"><span class="badge badge-warn">Not released yet</span> '
        "The first releases are being prepared, so there is nothing to download today. Until then you "
        f'can play <a class="link" href="{esc(WORMHOLE_URL)}">Wormhole in your browser</a>, '
        f'or build from source on <a class="link" href="{ORG}">GitHub</a>.</p>')
    host = urlsplit(WORMHOLE_URL).hostname
    parts["wormhole_url"] = esc(WORMHOLE_URL)
    parts["wormhole_addr"] = esc(f"{host}:{WORMHOLE_PORT}")
    parts["os_buttons"] = "".join(
        f'<button type="button" class="btn btn-secondary btn-sm" data-pick="{k}" aria-pressed="false">{label}</button>'
        for k, label in OSES)
    return parts


# A server module and its pack, signed together, is a bundle (website#206): its pages are at /bundles/.
# The old addresses under /features/ redirect there (moved_page), while /features/features.json and
# /features/files/ stay where zones and tools fetch them, as the spec names them.
BUNDLES_PAGE = "/bundles/"


def moved_page(to: str) -> str:
    """A page that has moved: a refresh to its new address (the CSP allows no inline script), with a
    canonical link for search engines and a plain link for anyone it doesn't send on."""
    to = esc(to)
    return (f'<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Moved · Foundation</title>'
            f'<meta http-equiv="refresh" content="0; url={to}"><link rel="canonical" href="{to}">'
            f'<meta name="robots" content="noindex"></head>\n'
            f'<body><p>This page has moved to <a href="{to}">{to}</a>.</p></body></html>\n')


# What's new (website#201): the page for Continuum players, "Beyond Continuum".
WHATS_NEW_PAGE = "/whats-new/"
WHATS_NEW_TITLE = "Beyond Continuum"
# Its Modern graphics reel (website#202): pack clips the site already has, each played from its start to its
# end second: (chapter name, clip in static/shots/, start, end).
GRAPHICS_REEL = [
    ("Fireworks", "fireworks", 2, 7),
    ("Name effects", "name-fx", 0, 5),
    ("Round HUD", "round-hud", 3, 8),
    ("Arena Board", "arena-board", 0, 5),
    ("Control Deck", "control-deck", 2, 7),
]
# Its game-mode strip: (clip name, mode, line). The maintainer records each clip to the spec in website#202:
# static/shots/modes/<name>.mp4 and .jpg. Until a clip is there, the tile shows the mode's picture.
MODE_REEL = [
    ("ctf", "Capture the flag", "Carry their flag home while yours stays put."),
    ("hold-base", "Hold the base", "A second counts only while your team holds it alone."),
    ("escort", "Escort", "Bring the beacon through the checkpoints."),
    ("duel", "Duel", "Rated one on one, through matchmaking."),
    ("base-duel", "Base duel", "Reach their base, or wipe them out."),
    ("time-trial", "Time Trial", "Race your best lap, and its ghost."),
    ("king-of-the-hill", "King of the hill", "Hold the hill to the end."),
]
MODE_PICTURE_FILES = {"ctf", "hold-base", "escort", "duel"}  # static/modes/<name>.svg; others get mode.svg


def graphics_reel() -> str:
    first = GRAPHICS_REEL[0][1]
    chaps = "".join(
        f'<li><button type="button" data-src="/static/shots/{clip}.mp4" data-start="{a}" data-end="{b}" '
        f'data-poster="/static/shots/{clip}.jpg"><span class="bar" aria-hidden="true"></span>{esc(name)}</button></li>'
        for name, clip, a, b in GRAPHICS_REEL)
    return (f'<div class="reel" data-reel role="region" aria-label="Modern graphics, a few examples">\n'
            f'      <div class="reel-stage"><video muted playsinline disablepictureinpicture preload="none" '
            f'poster="/static/shots/{first}.jpg" width="960" height="540" aria-label="Recorded in game: a few pack '
            f'graphics, one after another"></video><span class="reel-cap">{esc(GRAPHICS_REEL[0][0])}</span>'
            f'{preview_sound_key("the graphics reel") if any(shot_has_sound(c) for _, c, _, _ in GRAPHICS_REEL) else ""}</div>\n'
            f'      <ol class="reel-chaps">{chaps}</ol>\n    </div>')


def mode_reel(shots: Path | None = None) -> str:
    shots = shots or ROOT / "static" / "shots" / "modes"
    tiles = []
    for name, mode, line in MODE_REEL:
        if (shots / f"{name}.mp4").is_file() and (shots / f"{name}.jpg").is_file():
            clip = (f'<video muted loop playsinline disablepictureinpicture preload="none" width="960" height="540" '
                    f'poster="/static/shots/modes/{name}.jpg" aria-label="Recorded in game: {esc(mode)}">'
                    f'<source src="/static/shots/modes/{name}.mp4" type="video/mp4"></video>'
                    + (preview_sound_key(mode) if clip_has_sound(shots / f"{name}.mp4") else ""))
        else:
            pic = name if name in MODE_PICTURE_FILES else "mode"
            clip = f'<img src="/static/modes/{pic}.svg" width="160" height="90" alt=""><span>CLIP COMING</span>'
        tiles.append(f'<figure><div class="clip">{clip}</div><figcaption><b>{esc(mode)}</b>{esc(line)}</figcaption></figure>')
    return ('<div class="strip" data-strip role="region" tabindex="0" aria-label="Game modes, a few seconds of each">\n'
            + "\n".join(f"      {t}" for t in tiles) + "\n    </div>")


# The roadmap (/roadmap/, website#341): the milestone path and the features board pilots suggest to
# and vote on, ported from the Dare zone's features page. It reads the board from the site service in
# the browser (site-service docs/api.md, "Features board"). Not /features/: that is the bundle catalogue.
ROADMAP_PAGE = "/roadmap/"
ROADMAP_NOJS = ('<p class="acct-nojs notice">This page needs JavaScript: it reads the roadmap and its '
                'suggestions from the site in your browser. Turn JavaScript on for this site and reload the page.</p>')

NAV = ((WHATS_NEW_PAGE, "What's new"), ("/packs/", "Packs"), (BUNDLES_PAGE, "Bundles"), ("/create/", "Create"), ("/foundry/", "Foundry"),
       (ROADMAP_PAGE, "Roadmap"), ("/docs/", "Docs"), ("/download/", "Download"))
# The Foundry (/foundry/): game modes accounts share from their Armory, for anyone to browse. Its
# gallery is read from the site service in the browser (site-service docs/api.md, "Foundry").
FOUNDRY_PAGE = "/foundry/"
FOUNDRY_NOJS = ('<p class="acct-nojs notice">This page needs JavaScript: it reads the shared game modes '
                'from the site in your browser. Turn JavaScript on for this site and reload the page.</p>')

# The guides written for this site, under /docs/: (folder in dist/docs/, template in templates/docs/,
# title). The arena owner guides (website#343) are ported from the Dare zone's, for any zone linked
# to this site.
DOC_PAGES = (
    ("arena-owners", "arena-owners.html", "Arena ownership"),
    ("arena-owner-reference", "arena-owner-reference.html", "Owning an arena"),
)

# The account pages: (folder in dist/, template in templates/account/, title). They call the site
# service's JSON API under /api/ on the same origin (subspace-foundation/site-service, docs/api.md),
# whose emails link to /sign-up/confirm/#t=... and /sign-in/reset/#t=.... Not under /account/: on
# the hosting site that prefix belongs to older pages, so the Hub's own pages stay clear of it.
ACCOUNT_PAGES = (
    ("sign-up", "sign-up.html", "Create an account"),
    ("sign-up/confirm", "confirm.html", "Confirm your email"),
    ("sign-in", "sign-in.html", "Sign in"),
    ("sign-in/forgot", "forgot.html", "Reset your password"),
    ("sign-in/reset", "reset.html", "Set a new password"),
    ("sign-in/pass", "pass.html", "Fly with your account"),
    ("settings", "settings.html", "Account"),
    ("zones", "zones.html", "My zones"),
    # Every arena the pilot may change, in all their zones, and one page per arena (static/my-arenas.js).
    ("my-arenas", "my-arenas.html", "My arenas"),
    # The pilot's own collection: game modes kept on the site (site-service docs/api.md "Armory").
    ("armory", "armory.html", "My Armory"),
    # Public (no sign-in): the arena directory of every linked zone, from /api/arenas, and with
    # ?zone=<id> a linked zone's owned arenas and arena log, from /api/zones/<id>/.
    ("arenas", "arenas.html", "Arenas"),
    # Public (no sign-in): a pilot's profile and wall, /pilot/?name=<name>, from /api/profiles/<name>
    # (static/profile.js); its owner edits it there and signed-in pilots write on the wall.
    ("pilot", "pilot.html", "Pilot"),
    # Signed in: the account's friends and requests, from /api/me/friends (static/friends.js).
    ("friends", "friends.html", "Friends"),
    # Signed in: the account's direct messages and its notes from the walls, from /api/me/inbox and
    # /api/me/messages (static/inbox.js).
    ("inbox", "inbox.html", "Inbox"),
)
# What an account page says when scripts are off (or its module failed to load): the forms talk
# to the account service from the browser, so without a script there is nothing they can do.
ACCOUNT_NOJS = ('<p class="acct-nojs notice">This page needs JavaScript: it talks to the Foundation '
                'account service from your browser, and nothing is sent without it. Turn JavaScript '
                'on for this site and reload the page.</p>')
# The public arena page reads a zone's arenas in the browser; it has nothing to do with accounts.
PAGE_NOJS = {"arenas": ('<p class="acct-nojs notice">This page needs JavaScript: it reads the open '
                        'arenas, and a zone\'s arena log, from the site in your browser. Turn JavaScript on '
                        'for this site and reload the page.</p>'),
             "pilot": ('<p class="acct-nojs notice">This page needs JavaScript: it reads the pilot\'s '
                       'profile and wall from the site in your browser. Turn JavaScript on for this '
                       'site and reload the page.</p>'),
             "friends": ('<p class="acct-nojs notice">This page needs JavaScript: it reads your friends '
                         'and requests from the site in your browser. Turn JavaScript on for this site '
                         'and reload the page.</p>'),
             "inbox": ('<p class="acct-nojs notice">This page needs JavaScript: it reads your messages '
                       'and notes from the site in your browser. Turn JavaScript on for this site '
                       'and reload the page.</p>')}


# The admin pages: (page, title). Their text is in admin-pages/<page>.html, which the site service
# serves to signed-in admins only (subspace-foundation/site-service, docs/api.md "Admins"); the build
# never copies it. What the build makes for each is a shell at /settings/<page>/ that is the 404
# page until static/admin.js, for an admin, puts the service's text in place. Under /settings/ so
# the Hub's existing routes serve it.
ADMIN_PAGES = (("running-the-site", "Running the site"),)
ADMIN_DIR = ROOT / "admin-pages"


def check_no_admin_text(out: Path) -> None:
    """No built file holds an admin page's text (or the page itself)."""
    lines = set()
    for page, _ in ADMIN_PAGES:
        for line in (ADMIN_DIR / f"{page}.html").read_text("utf-8").splitlines():
            line = line.strip()
            if len(line) >= 40:
                lines.add(line)
    bad = []
    for f in out.rglob("*"):
        if not f.is_file():
            continue
        if f.name in {f"{page}.html" for page, _ in ADMIN_PAGES}:
            bad.append(str(f.relative_to(out)))
            continue
        if f.suffix in {".html", ".js", ".json", ".css", ".txt", ".md", ".xml"}:
            text = f.read_text("utf-8", errors="replace")
            if any(line in text for line in lines):
                bad.append(str(f.relative_to(out)))
    if bad:
        raise SystemExit("admin page text in the public build:\n  " + "\n  ".join(sorted(bad)))


def render(template: str, title: str, active: str, body: str, home: bool = False, **extra: str) -> str:
    base = Template((ROOT / "templates" / "base.html").read_text("utf-8"))
    nav = []
    for href, label in NAV:
        cur = ' aria-current="page"' if active == href or (href != "/" and active.startswith(href)) else ""
        nav.append(f'<a href="{href}"{cur}>{label}</a>')
    nav.append(f'<a class="gh" href="{ORG}">GitHub</a>')
    on_acct = active.startswith(("/sign-in/", "/sign-up/", "/settings/", "/zones/", "/my-arenas/", "/armory/", "/friends/")) and active != WORMHOLE_PAGE
    cur = ' aria-current="page"' if on_acct else ""
    # The inbox key: hidden until static/inbox-head.js hears the pilot is signed in, then the unread
    # count; on the inbox page it is the current page (the account key is not).
    icur = ' aria-current="page"' if active.startswith("/inbox/") else ""
    nav.append(INBOX_KEY.format(cur=icur))
    nav.append(f'<a class="btn btn-secondary btn-sm acct-key" href="/sign-in/"{cur}>Sign in</a>')
    nav.append(ACCOUNT_MENU)
    page = Template((ROOT / "templates" / template).read_text("utf-8")).substitute(body=body, org=ORG, **extra)
    out = base.substitute(title=esc(title), nav="\n      ".join(nav), main=page, org=ORG,
                          header_class=" over" if home else "", main_class="" if home else ' class="page"')
    # a page with a preview that can make sound loads the script that wires its keys (website#229)
    if 'class="pv-sound"' in page:
        out = out.replace(SITE_SCRIPT, SITE_SCRIPT + PREVIEW_SOUND_SCRIPT, 1)
    return out


SITE_SCRIPT = '<script src="/static/site.js" defer></script>\n'
# The account key's menu, once signed in: a disclosure site.js opens from the key (aria-expanded).
# Without the script the key is a link to the account page, and the menu stays hidden.
ACCOUNT_MENU = ('<div class="acct-menu" id="acct-menu" hidden>'
                '<a href="/my-arenas/">My arenas</a>'
                '<a href="/zones/">My zones</a>'
                '<a href="/armory/">My Armory</a>'
                '<a href="/inbox/" class="acct-inbox" hidden>Inbox</a>'
                '<a href="/friends/">Friends</a>'
                '<a href="/settings/">Account</a>'
                '<button type="button" class="acct-out">Sign out</button>'
                '<p class="acct-menu-msg" role="status"></p></div>')
INBOX_KEY = ('<a class="inbox-key" href="/inbox/" aria-label="Inbox" title="Inbox: messages, replies and mentions"{cur} hidden>'
             '<span class="inbox-icon" aria-hidden="true"></span>'
             '<span class="inbox-badge" aria-hidden="true" hidden></span></a>')
PREVIEW_SOUND_SCRIPT = '<script type="module" src="/static/preview-sound.js"></script>\n'


# Paths the Hub links to but does not build: the zone site that shares the Hub's domain serves them
# (the arena editor and its game-mode creator). Everything else on the domain the Hub owns.
ZONE_SITE_PATHS = ("/arena/",)


def check_links(out: Path) -> None:
    """Every local href/src in the built pages must exist, except the zone site's (ZONE_SITE_PATHS)."""
    bad = []
    for page in out.rglob("*.html"):
        for ref in re.findall(r'(?:href|src)="(/[^"#?]*)', page.read_text("utf-8")):
            if ref.startswith(ZONE_SITE_PATHS):
                continue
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


# The client's browser build for the pack creator's live stage: what oss-client's web/build.sh
# writes, less the play page. Its pkg/ folder is copied whole (wasm-bindgen may add snippets).
CLIENT_WEB_FILES = ("wasi.mjs", "build.json", "LICENSE.txt", "ASSETS.md")


def copy_client_web(src: Path, dest: Path) -> dict:
    """Copy the browser client built by oss-client's web/build.sh (with Lua) into dest, for the pack
    creator's live stage, and return its build.json. The game is GPL-2.0 and carries the classic
    graphics, which are not this project's work (its ASSETS.md says whose): both files go with it,
    and the stage links to them and to the source commit."""
    missing = [f for f in (*CLIENT_WEB_FILES, "pkg/oss_client.js", "pkg/oss_client_bg.wasm") if not (src / f).is_file()]
    if missing:
        raise PackError(f"the client's browser build in {src} has no {', '.join(missing)}; build it with web/build.sh")
    meta = json.loads((src / "build.json").read_text("utf-8"))
    if not meta.get("scripts"):
        raise PackError(f"the client's browser build in {src} was made with --no-scripts, so packs' Lua would not run")
    if not re.fullmatch(r"[0-9a-f]{40}", str(meta.get("commit", ""))) or meta.get("modified"):
        raise PackError(f"the client's browser build in {src} isn't from one clean commit, so its source can't be offered")
    dest.mkdir(parents=True, exist_ok=True)
    shutil.copytree(src / "pkg", dest / "pkg", dirs_exist_ok=True)
    for f in CLIENT_WEB_FILES:
        shutil.copyfile(src / f, dest / f)
    return meta


# The Pack Manual (/docs/manual/, website#34): a manual for people who have never made a pack or written
# code. Its pages are Markdown in docs/manual/ (manual.toml lists the chapters in order; the folder's
# README says what the Markdown may hold); the build turns them into pages with the chapter list, a
# static search index (search.json, read by static/manual-search.js) and the Reference, generated from
# the spec pages and LuaLS stubs sources.toml's [manual_reference] pins, so it can't drift from them.
MANUAL_DIR = ROOT / "docs" / "manual"
MANUAL_PAGE = "/docs/manual/"
MANUAL_TITLE = "Pack Manual"
# Where spec: links go when no [manual_reference] pins the spec (tests' own sources files).
SPEC_MAIN = f"{ORG}/subspace-extensions/blob/main/spec"
# The Reference's sections, in order: the stub groups luals_api gives, with their headings. A group the
# stubs add later is listed after these, under its own name.
REFERENCE_GROUPS = (("Hooks", "Hooks"), ("oss", "The oss table"), ("Drawing", "Drawing"),
                    ("timer", "Timers"), ("Globals", "Globals"))
MANUAL_INLINE = re.compile(r"`([^`]+)`|(?<!\w)\*\*(?=\S)(.+?)(?<=\S)\*\*(?!\w)|(?<!\w)\*(?=\S)(.+?)(?<=\S)\*(?!\w)"
                           r"|\[([^\]]+)\]\(([^)\s]+)\)")
# Ids the manual's page template uses itself, which no heading may take.
MANUAL_TEMPLATE_IDS = {"manual-q", "manual-count", "manual-results", "manual-chapters"}
MANUAL_ORDERED = re.compile(r"(\d+)\.\s+")


def manual_anchor(text: str) -> str:
    """A section's id on this site: lower-case words joined by "-"."""
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def github_anchor_list(headings: list[str]) -> list[str]:
    """The anchor GitHub gives each of a Markdown page's headings, in order (lower case, punctuation
    dropped, spaces to "-", a repeat numbered -1, -2 ...), so links into a spec page can be checked."""
    seen: dict[str, int] = {}
    out = []
    for h in headings:
        a = re.sub(r"[^\w\- ]", "", h.strip().lower()).replace(" ", "-")
        n = seen.get(a, 0)
        seen[a] = n + 1
        out.append(a if n == 0 else f"{a}-{n}")
    return out


def github_anchors(headings: list[str]) -> set[str]:
    """github_anchor_list, as a set."""
    return set(github_anchor_list(headings))


def md_headings(text: str) -> list[tuple[int, str]]:
    """A Markdown page's headings outside code blocks and its front matter: [(level, text)]."""
    out, fence = [], False
    lines = text.splitlines()
    if lines and lines[0].strip() == "---":
        end = next((i for i, line in enumerate(lines[1:], 1) if line.strip() == "---"), 0)
        lines = lines[end + 1:]
    for line in lines:
        if line.startswith("```"):
            fence = not fence
        elif not fence and (m := re.match(r"(#{1,6})\s+(.+?)\s*#*\s*$", line)):
            out.append((len(m.group(1)), m.group(2)))
    return out


def front_matter(text: str) -> dict[str, str]:
    """A spec page's front matter (id, title, version ...), as plain strings."""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}
    out = {}
    for line in lines[1:]:
        if line.strip() == "---":
            break
        k, sep, v = line.partition(":")
        if sep:
            out[k.strip()] = v.strip()
    return out


def manual_inline(text: str, link) -> str:
    """One line of manual Markdown: everything escaped, then `code`, **bold**, *italic* and links,
    whose targets `link` resolves (it raises on one that goes nowhere)."""
    out, last = [], 0
    for m in MANUAL_INLINE.finditer(text):
        out.append(esc(text[last:m.start()]))
        if m.group(1) is not None:
            out.append(f"<code>{esc(m.group(1))}</code>")
        elif m.group(2) is not None:
            out.append(f"<strong>{manual_inline(m.group(2), link)}</strong>")
        elif m.group(3) is not None:
            out.append(f"<em>{manual_inline(m.group(3), link)}</em>")
        else:
            href = link(m.group(5))
            out_mark = ' <span class="out" aria-hidden="true">↗</span>' if href.startswith("https://") else ""
            out.append(f'<a class="link" href="{esc(href)}">{manual_inline(m.group(4), link)}{out_mark}</a>')
        last = m.end()
    out.append(esc(text[last:]))
    return "".join(out)


def plain_text(fragment: str) -> str:
    """The words of an HTML fragment, for the search index."""
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment)).split())


def manual_markdown(text: str, link, where: str) -> dict:
    """One manual page: {'title', 'lede', 'html', 'sections': [{'id', 'title', 'text'}]}. The subset in
    docs/manual/README.md; anything else stops the build, so a page never shows broken markup."""
    blocks: list[str] = []
    sections = [{"id": "", "title": "", "parts": []}]
    start = 1
    title = lede = None
    para: list[str] = []
    items: list[str] = []
    note: list[str] = []
    kind = ""
    ids: set[str] = set()

    def add(block: str) -> None:
        blocks.append(block)
        sections[-1]["parts"].append(block)

    def flush() -> None:
        nonlocal kind, lede, start
        if para:
            body = manual_inline(" ".join(para), link)
            if lede is None and len(sections) == 1:
                lede = body
                add(f'<p class="lede">{body}</p>')
            else:
                add(f"<p>{body}</p>")
            para.clear()
        if items:
            tag = "ol" if kind == "ol" else "ul"
            first = f' start="{start}"' if tag == "ol" and start != 1 else ""
            add(f"<{tag}{first}>" + "".join(f"<li>{manual_inline(i, link)}</li>" for i in items) + f"</{tag}>")
            items.clear()
        if note:
            add(f'<aside class="manual-note"><p>{manual_inline(" ".join(note), link)}</p></aside>')
            note.clear()
        kind = ""

    def heading(level: int, words: str) -> None:
        flush()
        inner = manual_inline(words, link)
        anchor = manual_anchor(plain_text(inner))
        if not anchor or anchor in ids or anchor in MANUAL_TEMPLATE_IDS:
            raise PackError(f"{where}: heading {words!r} needs a name of its own")
        ids.add(anchor)
        if level == 2:
            sections.append({"id": anchor, "title": plain_text(inner), "parts": []})
        add(f'<h{level} class="h{level}" id="{anchor}">{inner}</h{level}>')

    lines = text.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        s = line.strip()
        i += 1
        if s.startswith("```"):
            flush()
            code = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code.append(lines[i])
                i += 1
            if i == len(lines):
                raise PackError(f"{where}: a code block is never closed")
            i += 1
            add(f'<pre class="manual-code"><code>{esc(chr(10).join(code))}</code></pre>')
        elif not s:
            flush()
        elif s.startswith("# "):
            if title is not None or blocks or para or items or note:
                raise PackError(f"{where}: only the first line may be a # title")
            title = s[2:].strip()
        elif s.startswith("## "):
            heading(2, s[3:].strip())
        elif s.startswith("### "):
            heading(3, s[4:].strip())
        elif s.startswith("#"):
            raise PackError(f"{where}: only #, ## and ### headings: {s!r}")
        elif s.startswith("> ") or s == ">":
            if kind != "note":
                flush()
            kind = "note"
            note.append(s[1:].strip())
        elif s.startswith("- ") or MANUAL_ORDERED.match(s):
            if line[:1] == " ":
                raise PackError(f"{where}: lists don't nest: {s!r}")
            want = "ul" if s.startswith("- ") else "ol"
            if kind != want:
                flush()
                if want == "ol":
                    start = int(MANUAL_ORDERED.match(s).group(1))
            kind = want
            items.append(s[2:].strip() if want == "ul" else MANUAL_ORDERED.sub("", s, count=1))
        elif items and line.startswith("  "):
            items[-1] += " " + s
        else:
            if kind and kind != "p":
                flush()
            kind = "p"
            para.append(s)
    flush()
    if not title:
        raise PackError(f"{where}: a page starts with its # title")
    if lede is None:
        raise PackError(f"{where}: a page needs a first paragraph saying what it is for")
    title_html = manual_inline(title, link)
    sections[0]["title"] = plain_text(title_html)
    return {"title": plain_text(title_html), "title_html": title_html, "lede": lede, "html": "\n".join(blocks),
            "ids": ids,
            "sections": [{"id": sec["id"], "title": sec["title"], "text": plain_text(" ".join(sec["parts"]))}
                         for sec in sections if sec["parts"]]}


def manual_reference(conf: dict, cache: Path) -> dict | None:
    """The Reference's sources, fetched at the revisions sources.toml's [manual_reference] pins: the
    spec pages (subspace-extensions) and oss-pack's LuaLS stubs (oss-client). None without the table,
    and the manual is built without its Reference. The stubs name the API versions they describe; a
    spec page at another version stops the build, so the two pins move together."""
    ref = conf.get("manual_reference")
    if not ref:
        return None
    got = {}
    for part in ("spec", "luals"):
        src = ref.get(part)
        if not isinstance(src, dict) or not all(isinstance(src.get(k), str) and src[k] for k in ("repo", "rev", "path")):
            raise PackError(f"sources.toml [manual_reference] {part} needs repo, rev and path")
        try:
            folder = fetch_source({"name": f"manual {part}", **src}, cache) / src["path"]
        except subprocess.CalledProcessError:
            raise PackError(f"[manual_reference] {part}: {src['repo']} at {src['rev']} couldn't be fetched") from None
        if not folder.is_dir():
            raise PackError(f"[manual_reference] {part}: no folder {src['path']} at {src['rev']}")
        got[part] = (src, folder)
    (spec_src, spec_dir), (luals_src, luals_dir) = got["spec"], got["luals"]
    pages = {}
    for f in sorted(spec_dir.glob("*.md")):
        text = f.read_text("utf-8")
        front = front_matter(text)
        if front.get("id") != f.stem:
            continue  # README and the template are not spec pages
        heads = md_headings(text)
        anchors = github_anchor_list([h for _, h in heads])
        pages[f.stem] = {"title": front.get("title", f.stem), "version": front.get("version", ""),
                         "sections": [(h, a) for (level, h), a in zip(heads, anchors) if level == 2],
                         "anchors": set(anchors), "text": text}
    try:
        api = luals_api.build_api(luals_dir)
    except (OSError, ValueError) as e:
        raise PackError(f"[manual_reference] luals: {e}") from None
    for v in api["versions"]:
        sid, _, version = v.partition(" ")
        page = pages.get(sid)
        if page is None or page["version"] != version:
            raise PackError(f"[manual_reference]: the stubs describe {v}, but the spec at {spec_src['rev'][:7]} has "
                            f"{sid} {page['version'] if page else '(no such page)'}; pin revisions that agree")
    # The drawing options from the pinned spec itself (the stubs' folder carries a copy of its own).
    if "lua-client-api" not in pages:
        raise PackError(f"[manual_reference]: no lua-client-api page in the spec at {spec_src['rev'][:7]}")
    api["options"] = luals_api.spec_options(pages["lua-client-api"]["text"])
    if not api["options"]:
        raise PackError(f"[manual_reference]: found no drawing options in lua-client-api at {spec_src['rev'][:7]} "
                        "(its More options table moved or changed shape)")
    for page in pages.values():
        del page["text"]
    listed = ref.get("pages", [])
    for p in listed:
        if p not in pages:
            raise PackError(f"[manual_reference] pages: no spec page {p!r} at {spec_src['rev'][:7]}")
    return {"spec_base": f"{spec_src['repo']}/blob/{spec_src['rev']}/{spec_src['path']}",
            "spec_rev": spec_src["rev"], "pages": pages, "listed": listed, "api": api,
            "luals_url": f"{luals_src['repo']}/tree/{luals_src['rev']}/{luals_src['path']}",
            "luals_rev": luals_src["rev"]}


def reference_article(ref: dict) -> tuple[str, list[dict]]:
    """The Reference page's article and its search entries, from manual_reference()."""
    api = ref["api"]
    versions = ", ".join(api["versions"])
    parts = [f'<p class="label">Reference</p>',
             '<h1 class="h1">Reference</h1>',
             f'<p class="lede">Every hook and function a pack\'s script can use, with its arguments, as the '
             f'LuaLS stubs for {esc(versions)} describe them, and the spec pages that define them in full. This '
             f'page is made from both when the site is built.</p>']
    search = []
    toc = ['<li><a class="link" href="#the-spec">The spec</a></li>']
    groups = [g for g, _ in REFERENCE_GROUPS]
    extra = sorted({e["group"] for e in api["entries"]} - set(groups))
    named = dict(REFERENCE_GROUPS)
    for g in groups + extra:
        if any(e["group"] == g for e in api["entries"]):
            toc.append(f'<li><a class="link" href="#{manual_anchor("ref " + g)}">{esc(named.get(g, g))}</a></li>')
    if api["options"]:
        toc.append('<li><a class="link" href="#drawing-options">Drawing options</a></li>')
    parts.append(f'<ul class="ref-toc">{"".join(toc)}</ul>')

    parts.append('<h2 class="h2" id="the-spec">The spec</h2>')
    parts.append('<p>The spec says exactly what every client does with a pack. These pages, at the revision this '
                 'site was built from, are the ones a pack author needs most.</p>')
    for sid in ref["listed"]:
        page = ref["pages"][sid]
        url = f'{ref["spec_base"]}/{sid}.md'
        links = "".join(f'<li><a class="link" href="{esc(url)}#{esc(a)}">{esc(re.sub(r"`", "", h))}</a></li>'
                        for h, a in page["sections"])
        parts.append(f'<div class="ref-spec"><h3 class="h3" id="spec-{esc(sid)}"><a class="link" href="{esc(url)}">'
                     f'{esc(page["title"])} <span class="out" aria-hidden="true">↗</span></a></h3>'
                     f'<p class="ref-ver">{esc(sid)} {esc(page["version"])}</p><ul class="ref-sections">{links}</ul></div>')
        search.append({"title": page["title"], "section": "The spec", "url": f"{MANUAL_PAGE}reference/#spec-{sid}",
                       "text": " ".join(re.sub(r"`", "", h) for h, _ in page["sections"])})

    for g in groups + extra:
        entries = [e for e in api["entries"] if e["group"] == g]
        if not entries:
            continue
        gid = manual_anchor("ref " + g)
        parts.append(f'<h2 class="h2" id="{gid}">{esc(named.get(g, g))}</h2>')
        for e in entries:
            eid = manual_anchor("ref " + e["name"])
            params = "".join(f'<dt><code>{esc(p["name"])}</code></dt><dd>{inline_md(p["doc"])}</dd>' for p in e["params"])
            parts.append(f'<div class="ref-entry" id="{eid}"><h3 class="ref-sig"><code>{esc(e["signature"])}</code></h3>'
                         + (f'<p>{inline_md(e["doc"])}</p>' if e["doc"] else "")
                         + (f'<dl class="ref-params">{params}</dl>' if params else "") + "</div>")
            search.append({"title": e["name"], "section": named.get(g, g), "url": f"{MANUAL_PAGE}reference/#{eid}",
                           "text": f'{e["signature"]} {e["doc"].replace("`", "")}'.strip()})
    if api["options"]:
        rows = "".join(f'<tr><td><code>{esc(o["name"])}</code></td><td>{inline_md(o["on"])}</td><td>{inline_md(o["values"])}</td></tr>'
                       for o in api["options"])
        parts.append('<h2 class="h2" id="drawing-options">Drawing options</h2>'
                     '<p>The options a drawing call takes in API 2, from the client API\'s '
                     f'<a class="link" href="{esc(ref["spec_base"])}/lua-client-api.md#more-options">More options</a> table.</p>'
                     f'<div class="ref-table"><table><thead><tr><th>Option</th><th>On</th><th>Values</th></tr></thead>'
                     f'<tbody>{rows}</tbody></table></div>')
        search.append({"title": "Drawing options", "section": "Reference", "url": f"{MANUAL_PAGE}reference/#drawing-options",
                       "text": " ".join(f'{o["name"]} {o["on"]}' for o in api["options"])})
    parts.append(f'<p class="ref-source">Made from oss-pack\'s <a class="link" href="{esc(ref["luals_url"])}">LuaLS stubs</a> '
                 f'at <code>{esc(ref["luals_rev"][:7])}</code> and the spec at <code>{esc(ref["spec_rev"][:7])}</code>.</p>')
    return "\n".join(parts), search


def read_manual(manual_dir: Path, ref: dict | None) -> list[dict]:
    """The manual's chapters, in order, each {'title', 'pages': [{'slug', 'title', 'lede', 'html',
    'sections'}]}, with the Reference last when it is built. Every link in a page goes somewhere: a
    page of the manual and, with #, one of its sections; a section of the page itself; a page of this
    site (check_links checks the page, not a # after it); an https:// address (not checked); or a spec
    page and, when the spec is pinned, one of its sections at that revision."""
    toc = tomllib.loads((manual_dir / "manual.toml").read_text("utf-8"))
    chapters = toc.get("chapter", [])
    if not chapters:
        raise PackError("docs/manual/manual.toml lists no chapters")
    slugs = [s for c in chapters for s in c.get("pages", [])]
    if len(set(slugs)) != len(slugs) or "reference" in slugs or not all(re.fullmatch(r"[a-z0-9-]+", s) for s in slugs):
        raise PackError("docs/manual/manual.toml: page names are unique, lower-case words with -, and not 'reference'")
    known = set(slugs) | ({"reference"} if ref else set())
    spec_base = ref["spec_base"] if ref else SPEC_MAIN
    anchored: list[tuple[str, str, str]] = []  # (where, page, anchor): checked once every page is read

    def linker(where: str):
        def link(href: str) -> str:
            if href.startswith("#"):
                anchored.append((where, where, href[1:]))
                return href
            if href.startswith(("/", "https://")):
                return href
            if href.startswith("spec:"):
                page, _, anchor = href[5:].partition("#")
                if not re.fullmatch(r"[a-z0-9-]+", page):
                    raise PackError(f"{where}: bad spec link {href!r}")
                if ref:
                    if page not in ref["pages"]:
                        raise PackError(f"{where}: no spec page {page!r} at {ref['spec_rev'][:7]}")
                    if anchor and anchor not in ref["pages"][page]["anchors"]:
                        raise PackError(f"{where}: spec page {page!r} has no section #{anchor} at {ref['spec_rev'][:7]}")
                return f"{spec_base}/{page}.md" + (f"#{anchor}" if anchor else "")
            slug, _, anchor = href.partition("#")
            if slug == "reference" and not ref:
                # no Reference in this build: the client API page is where its entries come from
                return f"{spec_base}/lua-client-api.md"
            if slug not in known:
                raise PackError(f"{where}: link {href!r} is to no page of the manual")
            if anchor:
                anchored.append((where, f"docs/manual/{slug}.md", anchor))
            return f"{MANUAL_PAGE}{slug}/" + (f"#{anchor}" if anchor else "")
        return link

    out = []
    for c in chapters:
        if not c.get("title") or not c.get("pages"):
            raise PackError("docs/manual/manual.toml: each chapter has a title and pages")
        pages = []
        for slug in c["pages"]:
            f = manual_dir / f"{slug}.md"
            if not f.is_file():
                raise PackError(f"docs/manual/manual.toml names {slug}, but there is no {slug}.md")
            page = manual_markdown(f.read_text("utf-8"), linker(f"docs/manual/{slug}.md"), f"docs/manual/{slug}.md")
            pages.append({"slug": slug, **page})
        out.append({"title": c["title"], "pages": pages})
    ids = {f'docs/manual/{p["slug"]}.md': p["ids"] for c in out for p in c["pages"]}
    if ref:
        html_, search = reference_article(ref)
        ids["docs/manual/reference.md"] = set(re.findall(r'id="([^"]+)"', html_))
        out.append({"title": "Reference", "pages": [{
            "slug": "reference", "title": "Reference", "generated": True, "html": html_, "search": search,
            "lede": "Every hook and function a script can use, and the spec pages that define them."}]})
    for where, page, anchor in anchored:
        if anchor not in ids[page]:
            raise PackError(f"{where}: no section #{anchor} on {page}")
    return out


def manual_side(chapters: list[dict], current: str) -> str:
    """The chapter list beside every manual page; `current` is the page's slug ("" for the contents)."""
    out = []
    for n, c in enumerate(chapters, 1):
        items = []
        for p in c["pages"]:
            cur = ' aria-current="page"' if p["slug"] == current else ""
            items.append(f'<li><a href="{MANUAL_PAGE}{p["slug"]}/"{cur}>{esc(p["title"])}</a></li>')
        out.append(f'<div class="manual-chapter"><p class="label">{n} · {esc(c["title"])}</p><ol>{"".join(items)}</ol></div>')
    return "".join(out)


def build_manual(out: Path, manual_dir: Path, ref: dict | None) -> None:
    """/docs/manual/: the contents, a page for each page of each chapter, and search.json."""
    chapters = read_manual(manual_dir, ref)
    root = out / MANUAL_PAGE.strip("/")
    root.mkdir(parents=True, exist_ok=True)
    index = []
    flat = [(n, c, i, p) for n, c in enumerate(chapters, 1) for i, p in enumerate(c["pages"])]

    def page_html(side_current: str, crumbs: str, article: str, title: str) -> str:
        return render("docs/manual.html", f"{title} · Docs · Foundation", "/docs/", "",
                      crumbs=crumbs, side=manual_side(chapters, side_current), article=article,
                      search_index=f"{MANUAL_PAGE}search.json")

    home_crumbs = f'<a href="/docs/">Docs</a> <span aria-hidden="true">/</span> {MANUAL_TITLE}'
    contents = []
    for n, c in enumerate(chapters, 1):
        rows = "".join(f'<li><a class="manual-toc-link" href="{MANUAL_PAGE}{p["slug"]}/"><b>{esc(p["title"])}</b>'
                       f'<span>{esc(plain_text(p["lede"]))}</span></a></li>' for p in c["pages"])
        contents.append(f'<h2 class="h2" id="{manual_anchor(c["title"])}">{n} · {esc(c["title"])}</h2>'
                        f'<ol class="manual-toc">{rows}</ol>')
    article = (f'<h1 class="h1">{MANUAL_TITLE}</h1>'
               '<p class="lede">How to make packs for SubSpace zones, for people who have never made one, or written '
               'any code. Start at the beginning: in ten minutes you\'ll have made your first pack.</p>'
               + "".join(contents))
    (root / "index.html").write_text(page_html("", home_crumbs, article, MANUAL_TITLE), "utf-8")

    for k, (n, c, i, p) in enumerate(flat):
        prev = flat[k - 1][3] if k else None
        nxt = flat[k + 1][3] if k + 1 < len(flat) else None
        pager = "".join(
            f'<a class="manual-{rel}" href="{MANUAL_PAGE}{q["slug"]}/" rel="{rel}"><small>{label}</small>{esc(q["title"])}</a>'
            for rel, label, q in (("prev", "Previous", prev), ("next", "Next", nxt)) if q)
        crumbs = (f'<a href="/docs/">Docs</a> <span aria-hidden="true">/</span> <a href="{MANUAL_PAGE}">{MANUAL_TITLE}</a> '
                  f'<span aria-hidden="true">/</span> {esc(c["title"])}')
        if p.get("generated"):
            body = p["html"]
            index.extend({"chapter": c["title"], **e} for e in p["search"])
        else:
            body = (f'<p class="label">{esc(c["title"])} · {i + 1} of {len(c["pages"])}</p>'
                    f'<h1 class="h1">{p["title_html"]}</h1>{p["html"]}')
            for sec in p["sections"]:
                index.append({"title": p["title"], "chapter": c["title"], "section": "" if not sec["id"] else sec["title"],
                              "url": f'{MANUAL_PAGE}{p["slug"]}/' + (f'#{sec["id"]}' if sec["id"] else ""),
                              "text": sec["text"]})
        article = body + (f'<nav class="manual-pager" aria-label="Previous and next">{pager}</nav>' if pager else "")
        (root / p["slug"]).mkdir(exist_ok=True)
        (root / p["slug"] / "index.html").write_text(page_html(p["slug"], crumbs, article, p["title"]), "utf-8")
    (root / "search.json").write_text(json.dumps({"format": 1, "entries": index}, indent=1) + "\n", "utf-8")


def build(out: Path, local: Path | None = None, sources_file: Path | None = None,
          cache: Path | None = None, releases: dict[str, Release] | None = None,
          oss_pack: str | None = None, unsigned: bool = False, signatures: Path = SIGNATURES,
          require_oss_pack: bool = False, client_web: Path | None = None,
          classic_tilesets: Path | None = None, require_classic_tilesets: bool = False) -> list[Pack]:
    """`releases`: the release check's answer per repository; None asks GitHub. `oss_pack`: the
    oss-pack the feature bundles are built with (else OSS_PACK or the PATH); `unsigned` builds
    them without signatures, for trying them locally (zones refuse those). `client_web`: the client's
    browser build (web/build.sh's output) for the pack creator's live stage; without it the stage
    shows its still sketch and says the client isn't in this build. `classic_tilesets`: a local copy
    of the Classic community tilesets' folder, in place of sources.toml's [classic_tilesets];
    `require_classic_tilesets` stops the build when it has none, rather than skipping them."""
    conf = tomllib.loads((sources_file or ROOT / "sources.toml").read_text("utf-8"))
    sources = conf["pack_source"]
    cat = conf.get("feature_catalogue", {})
    origin = cat.get("origin", "")
    signers = cat.get("signers", {})
    if not isinstance(signers, dict) or not all(
            re.fullmatch(r"[0-9a-f]{64}", k) and isinstance(v, str) and v.strip() for k, v in signers.items()):
        raise PackError("[feature_catalogue] signers must map 64-digit hex public keys to names")
    entries = conf.get("features", [])
    # Candidates are bundles not signed yet: every build makes and checks them (all but the
    # signature) and publishes none; an --unsigned build, made to sign them, publishes them too.
    candidates = conf.get("feature_candidates", [])
    if unsigned:
        entries = entries + candidates
    if (entries or candidates) and not re.fullmatch(r"https://[a-z0-9.-]+(:[0-9]+)?", origin or ""):
        raise PackError("[feature_catalogue] origin must be the site's https:// origin, like https://example.org")
    if releases is None:
        releases = {repo: fetch_release(repo) for _, repo, _, _ in PRODUCTS}
    found = collect_packs(sources, local, cache or ROOT / ".cache")
    packs = [p for p, _ in found]
    built = collect_features(cat, entries, local, cache or ROOT / ".cache", oss_pack, unsigned, signatures)
    checked: list[tuple[Feature, Path]] = []
    tool_here = require_oss_pack or have_oss_pack(oss_pack)
    if candidates and not unsigned:
        if tool_here:
            checked = collect_features(cat, candidates, local, cache or ROOT / ".cache", oss_pack, True, signatures,
                                       "candidates")
            same_packs_as_published([f for f, _ in checked], packs)
        else:
            print(f"note: {len(candidates)} feature candidate(s) not built or checked: no oss-pack "
                  "(pass --oss-pack or set OSS_PACK; CI does, with --require-oss-pack)", file=sys.stderr)
    if tool_here:
        autos = pack_only_entries(found, [f for f, _ in built + checked])
        if autos and not re.fullmatch(r"https://[a-z0-9.-]+(:[0-9]+)?", origin or ""):
            raise PackError("[feature_catalogue] origin must be the site's https:// origin, like https://example.org")
        if unsigned:
            built += collect_features(cat, autos, local, cache or ROOT / ".cache", oss_pack, True, signatures,
                                      "pack-only")
        else:
            def signed(e):
                return (signatures / f"{e['auto_pack'].pack_id}-{e['auto_pack'].version}.feature.sig").is_file()
            built += collect_features(cat, [e for e in autos if signed(e)], local, cache or ROOT / ".cache",
                                      oss_pack, False, signatures, "pack-only")
            collect_features(cat, [e for e in autos if not signed(e)], local, cache or ROOT / ".cache", oss_pack,
                             True, signatures, "pack-only-candidates")
    elif packs:
        print("note: the pack-only feature candidates were not built or checked: no oss-pack", file=sys.stderr)
    features = [f for f, _ in built]
    same_packs_as_published(features, packs)
    for f in features:
        add_layout_stills(f)
    check_layout_stills(features)

    if out.exists():
        safe_to_replace(out)
        shutil.rmtree(out)
    (out / "packs" / "files").mkdir(parents=True)
    (out / "docs").mkdir()
    (out / "create").mkdir()
    (out / "download").mkdir()
    shutil.copytree(ROOT / "static", out / "static")
    for f in features:
        write_variant_stills(f, out)
    if LAYOUT_SHOTS.is_dir() and LAYOUT_SHOTS.resolve() != (ROOT / "static" / "shots" / "layouts").resolve():
        shutil.copytree(LAYOUT_SHOTS, out / "static" / "shots" / "layouts", dirs_exist_ok=True)  # a test's own

    (out / "index.html").write_text(
        render("home.html", "Foundation: packs for every SubSpace zone", "/", home_body(packs, features), home=True,
               wormhole=wormhole_band(packs), start_arena=esc(wormhole_arenas_href()),
               start_arena_signin=esc("/sign-in/?" + urlencode({"next": wormhole_arenas_href()})),
               wormhole_url=esc(WORMHOLE_URL)), "utf-8")
    (out / "docs" / "index.html").write_text(render("docs.html", "Docs · Foundation", "/docs/", ""), "utf-8")
    for folder, template, title in DOC_PAGES:
        (out / "docs" / folder).mkdir(parents=True, exist_ok=True)
        (out / "docs" / folder / "index.html").write_text(
            render(f"docs/{template}", f"{title} · Docs · Foundation", "/docs/", ""), "utf-8")
    build_manual(out, MANUAL_DIR, manual_reference(conf, cache or ROOT / ".cache"))
    (out / "packs" / "index.html").write_text(
        render("packs.html", "Packs · Foundation", "/packs/", packs_body(packs, sources)), "utf-8")
    carriers = pack_carriers(features)
    for p in packs:
        (out / "packs" / p.pack_id).mkdir()
        (out / "packs" / p.pack_id / "index.html").write_text(
            render("pack.html", f"{p.name} · Packs · Foundation", pack_url(p),
                   pack_page(p, carriers.get((p.pack_id, p.version)), signers)), "utf-8")
    (out / "create" / "index.html").write_text(
        render("create.html", "Create a pack · Foundation", "/create/", "",
               build_arena=build_arena_picker()), "utf-8")
    # Pack creator 2, while it is built: served at /create/2/ and linked from nowhere until the
    # designer is ready, then it takes over /create/.
    (out / "create" / "2").mkdir()
    (out / "create" / "2" / "index.html").write_text(
        render("create2.html", "Pack creator · Create · Foundation", "/create/", ""), "utf-8")
    (out / "create" / "templates.json").write_text(
        json.dumps(collect_templates(sources, local, cache or ROOT / ".cache"), indent=2) + "\n", "utf-8")
    (out / "create" / "api.json").write_text(
        json.dumps(collect_api(sources, local, cache or ROOT / ".cache"), indent=2) + "\n", "utf-8")
    (out / "create" / "lab").mkdir()
    (out / "create" / "lab" / "index.html").write_text(
        render("lab.html", "Ship Lab · Create · Foundation", "/create/", ""), "utf-8")
    (out / "create" / "tiles").mkdir()
    classic = "1" if build_classic_tilesets(conf, classic_tilesets, cache or ROOT / ".cache",
                                            out / "create" / "tiles" / "classic",
                                            require=require_classic_tilesets) else ""
    (out / "create" / "map").mkdir()
    (out / "create" / "map" / "index.html").write_text(
        render("map.html", "Map editor · Create · Foundation", "/create/", "", classic=classic), "utf-8")
    (out / "create" / "tiles" / "index.html").write_text(
        render("tiles.html", "Tileset · Create · Foundation", "/create/", "", classic=classic), "utf-8")
    (out / "create" / "lvz").mkdir()
    (out / "create" / "lvz" / "index.html").write_text(
        render("lvz.html", "LVZ studio · Create · Foundation", "/create/", ""), "utf-8")
    tiles = collect_classic_tiles(sources, local, cache or ROOT / ".cache")
    if tiles:
        (out / "create" / "map" / "tiles.bm2").write_bytes(tiles)
    for name, data in collect_classic_objects(sources, local, cache or ROOT / ".cache").items():
        (out / "create" / "map" / f"{name}.png").write_bytes(data)
    graphics = collect_classic_graphics(sources, local, cache or ROOT / ".cache")
    if graphics:
        (out / "create" / "classic" / "graphics").mkdir(parents=True)
        for name, data in graphics.items():
            (out / "create" / "classic" / "graphics" / name).write_bytes(data)
    if client_web:
        copy_client_web(client_web, out / "create" / "client")
    (out / "404.html").write_text(render("404.html", "Not found · Foundation", "", ""), "utf-8")
    for folder, template, title in ACCOUNT_PAGES:
        (out / folder).mkdir(parents=True, exist_ok=True)
        (out / folder / "index.html").write_text(
            render(f"account/{template}", f"{title} · Foundation", f"/{folder}/", "",
                   nojs=PAGE_NOJS.get(folder, ACCOUNT_NOJS)),
            "utf-8")
    (out / FOUNDRY_PAGE.strip("/")).mkdir(parents=True, exist_ok=True)
    (out / FOUNDRY_PAGE.strip("/") / "index.html").write_text(
        render("foundry.html", "Foundry · Foundation", FOUNDRY_PAGE, "", nojs=FOUNDRY_NOJS), "utf-8")
    (out / ROADMAP_PAGE.strip("/")).mkdir(parents=True, exist_ok=True)
    (out / ROADMAP_PAGE.strip("/") / "index.html").write_text(
        render("roadmap.html", "Roadmap · Foundation", ROADMAP_PAGE, "", nojs=ROADMAP_NOJS), "utf-8")
    (out / WORMHOLE_PAGE.strip("/")).mkdir(parents=True, exist_ok=True)
    (out / WORMHOLE_PAGE.strip("/") / "index.html").write_text(
        render("wormhole.html", "Wormhole · Foundation", WORMHOLE_PAGE, "", **wormhole_page()), "utf-8")
    not_found = (ROOT / "templates" / "404.html").read_text("utf-8")
    for page, title in ADMIN_PAGES:
        (out / "settings" / page).mkdir(parents=True, exist_ok=True)
        (out / "settings" / page / "index.html").write_text(
            render("admin.html", "Not found · Foundation", "", "", page=page, page_title=esc(title),
                   not_found=not_found),
            "utf-8")
    (out / "download" / "index.html").write_text(
        render("download.html", "Download · Foundation", "/download/", "", **download_page(releases)), "utf-8")
    (out / WHATS_NEW_PAGE.strip("/")).mkdir(parents=True, exist_ok=True)
    (out / WHATS_NEW_PAGE.strip("/") / "index.html").write_text(
        render("whats-new.html", f"{WHATS_NEW_TITLE} · Foundation", WHATS_NEW_PAGE, "",
               page_title=esc(WHATS_NEW_TITLE), graphics_reel=graphics_reel(), mode_reel=mode_reel()), "utf-8")
    for p, z in found:
        shutil.copyfile(z, out / "packs" / "files" / p.download)
        with zipfile.ZipFile(z) as zf:  # every file was hash-checked with the rest of the pack
            if sheet_url(p):
                (out / sheet_url(p).lstrip("/")).write_bytes(zf.read(sheet_asset(p)))
            sounds = demo_sounds(p)
            if sounds:
                (out / "packs" / p.pack_id / "sounds").mkdir()
                for name, path in sounds.items():
                    (out / "packs" / p.pack_id / "sounds" / name).write_bytes(zf.read(path))
    (out / "packs" / "packs.json").write_text(
        json.dumps({"packs": [p.to_json() for p in packs]}, indent=2) + "\n", "utf-8")
    (out / "features" / "files").mkdir(parents=True)
    (out / "bundles").mkdir()
    (out / "bundles" / "index.html").write_text(
        render("features.html", "Bundles · Foundation", BUNDLES_PAGE, features_body(features, packs)), "utf-8")
    (out / "features" / "index.html").write_text(moved_page(BUNDLES_PAGE), "utf-8")
    ids = {f.feature_id for f in features}
    for f, z in built:
        (out / "bundles" / f.feature_id).mkdir()
        (out / "bundles" / f.feature_id / "index.html").write_text(
            render("feature.html", f"{f.name} · Bundles · Foundation", f"{BUNDLES_PAGE}{f.feature_id}/",
                   feature_page(f, ids, signers, {p.pack_id: p for p in packs})), "utf-8")
        (out / "features" / f.feature_id).mkdir()
        (out / "features" / f.feature_id / "index.html").write_text(moved_page(f"{BUNDLES_PAGE}{f.feature_id}/"), "utf-8")
        shutil.copyfile(z, out / "features" / "files" / f.zip_name)
        if f.signature:
            (out / "features" / "files" / f.sig_name).write_text(f.signature, "utf-8")
        publish_pack_signature(out / "features" / "files", f)
    (out / "features" / "features.json").write_text(
        json.dumps({"format": 1, "features": [f.to_json(origin) for f in features]}, indent=2) + "\n", "utf-8")
    check_links(out)
    check_no_admin_text(out)
    return packs


def publish_pack_signature(files: Path, f: Feature) -> None:
    """The pack's signature a bundle carries, beside it in /features/files/. Bundles that carry the same
    pack carry the same file (the build takes it from features/), so a second, different one stops."""
    if not f.pack_signature:
        return
    at = files / f.pack_sig_name
    if at.exists() and at.read_text("utf-8") != f.pack_signature:
        raise PackError(f"two bundles carry different pack signatures for {f.pack_sig_name}")
    at.write_text(f.pack_signature, "utf-8")


def sign_bundles(out: Path, key: Path, sign_to: Path, oss_pack: str | None = None,
                 signatures: Path = SIGNATURES, **build_kw) -> list[str]:
    """The maintainer's signing, in the order that is done in one pass: an `--unsigned` build; then,
    for each bundle with no .feature.sig in features/ whose pack has no .pack.sig there, the pack's
    archive signed (`oss-pack pack sign`, into features/ and `sign_to`); the build again, so those
    bundles carry their packs' signatures; then each of those bundles signed (`oss-pack feature
    sign`, into `sign_to`). Signing the bundle last means the .feature.sig signs the bundle as it will
    be built from then on. Only oss-pack reads the key. Returns the files written to `sign_to`."""
    tool = find_oss_pack(oss_pack)
    sign_to.mkdir(parents=True, exist_ok=True)
    files = out / "features" / "files"

    def pending() -> list[Path]:
        build(out, oss_pack=tool, unsigned=True, signatures=signatures, **build_kw)
        return [z for z in sorted(files.glob("*.feature.zip"))
                if not (signatures / (z.name.removesuffix(".zip") + ".sig")).is_file()]

    todo = pending()
    packs: dict[str, Path] = {}  # each pack with no .pack.sig in features/ -> a bundle that holds it
    for z in todo:
        pk = built_pack(z)
        if pk and not (signatures / f"{pk[0]}-{pk[1]}.pack.sig").is_file():
            packs.setdefault(f"{pk[0]}-{pk[1]}", z)
    # Nothing that was there before the run is overwritten, and so the cleanup below, which removes
    # only what this run wrote, never removes one either
    there = [n for n in [f"{p}.pack.sig" for p in packs] + [z.name.removesuffix(".zip") + ".sig" for z in todo]
             if (sign_to / n).exists()]
    if there:
        raise PackError(f"{sign_to / there[0]} is there already: move it away, or sign into an empty "
                        f"--sign-to; nothing was signed")
    same = sign_to.resolve() == signatures.resolve()

    wrote: list[str] = []
    try:
        for name, z in packs.items():
            with tempfile.TemporaryDirectory() as t:
                archive = Path(t) / f"{name}.zip"
                with zipfile.ZipFile(z) as zf:
                    archive.write_bytes(zf.read(f"pack/{name}.zip"))
                wrote.append(f"{name}.pack.sig")
                run_oss_pack(tool, ["pack", "sign", archive, "--key", key, "-o", signatures / f"{name}.pack.sig"],
                             f"pack {name}: oss-pack pack sign")
            if not same:
                shutil.copyfile(signatures / f"{name}.pack.sig", sign_to / f"{name}.pack.sig")
        if wrote:
            todo = pending()
    except BaseException:
        # say [untrusted_key] (the key isn't one the catalogue trusts), or any other failure: the
        # .pack.sig files this run wrote could never be published, so none is left behind. Each was
        # new (checked above), so no signature from before the run is removed.
        for name in wrote:
            (signatures / name).unlink(missing_ok=True)
            (sign_to / name).unlink(missing_ok=True)
        raise
    for z in todo:
        sig = sign_to / (z.name.removesuffix(".zip") + ".sig")
        if sig.exists():
            raise PackError(f"{sig} is there already: move it away, or sign into an empty --sign-to")
        run_oss_pack(tool, ["feature", "sign", z, "--key", key, "-o", sig], f"{z.name}: oss-pack feature sign")
        m = SIG_TEXT.match(sig.read_text("utf-8"))
        run_oss_pack(tool, ["feature", "check", z, "--sig", sig, "--trust", m.group(1)],
                     f"{z.name}: oss-pack feature check of its new signature")
        f = read_bundle(z)
        if f.pack and not f.pack_signature:
            raise PackError(f"{z.name}: signed without its pack's signature; sign again")
        wrote.append(sig.name)
    return wrote


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=ROOT / "dist")
    ap.add_argument("--source", type=Path, help="local checkout to read every source's path from")
    ap.add_argument("--releases", type=Path, help="JSON answer for the release check, instead of asking GitHub")
    ap.add_argument("--oss-pack", help="the oss-pack that builds and checks the feature bundles (else OSS_PACK, "
                    "or oss-pack on the PATH)")
    ap.add_argument("--unsigned", action="store_true",
                    help="build the feature bundles without their signatures, to try them or to sign them; "
                         "zones refuse unsigned bundles, so never deploy such a build")
    ap.add_argument("--sign", type=Path, metavar="KEY",
                    help="the maintainer's signing: sign each unsigned bundle's pack, build them carrying "
                         "those signatures, then sign each bundle, with this secret key (read only by oss-pack); "
                         "needs --sign-to (see features/README.md)")
    ap.add_argument("--sign-to", type=Path, metavar="DIR", help="where --sign writes the .pack.sig and .feature.sig files")
    ap.add_argument("--require-oss-pack", action="store_true",
                    help="stop if oss-pack is missing, rather than leave the feature candidates unbuilt (CI)")
    ap.add_argument("--client-web", type=Path,
                    help="oss-client's browser build (web/build.sh's output) for the pack creator's live stage")
    ap.add_argument("--classic-tilesets", type=Path,
                    help="a local copy of the Classic community tilesets' folder (what tools/classic_tilesets.mjs "
                         "writes; else sources.toml's [classic_tilesets]; with neither the build has none)")
    ap.add_argument("--require-classic-tilesets", action="store_true",
                    help="stop if the build would have no Classic community tilesets, rather than skip them "
                         "(the Hub's deploy)")
    args = ap.parse_args(argv)
    if bool(args.sign) != bool(args.sign_to):
        ap.error("--sign and --sign-to go together")
    try:
        releases = load_releases(args.releases) if args.releases else None
        if args.sign:
            wrote = sign_bundles(args.out, args.sign, args.sign_to, oss_pack=args.oss_pack, local=args.source,
                                 releases=releases, client_web=args.client_web,
                                 classic_tilesets=args.classic_tilesets)
            for name in wrote:
                print(f"  wrote {name}")
            print(f"signed: {plural(len(wrote), 'file')} in {args.sign_to}" if wrote else "nothing new to sign")
            print(f"{args.out} is an --unsigned build, for signing only: build the site again "
                  f"(python3 build.py) before deploying it")
            return 0
        packs = build(args.out, args.source, releases=releases, oss_pack=args.oss_pack, unsigned=args.unsigned,
                      require_oss_pack=args.require_oss_pack, client_web=args.client_web,
                      classic_tilesets=args.classic_tilesets,
                      require_classic_tilesets=args.require_classic_tilesets)
    except PackError as e:
        print(f"build stopped: {e}", file=sys.stderr)
        return 1
    except ReleaseError as e:
        print(f"build stopped: the release check failed ({e})", file=sys.stderr)
        return 1
    except subprocess.CalledProcessError as e:
        print(f"build stopped: fetching a pack source failed ({' '.join(e.cmd)})", file=sys.stderr)
        return 1
    print(f"built {args.out} with {plural(len(packs), 'pack')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
