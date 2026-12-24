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
# Dare's arena commands, which oss-server doesn't have: owners and staff use the site instead.
DARE_ONLY = {"makearena", "requestarena", "publish", "arenarequests", "arenalog", "myarena", "weblogin",
             "arenaset", "arenaget", "comod", "arenamap", "putlvz", "rmlvz", "approvearena",
             "declinearena", "arenaadmin", "a"}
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
                  "For everyone", "Owners and co-mods, in their own arena", "Staff", "The site", "Limits",
                  "Staff levels and scopes"):
            self.assertIn(f">{h}</h", ref)

    def test_the_reference_explains_staff_levels_and_scopes(self):
        # website#501: what each level does in an arena, where a level holds, and an older zone
        ref = self.pages["arena-owner-reference"]
        self.assertIn('href="#levels"', ref)
        for words in ("moderator", "super moderator", "operator", "(public)", "<code>duel2</code>",
                      "zonelink_arenas", "older than 0.28.0"):
            self.assertIn(words, ref)

    def test_every_link_is_a_page_the_site_builds_or_a_section_here(self):
        for k, text in self.pages.items():
            main = text[text.index("<main"):text.index("</main>")]
            ids = set(re.findall(r'id="([^"]+)"', main))
            hrefs = re.findall(r'href="([^"]*)"', main)
            self.assertTrue(hrefs, k)
            for href in hrefs:
                with self.subTest(k, href=href):
                    if href.startswith("#"):
                        self.assertIn(href[1:], ids)
                        continue
                    self.assertTrue(href.startswith("/") and href.endswith("/"), href)
                    self.assertTrue((self.out / href.strip("/") / "index.html").is_file(), href)

    def test_every_command_is_one_oss_server_has(self):
        """Any ?command in the text, in code or in prose, outside links."""
        for k, text in self.pages.items():
            main = text[text.index("<main"):text.index("</main>")]
            words = re.sub(r"<[^>]*>", " ", main)
            named = {w.lower() for w in re.findall(r"(?<![\w/=&])\?([A-Za-z]+)", words)}
            with self.subTest(k):
                self.assertFalse(named & DARE_ONLY, named & DARE_ONLY)
                self.assertLessEqual(named, COMMANDS, named - COMMANDS)
        self.assertEqual(set(re.findall(r"<code>\?([a-z]+)", self.pages["arena-owner-reference"])),
                         COMMANDS, "the reference names each command oss-server gives owners and staff")

    def test_owner_limits_are_the_zone_defaults(self):
        """Each limit in its own item of Limits, with what it limits (oss-server's [Arenas] and
        [Features] defaults, site-service's 3 requests a day)."""
        ref = self.pages["arena-owner-reference"]
        sec = ref[ref.index('id="limits"'):]
        items = [re.sub(r"<[^>]*>", "", li) for li in re.findall(r"<li>(.*?)</li>", sec[:sec.index("</section>")], re.S)]
        def item(label):
            found = [i for i in items if i.startswith(label)]
            self.assertEqual(len(found), 1, label)
            return found[0]
        self.assertIn("One arena per player", item("One arena per player"))
        self.assertIn("5 requests a day for the whole zone", item("One arena per player"))
        self.assertIn("3 requests a day from one account", item("One arena per player"))
        self.assertIn("Up to 5 co-mods", item("Up to 5 co-mods"))
        self.assertIn("at most 2 MiB", item("Map:"))
        self.assertIn("at most 5 MiB each, at most 10 per arena", item("Level files:"))
        self.assertIn("at most 5 per arena", item("Game modes:"))
        controls = item("Controls:")
        for fact in ("at most 50 players", "at most 4 restarts an hour", "up to 7 days ahead",
                     "at most 5 timed messages", "1 to 200 characters", "every 5 minutes"):
            self.assertIn(fact, controls)
        self.assertIn("at most 20 a minute", item("Settings and other changes:"))
        self.assertIn("30 days", item("An arena nobody enters"))
        making = ref[ref.index('id="making"'):ref.index('id="roles"')]
        self.assertIn("up to 120 characters", making)
        self.assertIn("1 to 15 lower-case letters", making)

    def test_no_private_path_or_address(self):
        for k, text in self.pages.items():
            self.assertNotRegex(text, r"/Users/|/home/|/private/|/tmp/|~/|[A-Za-z]:\\|[\w.]+@[\w-]+\.[a-z]", k)

    def test_the_directory_is_not_said_to_leave_out_hidden_arenas(self):
        """The site's directory lists every active owned arena, whatever its privacy
        (site-service crates/site-link, directory and public_arenas)."""
        for k, text in self.pages.items():
            self.assertNotRegex(text, r"apart from hidden|isn't hidden|open owned", k)
            self.assertIn("hidden and invite-only ones too", text, k)

    def test_no_link_to_the_dare_site(self):
        for k, text in self.pages.items():
            self.assertNotIn("subspacefoundation.com", text, k)
            self.assertNotIn("/arena/me", text, k)


if __name__ == "__main__":
    unittest.main()
