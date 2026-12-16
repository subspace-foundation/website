"""The public arena page (/arenas/) as built.

Its behaviour in the browser is static/arenas.js and, with no zone in the address, the arena
directory in static/arena-directory.js, tested under node in tests/zones/arenas.test.mjs and
tests/zones/directory.test.mjs. These tests check what the page promises: it is built, it runs no
inline code, it says what to do without scripts, and it reads only the site service's public arena
endpoints (site-service docs/api.md, "Arenas" and "The arena directory"), with GET and nothing
else. The home page's Start an arena goes to sign in, then My zones.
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

ARENAS_JS = build.ROOT / "static" / "arenas.js"
DIRECTORY_JS = build.ROOT / "static" / "arena-directory.js"


class ArenasPage(unittest.TestCase):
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
        cls.text = (cls.out / "arenas/index.html").read_text("utf-8")
        cls.home = (cls.out / "index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_one_heading_a_title_and_its_module(self):
        self.assertIn("data-arenas", self.text)
        self.assertEqual(self.text.count("<h1"), 1)
        self.assertIn("<title>Arenas · Foundation</title>", self.text)
        for f in ("arenas.js", "arena-directory.js", "zone-arenas.js", "zones.css"):
            self.assertTrue((self.out / "static" / f).is_file(), f)
        self.assertIn('import("/static/arenas.js")', (self.out / "static/site.js").read_text())

    def test_no_inline_code_and_says_so_without_scripts(self):
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.text), ["/static/site.js"])
        self.assertNotRegex(self.text, r"<script(?![^>]*\ssrc=)")
        self.assertNotIn(" style=", self.text)
        self.assertNotRegex(self.text, r"\son[a-z]+=")
        self.assertIn('class="acct-nojs notice"', self.text)
        self.assertIn("reads the open arenas", self.text)
        self.assertNotIn("account service", self.text, "a public page: nothing about accounts")

    def test_reads_only_the_public_arena_endpoints(self):
        def used(js):
            return {re.sub(r"\$\{[^}]+\}", "{}", m) for m in re.findall(r'[`"](/api/[^`"?]*)', js)}

        js, directory = ARENAS_JS.read_text(), DIRECTORY_JS.read_text()
        self.assertEqual(used(js), {"/api/zones/{}/arenas", "/api/zones/{}/arena-log"})
        self.assertEqual(used(directory), {"/api/arenas"}, "the directory: GET /api/arenas alone")
        for text in (js, directory):
            self.assertNotIn("method:", text, "reads only")
            self.assertNotRegex(text, r"innerHTML|outerHTML|insertAdjacentHTML|document\.write")
        self.assertIn('import { mountDirectory } from "./arena-directory.js"', js)

    def test_the_directory_has_its_search_filter_and_more(self):
        for part in ('id="ad-view"', 'id="ad-search"', 'id="ad-q"', 'maxlength="64"', 'id="ad-zone"',
                     'id="ad-list"', 'id="ad-more"', 'id="ad-msg"'):
            self.assertIn(part, self.text, part)
        self.assertIn('for="ad-q"', self.text, "the search box is labelled")

    def test_home_starts_an_arena_through_sign_in_and_links_the_directory(self):
        # signed out: sign in, then Wormhole's Owned arenas tab; signed in, straight there (site.js)
        owned = "/my-arenas/#zone-name=Wormhole"
        self.assertIn('>Create an arena on Wormhole</h3>', self.home)
        self.assertIn(f'href="/sign-in/?next=%2Fmy-arenas%2F%23zone-name%3DWormhole" data-start-arena="{owned}">Start an arena</a>', self.home)
        self.assertIn('href="/arenas/">See open arenas', self.home)
        self.assertIn("Own an arena there, free", self.home)
        self.assertIn("Run a zone of your own", self.home)
        site = (build.ROOT / "static" / "site.js").read_text()
        self.assertIn('a.href = a.dataset.startArena || "/my-arenas/";', site)

    def test_copy_is_plain(self):
        self.assertNotIn("!", re.sub(r"<[^>]+>", " ", self.text).replace("<!doctype", ""))
        for js in (ARENAS_JS, DIRECTORY_JS):
            for s in re.findall(r'"([A-Z][^"]{12,})"', js.read_text()):
                self.assertNotIn("!", s, s)


if __name__ == "__main__":
    unittest.main()
