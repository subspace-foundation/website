"""Your friends page (/friends/) as built.

Its behaviour in the browser is static/friends.js, tested under node in
tests/account/friends.test.mjs. These tests check what the page promises: it is built and linked
from the account menu, it runs no inline code, it says what to do without scripts, it never turns
pilot names into markup, and it talks only to the site service's friends routes and the account
(site-service docs/api.md, "Friends").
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

FRIENDS_JS = build.ROOT / "static" / "friends.js"


class FriendsPage(unittest.TestCase):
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
        cls.text = (cls.out / "friends/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_one_heading_a_title_and_its_module(self):
        self.assertIn("data-friends", self.text)
        self.assertEqual(self.text.count("<h1"), 1)
        self.assertIn("<title>Friends · Foundation</title>", self.text)
        for f in ("friends.js", "friends.css", "mentions.js", "account.js"):
            self.assertTrue((self.out / "static" / f).is_file(), f)
        self.assertIn('href="/static/friends.css"', self.text)
        self.assertIn('import("/static/friends.js")', (self.out / "static/site.js").read_text())

    def test_in_the_account_menu_and_marked_as_an_account_page(self):
        home = (self.out / "index.html").read_text("utf-8")
        menu = home[home.index('<div class="acct-menu"'):]
        self.assertIn('<a href="/friends/">Friends</a>', menu[:menu.index("</div>")])
        self.assertRegex(self.text, r'class="btn btn-secondary btn-sm acct-key" href="/sign-in/" aria-current="page"')

    def test_no_inline_code_and_says_so_without_scripts(self):
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.text), ["/static/site.js"])
        self.assertNotRegex(self.text, r"<script(?![^>]*\ssrc=)")
        self.assertNotIn(" style=", self.text)
        self.assertNotRegex(self.text, r"\son[a-z]+=")
        self.assertIn('class="acct-nojs notice"', self.text)
        self.assertIn("reads your friends and requests", self.text)

    def test_names_are_text_with_their_direction_isolated(self):
        self.assertIn('id="fr-name" name="name"', self.text)
        self.assertRegex(self.text, r'id="fr-name"[^>]*dir="auto"')
        js = FRIENDS_JS.read_text()
        self.assertIn('a.append(el("bdi", "", name))', js)
        self.assertIn('s.append(el("bdi", "", f.as))', js)
        self.assertNotRegex(js, r"innerHTML|outerHTML|insertAdjacentHTML|document\.write")

    def test_dom_collections_are_made_arrays_before_array_methods(self):
        # The node tests' stand-in DOM uses arrays; a browser's children and querySelectorAll are
        # HTMLCollection and NodeList, which have no find, map, filter, some or every.
        js = FRIENDS_JS.read_text()
        bad = re.findall(r"(?:\.children|querySelectorAll\([^)]*\))\.(?:find|map|filter|some|every|reduce|entries)\(", js)
        self.assertEqual(bad, [])
        self.assertIn("Array.from($(at.list).children)", js)

    def test_talks_only_to_the_friends_routes_and_the_account(self):
        found = set()
        for m in re.findall(r'[`"](/api/[^`"?]*)', FRIENDS_JS.read_text()):
            found.add(re.sub(r"\$\{[^}]+\}", "{}", m))
        self.assertEqual(found, {"/api/me/friends", "/api/me/friends/{}", "/api/me"})

    def test_copy_is_plain(self):
        self.assertNotIn("!", re.sub(r"<[^>]+>", " ", self.text))
        js = FRIENDS_JS.read_text()
        words = re.findall(r'"([A-Z][^"]{12,})"', js) + re.findall(r"`([^`]*)`", js)
        self.assertGreater(len(words), 10)
        for s in words:
            self.assertNotIn("!", s, s)


if __name__ == "__main__":
    unittest.main()
