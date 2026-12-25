The official bundles' own files and their signatures.

- `<folder>/` (for example `escort/`): a bundle's `feature.toml`, `README.md` and `CHANGELOG.md`,
  for a `sources.toml` entry whose module and pack come from their own repositories. The build
  puts them together with the module and the pack, each pinned to a commit, and runs
  `oss-pack feature build` on the result.
- `<id>-<version>.feature.sig`: the signature of each bundle `sources.toml` lists in
  `[[features]]`. The build makes each bundle from its pinned sources and checks its signature here
  against `[feature_catalogue] keys`; a bundle without one stops the build.

- `<pack id>-<version>.pack.sig`: a pack's own signature (see [Pack signatures](#pack-signatures)).

A bundle builds byte for byte the same each time, so a signature made once stays good until a
pinned source or a file here changes.

## Pack signatures

A pack's signature, `<pack id>-<version>.pack.sig`, signs the pack's archive, so a player who runs
only signed packs' scripts can check it. When it is here, the build puts it into each bundle that
carries that pack and has no signature yet (`oss-pack feature build --pack-sig`, feature-bundle
0.13.0). A zone that installs the bundle keeps it, and the site publishes it beside the bundle's
`.feature.sig`, with a link on the bundle's page and as `pack_signature` in `features.json`.

- None here: the bundle is built as before.
- One that does not verify against that pack's archive stops the build, with oss-pack's code:
  `bad_signature` (it signs another archive) or `bad_signature_file` (it is not a pack signature).
  One by a key that is not in `[feature_catalogue] keys` stops it too (`untrusted_key`).
- A bundle already signed without it keeps its bytes: its `.feature.sig` signs the bundle without
  the pack's signature, so it is published as it was signed, and the build says so. That is how an
  older version sharing the pack stays as zones installed it. The pack's signature is still
  published beside it, with its link and `pack_signature`, once it verifies against the pack in the
  bundle with a key in `[feature_catalogue] keys`; only the bundle doesn't carry it. Its next
  version does.

The pack is signed before the bundle that carries it, because carrying the pack's signature changes
the bundle. `build.py --sign` does both in that order (below).

## Candidates

A bundle not signed yet is listed in `sources.toml` as `[[feature_candidates]]`. A build with
oss-pack makes it and checks it with `oss-pack feature check` (everything but the signature), and
publishes nothing of it; a build without oss-pack skips the candidates and says so. CI builds with
`--require-oss-pack`, so there they are always made and checked. A build with `--unsigned`
publishes the candidates too, so their bundles can be signed. Zones refuse unsigned bundles, so an `--unsigned` build is never deployed.

## Pack-only candidates

Every published pack that no `[[features]]` or `[[feature_candidates]]` entry carries is a
candidate too, with no entry to write: the build makes it a pack-only bundle (spec feature-bundle
0.3.0), the pack and nothing for the server to run, so a zone owner can add the pack to a zone
from its page. Its `feature.toml` comes from the pack's manifest: the same id and version, its
name and license and authors, its description as the summary (the first sentence, or cut at a
word, when it is over 200 characters), and its source as the homepage; no module and no
`[requires]`. Its `README.md` is the pack's own, or the name and description when the pack has
none. The text is the same on every build, so the bundle is too.

- Without a signature here it is built and checked like any candidate, and not published: its
  pack page says it is not in a signed bundle yet and keeps the zip download.
- With `<pack id>-<version>.feature.sig` here, checked against `[feature_catalogue] keys`, it is
  published like a `[[features]]` entry, and its pack page gets **Add to my zone**. Nothing in
  `sources.toml` changes.
- A pack whose manifest cannot make a valid bundle (a name over 64 characters, no license), or
  whose id a listed bundle already has without carrying it, stops the build and says why.

`sign-features` signs them with the rest: it signs every bundle of an `--unsigned` build that has
no `.sig` here. A new version of a pack is a new bundle to sign.

## Signing

The Foundation's signing key is made and kept by the project's maintainer, on their own machine
only. The secret key never comes near this or any other repository, CI, or the server.

1. **Once: make the key,** in a folder only its owner can open, outside every repository:
   `mkdir -p ~/.config/subspace-foundation && chmod 700 ~/.config/subspace-foundation`, then
   `oss-pack feature keygen ~/.config/subspace-foundation/feature-signing.key`. It writes a new
   secret key that only its owner can read (it never replaces a file) and prints its public key.
   Keep an offline backup of the key file.
2. **Sign, in one pass:**
   `python3 build.py --oss-pack <oss-pack> --sign ~/.config/subspace-foundation/feature-signing.key --sign-to ~/subspace-signatures`.
   It builds with `--unsigned`. For each bundle with no `.sig` here whose pack has no `.pack.sig`,
   it signs the pack's archive (`oss-pack pack sign`). It builds again, so those bundles carry their
   packs' signatures, then signs each of those bundles (`oss-pack feature sign`). Only oss-pack
   reads the key. Every `.pack.sig` and `.feature.sig` it writes goes in `--sign-to`, and the
   `.pack.sig` files also go here. It checks each new signature, and that each signed bundle with
   a pack carries the pack's signature. It never overwrites a file: if one it would write is in
   `--sign-to` already, it stops before signing anything. If anything fails once it has started
   signing the packs (say the build after them fails with `untrusted_key`: the key isn't in
   `[feature_catalogue] keys`), it removes the `.pack.sig` files it wrote, and only those. The build
   it leaves in `--out` is unsigned, for signing only: build the site again before deploying it.
3. **Or sign by hand, in the same order.** Sign each pack's archive (the zip in the bundle's `pack/`)
   first with `oss-pack pack sign <pack zip> --key <key file> -o features/<pack id>-<version>.pack.sig`,
   build with `--unsigned` again, and only then sign each bundle, today Escort and the voice menu:

   ```
   oss-pack feature sign dist/features/files/foundation.escort-0.1.0.feature.zip --key ~/.config/subspace-foundation/feature-signing.key -o features/foundation.escort-0.1.0.feature.sig
   oss-pack feature sign dist/features/files/foundation.voice-menu-1.0.0.feature.zip --key ~/.config/subspace-foundation/feature-signing.key -o features/foundation.voice-menu-1.0.0.feature.sig
   ```

   In general: `oss-pack feature sign dist/features/files/<id>-<version>.feature.zip --key <key file> -o features/<id>-<version>.feature.sig`.
4. **Publish them:** put the public key in `[feature_catalogue] keys` in `sources.toml` (the first
   time only), rename each signed candidate's `[[feature_candidates]]` to `[[features]]` (a
   [pack-only candidate](#pack-only-candidates) has no entry to rename), and commit the `.sig`
   files, `.pack.sig` included, with those changes. A normal build (`python3 build.py`) must then pass:
   it checks every signature against the keys.
5. **Zones trust the same public key** in `[Features] Keys` (the zone-link spec). The server's
   default configuration ships it, so a new key also goes there.

A `.sig` holds only the public key and the signature, so committing it is safe.
