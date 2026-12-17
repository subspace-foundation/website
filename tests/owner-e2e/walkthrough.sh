#!/usr/bin/env bash
# walkthrough.sh - the arena owner's whole path, end to end, on a scratch stack on this machine:
# the Hub built from this checkout, site-service, an oss-server zone set up as the test-zone
# installer sets up a zone with owned arenas on the central biller, and headless clients.
#
#   tests/owner-e2e/walkthrough.sh --bin DIR --oss-server DIR --oss-client DIR [options] [workdir]
#
#   --bin DIR          oss-server, site-service, oss-bot, oss-pack and oss-client, built (cargo build
#                      --release); the hud step runs oss-client, so it needs a display
#   --oss-server DIR   an oss-server checkout (deploy/test-zone/prepare-zone.sh)
#   --oss-client DIR   an oss-client checkout (examples/ and packs/: the zone's packs, the CTF HUD;
#                      assets/classic: the game graphics oss-client draws with)
#   --hub DIR          a built Hub (build.py --out); default: build this checkout into <workdir>/dist
#   --chrome PATH      Chrome or Chromium (default: Google Chrome's usual place on a Mac, or
#                      chromium / google-chrome on the PATH)
#   --work-around LIST known blockers to step past, comma-separated, each only on this scratch zone:
#                        features-module  no longer needed: zone_setup.py loads `features`, as the
#                                         test-zone installer does now (dare-zone#115); kept as a no-op
#                        example-modules  move --init-zone's lua/ctf and lua/hold-base aside (O2)
#                        hud-pack         nothing now: Capture the flag brings its own HUD pack (kept so older
#                                         command lines still run)
#                      Without them the run stops at the first one it meets and names it.
#   --bundles public|local
#                      where the zone's bundles come from. public (the default): the signed ones on
#                      subspacefoundation.com. local: the ones this checkout builds, the unsigned
#                      candidates too, served by the local Hub and signed with a scratch key made for
#                      the run, which only this scratch zone trusts. The secret half is deleted once
#                      the bundles are signed. Then the hud step checks the real HUDs of Capture the
#                      flag, Escort and Hold the base, each layout, from what oss-bot --draw-log says
#                      they draw, and the look steps add the look fixture (look-fixture/), set its
#                      look in the Look editor and check it in the zone's store and the real client
#   --catalogue public|FILE
#                      the feature catalogue (features.json) for the site and the pages, in place of
#                      the built Hub's: `public` is the one subspacefoundation.com publishes now. The
#                      zone can install only bundles published there, so this tests the pages of this
#                      checkout with the bundles that are live (not with --bundles local)
#   --keep             leave the stack running at the end (it prints how to stop it)
#   workdir            default $TMPDIR/owner-e2e, made afresh
#
# Accounts are made for the run, with random passwords kept in <workdir>/secrets (0600). It
# never talks to a real zone or a real account. With --bundles public the zone fetches the
# Foundation's signed bundles from the public site (https://subspacefoundation.com, read only); it
# never uses the Foundation's signing key, which only the maintainer holds.
#
# Each step prints "ok <step>: ..." or "FAIL <step>: ...", then a summary. It exits 0 only if
# every step passed.
set -euo pipefail

usage() { sed -n '2,/^set -euo/p' "$0" | sed -e '$d' -e 's/^# \{0,1\}//'; }
die() { printf 'walkthrough: %s\n' "$*" >&2; exit 2; }
say() { printf '== %s\n' "$*"; }

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
bin='' osss='' ossc='' hub='' chrome='' around='' catalogue='' bundles=public keep=0 work=''
while [ $# -gt 0 ]; do
	case $1 in
	--bin) bin=${2:?}; shift ;;
	--oss-server) osss=${2:?}; shift ;;
	--oss-client) ossc=${2:?}; shift ;;
	--hub) hub=${2:?}; shift ;;
	--chrome) chrome=${2:?}; shift ;;
	--work-around) around=${2:?}; shift ;;
	--catalogue) catalogue=${2:?}; shift ;;
	--bundles) bundles=${2:?}; shift ;;
	--keep) keep=1 ;;
	-h | --help) usage; exit 0 ;;
	-*) die "unknown option $1 (see --help)" ;;
	*) work=$1 ;;
	esac
	shift
done
[ -n "$bin" ] && [ -n "$osss" ] && [ -n "$ossc" ] || die "--bin, --oss-server and --oss-client are needed (see --help)"
bin=$(cd "$bin" && pwd)
for b in oss-server site-service oss-bot oss-pack oss-client; do [ -x "$bin/$b" ] || die "no $b in $bin"; done
[ -x "$osss/deploy/test-zone/prepare-zone.sh" ] || die "no deploy/test-zone/prepare-zone.sh in $osss"
[ -d "$ossc/examples" ] || die "no examples/ in $ossc"
if [ -z "$chrome" ]; then
	for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "$(command -v chromium || true)" "$(command -v google-chrome || true)"; do
		[ -n "$c" ] && [ -x "$c" ] && { chrome=$c; break; }
	done
fi
[ -n "$chrome" ] || die "no Chrome found (--chrome)"
for t in caddy node python3 curl openssl; do command -v "$t" >/dev/null || die "needs $t"; done
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' || die "needs node 22 or newer"
case ",$around," in *,features-module,*|*,example-modules,*|*,hud-pack,*|,,) ;; *) die "unknown --work-around in $around" ;; esac
has() { case ",$around," in *",$1,"*) return 0 ;; esac; return 1; }
case $bundles in
public) ;;
local)
	[ -z "$hub" ] || die "--bundles local builds the Hub itself (no --hub)"
	[ -z "$catalogue" ] || die "--bundles local serves the catalogue it builds (no --catalogue)"
	;;
*) die "--bundles is public or local, not $bundles" ;;
esac

work=${work:-${TMPDIR:-/tmp}/owner-e2e}
rm -rf "$work"
mkdir -p "$work/secrets" "$work/packs" "$work/site"
chmod 700 "$work/secrets"
work=$(cd "$work" && pwd)
HUB_PORT=${OWNER_E2E_HUB_PORT:-8490} SITE_PORT=${OWNER_E2E_SITE_PORT:-8491}
BILLER_PORT=${OWNER_E2E_BILLER_PORT:-1851} ZONE_PORT=${OWNER_E2E_ZONE_PORT:-5470}
origin=http://localhost:$HUB_PORT
arena=ownerwalk owner="E2E Owner" player="E2E Player" staff="E2E Staff"
for who in owner player staff; do openssl rand -hex 10 >"$work/secrets/$who.pw"; done

pids=()
# The scratch key's secret half (--bundles local) lives only until the bundles are signed.
scratch_key=$work/secrets/scratch.key
stop() { rm -f "$scratch_key"; for p in "${pids[@]+"${pids[@]}"}"; do kill "$p" 2>/dev/null || true; done; }
if [ "$keep" = 0 ]; then trap stop EXIT; else trap 'rm -f "$scratch_key"' EXIT; fi
trap 'exit 130' INT TERM
wait_for() { # <log> <text> <what> <pid>
	for _ in $(seq 1 200); do
		grep -q -- "$2" "$1" 2>/dev/null && return 0
		kill -0 "$4" 2>/dev/null || die "$3 stopped at start (see $1)"
		sleep 0.1
	done
	die "$3 did not start in 20 s (see $1)"
}
results=()
step() { printf '%s\n' "$1"; results+=("$1"); }
finish() {
	echo
	say "summary"
	local bad=0
	for r in "${results[@]+"${results[@]}"}"; do case $r in FAIL*) bad=1 ;; esac; printf '%s\n' "$r" | head -n 1; done
	[ -n "$around" ] && echo "work-arounds used: $around"
	echo "logs and pages: $work"
	if [ "$keep" = 1 ]; then echo "the stack keeps running: kill ${pids[*]}"; fi
	exit $bad
}

# --- the Hub
if [ -z "$hub" ]; then
	unsigned=()
	[ "$bundles" = local ] && unsigned=(--unsigned)
	say "building the Hub from $repo${unsigned[*]+ (${unsigned[*]})}"
	python3 "$repo/build.py" --out "$work/dist" --oss-pack "$bin/oss-pack" --require-oss-pack "${unsigned[@]+"${unsigned[@]}"}" \
		>"$work/build.log" 2>&1 || die "the Hub didn't build (see $work/build.log)"
	hub=$work/dist
fi
zone_keys=()
if [ "$bundles" = local ]; then
	python3 "$here/look_fixture.py" "$hub" --origin "$origin" --oss-pack "$bin/oss-pack" --work "$work" \
		|| die "couldn't add the look fixture to the Hub"
	say "signing the Hub's bundles with a scratch key"
	scratch_pub=$("$bin/oss-pack" feature keygen "$scratch_key" | sed -n 's/^ *public key: *\([0-9a-f]\{64\}\)$/\1/p')
	[ -n "$scratch_pub" ] || die "oss-pack feature keygen gave no public key"
	python3 "$here/local_bundles.py" "$hub" --origin "$origin" --key "$scratch_key" --public "$scratch_pub" \
		--oss-pack "$bin/oss-pack" || die "couldn't sign the Hub's bundles"
	rm -f "$scratch_key"
	echo "   the scratch key's secret half is deleted; the zone trusts only $scratch_pub"
	zone_keys=(--sources "$origin" --key "$scratch_pub" --owner-extra example.look-race)
fi
[ -f "$hub/features/features.json" ] || die "$hub has no features/features.json"
cat_dir=$hub
if [ -n "$catalogue" ]; then
	cat_dir=$work/catalogue
	mkdir -p "$cat_dir/features"
	if [ "$catalogue" = public ]; then
		curl -sf https://subspacefoundation.com/features/features.json -o "$cat_dir/features/features.json" \
			|| die "couldn't fetch the public features.json"
	else
		cp "$catalogue" "$cat_dir/features/features.json"
	fi
	python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$cat_dir/features/features.json" || die "$catalogue is not JSON"
	echo "   the catalogue: $catalogue, in place of the built Hub's"
fi

# --- site-service, behind Caddy on the Hub's origin, with its central biller
say "site-service on $origin (biller on UDP 127.0.0.1:$BILLER_PORT)"
export SITE_LISTEN=127.0.0.1:$SITE_PORT SITE_DATABASE=$work/site/site.db SITE_PUBLIC_ORIGIN=$origin SITE_COOKIE_SECURE=0
export SITE_MAIL=outbox:$work/site/outbox SITE_MAIL_FROM=site@example.test SITE_FEATURES=$cat_dir/features/features.json
export SITE_TRUST_PROXY=1 SITE_BILLER_LISTEN=127.0.0.1:$BILLER_PORT
SITE_LINK_KEY=$(openssl rand -hex 32); export SITE_LINK_KEY
"$bin/site-service" biller-zone trust owner-e2e 2>&1 | sed -n 's/.*Password = *//p' >"$work/secrets/biller.pw"
[ -s "$work/secrets/biller.pw" ] || die "site-service biller-zone trust gave no password"
"$bin/site-service" >"$work/site.log" 2>&1 &
site_pid=$!; pids+=("$site_pid")
wait_for "$work/site.log" "listening on" "site-service" "$site_pid"
cat >"$work/Caddyfile" <<EOF
{
	admin off
	auto_https off
}
http://localhost:$HUB_PORT {
	@api path /api/* /link/* /u/*
	handle @api {
		reverse_proxy 127.0.0.1:$SITE_PORT {
			flush_interval -1
		}
	}
	handle /features/features.json {
		root * $cat_dir
		file_server
	}
	handle {
		root * $hub
		file_server
	}
}
EOF
caddy run --config "$work/Caddyfile" --adapter caddyfile >"$work/caddy.log" 2>&1 &
caddy_pid=$!; pids+=("$caddy_pid")
for _ in $(seq 1 100); do curl -sf "$origin/api/health" >/dev/null && break; sleep 0.1; done
curl -sf "$origin/api/health" >/dev/null || die "the Hub doesn't answer on $origin (see $work/caddy.log)"

# the staff account and the code that links the zone (made through the API: not the owner's path)
jar=$work/secrets/staff.cookies
post() { curl -sf -b "$1" -c "$1" -H "Origin: $origin" -H 'Content-Type: application/json' -d "$3" "$origin$2"; }
post "$jar" /api/accounts "{\"name\":\"$staff\",\"password\":\"$(cat "$work/secrets/staff.pw")\"}" >/dev/null || die "couldn't make the staff account"
post "$jar" /api/accounts "{\"name\":\"$player\",\"password\":\"$(cat "$work/secrets/player.pw")\"}" >/dev/null || die "couldn't make the second player's account"
claim=$(post "$jar" /api/me/link-codes '{"kind":"claim"}' | python3 -c 'import json,sys; print(json.load(sys.stdin)["code"])')

# --- the zone: the test-zone kit, Wormhole's packs, then the installer's owned-arena config
say "zone on 127.0.0.1:$ZONE_PORT"
for p in time-trial hill big-ship lighting arena-clock chimes kill-streak zone-commands skins name-fx shop; do
	[ -f "$ossc/examples/$p.zip" ] && cp "$ossc/examples/$p.zip" "$work/packs/"
done
for p in voice-menu bots; do [ -f "$ossc/packs/$p.zip" ] && cp "$ossc/packs/$p.zip" "$work/packs/client-$p.zip"; done
"$osss/deploy/test-zone/prepare-zone.sh" --server "$bin/oss-server" --packs "$work/packs" --port "$ZONE_PORT" \
	--name "Owner walkthrough zone" "$work/zone" >"$work/prepare.log" 2>&1 || die "prepare-zone.sh failed (see $work/prepare.log)"
python3 "$here/zone_setup.py" "$work/zone" --site "ws://localhost:$HUB_PORT/link/v1" --claim "$claim" \
	--biller "127.0.0.1:$BILLER_PORT" --biller-password="$(cat "$work/secrets/biller.pw")" --staff "$staff" \
	"${zone_keys[@]+"${zone_keys[@]}"}"
if has example-modules; then
	mkdir -p "$work/zone-moved"
	for m in ctf hold-base; do [ -d "$work/zone/lua/$m" ] && mv "$work/zone/lua/$m" "$work/zone-moved/"; done
	echo "   work-around: lua/ctf and lua/hold-base moved to $work/zone-moved (O2)"
fi
start_zone() {
	(cd "$work/zone" && exec "$bin/oss-server" --zone "$work/zone" --bind "127.0.0.1:$ZONE_PORT") >>"$work/zone.log" 2>&1 &
	zone_pid=$!; pids+=("$zone_pid")
	wait_for "$work/zone.log" "link ready" "the zone's link to the site" "$zone_pid"
}
start_zone
grep -q "logged in to user database server" "$work/zone.log" || sleep 2
grep -q "logged in to user database server" "$work/zone.log" || die "the zone didn't log in to the site's biller (see $work/zone.log)"
step "ok   stack: Hub, site-service with its biller, and the zone linked to the site"

# --- the owner's pages, in headless Chrome
look_flag=''
[ "$bundles" = local ] && look_flag=--look
bind_cmd="OSS_BOT_PASSWORD=\$(cat '$work/secrets/owner.pw') '$bin/oss-bot' --server 127.0.0.1:$ZONE_PORT --name '$owner' --no-extensions --chat \"?link \$CODE\" --duration 6 2>&1"
say "the owner's pages"
set +e
node "$here/drive.mjs" --hub "$origin" --work "$work" --chrome "$chrome" --name "$owner" \
	--password "$(cat "$work/secrets/owner.pw")" --arena "$arena" --bind-cmd "$bind_cmd" --layout big-score \
	${look_flag:+"$look_flag"} | tee "$work/drive.log"
drove=${PIPESTATUS[0]}
set -e
while IFS= read -r l; do case $l in ok*|FAIL*) results+=("$l") ;; esac; done <"$work/drive.log"
left=$(grep -c "a catalogue entry is left out" "$work/site.log" || true)
if [ "$bundles" = local ] && [ "${left:-0}" -gt 0 ]; then
	step "FAIL catalogue-urls: site-service left out $left catalogue entries. Known: it takes only https:// bundle urls, and the local Hub serves http://localhost (draft S2, site-service; use a site-service with the fix through --bin)"
fi
[ "$drove" = 0 ] || finish

zid=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["zone"])' "$work/drive.json")
ojar=$work/secrets/owner.cookies
post "$ojar" /api/sessions "{\"login\":\"$owner\",\"password\":\"$(cat "$work/secrets/owner.pw")\"}" >/dev/null

# --- what the zone now has
say "the zone's settings"
python3 - "$work" "$arena" >"$work/zone-check.txt" <<'EOF'
import json, re, sys
from pathlib import Path
work, arena = Path(sys.argv[1]), sys.argv[2]
d = json.loads((work / "drive.json").read_text())
adir = work / "zone" / "arenas" / arena
conf = (adir / "arena.conf").read_text("latin-1")
# what the owner set is in owner.conf, which arena.conf #includes (arenaown)
owner = (adir / "owner.conf").read_text("latin-1") if (adir / "owner.conf").is_file() else ""
def val(key, text=None):
    m = re.search(rf"^\s*{re.escape(key)}\s*=\s*(.*?)\s*$", conf if text is None else text, re.M | re.I)
    return m.group(1) if m else None
bad = []
if "ctf" not in (val("Lua:Modules") or ""): bad.append(f"Lua:Modules is {val('Lua:Modules')!r}")
for k, want in (("ctf:BaseA", d["baseA"]), ("ctf:BaseB", d["baseB"])):
    if val(k) != want: bad.append(f"{k} is {val(k)!r}, the page placed {want!r}")
for k, v in d["spawns"].items():
    got = val(f"Spawn:{k}", owner)
    if got != v: bad.append(f"Spawn:{k} is {got!r}, the page placed {v!r}")
store = work / "zone" / "data" / "packsettings" / arena / "foundation%2ectf-hud.settings"
layout = None
if store.is_file():
    m = re.search(rb"feature\.layout[\x00-\x1f]+([a-z0-9-]+)", store.read_bytes())
    layout = m.group(1).decode() if m else None
if layout != d["layout"]: bad.append(f"the CTF HUD's store has feature.layout {layout!r}, the page picked {d['layout']!r}")
if bad:
    print("FAIL zone: " + "; ".join(bad))
else:
    print(f"ok   zone: {arena} runs ctf with both bases and both spawns as placed; the store has feature.layout = {layout}")
EOF
step "$(cat "$work/zone-check.txt")"

if has hud-pack; then
	echo "   work-around hud-pack: nothing to do; Capture the flag brings its own HUD pack, foundation.ctf-hud"
fi

# --- a client enters: the mode runs, and the HUD draws
say "in game"
export OWNER_E2E_BIN=$bin
OSS_BOT_PASSWORD=$(cat "$work/secrets/player.pw") "$bin/oss-bot" --server "127.0.0.1:$ZONE_PORT" --name "$player" --arena "$arena" --ship 2 --duration 14 >"$work/game-mate.log" 2>&1 &
mate=$!
sleep 1
OSS_BOT_PASSWORD=$(cat "$work/secrets/owner.pw") RUST_LOG=debug "$bin/oss-bot" --server "127.0.0.1:$ZONE_PORT" --name "$owner" --arena "$arena" \
	--ship 1 --duration 12 --pack-cache "$work/game-packs" >"$work/game.log" 2>&1 || true
wait "$mate" 2>/dev/null || true
if grep -q "Capture the flag: Red (freq 0) against Blue (freq 1)" "$work/game.log"; then
	step "ok   mode: the ctf module greets players in $arena"
else
	step "FAIL mode: no greeting from the ctf module in $arena (see $work/game.log)"
fi
huds=$(sed -n 's/.*pack \(foundation\.[a-z-]*hud\) draws.*/\1/p' "$work/game.log" | sort -u | tr '\n' ' ')
if grep -q "pack foundation.ctf-hud draws" "$work/game.log"; then
	step "ok   ctf-hud: the CTF HUD draws in $arena"
elif refused=$(sed -n 's/.*pack foundation\.ctf-hud \([0-9.]* is \)\{0,1\}inactive: //p' "$work/game.log" | head -n 1) && [ -n "$refused" ]; then
	step "FAIL ctf-hud: oss-bot was refused the CTF HUD in $arena: $refused (see $work/game.log)"
elif grep -q "pack foundation.ctf-hud [0-9.]* ready" "$work/game.log"; then
	step "FAIL ctf-hud: oss-bot loaded the CTF HUD in $arena, but it never drew; HUDs that drew: ${huds:-none} (see $work/game.log)"
else
	step "FAIL ctf-hud: oss-bot never loaded the CTF HUD in $arena; HUDs that drew: ${huds:-none}. Known: an oss-bot or oss-client built before oss-client#516 offers pack script API 1, so the zone serves it none of the API 2 packs, its HUDs among them: build --bin from oss-client main (see $work/game.log)"
fi
served=$(sed -n 's/.*pack foundation\.ctf-hud \([0-9.]*\) ready.*/\1/p' "$work/game.log" | tail -n 1)
newer() { [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -n 1)" = "$2" ]; }
if [ -z "$served" ]; then
	step "FAIL hud-version: the zone served no CTF HUD in $arena, so its version is unknown (ctf-hud says why; see $work/game.log)"
elif newer "$served" 1.1.2; then
	step "ok   hud-version: the zone serves CTF HUD $served, which reads feature.layout"
else
	step "FAIL hud-version: the zone serves CTF HUD $served, which reads 'layout', not 'feature.layout', so it always draws classic. Known: Capture the flag 0.2.0 ships it (oss-client#358, fixed in 1.1.2, which Capture the flag 0.2.1 ships)"
fi
set +e
OWNER_E2E_BUNDLES=$bundles OWNER_E2E_OSSC=$ossc OWNER_E2E_MATE=$player OWNER_E2E_MATE_PW=$work/secrets/player.pw "$here/hud_check.sh" "$work" "127.0.0.1:$ZONE_PORT" "$arena" "$owner" "$work/secrets/owner.pw" \
	"$origin/api/me/zones/$zid/ops" "$ojar" | tee "$work/hud.log"
set -e
while IFS= read -r l; do case $l in ok*|FAIL*) results+=("$l") ;; esac; done <"$work/hud.log"

# --- the look the owner applied (drive.mjs's look step): in the zone's store, and in the real client
if [ "$bundles" = local ]; then
	say "the look"
	set +e
	OWNER_E2E_OSSC=$ossc "$here/look_check.sh" "$work" "127.0.0.1:$ZONE_PORT" "$arena" "$owner" "$work/secrets/owner.pw" \
		| tee "$work/look.log"
	set -e
	while IFS= read -r l; do case $l in ok*|FAIL*) results+=("$l") ;; esac; done <"$work/look.log"
	for s in look-zone look-client; do
		grep -Eq "^(ok   |FAIL )$s:" "$work/look.log" || step "FAIL $s: look_check.sh stopped before this step (see $work/look.log)"
	done
else
	echo "   the look steps need --bundles local: the look fixture is signed with the run's scratch key"
fi
finish
