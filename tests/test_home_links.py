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
        # the Tileset tool (website#216) is ready too
        self.assertEqual({n for n, r in tools.items() if not r}, {"Armory and Foundry"})
        self.assertEqual(build.CREATOR_LINKS, {"Map editor": "/create/map/", "Tileset": "/create/tiles/", "Game mode creator": "/create/#build-arena",
                                               "Shipset and graphics generator": "/create/lab/",
                                               "Packs and scripts": "/create/#pack"})
        tile = build.creator_tiles().split("Shipset and graphics generator")[0].rsplit("<li", 1)[1]
        self.assertIn('href="/create/lab/"', tile)
        self.assertIn("ct-ready", tile)
        create = (ROOT / "templates/create.html").read_text("utf-8")
        ships = create[create.index('id="ships"'):]
        self.assertIn('href="/create/lab/"', ships[:ships.index("</section>")])


if __name__ == "__main__":
    unittest.main()
