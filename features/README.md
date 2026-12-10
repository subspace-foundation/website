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

A bundle not signed yet is listed in `sources.toml` as `[[feature_candidates]]`. A build with
oss-pack makes it and checks it with `oss-pack feature check` (everything but the signature), and
publishes nothing of it; a build without oss-pack skips the candidates and says so. CI builds with
`--require-oss-pack`, so there they are always made and checked. A build with `--unsigned`
publishes the candidates too, so their bundles can be signed. Zones refuse unsigned bundles, so an `--unsigned` build is never deployed.

## Signing

The Foundation's signing key is made and kept by the project's maintainer, on their own machine
only. The secret key never comes near this or any other repository, CI, or the server.

1. **Once: make the key,** in a folder only its owner can open, outside every repository:
   `mkdir -p ~/.config/subspace-foundation && chmod 700 ~/.config/subspace-foundation`, then
   `oss-pack feature keygen ~/.config/subspace-foundation/feature-signing.key`. It writes a new
   secret key that only its owner can read (it never replaces a file) and prints its public key.
   Keep an offline backup of the key file.
2. **Build the bundles to sign:** `python3 build.py --unsigned --oss-pack <oss-pack>`. The bundles
   are in `dist/features/files/`.
3. **Sign each one,** today Escort and the voice menu:

   ```
   oss-pack feature sign dist/features/files/foundation.escort-0.1.0.feature.zip --key ~/.config/subspace-foundation/feature-signing.key -o features/foundation.escort-0.1.0.feature.sig
   oss-pack feature sign dist/features/files/foundation.voice-menu-1.0.0.feature.zip --key ~/.config/subspace-foundation/feature-signing.key -o features/foundation.voice-menu-1.0.0.feature.sig
   ```

   In general: `oss-pack feature sign dist/features/files/<id>-<version>.feature.zip --key <key file> -o features/<id>-<version>.feature.sig`.
4. **Publish them:** put the public key in `[feature_catalogue] keys` in `sources.toml` (the first
   time only), rename each signed candidate's `[[feature_candidates]]` to `[[features]]`, and
   commit the `.sig` files with those changes. A normal build (`python3 build.py`) must then pass:
   it checks every signature against the keys.
5. **Zones trust the same public key** in `[Features] Keys` (the zone-link spec). The server's
   default configuration ships it, so a new key also goes there.

A `.sig` holds only the public key and the signature, so committing it is safe.
