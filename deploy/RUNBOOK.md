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

Check it:

```sh
curl -sI https://<subdomain>/ | head -1                           # 200
curl -s  https://<subdomain>/packs/packs.json | python3 -m json.tool | head
curl -sI https://<subdomain>/packs/files/<pack_id>-<version>.zip  # 200, application/zip
```

and compare one download's SHA-256 with the one shown on the Packs page.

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
