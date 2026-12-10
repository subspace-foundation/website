The signatures of the official feature bundles, one `<id>-<version>.feature.sig` per bundle
`sources.toml` lists. The build makes each bundle from its pinned source and checks its
signature here against `[feature_catalogue] keys`; a bundle without one stops the build.

A bundle builds byte for byte the same each time, so a signature made once stays good. To add a
bundle or a new version, build the site with `--unsigned`, sign the bundle it wrote with
`oss-pack feature sign dist/features/files/<id>-<version>.feature.zip --key <key file>`, and
commit the `.sig` here. The secret key never comes near this repository.
