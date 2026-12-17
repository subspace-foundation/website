"""The arena owner guides under /docs/ (website#343), as built.

They are the Dare zone's two owner guides, ported to a zone linked to this site: every section is
there, every link goes to a page this site builds, and every command they name is one oss-server
has (its docs/arenaown.md and docs/zone-link.md, and the default groupdef.conf). Dare's own
commands, which oss-server doesn't have, must not come back.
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

# The in-game commands the guides may name: oss-server's, as its docs give them.
COMMANDS = {"arena", "go", "link", "ownerset", "arenaowner", "setgroup"}
# Dare's arena commands. oss-server has none of them: owners and staff use the site instead.
DARE_ONLY = {"makearena", "requestarena", "publish", "arenarequests", "arenalog", "myarena", "weblogin",
             "arenaset", "arenaget", "comod", "arenamap", "putlvz", "rmlvz", "approvearena",
             "declinearena", "arenaadmin", "rmgroup", "a"}
GUIDES = {"arena-owners": "Arena ownership", "arena-owner-reference": "Owning an arena"}


class DocsGuides(unittest.TestCase):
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
        cls.pages = {k: (cls.out / "docs" / k / "index.html").read_text("utf-8") for k in GUIDES}
        cls.index = (cls.out / "docs/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_each_guide_is_built_with_one_heading_and_its_title(self):
        for k, title in GUIDES.items():
            with self.subTest(k):
                text = self.pages[k]
                self.assertEqual(text.count("<h1"), 1)
                self.assertIn(f"<title>{title} · Docs · Foundation</title>", text)
                self.assertIn('<a href="/docs/" aria-current="page">Docs</a>', text)

    def test_the_docs_page_links_both(self):
        for k in GUIDES:
            self.assertIn(f'href="/docs/{k}/"', self.index)
        self.assertIn('href="/docs/arena-owner-reference/"', self.pages["arena-owners"])

    def test_every_section_of_the_dare_guides_is_there(self):
        owners = self.pages["arena-owners"]
        for h in ("Make an arena yours", "Get started", "Get a pilot name.", "Launch your arena.", "Make it yours.",
                  "Running your arena", "What can owners change?", "What can moderators do?",
                  "What happens to inactive arenas?"):
            self.assertIn(h, owners)
        ref = self.pages["arena-owner-reference"]
        for h in ("First: claim your name", "Making an arena", "What owners and co-mods can do", "Commands",
                  "For everyone", "Owners and co-mods, in their own arena", "Staff", "The site", "Limits"):
            self.assertIn(f">{h}</h", ref)

    def test_every_local_link_is_a_page_the_site_builds(self):
        for k, text in self.pages.items():
            main = text[text.index("<main"):text.index("</main>")]
            for href in re.findall(r'href="(/[^"#?]*)', main):
                with self.subTest(k, href=href):
                    self.assertTrue(href.endswith("/"), href)
                    self.assertTrue((self.out / href.strip("/") / "index.html").is_file(), href)

    def test_every_command_is_one_oss_server_has(self):
        for k, text in self.pages.items():
            named = set(re.findall(r"<code>\?([a-z]+)", text))
            with self.subTest(k):
                self.assertTrue(named, "names some commands")
                self.assertLessEqual(named, COMMANDS, named - COMMANDS)
                self.assertFalse(named & DARE_ONLY, named & DARE_ONLY)

    def test_no_link_to_the_dare_site(self):
        for k, text in self.pages.items():
            self.assertNotIn("subspacefoundation.com", text, k)
            self.assertNotIn("/arena/me", text, k)


if __name__ == "__main__":
    unittest.main()
