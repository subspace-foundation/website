"""Beyond Continuum (/whats-new/, website#201): the page for Continuum players, and its nav tab."""
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build  # noqa: E402

ROOT = Path(build.__file__).parent


def page() -> str:
    return build.render("whats-new.html", f"{build.WHATS_NEW_TITLE} · Foundation", build.WHATS_NEW_PAGE, "",
                        page_title=build.esc(build.WHATS_NEW_TITLE), graphics_reel=build.graphics_reel(),
                        mode_reel=build.mode_reel())


def text(html: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html)).replace("&#x27;", "'")


class WhatsNew(unittest.TestCase):
    def test_the_tab_is_in_every_pages_nav_and_marks_this_page(self):
        self.assertEqual(build.NAV[0], ("/whats-new/", "What's new"))
        self.assertIn('<a href="/whats-new/" aria-current="page">What\'s new</a>', page())
        other = build.render("features.html", "Features · Foundation", "/features/", "")
        self.assertIn('<a href="/whats-new/">What\'s new</a>', other)

    def test_the_title_and_the_four_sections(self):
        html = page()
        self.assertIn("<title>Beyond Continuum · Foundation</title>", html)
        self.assertIn('<h1 class="h1">Beyond Continuum</h1>', html)
        self.assertIn('href="/static/whats-new.css"', html)
        self.assertTrue((ROOT / "static" / "whats-new.css").is_file())
        for sec in ("players", "owners", "creators", "hood"):
            self.assertIn(f'id="{sec}"', html)
            self.assertIn(f'href="#{sec}"', html)

    def test_every_point_of_the_material_is_there(self):
        words = text(page())
        for point in (
                "One client for everything", "New screens, not just maps", "can't carry sounds", "Modern graphics",
                "Smoother play", "Packs download once, and run sandboxed", "The same pack, each zone's way",
                "Your own packs", "In today's packs",
                "Your ASSS zone moves over", "Game modes as Lua modules", "Signed features: safe to switch on",
                "Only what you trust installs", "Modules keep to their limits", "Money can't be bypassed",
                "Players are protected too", "Matchmaking built in", "Bots with a play style",
                "Run it from the website", "Admin tools", "Security for an open client", "Built for big arenas",
                "Creator tools", "Pack tools", "Rust, on a shared core", "Plays with the classics",
                "WebTransport (QUIC)"):
            self.assertIn(point, words)

    def test_nothing_it_must_not_claim(self):
        words = text(page()).lower()
        self.assertIn("not every asss module is ported yet", words)
        words = words.replace("not every asss module is ported yet", "")  # the one place it's said, as a "not"
        for claim in ("every asss module", "all asss modules", "game runs over quic", "over quic for",
                      "continuum can join", "continuum clients can join", "encryption", "opensec",
                      "download it now", "released for"):
            self.assertNotIn(claim, words)

    def test_the_reel_slots_keep_their_size_until_the_reels_land(self):
        html = page()
        self.assertIn('class="reel"', html)
        self.assertEqual(html.count("<figure>"), 7, "one tile per game mode")
        for mode in ("ctf", "hold-base", "escort", "duel"):
            self.assertIn(f'src="/static/modes/{mode}.svg"', html)


class Reels(unittest.TestCase):
    """website#202: the Modern graphics reel and the game-mode strip."""

    def test_the_graphics_reel_plays_clips_the_site_has(self):
        html = build.graphics_reel()
        self.assertIn("data-reel", html)
        self.assertEqual(html.count("data-src="), len(build.GRAPHICS_REEL))
        for name, clip, a, b in build.GRAPHICS_REEL:
            self.assertTrue((ROOT / "static" / "shots" / f"{clip}.mp4").is_file(), clip)
            self.assertTrue((ROOT / "static" / "shots" / f"{clip}.jpg").is_file(), clip)
            self.assertLess(a, b)
            self.assertIn(f'data-src="/static/shots/{clip}.mp4" data-start="{a}" data-end="{b}"', html)
        self.assertIn('preload="none"', html)
        self.assertIn('src="/static/reel.js"', page())

    def test_a_mode_with_no_clip_shows_its_picture_and_a_dropped_in_clip_plays(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            shots = Path(d)
            html = build.mode_reel(shots)
            self.assertEqual(html.count("CLIP COMING"), len(build.MODE_REEL))
            self.assertIn('src="/static/modes/ctf.svg"', html)
            self.assertIn('src="/static/modes/mode.svg"', html)
            (shots / "ctf.mp4").write_bytes(b"x")
            self.assertEqual(build.mode_reel(shots).count("CLIP COMING"), len(build.MODE_REEL), "a clip needs its poster")
            (shots / "ctf.jpg").write_bytes(b"x")
            html = build.mode_reel(shots)
            self.assertEqual(html.count("CLIP COMING"), len(build.MODE_REEL) - 1)
            self.assertIn('<source src="/static/shots/modes/ctf.mp4" type="video/mp4">', html)
            self.assertIn('poster="/static/shots/modes/ctf.jpg"', html)
            self.assertIn("loop", html)


if __name__ == "__main__":
    unittest.main()
