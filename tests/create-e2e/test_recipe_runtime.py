"""The HUD timer, streak banner, team scoreboard and kill feed recipes' design data, run by the shipped runtime in oss-pack's sandbox.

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
import zipfile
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

    def clocks(self, text):
        """Each change of the timer's text: [(seconds, text)]."""
        return [(float(t), c) for t, c in re.findall(r"\[\s*([\d.]+)s\] prints: clock (\S+) ", text)]

    def test_the_games_clock_counts_as_the_game_mode_gives_it(self):
        text = self.run_pack("game", "--duration", "4")
        self.assertIn("prints: hud_panel timer 54x26 tc 0 8 range 54-216 26-104", text)
        seen = self.clocks(text)
        # Down from 3.5 s (rounded up, so 0:04 first), then up from 59.5 s (rounded down) at 2 s:
        # 60 s at 2.5 s, and 61 s at 3.5 s (60.5 s at 3 s is still 1:00).
        self.assertEqual([c for _, c in seen], ["0:04", "0:03", "0:02", "0:59", "1:00", "1:01"], text)
        for (at, _), want in zip(seen[1:], [0.5, 1.5, 2.0, 2.5, 3.5]):
            self.assertTrue(want <= at < want + 0.15, (seen, want))  # at the next draw
        self.assertEqual(self.plays(text), [])

    def test_the_games_clock_on_a_client_that_cant_read_it_holds_its_place(self):
        text = self.run_pack("game-none", "--duration", "1")
        self.assertEqual([c for _, c in self.clocks(text)], ["-:--"], text)
        self.assertEqual(self.plays(text), [])

    def banners(self, text):
        """The banner as it changed: [(seconds, [(text, alpha)])], each text once (an outline draws copies)."""
        out = []
        for t, rest in re.findall(r"\[\s*([\d.]+)s\] prints: banner (.*)", text):
            seen = []
            for s, a in re.findall(r'"([^"]*)"@(\S+)', rest):
                if (s, float(a)) not in seen:
                    seen.append((s, float(a)))
            out.append((float(t), seen))
        return out

    def test_a_streak_shows_each_title_with_a_sound_and_a_burst_and_its_end_says_so(self):
        text = self.run_pack("banner-streak", "--duration", "7")
        self.assertIn("prints: hud_panel streak 160x50 tc 0 36 range 160-640 50-200", text)
        seen = self.banners(text)
        self.assertEqual([b for _, b in seen], [
            [],
            [("TRIPLE KILL", 1.0), ("3 IN A ROW", 0.85)],
            [("RAMPAGE", 1.0), ("4 IN A ROW", 0.85)],
            # The end's words in a line of their own, in the middle: the title and count fade out.
            [("RAMPAGE", 0.0), ("4 IN A ROW", 0.0), ("STREAK OVER", 1.0)],
            [("STREAK OVER", 1.0)],
            [("STREAK OVER", 0.0)],  # fading: the client eases it to nothing
            [],
        ], text)
        # The third kill (1.5 s) is the first banner; the kill after my death (4 s) shows none.
        times = [t for t, _ in seen]
        self.assertTrue(1.5 <= times[1] < 1.7 and 2.0 <= times[2] < 2.2 and 3.0 <= times[3] < 3.2, times)
        self.assertTrue(3.4 <= times[4] < 3.6, times)  # the title's 0.4 s fade
        self.assertTrue(5.0 <= times[5] < 5.2, times)  # 2 s after STREAK OVER
        self.assertTrue(5.4 <= times[6] < 5.6, times)  # and its 0.4 s fade
        self.assertEqual([s for _, s in self.plays(text)], ["streak-kill", "streak-kill", "streak-ended"], text)
        self.assertEqual(len(re.findall(r"bursts 24 squares at \(8192, 8192\)", text)), 2, text)

    def test_from_a_streak_of_six_every_kill_after_shows_the_last_title_with_its_count(self):
        text = self.run_pack("banner-six", "--duration", "5")
        self.assertIn("prints: hud_panel streak 120x50 br -8 -8 range 120-480 50-200", text)
        seen = [b for _, b in self.banners(text)]
        self.assertEqual(seen, [
            [],
            [("GODLIKE", 1.0), ("6 IN A ROW", 0.85)],
            [("GODLIKE", 1.0), ("7 IN A ROW", 0.85)],
            [("GODLIKE", 1.0), ("8 IN A ROW", 0.85)],
            [("GODLIKE", 0.0), ("8 IN A ROW", 0.0)],
            [],
        ], text)
        self.assertEqual(self.plays(text), [])
        self.assertNotIn("bursts", text)

    def boards(self, text):
        """The scoreboard as it changed: [(seconds, [(text, colour, alpha)], [(rect colour, alpha)])]."""
        out = []
        for t, texts, rects in re.findall(r"\[\s*([\d.]+)s\] prints: board (.*) \| ?(.*)", text):
            out.append((float(t), [(s, c, float(a)) for s, c, a in re.findall(r'"([^"]*)"(#[0-9a-f]{6})@(\S+)', texts)],
                        [(c, float(a)) for c, a in re.findall(r"(#[0-9a-f]{6})@(\S+)", rects)]))
        return out

    def test_side_by_side_scores_follow_the_client_and_a_goal_flashes_and_chimes(self):
        text = self.run_pack("score-versus", "--duration", "4")
        self.assertIn("prints: hud_panel scoreboard 199x50 tc 0 36 range 199-796 50-200", text)
        seen = self.boards(text)
        first = seen[0]
        self.assertEqual(first[1], [("RED", "#ff6060", 1.0), ("0", "#ff6060", 1.0), (":", "#ffffff", 0.7), ("0", "#60a8ff", 1.0),
                                    ("BLUE", "#60a8ff", 1.0), ("1:34", "#ffffff", 0.85)], text)
        self.assertEqual(first[2], [("#101820", 0.6)], "the box alone: no flash yet")
        # The scores as the client gives them, after each goal: 1-0, 1-1, 2-1.
        scores = []
        for _, texts, _ in seen:
            pair = (texts[1][0], texts[3][0])
            if not scores or scores[-1] != pair:
                scores.append(pair)
        self.assertEqual(scores, [("0", "0"), ("1", "0"), ("1", "1"), ("2", "1")], text)
        # The timer counts down with the arena's: 94 s until 0.5 s, then a second a second, to 1:30
        # at 3.5 s (the run ends at 4).
        clocks = []
        for _, texts, _ in seen:
            if texts[5][0] not in clocks:
                clocks.append(texts[5][0])
        self.assertEqual(clocks, ["1:34", "1:33", "1:32", "1:31", "1:30"], text)
        # Each goal: the flash (white, see-through) and GOAL! over the board, and the chime.
        flashes = [t for t, _, rects in seen if ("#ffffff", 0.4) in rects]
        self.assertEqual(len(flashes), 3, text)
        for at, goal in zip(flashes, [0.5, 2.0, 3.5]):
            self.assertTrue(goal <= at < goal + 0.2, flashes)  # at the next draw (10 a second)
        words = [t for t, texts, _ in seen if ("GOAL!", "#ffd060", 1.0) in texts]
        self.assertTrue(words and 0.5 <= words[0] < 0.7, words)
        self.assertEqual([s for _, s in self.plays(text)], ["scoreboard-goal"] * 3, text)

    def test_a_list_in_the_clients_font_shows_each_team_on_its_own_line(self):
        text = self.run_pack("score-list", "--duration", "2")
        self.assertIn("prints: hud_panel scoreboard 96x56 tl 8 8 range 96-384 56-224", text)
        seen = self.boards(text)
        self.assertEqual([texts for _, texts, _ in seen], [
            [("RED", "#ff6060", 1.0), ("0", "#ffffff", 1.0), ("BLUE", "#60a8ff", 1.0), ("0", "#ffffff", 1.0)],
            [("RED", "#ff6060", 1.0), ("0", "#ffffff", 1.0), ("BLUE", "#60a8ff", 1.0), ("1", "#ffffff", 1.0)],
        ], text)
        self.assertEqual([rects for _, _, rects in seen], [[], []], "just the text: no box, no flash")
        self.assertEqual(self.plays(text), [])
        # Just the text: each name over its outline's 8 dark copies, all inside the panel (at x 100).
        first = next(line for line in text.splitlines() if "on_draw_hud draws" in line)
        xs = [float(x) for x in re.findall(r'text\(([\d.]+), [\d.]+, "RED"', first)]
        self.assertEqual(len(xs), 8, first)
        self.assertGreaterEqual(min(xs), 100, first)

    def feeds(self, text):
        """The feed as it changed: [(seconds, [(y, line, [(part, colour)], alpha)])], its lines top to bottom."""
        out = []
        for t, rest in re.findall(r"\[\s*([\d.]+)s\] prints: feed (.*)", text):
            lines = {}
            for s, c, a, y in re.findall(r'"([^"]*)"(#[0-9a-f]{6})@(\S+?):(-?\d+)', rest):
                parts, alphas = lines.setdefault(int(y), ([], set()))
                parts.append((s, c))
                alphas.add(float(a))
            seen = []
            for y in sorted(lines):
                parts, alphas = lines[y]
                self.assertEqual(len(alphas), 1, rest)  # a line's parts come and go together
                seen.append((y, "".join(s for s, _ in parts), parts, alphas.pop()))
            out.append((float(t), seen))
        return out

    def test_a_feed_of_every_kill_keeps_its_last_lines_in_team_colours(self):
        text = self.run_pack("feed-all", "--duration", "4.5")
        # At the top right, under the energy number: 3 lines of 18 units.
        self.assertIn("prints: hud_panel killfeed 298x54 tr -158 81 range 298-1000 54-216", text)
        seen = self.feeds(text)
        shown = [[line for _, line, _, a in lines if a == 1.0] for _, lines in seen]
        self.assertEqual(shown[:5], [
            [],
            ["Rival killed Bystander"],
            ["Me killed Rival", "Rival killed Bystander"],  # the newest on top
            ["Rival killed Me", "Me killed Rival", "Rival killed Bystander"],
            ["Bystander killed Rival", "Rival killed Me", "Me killed Rival"],  # the oldest pushed out
        ], text)
        # Each kill's line at the next draw (10 a second).
        times = [t for t, _ in seen]
        for at, kill in zip(times[1:5], [0.5, 1.0, 1.5, 2.0]):
            self.assertTrue(kill <= at < kill + 0.15, times)
        # Names in their team's colour, mine or an enemy's; the word between them in the feed's.
        _, lines = seen[4]
        self.assertEqual([parts for _, _, parts, _ in lines], [
            [("Bystander", "#ff6060"), (" killed ", "#ffffff"), ("Rival", "#ff6060")],
            [("Rival", "#ff6060"), (" killed ", "#ffffff"), ("Me", "#60e070")],
            [("Me", "#60e070"), (" killed ", "#ffffff"), ("Rival", "#ff6060")],
        ])
        self.assertEqual([y for y, _, _, _ in lines], [201, 219, 237], "in the panel (y 200), a line every 18 units")
        # Each line fades 1.5 s after it came, the oldest first, and the feed is empty by 4.1 s.
        fades = [(t, line) for t, lines in seen for _, line, _, a in lines if a == 0.0]
        first = {}
        for t, line in fades:
            first.setdefault(line, t)
        self.assertEqual(list(first), ["Me killed Rival", "Rival killed Me", "Bystander killed Rival"], fades)
        for line, kill in zip(first, [1.0, 1.5, 2.0]):
            self.assertTrue(kill + 1.5 <= first[line] < kill + 1.65, first)
        self.assertEqual(seen[-1][1], [], text)
        # The tone for my kill alone.
        plays = self.plays(text)
        self.assertEqual([s for _, s in plays], ["killfeed-kill"], text)
        self.assertTrue(1.0 <= plays[0][0] < 1.1, plays)

    def test_a_feed_of_my_kills_shows_the_bounty_newest_at_the_bottom_and_braces_as_typed(self):
        text = self.run_pack("feed-mine", "--duration", "2")
        self.assertIn("prints: hud_panel killfeed 418x36 bl 8 -8 range 418-1000 36-144", text)
        seen = [(t, lines) for t, lines in self.feeds(text) if lines]
        # The others' kill (0.5 s) shows nothing: the first line is mine, at 1 s.
        self.assertTrue(1.0 <= seen[0][0] < 1.15, seen)
        self.assertEqual([[line for _, line, _, _ in lines] for _, lines in seen], [
            ["Me shot {me.name} Rival (20)"],
            ["Me shot {me.name} Rival (20)", "Rival shot {me.name} Me (35)"],  # the newest at the bottom; the braces as typed
        ], text)
        self.assertEqual([y for y, _, _, _ in seen[0][1]], [219], "the first line in the bottom slot")
        self.assertEqual(seen[1][1][1][2], [("Rival", "#ff6060"), (" shot {me.name} ", "#ffffff"), ("Me (35)", "#60e070")])
        self.assertEqual(self.plays(text), [])

    def test_a_feed_whose_words_are_the_escape_itself_draws_them_as_typed(self):
        text = self.run_pack("feed-brace", "--duration", "1")
        seen = [lines for _, lines in self.feeds(text) if lines]
        self.assertEqual([[line for _, line, _, _ in lines] for lines in seen], [["Me {vars.brace} Rival"]], text)

    def sounds(self, text):
        """Each sound the design asked the client for: [(seconds, file, volume, key)]."""
        return [(float(t), f, float(v), k) for t, f, v, k in
                re.findall(r"\[\s*([\d.]+)s\] prints: sound sounds/(\S+)\.wav (\S+) (\S+)", text)]

    def test_event_sounds_play_on_their_moments_within_the_runtimes_limits(self):
        text = self.run_pack("events", "--arena", "0", "--key", "4.5:F8", "--duration", "8")
        asked = self.sounds(text)
        # Every one the design asked for played, and each under its file's key (so a sound that
        # comes again while it's still playing starts over rather than playing twice).
        self.assertEqual([(round(t, 1), f) for t, f, _, _ in asked], [(round(t, 1), f) for t, f in self.plays(text)], text)
        keys = {f: k for _, f, _, k in asked}
        self.assertEqual(len(set(keys.values())), len(keys), keys)
        for k in keys.values():
            self.assertRegex(k, r"^sound:[0-9a-f]{8}$")
        volumes = {f: v for _, f, v, _ in asked}
        self.assertEqual(volumes.pop("events-mydeath"), 0.5)
        self.assertEqual(set(volumes.values()), {1.0})
        # Up to the burst, each moment at its time: the arena's entry at the start, my kills, the
        # streak on the third, my death (a kill that isn't mine too), another's kill, the message
        # that holds the text, the key. The goal (a moment that's off) and the message without the
        # text play nothing.
        early = [f.removeprefix("events-") for t, f, _, _ in asked if t < 6]
        self.assertEqual(early, ["enter", "mykill", "mykill", "mykill", "streak", "otherkill", "mydeath", "otherkill", "message", "key"], text)
        at = {(f, round(t * 2) / 2) for t, f, _, _ in asked}
        for f, t in [("events-enter", 0), ("events-streak", 1.5), ("events-mydeath", 2), ("events-message", 3.5), ("events-key", 4.5)]:
            self.assertIn((f, t), at)
        # Twelve kills at once start 8 sounds, no more; a kill within that second starts none, and
        # one after it starts its sound again.
        late = [(round(t * 2) / 2, f) for t, f, _, _ in asked if t >= 6]
        self.assertEqual(late, [(6.0, "events-otherkill")] * 8 + [(7.5, "events-mykill")], text)

    def auras(self, text, layer):
        """The aura on a layer as it changed: [(seconds, image line or None)]."""
        return [(float(t), None if s == "-" else s) for t, s in re.findall(rf"\[\s*([\d.]+)s\] prints: aura {layer} (.*)", text)]

    def test_an_aura_always_shown_follows_my_ship_over_it_pulsing_and_spinning(self):
        text = self.run_pack("aura-always", "--duration", "3")
        # Drawn from the first frame and never changed: the client moves it with the ship, pulses and spins it.
        self.assertEqual([s for _, s in self.auras(text, "world")],
                         ["assets/aura-sparks.png -48 -48 96 96 follow 0 alpha 0.5 tint #ff8800 add pulse 1.2/0.72 spin 6.2832"], text)
        self.assertLess(self.auras(text, "world")[0][0], 0.05)
        self.assertEqual([s for _, s in self.auras(text, "under")], [None], "over my ship: nothing under it")

    def test_an_aura_after_each_kill_starts_again_on_a_kill_and_goes_when_i_die_or_change_arenas(self):
        text = self.run_pack("aura-kill", "--duration", "8")
        glow = "assets/aura-glow.png -32 -32 64 64 follow 0 alpha {} tint #4fc3ff add pulse 0.6/0.88 spin 0"
        seen = self.auras(text, "under")
        on, fading = glow.format(0.7), glow.format(0)
        self.assertEqual([s for _, s in seen], [None, on, fading, None, on, fading, None, on, fading, None], text)
        t = [t for t, _ in seen]
        self.assertTrue(0.5 <= t[1] < 0.7, t)  # the kill at 0.5 s shows it
        # The kill at 1.5 s, inside its 1.5 s, starts its time again: it fades 1.5 s after that
        # kill (3 s), not after the first (2 s).
        self.assertTrue(2.9 <= t[2] < 3.2, t)
        self.assertTrue(0.25 <= t[3] - t[2] < 0.55, t)  # over 0.4 s, then it's gone
        self.assertTrue(4.0 <= t[4] < 4.2, t)  # the kill at 4 s shows it again
        self.assertTrue(4.5 <= t[5] < 4.7, t)  # my death at 4.5 s hides it before its time is up
        self.assertTrue(0.25 <= t[6] - t[5] < 0.55, t)
        self.assertTrue(6.0 <= t[7] < 6.2, t)  # the kill at 6 s
        change = float(re.search(r"\[\s*([\d.]+)s\] prints: arena change", text).group(1))
        self.assertTrue(change <= t[8] < change + 0.15, (change, t))  # the arena change at 6.5 s hides it, 1 s early
        self.assertTrue(0.25 <= t[9] - t[8] < 0.55, t)
        self.assertEqual([s for _, s in self.auras(text, "world")], [None])

    def test_a_streak_aura_goes_when_i_change_arenas_and_the_new_arenas_streak_starts_again(self):
        text = self.run_pack("aura-arena", "--duration", "5")
        glow = "assets/aura-glow.png -32 -32 64 64 follow 0 alpha {} tint #4fc3ff add pulse - spin 0"
        seen = self.auras(text, "under")
        self.assertEqual([s for _, s in seen], [None, glow.format(0.7), glow.format(0), None, glow.format(0.7)], text)
        t = [t for t, _ in seen]
        self.assertTrue(1.0 <= t[1] < 1.2, t)  # the second kill, at 1 s
        change = float(re.search(r"\[\s*([\d.]+)s\] prints: arena change", text).group(1))
        self.assertTrue(change <= t[2] < change + 0.15, (change, t))  # hidden at the arena change, with no death
        self.assertTrue(0.25 <= t[3] - t[2] < 0.55, t)
        # In the new arena the kill at 3 s is a streak of 1: only the one at 3.5 s shows it.
        self.assertTrue(3.5 <= t[4] < 3.7, t)

    def test_an_aura_on_a_streak_shows_on_the_kill_that_reaches_it_until_i_die(self):
        text = self.run_pack("aura-streak", "--duration", "5")
        glow = "assets/aura-glow.png -32 -32 64 64 follow 0 alpha {} tint #4fc3ff add pulse - spin 0"
        seen = self.auras(text, "under")
        self.assertEqual([s for _, s in seen], [None, glow.format(0.7), glow.format(0), None], text)
        t = [t for t, _ in seen]
        self.assertTrue(1.5 <= t[1] < 1.7, t)  # the third kill, at 1.5 s
        self.assertTrue(2.5 <= t[2] < 2.7, t)  # my death at 2.5 s; the two kills after are no streak of 3
        self.assertTrue(0.25 <= t[3] - t[2] < 0.55, t)  # its 0.4 s fade


    def test_multi_kill_shows_each_count_with_its_note_and_a_growing_burst(self):
        text = self.run_pack("multi-kill", "--duration", "8")
        self.assertIn("prints: hud_panel multikill ", text)
        seen = self.banners(text)
        self.assertEqual([b for _, b in seen], [
            [],
            [("DOUBLE KILL", 1.0), ("2 IN A ROW", 0.85)],
            [("TRIPLE KILL", 1.0), ("3 IN A ROW", 0.85)],
            [("QUAD KILL", 1.0), ("4 IN A ROW", 0.85)],
            [("QUAD KILL", 1.0), ("5 IN A ROW", 0.85)],  # the top stands for every count above it
            [("QUAD KILL", 0.0), ("5 IN A ROW", 0.0)],
            [],
            # After the gap the count starts again: the kill at 5 s is 1, the one at 5.5 s DOUBLE.
            [("DOUBLE KILL", 1.0), ("2 IN A ROW", 0.85)],
            # My death at 5.8 s ends the chain: the kill at 6.2 s counts 1, so no TRIPLE.
            [("DOUBLE KILL", 0.0), ("2 IN A ROW", 0.0)],
            [],
        ], text)
        t = [t for t, _ in seen]
        self.assertTrue(1.0 <= t[1] < 1.2 and 1.5 <= t[2] < 1.7 and 2.0 <= t[3] < 2.2 and 2.5 <= t[4] < 2.7, t)
        self.assertTrue(3.5 <= t[5] < 3.7, t)  # 1 s after the last kill, it fades
        self.assertTrue(5.5 <= t[7] < 5.7, t)
        self.assertTrue(6.5 <= t[8] < 6.7, t)
        self.assertEqual([s for _, s in self.plays(text)], ["multikill-2", "multikill-3", "multikill-4", "multikill-4", "multikill-2"], text)
        self.assertEqual(len(re.findall(r"bursts 16 squares at \(8192, 8192\)", text)), 1, text)  # from 3 in a row
        self.assertEqual(len(re.findall(r"bursts 24 squares at \(8192, 8192\)", text)), 2, text)  # 4, and 5 in a row
        self.assertEqual(len(re.findall(r"bursts \d+ squares", text)), 3, text)

    def test_multi_kill_goes_when_i_change_arenas_and_the_count_starts_again(self):
        text = self.run_pack("multi-arena", "--duration", "4")
        seen = self.banners(text)
        self.assertEqual([b for _, b in seen], [
            [],
            [("DOUBLE KILL", 1.0), ("2 IN A ROW", 0.85)],
            [("DOUBLE KILL", 0.0), ("2 IN A ROW", 0.0)],  # hidden as I enter, long before its 3 s
            [],
            # The kill at 2.5 s is the first in the new arena, though 1.5 s after the last: no
            # banner until the second, at 3 s, is DOUBLE again (not TRIPLE).
            [("DOUBLE KILL", 1.0), ("2 IN A ROW", 0.85)],
        ], text)
        t = [t for t, _ in seen]
        change = float(re.search(r"\[\s*([\d.]+)s\] prints: arena change", text).group(1))
        self.assertTrue(change <= t[2] < change + 0.15, (change, t))
        self.assertTrue(3 <= t[4] < 3.2, t)
        self.assertEqual(self.plays(text), [])

    # The Player settings recipe on a timer: the look's rows in the manifest, and the bindings drawn
    # with the values oss.look gives (the manifest's defaults, or a player's).
    def test_player_settings_are_in_the_manifest_and_draw_the_defaults(self):
        with zipfile.ZipFile(self.out / "settings.zip") as z:
            manifest = z.read("manifest.toml").decode()
        self.assertEqual(re.findall(r'^key = "(\w+)"', manifest, re.M), ["show_timer", "timer_colour"], manifest)
        self.assertEqual(manifest.count("player = true"), 2, manifest)
        text = self.run_pack("settings", "--duration", "1.2")
        self.assertEqual([(s, c) for _, s, c, _ in self.clock(text)], [("2:00", "#FFFFFF"), ("1:59", "#FFFFFF")], text)

    def test_a_player_settings_colour_colours_the_words(self):
        text = self.run_pack("settings-colour", "--duration", "1.2")
        self.assertEqual([(s, c) for _, s, c, _ in self.clock(text)], [("2:00", "#40C0FF"), ("1:59", "#40C0FF")], text)

    def test_a_player_settings_on_off_hides_the_part(self):
        text = self.run_pack("settings-hidden", "--duration", "1.2")
        self.assertIn("prints: hud_panel timer", text)  # still the player's to move
        self.assertEqual(self.clock(text), [], text)

if __name__ == "__main__":
    unittest.main()
