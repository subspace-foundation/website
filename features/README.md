The official feature bundles' own files and their signatures.

- `<folder>/` (for example `escort/`): a bundle's `feature.toml`, `README.md` and `CHANGELOG.md`,
  for a `sources.toml` entry whose module and pack come from their own repositories. The build
  puts them together with the module and the pack, each pinned to a commit, and runs
  `oss-pack feature build` on the result.
- `<id>-<version>.feature.sig`: the signature of each bundle `sources.toml` lists in
  `[[features]]`. The build makes each bundle from its pinned sources and checks its signature here
  against `[feature_catalogue] keys`; a bundle without one stops the build.

A bundle builds byte for byte the same each time, so a signature made once stays good until a
pinned source or a file here changes.

## Candidates

A bundle not signed yet is listed in `sources.toml` as `[[feature_candidates]]`. Every build makes
it and checks it with `oss-pack feature check` (everything but the signature), and publishes
nothing of it. A build with `--unsigned` publishes the candidates too, so their bundles can be
signed. Zones refuse unsigned bundles, so an `--unsigned` build is never deployed.

## Signing

The Foundation's signing key is made and kept by the project's maintainer, on their own machine
only. The secret key never comes near this or any other repository, CI, or the server.

1. **Once: make the key.** `oss-pack feature keygen <key file>` writes a new secret key that only
   its owner can read (it never replaces a file) and prints its public key. Keep the file outside
   every repository, for example in `~/.config/subspace-foundation/`, with an offline backup.
2. **Build the bundles to sign:** `python3 build.py --unsigned`. The bundles are in
   `dist/features/files/`.
3. **Sign each one:**
   `oss-pack feature sign dist/features/files/<id>-<version>.feature.zip --key <key file> -o features/<id>-<version>.feature.sig`.
4. **Publish them:** put the public key in `[feature_catalogue] keys` in `sources.toml` (the first
   time only), rename each signed candidate's `[[feature_candidates]]` to `[[features]]`, and
   commit the `.sig` files with those changes. A normal build (`python3 build.py`) must then pass:
   it checks every signature against the keys.
5. **Zones trust the same public key** in `[Features] Keys` (the zone-link spec). The server's
   default configuration ships it, so a new key also goes there.

A `.sig` holds only the public key and the signature, so committing it is safe.
