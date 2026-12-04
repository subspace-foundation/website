# Open SubSpace website

The website for [Open SubSpace](https://github.com/subspace-foundation): what it is, the list of
packs a zone can offer, and links to the docs for making them. It is a static site with no
accounts, no tracking and no requests to other sites.

## Build

```sh
python3 build.py            # fetches the pinned pack sources, writes dist/
python3 -m http.server -d dist 8000
```

Python 3.11 or newer, standard library only. `--source DIR` reads the packs from a local checkout
instead of fetching them (for example `--source ../oss-client`).

## How the pack list is made

`sources.toml` pins each source of packs to a commit. The build reads every pack zip there,
checks it the way a client does (manifest fields, every file listed in `[files]` with the right
SHA-256), and lists it with its name, description, version, size, contents, licence and hash.
The download is the exact zip, named `<pack_id>-<version>.zip` as the pack format says. A pack
that fails a check stops the build, so the site never offers a pack a client would refuse.
`/packs/packs.json` has the same list for tools.

## Layout

| Path | What |
|---|---|
| `build.py` | the whole build |
| `sources.toml` | where the packs come from, pinned |
| `templates/` | page templates (`$name` placeholders) |
| `static/` | stylesheet and icon, copied as they are |
| `tests/` | `python3 -m unittest discover -s tests` |
| `deploy/` | Caddy snippet and runbook for serving it on a subdomain |

## Licence

MIT, see [LICENSE](LICENSE). Packs listed on the site keep their own licences, shown with each.
