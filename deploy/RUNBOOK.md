# Deploying the website

The site is static: `python3 build.py` writes everything to `dist/`, and Caddy serves that
folder on its own subdomain. Nothing runs on the server but Caddy.

**Deploy only when a maintainer says so**, and only a commit whose `ci` check is green on `main`.

## Layout on the server

```
/srv/oss-website/
  releases/<commit>/     one folder per deployed commit (the contents of dist/)
  current -> releases/<commit>
```

Caddy serves `/srv/oss-website/current` (see `Caddyfile.snippet`), so a deploy and a rollback
are each one symlink swap, and the old release stays on disk until it is pruned.

## First time

1. Point the subdomain's DNS (A/AAAA) at the server. Caddy gets the certificate itself on the
   first request once DNS resolves.
2. Create the folders, owned by the deploy user, readable by Caddy:
   `sudo mkdir -p /srv/oss-website/releases && sudo chown -R <deploy-user>: /srv/oss-website`.
3. Add `Caddyfile.snippet` to the Caddyfile with the real subdomain, then
   `caddy validate --config /etc/caddy/Caddyfile` and `sudo systemctl reload caddy`.
   Until the first release exists the subdomain answers 404.

## Each deploy

On a machine with the repository (or from the `site` artifact of the green CI run on `main`):

```sh
git switch main && git pull --ff-only
c=$(git rev-parse --short=12 HEAD)
gh run list -R subspace-foundation/website --branch main --commit "$(git rev-parse HEAD)" --workflow CI --json conclusion -q '.[0].conclusion'   # must say success
python3 -m unittest discover -s tests && python3 build.py
rsync -a --delete dist/ <server>:/srv/oss-website/releases/$c/
ssh <server> "ln -sfn releases/$c /srv/oss-website/current.new && mv -T /srv/oss-website/current.new /srv/oss-website/current"
```

`mv -T` replaces the link in one step, so no request sees a half-copied site. No Caddy reload
is needed for a new release.

The pack creator's live stage needs the client's browser build in the release: the CI artifact
has it (`create/client/`). A build made by hand has it only with `--client-web <dir>`, where
`<dir>` is oss-client's `web/build.sh` output at the `[oss_pack]` rev in `sources.toml` (see
oss-client's `web/README.md`). Without it the stage shows its sketch and says so.

The first release with the live stage also needs the server's Caddyfile updated from
`Caddyfile.snippet`. The creator's pages (`/create/*`) get their own CSP with `'wasm-unsafe-eval'`,
and every other page keeps the old one. Then `caddy validate` and reload, as on the first deploy.

Check it:

```sh
curl -sI https://<subdomain>/ | head -1                           # 200
curl -s  https://<subdomain>/packs/packs.json | python3 -m json.tool | head
curl -sI https://<subdomain>/packs/files/<pack_id>-<version>.zip  # 200, application/zip
curl -sI https://<subdomain>/create/client/pkg/oss_client_bg.wasm  # 200, application/wasm
```

and compare one download's SHA-256 with the one shown on the Packs page.

## Admin pages

The text of the admin-only pages is in `admin-pages/` (today one page, `running-the-site.html`).
It is never in `dist/`: the build makes only a shell at `/settings/<page>/`, which is the 404
page, and the build fails if the text turns up in any built file. The site service serves the text to
signed-in admins (`GET /api/admin/pages/<page>`; site-service `docs/api.md`, "Admins"), and
`static/admin.js` puts it in place.

With each deploy, copy the folder to where the site service reads it (its `SITE_ADMIN_PAGES`
setting), outside the site's folder, so Caddy never serves it:

```sh
rsync -a --delete admin-pages/ <server>:<SITE_ADMIN_PAGES>/
```

The service reads a page on each request, so no restart is needed. Who is an admin is set only
in the service's admin file (`SITE_ADMINS`). Check it signed out: `/settings/running-the-site/`
shows the 404 page, and `curl -s https://<subdomain>/api/admin/pages/running-the-site` is the same
`not_found` answer as `/api/no-such-path`.

## Roll back

```sh
ssh <server> "ls -t /srv/oss-website/releases"        # pick the previous commit
ssh <server> "ln -sfn releases/<previous> /srv/oss-website/current.new && mv -T /srv/oss-website/current.new /srv/oss-website/current"
```

## Prune

Keep the last five releases: `ls -t releases | tail -n +6` lists the ones that can go, never
the one `current` points at.

## Updating the pack list

The Packs page shows the pack zips at the revisions pinned in `sources.toml`. To publish newer
packs, raise `rev` in a pull request; CI builds against it and fails if any zip is broken.
Then deploy as above.
