# data/

`oss-server-settings.tsv` is a copy of oss-server's setting descriptions, its cfghelp module's list
(`crates/oss-server/src/modules/cfghelp/settings.tsv`), at the revision that `sources.toml`'s
`[oss_server_settings]` pins. oss-server makes it from the `cfghelp:` comments in the ASSS sources
(its `tools/extract-cfg-docs.py`). The game mode wizard's coverage test
(`tests/zones/mode-coverage.test.mjs`, website#377) reads it. It is not part of the built site.

It is third-party work under **GPL-2.0-or-later**, oss-server's and ASSS's licence, not this
repository's MIT licence (see `NOTICE.md` and `assets/PROVENANCE.json`, entry
`oss-server-settings`).

Never edit it by hand. To follow a newer oss-server:

1. Raise `rev` in `sources.toml`.
2. Copy the file again from that revision.
3. Set `sha256` to the new copy's checksum.

CI compares the copy with oss-server at `rev`. `tests/test_oss_server_settings.py` checks the
checksum, and the coverage test then names any new arena setting to place.
