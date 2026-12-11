# client_check.sh - sourced by hud_check.sh: does the real game client get the layout just set?
#
# Needs: work, zone, arena, owner, owner_pw, bin (oss-client in it) and OWNER_E2E_OSSC (an
# oss-client checkout, for assets/classic). Tests set OWNER_E2E_CLIENT to a stand-in client.

# client_check <feature> <layout>: the real client enters the arena in a ship and must report
# feature.layout=<layout>. Prints one line; returns 0 (got it), 1 (didn't) or 2 (skipped). Its
# HOME, cache and settings file are scratch ones in the work folder, so nothing of this machine's
# own client is read or written.
client=${OWNER_E2E_CLIENT:-$bin/oss-client}
client_skip=''
if [ ! -x "$client" ]; then
	client_skip="no oss-client in $bin"
elif [ -z "${OWNER_E2E_OSSC:-}" ] || [ ! -d "$OWNER_E2E_OSSC/assets/classic" ]; then
	client_skip="no oss-client checkout with assets/classic (OWNER_E2E_OSSC)"
fi
client_check() {
	local log=$work/hud-$1-$2.client.log png=$work/hud-$1-$2.client.png home=$work/client-home
	if [ -n "$client_skip" ]; then
		echo "     SKIP real client $1 $2: $client_skip"
		return 2
	fi
	mkdir -p "$home"
	[ -f "$home/oss-client.ini" ] || : >"$home/oss-client.ini"
	rm -f "$png"
	HOME=$home XDG_CACHE_HOME=$home/cache XDG_CONFIG_HOME=$home/config RUST_LOG=info \
		"$client" --server "$zone" --name "$owner" --password "$(cat "$owner_pw")" --arena "$arena" \
		--ship 1 --mute --no-intro --config "$home/oss-client.ini" --assets-dir "$OWNER_E2E_OSSC/assets/classic" \
		--screenshot "$png" --screenshot-at 12 --quit-at 20 >"$log" 2>&1 || true
	local got
	got=$(sed -n 's/.*pack settings for pack_idx [0-9]*: revision [0-9]*, [0-9]* key(s): .*feature\.layout=\([a-z-]*\).*/\1/p' "$log" | tail -n 1)
	if [ "$got" = "$2" ]; then
		echo "     real client $1 $2: oss-client gets feature.layout = $2 ($png)"
		return 0
	fi
	if ! grep -q 'pack settings for' "$log"; then
		local where="it reached the arena (screenshot taken), so it's older than oss-client#374 or dropped them"
		[ -f "$png" ] || where="and it took no screenshot, so it may never have got into the arena"
		echo "     FAIL real client $1 $2: oss-client logged no pack settings at all; $where ($log)"
	else
		echo "     FAIL real client $1 $2: oss-client got ${got:-no feature.layout}, wanted $2 ($log)"
	fi
	return 1
}
