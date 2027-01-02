"""The homepage links only to pages that work when opened from the homepage. A page a zone opens
(the sign-in handoff, /sign-in/pass/) dead-ends without the zone's return address, so a homepage
link to it promises a page that isn't there (website#187)."""

import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import build  # noqa: E402

# What a page says when it was not opened from a zone: such a page is the zone's, not the site's.
ZONE_ONLY = "Open this page from a zone"


def zone_only_routes() -> set[str]:
    routes = set()
    for route, template, _ in build.ACCOUNT_PAGES:
        if ZONE_ONLY in (ROOT / "templates/account" / template).read_text("utf-8"):
            routes.add(f"/{route}/")
    return routes


class HomeLinks(unittest.TestCase):
    def test_zone_only_pages_are_found(self):
        self.assertIn("/sign-in/pass/", zone_only_routes())

    def test_no_homepage_link_goes_to_a_page_only_a_zone_opens(self):
        home = (ROOT / "templates/home.html").read_text("utf-8")
        links = set(re.findall(r'href="([^"]+)"', home))
        self.assertFalse(links & zone_only_routes(), links & zone_only_routes())

    def test_the_also_here_row_has_open_arenas(self):
        home = (ROOT / "templates/home.html").read_text("utf-8")
        row = home[home.index('aria-label="Also here"'):]
        row = row[:row.index("</section>")]
        self.assertIn('<a href="/arenas/"><b>Open arenas</b><small>Find one to fly in, or start your own</small></a>', row)
        self.assertNotIn("Connection perks", row)

    def test_the_ship_generator_tile_is_ready_and_opens_the_ship_lab(self):
        # website#222: only the ship generator's tile changed; the rest are as they were
        tools = {name: ready for name, _line, ready, _pic in build.CREATOR_TOOLS}
        self.assertTrue(tools["Shipset and graphics generator"])
        self.assertEqual(build.CREATOR_LINKS["Shipset and graphics generator"], "/create/lab/")
        # the Tileset tool (website#216) is ready too, and since website#253 every tool is
        self.assertEqual({n for n, r in tools.items() if not r}, set())
        self.assertEqual(build.CREATOR_LINKS, {"Map editor": "/create/map/", "Tileset": "/create/tiles/",
                                               "Game mode creator": "/my-arenas/",
                                               "Shipset and graphics generator": "/create/lab/",
                                               "Packs and scripts": "/create/#pack",
                                               "Armory and Foundry": "/armory/"})
        tile = build.creator_tiles().split("Shipset and graphics generator")[0].rsplit("<li", 1)[1]
        self.assertIn('href="/create/lab/"', tile)
        self.assertIn("ct-ready", tile)
        create = (ROOT / "templates/create.html").read_text("utf-8")
        ships = create[create.index('id="ships"'):]
        self.assertIn('href="/create/lab/"', ships[:ships.index("</section>")])

    def test_every_tool_tile_links_to_its_page(self):
        # website#253: every tool with a page links to it, and the Armory and Foundry tile opens the
        # Armory. Bots is managed in the game (and on an arena's Bots tab), so its tile stays plain.
        tiles = build.creator_tiles()
        self.assertNotIn("ct-off", tiles)
        plain = re.findall(r'<div class="ct(?: ct-wide)?"><div class="ct-pic">.*?<b>([^<]+)</b>', tiles)
        self.assertEqual(plain, ["Bots"])
        wide = tiles.split("Armory and Foundry")[0].rsplit("<li", 1)[1]
        self.assertIn('href="/armory/"', wide)


class AccountMenu(unittest.TestCase):
    """website#253: once signed in, the header's account key opens a menu of the player's own pages,
    so My arenas, My zones and My Armory are two clicks from any page."""

    def page(self):
        return build.render("create.html", "Create", "/create/", "", build_arena="")

    def test_every_page_has_the_menu_beside_the_key(self):
        page = self.page()
        key = page.index('class="btn btn-secondary btn-sm acct-key"')
        menu = page[page.index('<div class="acct-menu" id="acct-menu" hidden>'):]
        self.assertGreater(page.index('id="acct-menu"'), key)
        menu = menu[:menu.index("</div>")]
        links = re.findall(r'<a href="([^"]+)"[^>]*>([^<]+)</a>', menu)
        self.assertEqual(links, [("/my-arenas/", "My arenas"), ("/zones/", "My zones"),
                                 ("/armory/", "My Armory"), ("/inbox/", "Inbox"), ("/friends/", "Friends"),
                                 ("/settings/", "Account")])
        self.assertIn('<button type="button" class="acct-out">Sign out</button>', menu)

    def test_the_inbox_key_sits_before_the_account_key_hidden_until_signed_in(self):
        page = self.page()
        inbox = page.index('<a class="inbox-key" href="/inbox/"')
        self.assertLess(inbox, page.index('class="btn btn-secondary btn-sm acct-key"'))
        tag = page[inbox:page.index(">", inbox) + 1]
        self.assertIn(" hidden>", tag)
        self.assertIn('aria-label="Inbox"', tag)
        self.assertNotIn("aria-current", tag)
        self.assertIn('<span class="inbox-badge" aria-hidden="true" hidden></span>', page)
        inbox_page = build.render("account/inbox.html", "Inbox", "/inbox/", "", nojs="")
        self.assertRegex(inbox_page, r'<a class="inbox-key" href="/inbox/"[^>]* aria-current="page" hidden>')

    def test_site_js_opens_and_closes_the_menu(self):
        js = (ROOT / "static/site.js").read_text("utf-8")
        for bit in ('"aria-expanded"', '"Escape"', '"/api/sessions/current"', "forgetPilot",
                    'aria-controls", "acct-menu"'):
            self.assertIn(bit, js)


class HomeShowcase(unittest.TestCase):
    """website#281: the showcase cards are all one size, previews cropped rather than shrunk, and no
    label over a preview."""

    def test_cards_are_one_size_and_previews_keep_their_scale(self):
        css = (ROOT / "static/site.css").read_text("utf-8")
        self.assertIn(".hs { display: grid; grid-template-columns: 384px minmax(0, 1fr);", css)
        self.assertIn("max-width: 384px; aspect-ratio: 16 / 9;", css)
        self.assertNotIn(".hs:nth-child(even)", css)   # every card the same, on the same side
        # the recording stays one CSS pixel per game pixel, cropped by the card
        self.assertIn("video.hs-clip { position: absolute; left: 50%; top: 50%; width: 640px; height: 360px;", css)
        js = (ROOT / "static/site.js").read_text("utf-8")
        # the voice menu's narrow crop is 384x216 game pixels: one per CSS pixel on a 384-wide card
        self.assertIn("crop: [0, 40, 400, 225], narrow: [0, 56, 384, 216]", js)
        # the kill streak's narrow crop holds its widest banner (24 letters, 8 px each, + 24) whole
        self.assertIn("crop: [112, 37, 416, 234], narrow: [200, 60, 240, 135]", js)
        self.assertLessEqual(200, (640 - (24 * 8 + 24)) // 2)
        self.assertGreaterEqual(200 + 240, (640 + 24 * 8 + 24) // 2)

    def test_no_label_over_a_showcase_preview(self):
        src = (ROOT / "build.py").read_text("utf-8")
        stage = src[src.index("def home_stage("):src.index("def home_body(")]
        self.assertNotIn("hc-live", stage)
        self.assertNotIn("Recorded in game", stage)

    def test_no_label_over_any_home_preview(self):
        # website#281: the feature cards' previews have none either, and the label's style is gone
        src = (ROOT / "build.py").read_text("utf-8")
        card = src[src.index("def home_card("):src.index("def home_stage(")]
        self.assertNotIn("hc-live", card)
        self.assertNotIn("Live preview", card)
        self.assertNotIn(".hc-live", (ROOT / "static/site.css").read_text("utf-8"))

    def test_the_name_effects_clip_is_1280x720_from_the_pack_at_1_4_1(self):
        # re-recorded from Name Effects 1.4.1 (oss-client#399, #403), as docs/recording-shots.md says
        import struct
        jpg = (ROOT / "static/shots/name-fx.jpg").read_bytes()
        i = 2
        while jpg[i + 1] not in (0xC0, 0xC2):
            i += 2 + struct.unpack(">H", jpg[i + 2:i + 4])[0]
        h, w = struct.unpack(">HH", jpg[i + 5:i + 9])
        self.assertEqual((w, h), (1280, 720))
        src = (ROOT / "sources.toml").read_text("utf-8")
        block = src[src.index('name = "oss-client name effects"'):]
        self.assertIn('rev = "ed0548b575f44d7d3831e11fcc3a8deb9938bea7"', block[:400])
        self.assertTrue((ROOT / "docs/recording-shots.md").is_file())


if __name__ == "__main__":
    unittest.main()
