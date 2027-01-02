"""A pilot's profile and wall page (/pilot/?name=<name>) as built.

Its behaviour in the browser is static/profile.js and static/mentions.js, tested under node in
tests/account/pilot.test.mjs and tests/account/mentions.test.mjs. These tests check what the page
promises: it is built, it runs no inline code, it says what to do without scripts, it isolates the
direction of what pilots wrote, it never turns their text into markup, and it talks only to the
site service's profile, wall and public listing endpoints (site-service docs/api.md, "Pilot
profiles").
"""

import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

PROFILE_JS = build.ROOT / "static" / "profile.js"
MENTIONS_JS = build.ROOT / "static" / "mentions.js"


class PilotPage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        d = Path(cls.tmp.name)
        src = d / "src"
        (src / "examples").mkdir(parents=True)
        make_zip(src / "examples/hello.zip", {}, man=manifest({}))
        (src / "examples/README.md").write_text("")
        (d / "sources.toml").write_text(SOURCE_TOML)
        cls.out = d / "dist"
        build.build(cls.out, local=src, sources_file=d / "sources.toml", cache=d / "c", releases={}, oss_pack=NO_OSS_PACK)
        cls.text = (cls.out / "pilot/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_one_heading_a_title_and_its_module(self):
        self.assertIn("data-pilot", self.text)
        self.assertEqual(self.text.count("<h1"), 1)
        self.assertIn("<title>Pilot · Foundation</title>", self.text)
        for f in ("profile.js", "mentions.js", "pilot.css", "sprites.js"):
            self.assertTrue((self.out / "static" / f).is_file(), f)
        self.assertIn('href="/static/pilot.css"', self.text)
        self.assertIn('import("/static/profile.js")', (self.out / "static/site.js").read_text())

    def test_no_inline_code_and_says_so_without_scripts(self):
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.text), ["/static/site.js"])
        self.assertNotRegex(self.text, r"<script(?![^>]*\ssrc=)")
        self.assertNotIn(" style=", self.text)
        self.assertNotRegex(self.text, r"\son[a-z]+=")
        self.assertIn('class="acct-nojs notice"', self.text)
        self.assertIn("reads the pilot's profile and wall", self.text)

    def test_what_pilots_wrote_has_its_direction_isolated(self):
        for part in ('id="pp-bio" dir="auto"', 'id="pp-bio-field" name="bio" rows="3" maxlength="280" dir="auto"',
                     'id="pp-wall-text" rows="2" maxlength="300" dir="auto"'):
            self.assertIn(part, self.text, part)
        js = PROFILE_JS.read_text()
        self.assertIn('text.setAttribute("dir", "auto")', js, "wall messages")
        self.assertIn('ta.setAttribute("dir", "auto")', js, "reply boxes")
        self.assertIn('el("bdi", "", m.author)', js, "authors' names")

    def test_talks_only_to_the_profile_friends_and_public_listing_endpoints(self):
        def used(js):
            found = set()
            for m in re.findall(r'[`"](/api/[^`"?]*)', js):
                found.add(re.sub(r"\$\{[^}]+\}", "{}", m))
            return found

        self.assertEqual(used(PROFILE_JS.read_text()), {
            "/api/profiles/{}", "/api/me", "/api/me/profile", "/api/admin/profiles/{}",
            "/api/foundry", "/api/foundry/{}/file", "/api/arenas", "/api/me/friends",
            "/api/me/inbox/count",
        })
        self.assertIn("${profilePath()}/wall", PROFILE_JS.read_text())
        self.assertIn("${profilePath()}/avatar", PROFILE_JS.read_text())
        self.assertEqual(used(MENTIONS_JS.read_text()), {"/api/names"})
        for js in (PROFILE_JS, MENTIONS_JS):
            self.assertNotRegex(js.read_text(), r"innerHTML|outerHTML|insertAdjacentHTML|document\.write")

    def test_copy_is_plain(self):
        self.assertNotIn("!", re.sub(r"<[^>]+>", " ", self.text).replace("<!doctype", ""))
        for js in (PROFILE_JS, MENTIONS_JS):
            for s in re.findall(r'"([A-Z][^"]{12,})"', js.read_text()):
                self.assertNotIn("!", s, s)


if __name__ == "__main__":
    unittest.main()
