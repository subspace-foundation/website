"""My arenas (/my-arenas/) as built.

Its behaviour in the browser is static/my-arenas.js, tested under node in
tests/zones/my-arenas.test.mjs. These tests check what the page promises: it is built as an account
page, it runs no inline code, it says what to do without scripts, it reaches zones only through the
site service's relayed ops and its read endpoints, and it never writes a zone's text as markup.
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

JS = build.ROOT / "static" / "my-arenas.js"


class MyArenasPage(unittest.TestCase):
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
        cls.text = (cls.out / "my-arenas/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_one_heading_a_title_and_its_module(self):
        self.assertIn("data-my-arenas", self.text)
        self.assertEqual(self.text.count("<h1"), 1)
        self.assertIn("<title>My arenas · Foundation</title>", self.text)
        for f in ("my-arenas.js", "arena-page.css", "arena-map.js", "arena-look.js", "zone-owner.js", "zones.css"):
            self.assertTrue((self.out / "static" / f).is_file(), f)
        self.assertIn('href="/static/arena-page.css"', self.text)
        self.assertIn('import("/static/my-arenas.js")', (self.out / "static/site.js").read_text())

    def test_no_inline_code_and_says_so_without_scripts(self):
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.text), ["/static/site.js"])
        self.assertNotRegex(self.text, r"<script(?![^>]*\ssrc=)")
        self.assertNotIn(" style=", self.text)
        self.assertNotRegex(self.text, r"\son[a-z]+=")
        self.assertIn('class="acct-nojs notice"', self.text)

    def test_the_account_key_is_current_here(self):
        key = re.search(r'<a class="btn btn-secondary btn-sm acct-key"[^>]*>', self.text).group(0)
        self.assertIn('aria-current="page"', key)

    def test_reaches_zones_only_through_the_site_service(self):
        js = JS.read_text()
        used = {re.sub(r"\$\{[^}]+\}", "{}", m) for m in re.findall(r'[`"](/api/[^`"?]*)', js)}
        self.assertEqual(used, {"/api/me/zones", "/api/me/zones/{}/ops", "/api/arenas"})
        self.assertNotRegex(js, r"innerHTML|outerHTML|insertAdjacentHTML|document\.write")
        self.assertIn("joinHref(", js, "a join link is followed only when it is http or https")


if __name__ == "__main__":
    unittest.main()
