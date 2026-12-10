"""The public arena page (/arenas/) as built.

Its behaviour in the browser is static/arenas.js, tested under node in tests/zones/arenas.test.mjs;
these tests check what the page promises: it is built, it runs no inline code, it says what to do
without scripts, and arenas.js reads only the site service's two public arena endpoints
(site-service docs/api.md, "Arenas"), with GET and nothing else.
"""

import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest  # noqa: E402

ARENAS_JS = build.ROOT / "static" / "arenas.js"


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
        build.build(cls.out, local=src, sources_file=d / "sources.toml", cache=d / "c")
        cls.text = (cls.out / "arenas/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_one_heading_a_title_and_its_module(self):
        self.assertIn("data-arenas", self.text)
        self.assertEqual(self.text.count("<h1"), 1)
        self.assertIn("<title>Arenas · Foundation</title>", self.text)
        for f in ("arenas.js", "zone-arenas.js", "zones.css"):
            self.assertTrue((self.out / "static" / f).is_file(), f)
        self.assertIn('import("/static/arenas.js")', (self.out / "static/site.js").read_text())

    def test_no_inline_code_and_says_so_without_scripts(self):
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.text), ["/static/site.js"])
        self.assertNotRegex(self.text, r"<script(?![^>]*\ssrc=)")
        self.assertNotIn(" style=", self.text)
        self.assertNotRegex(self.text, r"\son[a-z]+=")
        self.assertIn('class="acct-nojs notice"', self.text)
        self.assertIn("reads the zone's arenas", self.text)
        self.assertNotIn("account service", self.text, "a public page: nothing about accounts")

    def test_reads_only_the_public_arena_endpoints(self):
        js = ARENAS_JS.read_text()
        used = {re.sub(r"\$\{[^}]+\}", "{}", m) for m in re.findall(r'[`"](/api/[^`"?]*)', js)}
        self.assertEqual(used, {"/api/zones/{}/arenas", "/api/zones/{}/arena-log"})
        self.assertNotIn("method:", js, "reads only")
        self.assertNotRegex(js, r"innerHTML|outerHTML|insertAdjacentHTML|document\.write")

    def test_copy_is_plain(self):
        self.assertNotIn("!", re.sub(r"<[^>]+>", " ", self.text).replace("<!doctype", ""))
        for s in re.findall(r'"([A-Z][^"]{12,})"', ARENAS_JS.read_text()):
            self.assertNotIn("!", s, s)


if __name__ == "__main__":
    unittest.main()
