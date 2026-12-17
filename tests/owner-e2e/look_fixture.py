"""Add the look fixture (look-fixture/) to a Hub built for the owner walkthrough's --bundles local.

The walkthrough's look step needs a bundle an arena's owner may add whose pack has a look with a
per-team colour and a banner variant, and whose [owner] lets owners set both. No published bundle
has one yet, so this builds `example.look-race` from look-fixture/ into <hub>/features/files and
adds its entry to <hub>/features/features.json, read by build.py's own read_bundle, as the Hub's
build would list it. local_bundles.py then signs it with the run's scratch key like every other
bundle, so only the walkthrough's scratch zone installs it. Nothing here is published.

`oss-pack feature build` builds the bundle from a copy of look-fixture/, with its pack/ folder
given as --pack, and checks it as the feature-bundle page says (0.8.0 or later, for the `look.`
keys in [owner]). The zone checks it again when the owner adds it.

  python3 look_fixture.py <hub dir> --origin http://localhost:8490 --oss-pack <oss-pack> --work <dir>

It prints the entry's id and version.
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "look-fixture"
REPO = HERE.parent.parent


def build_bundle(oss_pack: str, work: Path, out: Path) -> Path:
    """Builds the fixture with `oss-pack feature build` into `out`: <id>-<version>.feature.zip."""
    src = work / "look-fixture"
    if src.exists():
        shutil.rmtree(src)
    # The feature folder and the pack's folder apart, copied so that oss-pack's filling in the
    # pack's [files] never touches the checkout.
    shutil.copytree(FIXTURE, src / "feature", ignore=shutil.ignore_patterns("pack"))
    shutil.copytree(FIXTURE / "pack", src / "pack")
    feature = (src / "feature" / "feature.toml").read_text("utf-8")
    fid = re.search(r'^id = "([^"]+)"', feature, re.M).group(1)
    fver = re.search(r'^version = "([^"]+)"', feature, re.M).group(1)
    bundle = out / f"{fid}-{fver}.feature.zip"
    subprocess.run([oss_pack, "feature", "build", str(src / "feature"), "--pack", str(src / "pack"),
                    "-o", str(bundle)], check=True, stdout=subprocess.DEVNULL)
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
