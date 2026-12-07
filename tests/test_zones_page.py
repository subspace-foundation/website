"""The My zones page (/zones/) as built.

Its behaviour in the browser is static/zones.js, tested under node in tests/zones/; these tests
check what the page promises: it is built among the account pages, it runs no inline code, it says
what to do without scripts, and zones.js calls only the site service's zone link endpoints
(site-service docs/api.md).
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

ZONES_JS = build.ROOT / "static" / "zones.js"
API = {
    ("POST", "/api/me/link-codes"), ("GET", "/api/me/zones"), ("DELETE", "/api/me/zones/{}"),
    ("POST", "/api/me/zones/{}/ops"), ("DELETE", "/api/me/bindings/{}"),
}


class ZonesPage(unittest.TestCase):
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
        cls.text = (cls.out / "zones/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_one_heading_and_a_title(self):
        self.assertIn("data-zones", self.text)
        self.assertEqual(self.text.count("<h1"), 1)
        self.assertIn("<title>My zones · Foundation</title>", self.text)
        self.assertTrue((self.out / "static/zones.js").is_file())
        self.assertTrue((self.out / "static/zones.css").is_file())
        self.assertTrue((self.out / "static/lvl-view.js").is_file())
        self.assertIn('import("/static/zones.js")', (self.out / "static/site.js").read_text())

    def test_settings_links_here(self):
        self.assertIn('href="/zones/"', (self.out / "settings/index.html").read_text("utf-8"))

    def test_no_inline_code(self):
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.text), ["/static/site.js"])
        self.assertNotRegex(self.text, r"<script(?![^>]*\ssrc=)")
        self.assertNotIn(" style=", self.text)
        self.assertNotRegex(self.text, r"\son[a-z]+=")

    def test_without_scripts_it_says_so_and_buttons_wait(self):
        self.assertIn('class="acct-nojs notice"', self.text)
        self.assertIn("needs JavaScript", self.text)
        for b in re.findall(r"<button[^>]*data-code=[^>]*>", self.text):
            self.assertIn("disabled", b)

    def test_zones_js_calls_only_the_link_endpoints(self):
        used = set()
        for m in re.finditer(r'call\(\s*[`"](/api/[^`"]*)[`"](?:,\s*\{\s*method:\s*"([A-Z]+)")?', ZONES_JS.read_text()):
            used.add((m.group(2) or "GET", re.sub(r"\$\{[^}]+\}", "{}", m.group(1))))
        self.assertEqual(used, API)

    def test_zone_text_is_never_markup(self):
        self.assertNotRegex(ZONES_JS.read_text(), r"innerHTML|outerHTML|insertAdjacentHTML|document\.write")

    def test_copy_is_plain(self):
        self.assertNotIn("!", re.sub(r"<[^>]+>", " ", self.text).replace("<!doctype", ""))
        js = ZONES_JS.read_text()
        for s in re.findall(r'"([A-Z][^"]{12,})"', js) + re.findall(r"`([A-Z][^`]{12,})`", js):
            self.assertNotIn("!", s, s)


if __name__ == "__main__":
    unittest.main()
