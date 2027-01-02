"""The Foundry page (/foundry/, website#143) as built: game modes accounts share, for anyone to
browse. Its behaviour is static/foundry.js, tested under node in tests/foundry/; these tests check
the page, the top nav entry, and what the page's scripts may call.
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


class FoundryPageTest(unittest.TestCase):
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
        cls.html = (cls.out / "foundry/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_its_styles_and_module(self):
        self.assertIn("<title>Foundry · Foundation</title>", self.html)
        self.assertIn("data-foundry", self.html)
        self.assertEqual(self.html.count("<h1"), 1)
        self.assertIn('href="/static/foundry.css"', self.html)
        self.assertIn('import("/static/foundry.js")', (self.out / "static/site.js").read_text())

    def test_in_the_top_nav_beside_create_and_current_here(self):
        for page in ("index.html", "foundry/index.html"):
            html = (self.out / page).read_text("utf-8")
            nav = re.search(r'<nav[^>]*id="nav"[^>]*>(.*?)</nav>', html, re.S)
            self.assertIsNotNone(nav, page)
            hrefs = re.findall(r'href="(/[a-z-]*/)"', nav.group(1))
            self.assertIn("/foundry/", hrefs, page)
            self.assertEqual(hrefs.index("/foundry/"), hrefs.index("/create/") + 1, page)
        self.assertRegex(self.html, r'href="/foundry/"[^>]*aria-current="page"')

    def test_without_scripts_it_says_so_and_hides_the_live_part(self):
        self.assertIn('class="acct-nojs notice"', self.html)
        self.assertIn("needs JavaScript", self.html)
        self.assertRegex(self.html, r'class="acct-live" id="foundry-home" hidden')

    def test_points_to_where_modes_are_shared_from(self):
        self.assertIn('href="/armory/">My Armory</a>', self.html)
        self.assertIn('id="fd-feature"', self.html)
        self.assertIn('id="fd-older"', self.html)

    def test_no_inline_code_and_calls_only_the_foundry_and_account_reads(self):
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.html), ["/static/site.js"])
        self.assertNotIn(" style=", self.html)
        self.assertNotRegex(self.html, r"\son[a-z]+=")
        js = (build.ROOT / "static/foundry.js").read_text()
        self.assertEqual(set(re.findall(r'["`](/api/[^"`$?]*)', js)), {"/api/me", "/api/me/zones"})
        self.assertIn('"/features/features.json"', js)
        self.assertNotIn("innerHTML", js)


    def test_search_pilot_and_order_hidden_until_the_service_has_them(self):
        # website#334: one row, hidden until /api/foundry/pilots answers (site-service#72); each
        # control labelled, the search a search landmark that the page's module submits.
        self.assertRegex(self.html, r'<div class="fd-find" id="fd-find" hidden>')
        self.assertRegex(self.html, r'<form[^>]*id="fd-search"[^>]*role="search"')
        self.assertIn('<label for="fd-q">Search names and pilots</label>', self.html)
        self.assertRegex(self.html, r'<input id="fd-q"[^>]*type="search"[^>]*maxlength="200"')
        self.assertIn('<label for="fd-pilot">Pilot</label>', self.html)
        self.assertIn('<label for="fd-sort">Order</label>', self.html)
        self.assertIn('<option value="new">Newest first</option><option value="kept">Most kept</option>', self.html)
        api = (build.ROOT / "static/armory-api.js").read_text()
        self.assertIn("${FOUNDRY}/pilots", api)

    def test_category_and_kind_menus_and_the_zoom_view(self):
        # website#573: Dare's two menus (the Kind one hidden until a graphic category needs it) and
        # the dialog that shows a graphic's whole sheet; sprites.js is loaded only by foundry.js.
        self.assertIn('<label for="fd-kind">Category</label>', self.html)
        self.assertRegex(self.html, r'id="fd-sheet-field" hidden')
        self.assertIn('<label for="fd-sheet">Kind</label>', self.html)
        self.assertRegex(self.html, r'<dialog[^>]*id="fd-zoom"')
        self.assertIn('id="fd-zoom-close"', self.html)
        self.assertNotIn("sprites.js", self.html)
        js = (build.ROOT / "static/foundry.js").read_text()
        self.assertIn('from "./sprites.js"', js)
        sprites = (build.ROOT / "static/sprites.js").read_text()
        self.assertNotIn("innerHTML", sprites)
        self.assertNotRegex(sprites, r"fetch\(")
        self.assertTrue((self.out / "static/sprites.js").exists())

    def test_staff_tools_load_only_from_the_page_module_for_an_admin(self):
        # website#144: the hook is empty and hidden; foundry-staff.js is imported only by
        # foundry.js, after /api/me says admin, so no page links or loads it otherwise.
        self.assertRegex(self.html, r'<div class="fd-staff" id="fd-staff" hidden></div>')
        self.assertNotIn("foundry-staff", self.html)
        self.assertNotIn("foundry-staff", (self.out / "static/site.js").read_text())
        js = (build.ROOT / "static/foundry.js").read_text()
        self.assertIn('import("./foundry-staff.js")', js)
        self.assertIn("a.admin === true", js)
        staff = (build.ROOT / "static/foundry-staff.js").read_text()
        self.assertEqual(set(re.findall(r'["`](/api/[^"`$?]*)', staff)), {"/api/admin/foundry"})
        self.assertNotIn("innerHTML", staff)

if __name__ == "__main__":
    unittest.main()
