"""The owner walkthrough's offline parts (tests/owner-e2e): the zone config it writes, and that its
scripts parse. The walkthrough itself needs a whole local stack and runs by hand (its README)."""

import shutil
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
        # the walkthrough loads `features` only with --work-around features-module, as the zone has it
        self.assertNotIn("features", mods)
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

    def test_twice_is_once(self):
        setup(self.z)
        first = {p: (self.z / p).read_text() for p in ("conf/modules.conf", "conf/global.conf", "conf/staff.conf",
                                                       "conf/groupdef.dir/sysop", "conf/groupdef.dir/default")}
        r = setup(self.z)
        self.assertEqual(r.returncode, 0, r.stderr)
        for p, text in first.items():
            self.assertEqual((self.z / p).read_text(), text, p)

    def test_refuses_a_zone_without_one_auth_file(self):
        (self.z / "conf/modules.conf").write_text("core\nlua\n")
        r = setup(self.z)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("auth_file", r.stderr)


class Scripts(unittest.TestCase):
    def test_shell_scripts_parse(self):
        for s in ("walkthrough.sh", "hud_check.sh"):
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
        for word in ("--bin", "--oss-server", "--oss-client", "--work-around", "features-module", "example-modules", "hud-pack"):
            self.assertIn(word, r.stdout)


if __name__ == "__main__":
    unittest.main()
