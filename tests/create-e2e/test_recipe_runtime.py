"""The HUD timer recipe's design data, run by the shipped runtime in oss-pack's sandbox.

make_recipe_packs.mjs builds packs from what recipes.js makes (with oss-pack checking each, the
grid font it draws included); these run them headless and read what they draw, play and print.
Needs node and OSS_PACK (the oss-pack binary).
"""
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
NODE = shutil.which("node")
OSS_PACK = os.environ.get("OSS_PACK")
ME = ["--me", "8192,8192,1,0"]


@unittest.skipUnless(NODE and OSS_PACK, "needs node and OSS_PACK (the oss-pack binary)")
class RecipeRuntime(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name)
        subprocess.run([NODE, str(HERE / "make_recipe_packs.mjs"), str(cls.out)], cwd=ROOT,
                       check=True, capture_output=True, text=True)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def run_pack(self, name, *args):
        res = subprocess.run([OSS_PACK, "run", str(self.out / f"{name}.zip"), *ME, *args],
                             capture_output=True, text=True)
        text = res.stdout + res.stderr
        self.assertEqual(res.returncode, 0, text)
        self.assertIn(f"valid pack e2e.recipe-{name}", text)
        self.assertNotRegex(text, r"(?i)\berror\b|disabled", text)
        return text

    def clock(self, text):
        """The clock as it changed: [(seconds, text, colour, scale)]."""
        return [(float(t), s, c, float(k)) for t, s, c, k in
                re.findall(r"\[\s*([\d.]+)s\] prints: clock (\S*) (\S+) (\S+)", text)]

    def plays(self, text):
        return [(float(t), s) for t, s in re.findall(r"\[\s*([\d.]+)s\] plays sounds/(\S+)\.wav", text)]

    def test_keys_start_stop_and_reset_a_countdown(self):
        # Each key half a second from the counter's seconds (which run from when F9 started it).
        text = self.run_pack("keys", "--key", "0.5:F9", "--key", "3:F10", "--key", "3.5:F11",
                             "--key", "4:F9", "--duration", "11")
        self.assertIn("prints: hud_panel timer 48x26 tl 8 8 range 48-192 26-104", text)
        seen = [s for _, s, _, _ in self.clock(text)]
        # Waits at its time, counts from F9, holds at F10, goes back at F11, runs out from F9 again.
        self.assertEqual(seen, ["0:06", "0:05", "0:04", "0:06", "0:05", "0:04", "0:03", "0:02", "0:01", "0:00"], text)
        held = [t for t, s, _, _ in self.clock(text) if s == "0:04"]
        self.assertLess(held[0], 3.5)
        self.assertGreater(held[1], 5.5)  # nothing counted while stopped
        colours = {s: c for _, s, c, _ in self.clock(text)}
        self.assertEqual([colours[s] for s in ["0:06", "0:04", "0:03", "0:01", "0:00"]],
                         ["#ffffff", "#ffffff", "#ff4040", "#ff4040", "#ff4040"])
        sounds = self.plays(text)
        self.assertEqual([s for _, s in sounds], ["timer-tick"] * 3 + ["timer-end"], text)
        self.assertGreater(sounds[0][0], 6.5)  # the ticks are the last 3 seconds of the second run
        # Just the numbers: an outline's 8 copies beneath the text, no box.
        self.assertNotIn("rect(", text)
        first = next(line for line in text.splitlines() if "on_draw_hud draws" in line)
        self.assertEqual(len(re.findall(r'text\([^)]*"0:06"', first)), 8, first)  # the trace shows 8 ...
        self.assertTrue(first.endswith("and 1 more"), first)                          # ... and counts the 9th

    def test_the_defaults_count_down_in_a_grid_font_box_the_player_can_grow(self):
        text = self.run_pack("defaults", "--duration", "2.2")
        self.assertIn("prints: hud_panel timer 62x26 tl 8 8 range 62-248 26-104", text)
        first = next(line for line in text.splitlines() if "on_draw_hud draws" in line)
        # The player made it twice as big: the box fills it, the text grows about its middle.
        self.assertIn("rect(100, 200, 124, 52, {fill = true})", first)
        self.assertIn('text(162, 214, "2:00", {align = "center"})', first)
        clock = self.clock(text)
        self.assertEqual([s for _, s, _, _ in clock[:3]], ["2:00", "1:59", "1:58"], text)
        self.assertEqual(clock[0][3], 1.5)  # 0.75 at its own size
        self.assertEqual(self.plays(text), [])

    def test_counting_up_with_a_title_and_a_start_sound(self):
        text = self.run_pack("up", "--duration", "5")
        self.assertIn("prints: hud_panel timer 78x45 bc 0 -8 range 78-312 45-180", text)
        first = next(line for line in text.splitlines() if "on_draw_hud draws" in line)
        self.assertIn('text(139, 202.5, "ROUND", {align = "center"})', first)
        clock = self.clock(text)
        self.assertEqual([(s, c) for _, s, c, _ in clock],
                         [("0:00", "#ffffff"), ("0:01", "#ffffff"), ("0:02", "#ff4040"),
                          ("0:03", "#ff4040"), ("0:04", "#ff4040")], text)
        self.assertEqual(self.plays(text), [(0.0, "timer-start")])

    def test_the_arenas_timer_shows_nothing_while_the_arena_runs_none(self):
        text = self.run_pack("arena", "--duration", "1")
        self.assertIn("prints: hud_panel timer 54x26 mr -8 0 range 54-216 26-104", text)
        self.assertIn('text(127, 205, "", {align = "center"})', text)
        self.assertEqual(self.plays(text), [])


if __name__ == "__main__":
    unittest.main()
