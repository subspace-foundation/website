"""The LVZ studio's page in the build: /create/lvz/, its scripts and styles, its link on Create, and
what its script asks for. Run: python3 -m unittest discover -s tests -v"""
import re
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

ROOT = Path(build.ROOT)
LVZ = ROOT / "static" / "lvz"


class LvzPage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        d = Path(cls.tmp.name)
        src = d / "src"
        (src / "examples").mkdir(parents=True)
        make_zip(src / "examples" / "hello.zip", {}, man=manifest({}))
        sources = d / "sources.toml"
        sources.write_text(SOURCE_TOML)
        cls.out = d / "dist"
        build.build(cls.out, local=src, sources_file=sources, cache=d / "c", releases={}, oss_pack=NO_OSS_PACK)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_page_is_built(self):
        page = (self.out / "create" / "lvz" / "index.html").read_text("utf-8")
        self.assertIn("<title>LVZ studio · Create · Foundation</title>", page)
        self.assertIn('<script type="module" src="/static/lvz/page.js"></script>', page)
        self.assertIn('href="/static/lvz/lvz.css"', page)
        self.assertIn('<a class="link" href="/create/">Create</a>', page)
        self.assertIn("<div data-lvz-studio></div>", page)
        for f in ("page.js", "studio.js", "studio-data.js", "lvz.js", "lvz-screen.js", "lvz.css"):
            self.assertTrue((self.out / "static" / "lvz" / f).is_file(), f)

    def test_creator_list_links_it(self):
        create = (self.out / "create" / "index.html").read_text("utf-8")
        self.assertIn('<a href="/create/lvz/"><b>LVZ studio</b></a>', create)

    def test_classes_it_needs_are_in_its_markup(self):
        # The studio finds its parts by class inside its own markup
        js = (LVZ / "studio.js").read_text("utf-8")
        markup = js.split("const TEMPLATE = `", 1)[1].split("`;", 1)[0]
        used = set(re.findall(r'q\("(lz-[a-z0-9]+)"\)', js))
        self.assertGreater(len(used), 20)
        have = set(c for attr in re.findall(r'class="([^"]+)"', markup) for c in attr.split())
        self.assertEqual(sorted(used - have), [])

    def test_requests_stay_on_the_site(self):
        # The studio's own files and the LVZ library fetch nothing themselves: what it asks for goes
        # through the site's clients (account.js api, armory-api.js, uploads.js, arena-send.js zoneOp),
        # all same-origin paths.
        for f in ("studio.js", "studio-data.js", "lvz.js", "lvz-screen.js", "page.js"):
            js = (LVZ / f).read_text("utf-8")
            self.assertNotRegex(js, r"\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|https?://", f)
        js = (LVZ / "studio.js").read_text("utf-8")
        imports = sorted(set(re.findall(r'from "([^"]+)"', js)))
        self.assertEqual(imports, ["../account.js", "../armory-api.js", "../map/arena-send.js", "../map/dialogs.js",
                                   "../map/library.js", "../map/lvl.js", "../uploads.js", "../zone-owner.js",
                                   "../zones.js", "./lvz.js", "./studio-data.js"])
        # the zone ops it uses: reads, the one file write, and the restart it offers after a publish
        self.assertEqual(sorted(set(re.findall(r'zoneOp\([^,]+, [^,]+, "([a-z_]+)"', js))),
                         ["add_arena_file", "arena_content", "restart_arena"])

    def test_old_dare_routes_are_gone(self):
        for f in ("studio.js", "studio-data.js", "lvz.js", "lvz-screen.js"):
            js = (LVZ / f).read_text("utf-8")
            self.assertNotRegex(js, r"[\"'`]/arena/", f)  # as a path in code; the header comment names them
            self.assertNotIn("X-Requested-With", js, f)
            self.assertNotRegex(js, r"window\.(Lvz|LvzScreen|Dlg|Lvl)\b", f)


if __name__ == "__main__":
    unittest.main()
