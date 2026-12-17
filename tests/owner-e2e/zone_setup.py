"""Turn a zone made by oss-server's deploy/test-zone/prepare-zone.sh into the walkthrough's zone.

Its config is the one dare-zone's deploy/remote-install-test-zone.sh writes on a zone that uses
the central biller with owned arenas:
- billing_ssc in place of auth_file: the local site service's biller checks passwords, so a
  site account logs in to the zone with its own password;
- zonelink and arenaown, and features before lua (the features store, which installs the site's
  features, then the Lua runner for their modules), [ZoneLink] Site (the local site, ws:// to loopback), its Scopes and the
  claim code that links the zone;
- [Arenas], with the policy, owner writes, OwnerSettings and team spawns;
- [Features] OwnerMay = listed, with the same OwnerList and the Foundation's key. With --key the
  zone trusts that key alone, and --sources sets where it fetches bundles: the walkthrough's
  --bundles local gives a scratch key made for the run and the local Hub, and --owner-extra adds
  its look fixture to OwnerList;
- staff.conf: the staff test name is sysop. sysop gets zonelink_features and zonelink_arenas.

  python3 zone_setup.py <zone dir> --site ws://localhost:8490/link/v1 --claim CODE \
      --biller 127.0.0.1:1851 --biller-password PW --staff NAME \
      [--sources http://localhost:8490 --key <64 hex digits>]

It writes only test config for a zone made for this run. Nothing here is for a real zone.
"""

import argparse
import re
from pathlib import Path

SHIPS = ["Warbird", "Javelin", "Spider", "Leviathan", "Terrier", "Weasel", "Lancaster", "Shark"]
PRIZES = ["QuickCharge", "Energy", "Rotation", "Stealth", "Cloak", "XRadar", "Warp", "Gun", "Bomb",
          "BouncingBullets", "Thruster", "TopSpeed", "Recharge", "Glue", "MultiFire", "Proximity",
          "AllWeapons", "Shields", "Shrapnel", "AntiWarp", "Repel", "Burst", "Decoy", "Thor",
          "MultiPrize", "Brick", "Rocket", "Portal"]
OWNER_LIST = ["foundation.ctf", "foundation.hold-base", "foundation.escort", "foundation.time-trial"]
FOUNDATION_KEY = "acdb59af9c06a1dff83ebb60cc0e84ea889315a8454078b15c985de3b0d80aad"


def owner_settings():
    s = [f"{ship}:{k} int {lo} {hi}" for ship in SHIPS for k, lo, hi in (
        ("InitialSpeed", 0, 6000), ("MaximumSpeed", 0, 8000), ("InitialEnergy", 100, 5000),
        ("MaximumEnergy", 100, 5000), ("InitialBounty", 0, 1000))]
    s += [f"PrizeWeight:{p} int 0 1000" for p in PRIZES]
    s += ["Door:DoorMode int -2 255"]
    s += [f"Spawn:Team{t}-{k} int 0 {hi}" for t in range(4) for k, hi in (("X", 1023), ("Y", 1023), ("Radius", 50))]
    return ", ".join(s)


def set_keys(lines, section, pairs):
    """Sets each key in [section], adding the section at the end if missing."""
    want = section.lower()
    start = end = None
    for i, line in enumerate(lines):
        m = re.match(r"^\s*\[\s*([^\]]*?)\s*\]", line)
        if m:
            if start is not None and end is None:
                end = i
            if m.group(1).strip().lower() == want and start is None:
                start = i
    if start is None:
        lines += ["", f"[{section}]"]
        start, end = len(lines) - 1, len(lines)
    elif end is None:
        end = len(lines)
    for key, value in pairs:
        hit = next((i for i in range(start + 1, end)
                    if (t := lines[i].strip()) and t[0] not in ";#" and "=" in t
                    and t.split("=", 1)[0].strip().lower() == key.lower()), None)
        if hit is None:
            lines.insert(end, f"{key} = {value}")
            end += 1
        else:
            lines[hit] = f"{key} = {value}"
    return lines


def add_caps(path, caps):
    text = path.read_text("latin-1") if path.exists() else ""
    have = {l.strip() for l in text.splitlines() if l.strip() and l.strip()[0] not in ";#"}
    add = [c for c in caps if c not in have]
    if add:
        path.write_text(text.rstrip("\n") + "\n" + "\n".join(add) + "\n", "latin-1")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("zone", type=Path)
    ap.add_argument("--site", required=True)
    ap.add_argument("--claim", required=True)
    ap.add_argument("--biller", required=True, help="host:port")
    ap.add_argument("--biller-password", required=True)
    ap.add_argument("--staff", required=True)
    ap.add_argument("--name", default="Owner walkthrough zone")
    ap.add_argument("--sources", default="https://subspacefoundation.com",
                    help="[Features] Sources: where the zone fetches bundles")
    ap.add_argument("--key", default=FOUNDATION_KEY, help="[Features] Keys: the one key the zone trusts")
    ap.add_argument("--owner-extra", action="append", default=[],
                    help="another bundle id for OwnerList (the walkthrough's look fixture, with --bundles local)")
    a = ap.parse_args()
    if not re.fullmatch(r"[0-9a-f]{64}", a.key):
        raise SystemExit("zone_setup: --key must be 64 lower-case hex digits")
    z = a.zone

    mods = z / "conf/modules.conf"
    m = mods.read_text("latin-1").split("\n")
    active = [l.strip() for l in m if l.strip() and l.strip()[0] not in ";#"]
    if "billing_ssc" not in active:
        at = [i for i, l in enumerate(m) if l.strip() == "auth_file"]
        if len(at) != 1:
            raise SystemExit("zone_setup: conf/modules.conf has no single auth_file line")
        m[at[0]] = "billing_ssc"
    for mod in ("zonelink", "arenaown"):
        if mod not in active:
            while m and m[-1] == "":
                m.pop()
            m += [mod, ""]
    if "features" not in active:
        at = [i for i, l in enumerate(m) if l.strip() == "lua"]
        if at:
            m.insert(at[0], "features")
        else:
            while m and m[-1] == "":
                m.pop()
            m += ["features", "lua", ""]
    mods.write_text("\n".join(m), "latin-1")

    host, port = a.biller.rsplit(":", 1)
    gpath = z / "conf/global.conf"
    g = gpath.read_text("latin-1").split("\n")
    g = set_keys(g, "Billing", [("IP", host), ("Port", port), ("Password", a.biller_password), ("ServerName", a.name)])
    g = set_keys(g, "ZoneLink", [("Site", a.site), ("Scopes", "read, features, arenas"), ("Claim", a.claim)])
    g = set_keys(g, "Arenas", [("Mode", "auto"), ("PerPlayer", "1"), ("PerDay", "5"), ("Templates", "default"),
                               ("ArchiveAfterDays", "30"), ("OwnerWrites", "settings, map, files, pack, bots"),
                               ("OwnerSettings", owner_settings()), ("Sources", "https://subspacefoundation.com"),
                               ("OwnerControls", "privacy, restart, messages")])
    g = set_keys(g, "Features", [("OwnerMay", "listed"), ("OwnerList", ", ".join(OWNER_LIST + a.owner_extra)),
                               ("Sources", a.sources), ("Keys", a.key)])
    gpath.write_text("\n".join(g), "latin-1")

    staff = z / "conf/staff.conf"
    s = staff.read_text("latin-1").split("\n") if staff.exists() else []
    s = set_keys(s, "(global)", [(a.staff, "sysop")])
    while s and s[-1] == "":
        s.pop()
    staff.write_text("\n".join(s) + "\n", "latin-1")

    add_caps(z / "conf/groupdef.dir/sysop", ["zonelink_link", "zonelink_zone", "cmd_unlink", "zonelink_features", "zonelink_arenas"])
    add_caps(z / "conf/groupdef.dir/default", ["cmd_link"])


if __name__ == "__main__":
    main()
