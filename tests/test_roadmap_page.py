"""The roadmap page (/roadmap/, website#341) as built: the milestone path and the features board.
Its behaviour is static/roadmap.js, tested under node in tests/roadmap/; these tests check the page,
the top nav entry, and what the page's script may call.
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

ROOT = Path(__file__).resolve().parent.parent


class RoadmapPageTest(unittest.TestCase):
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
        cls.html = (cls.out / "roadmap/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_its_styles_module_and_no_js_notice(self):
        self.assertIn("<title>Roadmap · Foundation</title>", self.html)
        self.assertIn("data-roadmap", self.html)
        self.assertEqual(self.html.count("<h1"), 1)
        self.assertIn('href="/static/roadmap.css"', self.html)
        self.assertIn('import("/static/roadmap.js")', (self.out / "static/site.js").read_text())
        self.assertIn("This page needs JavaScript", self.html)
        self.assertNotIn("$nojs", self.html)

    def test_has_every_part_the_script_uses(self):
        js = (ROOT / "static/roadmap.js").read_text("utf-8")
        ids = set(re.findall(r'\$\("([a-z-]+)"\)', js))
        self.assertIn("board", ids)
        for i in sorted(ids):
            self.assertIn(f'id="{i}"', self.html, i)
        self.assertEqual(self.html.count("data-close"), 3, "each dialog can be closed")

    def test_in_the_top_nav_after_the_foundry_and_current_here(self):
        for page in ("index.html", "roadmap/index.html"):
            html = (self.out / page).read_text("utf-8")
            nav = re.search(r'<nav[^>]*id="nav"[^>]*>(.*?)</nav>', html, re.S)
            self.assertIsNotNone(nav, page)
            hrefs = re.findall(r'href="(/[a-z-]*/)"', nav.group(1))
            self.assertIn("/roadmap/", hrefs, page)
            self.assertEqual(hrefs.index("/roadmap/"), hrefs.index("/foundry/") + 1, page)
        nav = re.search(r'<nav[^>]*id="nav"[^>]*>(.*?)</nav>', self.html, re.S).group(1)
        self.assertRegex(nav, r'href="/roadmap/"[^>]*aria-current="page"')

    def test_the_script_only_calls_the_board_and_never_parses_markup(self):
        js = (ROOT / "static/roadmap.js").read_text("utf-8")
        self.assertIn('export const API = "/api/board";', js)
        self.assertEqual(set(re.findall(r'call\("([^"]*)"', js)), {"", "/vote", "/edit", "/move", "/merge", "/remove", "/milestones"})
        for bad in ("innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval("):
            self.assertNotIn(bad, js)
        self.assertNotIn("/account/api/features", js)


if __name__ == "__main__":
    unittest.main()
