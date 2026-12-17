"""The owner walkthrough's offline parts (tests/owner-e2e): the zone config it writes, and that its
scripts parse. The walkthrough itself needs a whole local stack and runs by hand (its README)."""

import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent / "owner-e2e"

MODULES = "\n".join(["; modules", "core", "auth_file", "cmdman", "lua", "webstatus", ""])
GLOBAL = "\n".join(["[Listen]", "Port = 5470", "", "[Features]", "Sources = https://subspacefoundation.com", ""])


def make_zone(root: Path) -> Path:
    z = root / "zone"
    (z / "conf/groupdef.dir").mkdir(parents=True)
    (z / "conf/modules.conf").write_text(MODULES)
    (z / "conf/global.conf").write_text(GLOBAL)
    (z / "conf/staff.conf").write_text("[GroupPasswords]\n\n[(global)]\n")
    (z / "conf/groupdef.dir/sysop").write_text("; sysop\nzonelink_link\n")
    (z / "conf/groupdef.dir/default").write_text("; default\n")
    return z


def setup(z: Path, *extra: str):
    return subprocess.run([sys.executable, str(HERE / "zone_setup.py"), str(z), "--site", "ws://localhost:8490/link/v1",
                           "--claim", "ABCD-EFGH", "--biller", "127.0.0.1:1851", "--biller-password", "pw",
                           "--staff", "E2E Staff", *extra], capture_output=True, text=True, check=False)


class ZoneSetup(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.z = make_zone(self.tmp)

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def test_writes_the_installers_config(self):
        r = setup(self.z)
        self.assertEqual(r.returncode, 0, r.stderr)
        mods = [l for l in (self.z / "conf/modules.conf").read_text().split("\n") if l and not l.startswith(";")]
        self.assertIn("billing_ssc", mods)
        self.assertNotIn("auth_file", mods)
        self.assertEqual(mods[-2:], ["zonelink", "arenaown"])
        # features before lua, as the test-zone installer loads them (dare-zone#115)
        self.assertEqual(mods.count("features"), 1)
        self.assertLess(mods.index("features"), mods.index("lua"))
        g = (self.z / "conf/global.conf").read_text()
        for line in ("Site = ws://localhost:8490/link/v1", "Scopes = read, features, arenas", "Claim = ABCD-EFGH",
                     "IP = 127.0.0.1", "Port = 1851", "Mode = auto", "OwnerMay = listed",
                     "OwnerList = foundation.ctf, foundation.hold-base, foundation.escort, foundation.time-trial"):
            self.assertIn(line, g)
        self.assertIn("Spawn:Team3-Radius int 0 50", g)
        self.assertIn("Port = 5470", g)  # [Listen] kept
        self.assertIn("E2E Staff = sysop", (self.z / "conf/staff.conf").read_text())
        sysop = (self.z / "conf/groupdef.dir/sysop").read_text().split()
        for cap in ("zonelink_link", "zonelink_zone", "cmd_unlink", "zonelink_features", "zonelink_arenas"):
            self.assertEqual(sysop.count(cap), 1, cap)
        self.assertIn("cmd_link", (self.z / "conf/groupdef.dir/default").read_text().split())

    def test_owner_extra_joins_the_owner_list(self):
        r = setup(self.z, "--owner-extra", "example.look-race")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("OwnerList = foundation.ctf, foundation.hold-base, foundation.escort, foundation.time-trial, "
                      "example.look-race", (self.z / "conf/global.conf").read_text())

    def test_twice_is_once(self):
        setup(self.z)
        first = {p: (self.z / p).read_text() for p in ("conf/modules.conf", "conf/global.conf", "conf/staff.conf",
                                                       "conf/groupdef.dir/sysop", "conf/groupdef.dir/default")}
        r = setup(self.z)
        self.assertEqual(r.returncode, 0, r.stderr)
        for p, text in first.items():
            self.assertEqual((self.z / p).read_text(), text, p)

    def test_trusts_the_foundation_key_by_default(self):
        setup(self.z)
        g = (self.z / "conf/global.conf").read_text()
        features = g[g.index("[Features]"):]
        self.assertIn("Keys = acdb59af9c06a1dff83ebb60cc0e84ea889315a8454078b15c985de3b0d80aad", features)
        self.assertIn("Sources = https://subspacefoundation.com", features)

    def test_a_scratch_key_is_the_only_key(self):
        """--bundles local: the zone fetches from the local Hub and trusts the scratch key alone."""
        r = setup(self.z, "--sources", "http://localhost:8490", "--key", "ab" * 32)
        self.assertEqual(r.returncode, 0, r.stderr)
        g = (self.z / "conf/global.conf").read_text()
        features = g[g.index("[Features]"):].split("\n[")[0]
        self.assertIn("Sources = http://localhost:8490", features)
        self.assertIn("Keys = " + "ab" * 32, features)
        self.assertNotIn("acdb59af", g)
        self.assertEqual(features.count("Keys ="), 1)
        self.assertEqual(features.count("Sources ="), 1)
        self.assertNotEqual(setup(self.z, "--key", "not-a-key").returncode, 0)

    def test_refuses_a_zone_without_one_auth_file(self):
        (self.z / "conf/modules.conf").write_text("core\nlua\n")
        r = setup(self.z)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("auth_file", r.stderr)


FAKE_OSS_PACK = """#!/bin/sh
# feature sign <bundle> --key <file> -o <sig>: writes a stand-in signature naming the bundle
[ "$1 $2" = "feature sign" ] && [ "$4" = --key ] && [ "$6" = -o ] || exit 9
[ -f "$5" ] || exit 8
printf 'sig of %s\\n' "$(basename "$3")" >"$7"
"""


class LocalBundles(unittest.TestCase):
    """local_bundles.py: every bundle signed with the scratch key, and features.json pointed at it."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.hub = self.tmp / "dist"
        files = self.hub / "features" / "files"
        files.mkdir(parents=True)
        for name in ("foundation.ctf-0.2.2.feature.zip", "foundation.escort-0.4.0.feature.zip"):
            (files / name).write_bytes(b"PK")
        (files / "README.txt").write_text("not a bundle")
        entry = lambda fid, v: {"id": fid, "version": v, "signature": "", "publisher_key": None,
                                "url": f"https://subspacefoundation.com/features/files/{fid}-{v}.feature.zip",
                                "versions": {"0.1.0": {"settings": []}}}
        (self.hub / "features" / "features.json").write_text(json.dumps(
            {"format": 1, "features": [entry("foundation.ctf", "0.2.2"), entry("foundation.escort", "0.4.0")]}))
        self.tool = self.tmp / "oss-pack"
        self.tool.write_text(FAKE_OSS_PACK)
        self.tool.chmod(0o755)
        self.key = self.tmp / "scratch.key"
        self.key.write_text("secret")
        os.chmod(self.key, stat.S_IRUSR | stat.S_IWUSR)

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_it(self, *extra, origin="http://localhost:8490"):
        return subprocess.run([sys.executable, str(HERE / "local_bundles.py"), str(self.hub), "--origin", origin,
                               "--key", str(self.key), "--public", "CD" * 32, "--oss-pack", str(self.tool), *extra],
                              capture_output=True, text=True, check=False)

    def test_signs_every_bundle_and_rewrites_features_json(self):
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stderr)
        doc = json.loads((self.hub / "features" / "features.json").read_text())
        for e in doc["features"]:
            name = f"{e['id']}-{e['version']}.feature.zip"
            self.assertEqual(e["url"], f"http://localhost:8490/features/files/{name}")
            self.assertEqual(e["signature"], f"sig of {name}\n")
            self.assertEqual(e["publisher_key"], "cd" * 32)
            self.assertEqual(e["versions"], {"0.1.0": {"settings": []}})
            self.assertTrue((self.hub / "features" / "files" / name.replace(".zip", ".sig")).is_file())
        self.assertIn("2 bundle(s) now at http://localhost:8490", r.stdout)

    def test_only_a_loopback_origin(self):
        for origin in ("https://subspacefoundation.com", "http://example.org", "http://localhost.example.org"):
            r = self.run_it(origin=origin)
            self.assertNotEqual(r.returncode, 0, origin)
            self.assertIn("loopback", r.stderr)

    def test_a_listed_bundle_with_no_file_is_an_error(self):
        (self.hub / "features" / "files" / "foundation.escort-0.4.0.feature.zip").unlink()
        r = self.run_it()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("foundation.escort-0.4.0.feature.zip", r.stderr)


def draw_log(path: Path, layout: str, ops: list[dict], pack="foundation.ctf-hud"):
    lines = [{"t_ms": 1, "bot": "b", "settings": {"pack_idx": 3, "revision": 1, "can_configure": False,
                                                  "entries": {"feature.layout": layout}}},
             {"t_ms": 2, "bot": "b", "pack": pack, "layer": "world", "ops": [{"kind": "line"}]},
             {"t_ms": 3, "bot": "b", "pack": pack, "layer": "hud", "ops": ops}]
    path.write_text("".join(json.dumps(l) + "\n" for l in lines))


class LayoutCheck(unittest.TestCase):
    """layout_check.py over oss-bot --draw-log files."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def check(self, *runs):
        args = [f"{layout}={self.tmp / layout}.jsonl" for layout in runs]
        return subprocess.run([sys.executable, str(HERE / "layout_check.py"), "foundation.ctf-hud", *args],
                              capture_output=True, text=True, check=False)

    def text(self, t, x=10, y=10):
        return {"kind": "text", "x": x, "y": y, "text": t}

    def test_each_layout_draws_its_own(self):
        draw_log(self.tmp / "classic.jsonl", "classic", [self.text("Red 1"), self.text("Blue 2", y=30)])
        draw_log(self.tmp / "minimal.jsonl", "minimal", [self.text("1-2")])
        draw_log(self.tmp / "big-score.jsonl", "big-score", [self.text("1 : 2", x=500)])
        r = self.check("classic", "minimal", "big-score")
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn("ok   foundation.ctf-hud", r.stdout)

    def test_a_clock_that_moved_is_no_difference(self):
        draw_log(self.tmp / "classic.jsonl", "classic", [self.text("0:59")])
        draw_log(self.tmp / "minimal.jsonl", "minimal", [self.text("0:58")])
        r = self.check("classic", "minimal")
        self.assertEqual(r.returncode, 1)
        self.assertIn("layout classic: draws the same as minimal", r.stdout)

    def test_a_layout_the_zone_did_not_give(self):
        draw_log(self.tmp / "classic.jsonl", "classic", [self.text("a")])
        draw_log(self.tmp / "minimal.jsonl", "classic", [self.text("b")])
        r = self.check("classic", "minimal")
        self.assertEqual(r.returncode, 1)
        self.assertIn("layout minimal: the zone gave feature.layout 'classic'", r.stdout)

    def test_a_hud_that_never_drew(self):
        draw_log(self.tmp / "classic.jsonl", "classic", [self.text("a")])
        draw_log(self.tmp / "minimal.jsonl", "minimal", [], pack="foundation.ctf-hud")
        r = self.check("classic", "minimal")
        self.assertEqual(r.returncode, 1)
        self.assertIn("never drew on the HUD", r.stdout)

    def test_a_hud_oss_bot_never_loaded(self):
        # Its log beside the draw log has no "ready" line: an oss-bot from before oss-client#516.
        draw_log(self.tmp / "classic.jsonl", "classic", [self.text("a")])
        draw_log(self.tmp / "minimal.jsonl", "minimal", [], pack="foundation.ctf-hud")
        (self.tmp / "classic.log").write_text("INFO pack foundation.ctf-hud 1.1.2 ready (downloaded)\n")
        (self.tmp / "minimal.log").write_text("INFO the zone added 2 pack(s)\n")
        r = self.check("classic", "minimal")
        self.assertEqual(r.returncode, 1)
        self.assertIn("layout minimal: oss-bot never loaded foundation.ctf-hud", r.stdout)
        self.assertIn("oss-client#516", r.stdout)

    def test_a_hud_oss_bot_was_refused(self):
        # Refused, not just never loaded: the reason, and no blame on oss-client#516.
        draw_log(self.tmp / "classic.jsonl", "classic", [self.text("a")])
        draw_log(self.tmp / "minimal.jsonl", "minimal", [], pack="foundation.ctf-hud")
        (self.tmp / "classic.log").write_text("INFO pack foundation.ctf-hud 1.1.2 ready (downloaded)\n")
        (self.tmp / "minimal.log").write_text(
            "WARN pack foundation.ctf-hud 1.1.2 is inactive: The zone could not send this pack (it refused).\n")
        r = self.check("classic", "minimal")
        self.assertEqual(r.returncode, 1)
        self.assertIn("layout minimal: oss-bot was refused foundation.ctf-hud: The zone could not send this pack "
                      "(it refused).", r.stdout)
        self.assertNotIn("oss-client#516", r.stdout)

    def test_a_hud_oss_bot_loaded_that_never_drew(self):
        draw_log(self.tmp / "classic.jsonl", "classic", [self.text("a")])
        draw_log(self.tmp / "minimal.jsonl", "minimal", [], pack="foundation.ctf-hud")
        for layout in ("classic", "minimal"):
            (self.tmp / f"{layout}.log").write_text("INFO pack foundation.ctf-hud 1.1.2 ready (from the cache)\n")
        r = self.check("classic", "minimal")
        self.assertEqual(r.returncode, 1)
        self.assertIn("layout minimal: foundation.ctf-hud never drew on the HUD", r.stdout)
        self.assertNotIn("oss-client#516", r.stdout)

    def test_nothing_of_its_own(self):
        a, b = self.text("a"), self.text("b", y=40)
        draw_log(self.tmp / "classic.jsonl", "classic", [a, b])
        draw_log(self.tmp / "minimal.jsonl", "minimal", [a])
        r = self.check("classic", "minimal")
        self.assertEqual(r.returncode, 1)
        self.assertIn("layout minimal: draws nothing the other layouts don't", r.stdout)


FAKE_CLIENT = r"""#!/usr/bin/env bash
# A stand-in for oss-client: logs what FAKE_LOG says, saves a "screenshot", and checks it was
# given a scratch HOME and settings file, never this machine's own.
png=''
while [ $# -gt 0 ]; do case $1 in --screenshot) png=$2; shift ;; esac; shift; done
case $HOME in */client-home) ;; *) echo "real HOME used: $HOME"; exit 3 ;; esac
printf '%b' "$FAKE_LOG"
[ -n "$png" ] && [ -n "$FAKE_LOG" ] && : >"$png"
exit 0
"""


class ClientCheck(unittest.TestCase):
    """client_check.sh, the hud step's check with the real client (oss-client#374), against a
    stand-in client that logs what each case needs."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        (self.tmp / "ossc" / "assets" / "classic").mkdir(parents=True)
        self.client = self.tmp / "oss-client"
        self.client.write_text(FAKE_CLIENT)
        self.client.chmod(0o755)
        (self.tmp / "pw").write_text("scratch")

    def check(self, layout, log, client=None):
        script = (
            f'work={self.tmp} zone=127.0.0.1:5470 arena=a owner=o owner_pw={self.tmp}/pw bin={self.tmp}\n'
            f'. {HERE}/client_check.sh\nclient_check foundation.ctf {layout}\n'
        )
        env = {"PATH": os.environ["PATH"], "FAKE_LOG": log, "OWNER_E2E_OSSC": str(self.tmp / "ossc"),
               "OWNER_E2E_CLIENT": str(client or self.client)}
        return subprocess.run(["bash", "-c", script], capture_output=True, text=True, env=env, check=False)

    def line(self, layout):
        return f"INFO oss_client] pack settings for pack_idx 12: revision 3, 2 key(s): feature.layout={layout}, mode\\n"

    def test_the_layout_set_reaches_the_client(self):
        r = self.check("big-score", self.line("big-score"))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("oss-client gets feature.layout = big-score", r.stdout)

    def test_another_layout_fails(self):
        r = self.check("big-score", self.line("minimal"))
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("got minimal, wanted big-score", r.stdout)

    def test_settings_without_the_layout_fail(self):
        r = self.check("minimal", "INFO pack settings for pack_idx 4: revision 0, 0 key(s): \\n")
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("got no feature.layout, wanted minimal", r.stdout)

    def test_a_client_from_before_the_fix_fails(self):
        # oss-client before #374 dropped the settings and logged nothing of them.
        r = self.check("minimal", "")
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("logged no pack settings at all", r.stdout)

    def test_no_client_is_a_skip_not_a_pass(self):
        r = self.check("minimal", self.line("minimal"), client=self.tmp / "missing")
        self.assertEqual(r.returncode, 2, r.stdout)
        self.assertIn("SKIP real client", r.stdout)


LOOK_LINE = ("INFO [example.look-hud] look on_look: team_colors=#FF2E88;#4AA8F5 banner=neon "
             "style=assets/banners/neon/style.txt\\n")
LOOK_READY = "INFO pack Look race HUD 1.0.0 ready (downloaded)\\n"


class LookCheck(unittest.TestCase):
    """look_check.sh: the look the page applied, in the zone's store and in the real client (a
    stand-in that logs what each case needs)."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        (self.tmp / "ossc" / "assets" / "classic").mkdir(parents=True)
        (self.tmp / "oss-client").write_text(FAKE_CLIENT)
        (self.tmp / "oss-client").chmod(0o755)
        (self.tmp / "pw").write_text("scratch")
        (self.tmp / "drive.json").write_text(json.dumps({"look": {"team_colors": "#FF2E88;#4AA8F5", "banner": "neon"}}))
        self.store(b"#FF2E88;#4AA8F5", b"neon")

    def store(self, colors: bytes, banner: bytes):
        d = self.tmp / "zone" / "data" / "packsettings" / "a"
        d.mkdir(parents=True, exist_ok=True)
        (d / "example%2elook-hud.settings").write_bytes(
            b"\x02\x00look.banner\x00\x04" + banner + b"\x00look.team_colors\x00\x0f" + colors + b"\x00")

    def check(self, log):
        env = {"PATH": os.environ["PATH"], "FAKE_LOG": log, "OWNER_E2E_BIN": str(self.tmp),
               "OWNER_E2E_OSSC": str(self.tmp / "ossc")}
        return subprocess.run(["bash", str(HERE / "look_check.sh"), str(self.tmp), "127.0.0.1:5470", "a", "o",
                               str(self.tmp / "pw")], capture_output=True, text=True, env=env, check=False)

    def test_the_applied_look_reaches_the_store_and_the_client(self):
        r = self.check(LOOK_READY + LOOK_LINE)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("ok   look-zone: a's store for example.look-hud has look.team_colors = #FF2E88;#4AA8F5, "
                      "look.banner = neon", r.stdout)
        self.assertIn("ok   look-client: oss-client resolves team_colors = #FF2E88;#4AA8F5, banner = neon "
                      "(it draws assets/banners/neon/style.txt)", r.stdout)

    def test_a_store_without_the_applied_look(self):
        self.store(b"#F5D04A;#4AA8F5", b"classic")
        r = self.check(LOOK_READY + LOOK_LINE)
        self.assertIn("FAIL look-zone", r.stdout)
        self.assertIn("#F5D04A;#4AA8F5 classic", r.stdout)

    def test_a_client_that_never_loaded_the_pack(self):
        # oss-client before #516: the pack's settings arrive, the pack never does.
        r = self.check("INFO pack settings for pack_idx 12: revision 1, 2 key(s): look.banner, look.team_colors\\n")
        self.assertIn("FAIL look-client: oss-client never loaded the look fixture's pack", r.stdout)
        self.assertIn("oss-client#516", r.stdout)

    def test_a_client_that_was_refused_the_pack(self):
        r = self.check("WARN oss_session] pack example.look-hud 1.0.0 is inactive: The zone could not send this "
                       "pack (it refused).\\n")
        self.assertIn("FAIL look-client: oss-client was refused the look fixture's pack: The zone could not send "
                      "this pack (it refused).", r.stdout)
        self.assertNotIn("oss-client#516", r.stdout)

    def test_a_pack_that_loaded_and_printed_nothing(self):
        r = self.check(LOOK_READY)
        self.assertIn("FAIL look-client: oss-client loaded the look fixture's pack, but it printed nothing", r.stdout)
        self.assertNotIn("oss-client#516", r.stdout)

    def test_another_look_in_the_client(self):
        r = self.check(LOOK_READY + LOOK_LINE.replace("banner=neon style=assets/banners/neon",
                                                      "banner=classic style=assets/banners/classic"))
        self.assertIn('FAIL look-client: oss-client resolves "team_colors=#FF2E88;#4AA8F5 banner=classic', r.stdout)


FAKE_FEATURE_BUILD = """#!/bin/sh
# feature build <feature dir> --pack <pack dir> -o <bundle>: records its arguments, checks the two
# folders, fills the pack's [files] in as oss-pack does, and writes a stand-in bundle.
[ "$1 $2" = "feature build" ] && [ "$4" = --pack ] && [ "$6" = -o ] || exit 9
[ -f "$3/feature.toml" ] && [ ! -e "$3/pack" ] && [ -f "$5/manifest.toml" ] || exit 8
printf '%s\\n' "$@" >"$ARGS"
printf '\\n[files]\\n' >>"$5/manifest.toml"
printf 'PK' >"$7"
"""


class LookFixture(unittest.TestCase):
    """look_fixture.py builds the bundle with oss-pack feature build, from a copy of look-fixture/."""

    def test_builds_with_oss_pack_from_a_copy(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        tool = tmp / "oss-pack"
        tool.write_text(FAKE_FEATURE_BUILD)
        tool.chmod(0o755)
        out = tmp / "files"
        out.mkdir()
        before = (HERE / "look-fixture" / "pack" / "manifest.toml").read_bytes()
        script = (f"import sys; sys.path.insert(0, {str(HERE)!r}); import look_fixture; from pathlib import Path\n"
                  f"print(look_fixture.build_bundle({str(tool)!r}, Path({str(tmp / 'work')!r}), Path({str(out)!r})))")
        r = subprocess.run([sys.executable, "-c", script], capture_output=True, text=True, check=False,
                           env={"PATH": os.environ["PATH"], "ARGS": str(tmp / "args")})
        self.assertEqual(r.returncode, 0, r.stderr)
        bundle = out / "example.look-race-1.0.0.feature.zip"
        self.assertEqual(r.stdout.strip(), str(bundle))
        self.assertEqual(bundle.read_bytes(), b"PK")
        work = tmp / "work" / "look-fixture"
        self.assertEqual((tmp / "args").read_text().split("\n")[:6],
                         ["feature", "build", str(work / "feature"), "--pack", str(work / "pack"), "-o"])
        # oss-pack filled the copy's [files] in, never the checkout's
        self.assertEqual((HERE / "look-fixture" / "pack" / "manifest.toml").read_bytes(), before)
        self.assertIn(b"[files]", (work / "pack" / "manifest.toml").read_bytes())


class Scripts(unittest.TestCase):
    def test_shell_scripts_parse(self):
        for s in ("walkthrough.sh", "hud_check.sh", "client_check.sh", "look_check.sh"):
            r = subprocess.run(["bash", "-n", str(HERE / s)], capture_output=True, text=True, check=False)
            self.assertEqual(r.returncode, 0, f"{s}: {r.stderr}")

    @unittest.skipUnless(shutil.which("node"), "needs node")
    def test_node_scripts_parse(self):
        for s in ("drive.mjs", "cdp.mjs"):
            r = subprocess.run(["node", "--check", str(HERE / s)], capture_output=True, text=True, check=False)
            self.assertEqual(r.returncode, 0, f"{s}: {r.stderr}")

    def test_walkthrough_help(self):
        r = subprocess.run(["bash", str(HERE / "walkthrough.sh"), "--help"], capture_output=True, text=True, check=False)
        self.assertEqual(r.returncode, 0, r.stderr)
        for word in ("--bin", "--oss-server", "--oss-client", "--work-around", "features-module", "example-modules", "hud-pack",
                     "--bundles", "scratch key"):
            self.assertIn(word, r.stdout)


if __name__ == "__main__":
    unittest.main()
