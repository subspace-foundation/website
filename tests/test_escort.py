"""Escort in the catalogue: 0.1.0, 0.2.0 (matchmaking) and 0.3.0 (for arena owners, website#179)
signed and published; 0.4.0 (the HUD's layouts, website#167) signed too (website#196), kept as an
older version; 0.5.0 (the beacon as a flag, website#424) is a candidate until the maintainer signs
it.

The real files are checked here as they are, with no network: the pins in sources.toml and the
feature's own files in features/. A fixture build then shows the new setting, MatchType, reaching
features.json as the module declares it (a text setting whose default is empty), which is what My
zones makes the settings form from.
"""

import re
import sys
import tomllib
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_features import MODULE_TOML, Fixture  # noqa: E402

FEATURES = build.ROOT / "features"
OSS_SERVER = "https://github.com/subspace-foundation/oss-server"
# The oss-server commit of Escort 0.2.0, matchmaking (oss-server#170 on main), or later.
MATCHMAKING_REV = "4ddbced56f857913236a976f5d60eafe5fabc7e5"
# The oss-server commit of Escort's module 0.3.0 (oss-server#247), the same code as 0.2.0.
OWNERS_REV = "eadd22add5a76a46ffbac2047b54f3c0ad3628dc"
# The oss-server commit of Escort's module 0.4.0 (oss-server#259), the same code as 0.3.0.
LAYOUTS_REV = "aea265f50d5b69dddb9c00faff612513d86d878d"
# The oss-server commit of Escort's module 0.5.0, the beacon as a flag (oss-server#109).
FLAG_REV = "2e93f7677cb280b609146a15900532e42d6eac11"
# The Escort HUD 1.1.0, with its three layouts (oss-client#356): 0.4.0's pack.
OSS_CLIENT = "https://github.com/subspace-foundation/oss-client"
HUD_1_1_REV = "c70ae9d7f20412c7afb8c4428bf1fb6bccdcc11d"


def conf():
    return tomllib.loads((build.ROOT / "sources.toml").read_text("utf-8"))


def escort(table):
    return [e for e in conf().get(table, []) if e["name"].startswith("Escort")]


def manifest(folder):
    return tomllib.loads((FEATURES / folder / "feature.toml").read_text("utf-8"))


class RealEscort(unittest.TestCase):
    def test_0_1_0_stays_published_as_it_was_signed(self):
        [e] = [x for x in escort("features") if x["folder"] == "features/escort-0.1.0"]
        self.assertEqual(e["folder"], "features/escort-0.1.0")
        self.assertEqual(e["module"]["rev"], "c2e2e1878be86fc7b90fe4daf42589ec2cbaa61f", "the signed bundle's own pins")
        m = manifest("escort-0.1.0")
        self.assertEqual((m["id"], m["version"], m["requires"]["server_api"]), ("foundation.escort", "0.1.0", ">=0.4, <1"))
        self.assertTrue((FEATURES / "foundation.escort-0.1.0.feature.sig").is_file())
        build.check_feature_entry(e)

    def test_0_2_0_is_published_on_the_matchmaking_commit(self):
        [e, c, _, _] = escort("features")
        build.check_feature_entry(c)
        self.assertEqual(c["folder"], "features/escort-0.2.0", "its files as they were signed")
        self.assertEqual((c["module"]["repo"], c["module"]["path"]), (OSS_SERVER, "examples/lua/escort"))
        self.assertEqual(c["module"]["rev"], MATCHMAKING_REV)
        self.assertEqual(e["folder"], "features/escort-0.1.0", "0.1.0 stays listed first, as the older version")
        self.assertEqual(c["pack"], e["pack"], "the same HUD pack")
        m = manifest("escort-0.2.0")
        self.assertEqual((m["id"], m["version"]), ("foundation.escort", "0.2.0"))
        self.assertNotIn("owner", m)
        self.assertEqual(m["requires"]["server_api"], ">=0.8, <1", "matchmaking is lua-server-api 0.8")
        self.assertEqual(m["uses"], manifest("escort-0.1.0")["uses"],
                         "[uses] has no matchmaking key: the module's own manifest asks for it")
        self.assertTrue((FEATURES / "foundation.escort-0.2.0.feature.sig").is_file())

    def test_0_3_0_for_owners_is_signed_on_the_module_0_3_0_commit(self):
        [_, older, c, _] = escort("features")
        build.check_feature_entry(c)
        self.assertEqual((c["name"], c["folder"]), ("Escort 0.3.0", "features/escort-0.3.0"))
        self.assertEqual((c["module"]["repo"], c["module"]["path"], c["module"]["rev"]),
                         (OSS_SERVER, "examples/lua/escort", OWNERS_REV))
        self.assertEqual(c["pack"], older["pack"], "the same HUD pack")
        self.assertTrue((FEATURES / "foundation.escort-0.3.0.feature.sig").is_file())
        m = manifest("escort-0.3.0")
        self.assertEqual((m["id"], m["version"]), ("foundation.escort", "0.3.0"))
        self.assertEqual(m["requires"], manifest("escort-0.2.0")["requires"])
        self.assertEqual(m["owner"]["settings"], {
            "Route": {}, "Checkpoints": {}, "AttackerSpawns": {}, "DefenderSpawns": {},
            "SetupSecs": {"max": 120}, "RoundSecs": {"min": 60, "max": 1800},
        })

    def test_0_4_0_is_signed_with_the_hud_layouts(self):
        [_, _, _, c] = escort("features")
        build.check_feature_entry(c)
        self.assertEqual((c["name"], c["folder"]), ("Escort 0.4.0", "features/escort-0.4.0"),
                         "its files as they were signed")
        self.assertEqual((c["module"]["repo"], c["module"]["path"], c["module"]["rev"]),
                         (OSS_SERVER, "examples/lua/escort", LAYOUTS_REV))
        self.assertEqual((c["pack"]["repo"], c["pack"]["path"], c["pack"]["rev"]),
                         (OSS_CLIENT, "examples/escort-hud", HUD_1_1_REV), "the Escort HUD 1.1.0, with layouts")
        self.assertTrue((FEATURES / "foundation.escort-0.4.0.feature.sig").is_file())
        m, old = manifest("escort-0.4.0"), manifest("escort-0.3.0")
        self.assertEqual((m["id"], m["version"]), ("foundation.escort", "0.4.0"))
        self.assertEqual(m["pack_settings"], {"layout": {"type": "choice", "from": "layouts"}})
        self.assertEqual(m["owner"]["settings"], {**old["owner"]["settings"], "layout": {}})
        self.assertEqual((m["requires"], m["uses"]), (old["requires"], old["uses"]))

    def test_the_changelog_and_readme_say_what_match_type_does(self):
        log = (FEATURES / "escort" / "CHANGELOG.md").read_text("utf-8")
        self.assertEqual(re.findall(r"^## (\S+)", log, re.M), ["0.5.0", "0.4.0", "0.3.0", "0.2.0", "0.1.0"])
        self.assertIn("Match type", log)
        self.assertIn("For arena owners", log)
        kept = (FEATURES / "escort-0.4.0" / "CHANGELOG.md").read_text("utf-8")
        self.assertEqual(re.findall(r"^## (\S+)", kept, re.M), ["0.4.0", "0.3.0", "0.2.0", "0.1.0"])
        old = (FEATURES / "escort-0.2.0" / "CHANGELOG.md").read_text("utf-8")
        self.assertEqual(re.findall(r"^## (\S+)", old, re.M), ["0.2.0", "0.1.0"])
        readme = (FEATURES / "escort" / "README.md").read_text("utf-8")
        self.assertIn("leave empty for normal rounds. Set a queue's match type to\n  play queued, rated matches", readme)
        # 0.1.0's own files are not compared here: every normal build (CI's included) checks its
        # bundle against features/foundation.escort-0.1.0.feature.sig, which holds only while they
        # and its pins are as they were signed.

    def test_0_5_0_is_a_candidate_on_the_flag_commit(self):
        [c] = escort("feature_candidates")
        build.check_feature_entry(c)
        self.assertEqual((c["name"], c["folder"]), ("Escort 0.5.0", "features/escort"))
        self.assertEqual((c["module"]["repo"], c["module"]["path"], c["module"]["rev"]),
                         (OSS_SERVER, "examples/lua/escort", FLAG_REV))
        signed = [e for e in escort("features") if e["name"] == "Escort 0.4.0"][0]
        self.assertEqual(c["pack"], signed["pack"], "the pack is 0.4.0's, unchanged")
        self.assertFalse((FEATURES / "foundation.escort-0.5.0.feature.sig").exists(),
                         "a candidate: not signed yet; signing is the maintainer's")
        m, old = manifest("escort"), manifest("escort-0.4.0")
        self.assertEqual((m["id"], m["version"]), ("foundation.escort", "0.5.0"))
        self.assertEqual(m["owner"]["settings"], dict(old["owner"]["settings"], CartAsFlag={}),
                         "an arena's owner may turn CartAsFlag off; the rest is 0.4.0's")
        self.assertEqual((m["requires"], m["uses"], m["pack_settings"]),
                         (old["requires"], old["uses"], old["pack_settings"]))

    def test_the_changelog_and_readme_say_the_beacon_is_a_flag(self):
        log = (FEATURES / "escort" / "CHANGELOG.md").read_text("utf-8")
        entry = log.split("## 0.5.0", 1)[1].split("\n## ", 1)[0]
        self.assertIn("CartAsFlag", entry)
        self.assertIn("on by default", entry)
        readme = (FEATURES / "escort" / "README.md").read_text("utf-8")
        flat = " ".join(readme.split())
        self.assertIn("see the beacon as a flag they can't pick up", flat)
        self.assertIn("with the setting `CartAsFlag` on (the default) and no other module holding the arena's "
                      "flags", flat)
        self.assertIn("built-in flag game", entry)
        self.assertIn('sorts after "escort"', entry)
        self.assertIn("owner may turn `CartAsFlag` off", entry)

    def test_the_0_5_0_readme_says_bundle(self):
        # website#368's wording: a bundle's README takes "bundle" at its next version (test_wording), and
        # 0.5.0 is that version for Escort, since signing freezes it.
        readme = (FEATURES / "escort" / "README.md").read_text("utf-8")
        self.assertIn("comes with the bundle", readme)
        self.assertNotIn("comes with the feature", readme)


# MatchType as Escort 0.2.0's module.toml declares it (oss-server examples/lua/escort at MATCHMAKING_REV).
MATCH_TYPE = '''
[[setting]]
key = "MatchType"
type = "text"
label = "Match type"
help = "A matchmaking match type, such as escort: a queue whose Mode names it gets one round per match. Empty (the default) or no matchmaking: rounds run on their own."
group = "Matchmaking"
max = 16
default = ""
'''


class MatchTypeSetting(Fixture):
    def test_an_empty_text_default_reaches_features_json(self):
        module = self.src / "features" / "tag-run" / "module.toml"
        module.write_text(MODULE_TOML.replace('api = "0.4.0"', 'api = "0.8.0"\nuses = ["matchmaking"]') + MATCH_TYPE)
        self.run_build()
        [e] = self.catalogue()["features"]
        [s] = [s for s in e["settings"] if s["key"] == "MatchType"]
        self.assertEqual(s, {
            "key": "MatchType", "type": "text", "label": "Match type", "group": "Matchmaking", "max": 16,
            "default": "",
            "help": "A matchmaking match type, such as escort: a queue whose Mode names it gets one round per match. "
                    "Empty (the default) or no matchmaking: rounds run on their own.",
        })


if __name__ == "__main__":
    unittest.main()
