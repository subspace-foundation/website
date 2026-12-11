"""Sign a Hub's feature bundles with a scratch key and point its features.json at a local origin.

For the owner walkthrough's `--bundles local`: the Hub is built `--unsigned`, so the unsigned
candidates are published too, and a zone would refuse every bundle in it. This signs each
<id>-<version>.feature.zip in <hub>/features/files with a key made for the run (oss-pack feature
sign), writes the .sig beside it, and rewrites each features.json entry's `url`, `signature` and
`publisher_key` to the local origin and that key. Only the walkthrough's scratch zone trusts the
key (its [Features] Keys lists it alone), so nothing signed here installs anywhere else.

  python3 local_bundles.py <hub dir> --origin http://localhost:8490 --key <secret key file> \
      --public <public key hex> --oss-pack <oss-pack>

It prints one line per bundle it signed. It never reads any key but the one it is given.
"""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

HEX64 = re.compile(r"[0-9a-f]{64}")
BUNDLE = re.compile(r"(.+)-([0-9][^-/]*)\.feature\.zip")


def sign(oss_pack: str, bundle: Path, key: Path) -> str:
    """Signs `bundle` with `key` and returns the .sig file's text."""
    sig = bundle.with_name(bundle.name[: -len(".zip")] + ".sig")
    subprocess.run([oss_pack, "feature", "sign", str(bundle), "--key", str(key), "-o", str(sig)],
                   check=True, stdout=subprocess.DEVNULL)
    return sig.read_text("utf-8")


def rewrite(entry: dict, origin: str, signatures: dict[str, str], public: str) -> int:
    """Points one features.json entry at `origin` and the scratch key (its older `versions` carry
    no file). Returns how many it rewrote; an entry whose bundle wasn't signed is an error."""
    n = 0
    if isinstance(entry.get("url"), str) and entry["url"].endswith(".feature.zip"):
        name = entry["url"].rsplit("/", 1)[1]
        if name not in signatures:
            raise SystemExit(f"local_bundles: features.json lists {name}, which the Hub has no file for")
        entry["url"] = f"{origin}/features/files/{name}"
        entry["signature"] = signatures[name]
        entry["publisher_key"] = public
        n += 1
    return n


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("hub", type=Path)
    ap.add_argument("--origin", required=True)
    ap.add_argument("--key", type=Path, required=True)
    ap.add_argument("--public", required=True)
    ap.add_argument("--oss-pack", required=True)
    a = ap.parse_args(argv)
    if not re.fullmatch(r"http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?", a.origin):
        raise SystemExit("local_bundles: --origin must be a loopback http:// origin")
    public = a.public.lower()
    if not HEX64.fullmatch(public):
        raise SystemExit("local_bundles: --public must be 64 hex digits")
    files = a.hub / "features" / "files"
    catalogue = a.hub / "features" / "features.json"
    signatures = {}
    for bundle in sorted(files.glob("*.feature.zip")):
        if not BUNDLE.fullmatch(bundle.name):
            continue
        signatures[bundle.name] = sign(a.oss_pack, bundle, a.key)
        print(f"   signed {bundle.name}")
    if not signatures:
        raise SystemExit(f"local_bundles: no bundles in {files}")
    doc = json.loads(catalogue.read_text("utf-8"))
    n = sum(rewrite(e, a.origin, signatures, public) for e in doc["features"])
    catalogue.write_text(json.dumps(doc, indent=2) + "\n", "utf-8")
    print(f"   features.json: {n} bundle(s) now at {a.origin}, signed by the scratch key {public}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
