"""Add the look fixture (look-fixture/) to a Hub built for the owner walkthrough's --bundles local.

The walkthrough's look step needs a bundle an arena's owner may add whose pack has a look with a
per-team colour and a banner variant, and whose [owner] lets owners set both. No published bundle
has one yet, so this builds `example.look-race` from look-fixture/ into <hub>/features/files and
adds its entry to <hub>/features/features.json, read by build.py's own read_bundle, as the Hub's
build would list it. local_bundles.py then signs it with the run's scratch key like every other
bundle, so only the walkthrough's scratch zone installs it. Nothing here is published.

The pack is packed by `oss-pack pack`. The bundle around it (feature.toml and pack/<zip>) is
written here, as a stored zip with fixed timestamps, so it is the same on every run: oss-pack
feature build checks feature-bundle 0.6.0, which has no `look.` keys in [owner] (0.8.0 added
them), so it refuses this one. The zone checks the bundle itself when the owner adds it.

  python3 look_fixture.py <hub dir> --origin http://localhost:8490 --oss-pack <oss-pack> --work <dir>

It prints the entry's id and version.
"""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "look-fixture"
REPO = HERE.parent.parent
STAMP = (1980, 1, 1, 0, 0, 0)


def stored(path: Path, files: list[tuple[str, bytes]]) -> None:
    """Writes a stored zip of `files`, in that order, with fixed timestamps."""
    with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as z:
        for name, data in files:
            z.writestr(zipfile.ZipInfo(name, STAMP), data)


def build_bundle(oss_pack: str, work: Path, out: Path) -> Path:
    """Packs the fixture's pack with oss-pack and writes <id>-<version>.feature.zip into `out`."""
    src = work / "look-fixture"
    if src.exists():
        shutil.rmtree(src)
    shutil.copytree(FIXTURE, src)  # oss-pack pack fills [files] in: never in the checkout
    manifest = (src / "pack" / "manifest.toml").read_text("utf-8")
    pid = re.search(r'^pack_id = "([^"]+)"', manifest, re.M).group(1)
    pver = re.search(r'^version = "([^"]+)"', manifest, re.M).group(1)
    pack_zip = work / f"{pid}-{pver}.zip"
    subprocess.run([oss_pack, "pack", str(src / "pack"), "-o", str(pack_zip)], check=True, stdout=subprocess.DEVNULL)
    body = pack_zip.read_bytes()
    feature = (src / "feature.toml").read_text("utf-8")
    fid = re.search(r'^id = "([^"]+)"', feature, re.M).group(1)
    fver = re.search(r'^version = "([^"]+)"', feature, re.M).group(1)
    pack_line = f'pack = {{ id = "{pid}", version = "{pver}", sha256 = "{hashlib.sha256(body).hexdigest()}" }}\n'
    feature = feature.replace("\n[requires]", f"{pack_line}\n[requires]", 1)
    bundle = out / f"{fid}-{fver}.feature.zip"
    stored(bundle, [("feature.toml", feature.encode("utf-8")),
                    ("README.md", (FIXTURE / "README.md").read_bytes()),
                    (f"pack/{pid}-{pver}.zip", body)])
    return bundle


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("hub", type=Path)
    ap.add_argument("--origin", required=True)
    ap.add_argument("--oss-pack", required=True)
    ap.add_argument("--work", type=Path, required=True)
    a = ap.parse_args(argv)
    if not re.fullmatch(r"http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?", a.origin):
        raise SystemExit("look_fixture: --origin must be a loopback http:// origin")
    files = a.hub / "features" / "files"
    catalogue = a.hub / "features" / "features.json"
    bundle = build_bundle(a.oss_pack, a.work, files)
    sys.path.insert(0, str(REPO))
    import build  # the Hub's own reader, so the entry is what the Hub would list

    entry = build.read_bundle(bundle).to_json(a.origin)
    doc = json.loads(catalogue.read_text("utf-8"))
    doc["features"] = [e for e in doc["features"] if e.get("id") != entry["id"]] + [entry]
    catalogue.write_text(json.dumps(doc, indent=2) + "\n", "utf-8")
    print(f"   the look fixture: {entry['id']} {entry['version']} in {catalogue}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
