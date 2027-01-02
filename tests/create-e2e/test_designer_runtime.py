"""The pack designer's runtime, run headless in the client's sandbox by `oss-pack run`.

Packs come from make_designer_packs.mjs: designs written by the creator's design writer, with
the shipped runtime (static/create/designer/runtime.lua). Each test reads what the pack drew,
played and printed. Set OSS_PACK to the oss-pack binary (see test_oss_pack.py):

    OSS_PACK=path/to/oss-pack python3 -m unittest discover -s tests/create-e2e -v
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
class DesignerRuntime(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name)
        subprocess.run([NODE, str(HERE / "make_designer_packs.mjs"), str(cls.out)], cwd=ROOT,
                       check=True, capture_output=True, text=True)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def run_pack(self, name, *args):
        res = subprocess.run([OSS_PACK, "run", str(self.out / f"{name}.zip"), *ME, *args],
                             capture_output=True, text=True)
        text = res.stdout + res.stderr
        self.assertEqual(res.returncode, 0, text)
        self.assertNotRegex(text, r"(?i)\berror\b|disabled", text)
        return text

    def lines(self, text, hook):
        return [line for line in text.splitlines() if f"{hook} draws" in line]

    def test_anchors_layers_and_tokens(self):
        text = self.run_pack("hud", "--duration", "1")
        hud = self.lines(text, "on_draw_hud")[0]
        self.assertIn('text(512, 0, "K 0", {align = "center"})', hud)  # top: centre of the top edge
        self.assertIn("rect(924, 748, 100, 20, {fill = true})", hud)   # bottom-right: box inside the corner
        self.assertIn('panel(412, 334, 200, 100, "Hello")', hud)         # center
        self.assertIn('text(10, 30, "ship 1 at 8192", {align = "left"})', hud)  # me.* tokens
        self.assertNotIn("never", hud)                                    # visible = 'shown', not shown
        self.assertIn("rect(-24, -24, 48, 48)", self.lines(text, "on_draw_world")[0])
        self.assertIn("line(0, 0, 100, 50)", self.lines(text, "on_draw_under")[0])

    def test_moments_rules_counters_and_streaks(self):
        text = self.run_pack("moments", "--duration", "4")
        hud = self.lines(text, "on_draw_hud")
        self.assertIn('"K 0 S 0 D 0"', hud[0])
        self.assertIn('"0:03"', hud[0])
        self.assertTrue(any('"K 2 S 2 D 0"' in h and '"DOUBLE KILL"' in h for h in hud), text)
        self.assertRegex(text, r"plays sounds/streak\.wav")
        self.assertIn("prints: counter 3", text)
        # Dying resets the streak and counts a death; the banner fading out keeps its title.
        self.assertTrue(any('"K 2 S 0 D 1"' in h and '"DOUBLE KILL"' in h for h in hud), text)
        self.assertRegex(text, r"plays sounds/gg\.wav")  # chat.arena with 'gg', any case
        self.assertIn("plays sounds/ended.wav", text)  # a death rule sees the streak that ended
        self.assertIn("rect(0, 758, 50, 10, {fill = true})", hud[0])
        self.assertIn("rect(0, 758, 50, 10)", hud[-1])  # design.set('meter', 'opts.fill', false)
        # The banner's life ends; the round counter reaches 0:00 and its end shows 'over' with vars.
        last = hud[-1]
        self.assertNotIn("DOUBLE KILL", last)
        self.assertIn('"0:00"', last)
        self.assertIn('text(512, 376, "TIME up", {align = "center"})', last)
        self.assertEqual(len(re.findall(r"plays sounds/streak\.wav", text)), 1)

    def test_sounds_keep_to_the_clients_rate(self):
        text = self.run_pack("caps", "--duration", "3")
        times = [float(t) for t in re.findall(r"\[\s*([\d.]+)s\] plays sounds/gg\.wav", text)]
        self.assertGreater(len(times), 16)
        for i, t in enumerate(times):  # never 9 starts inside one second
            self.assertLessEqual(sum(1 for u in times[i:] if u - t < 0.95), 8, times)

    def test_sounds_and_bursts_at_the_nearest_flag(self):
        text = self.run_pack("flag", "--duration", "1.3")
        # Two flags drawn: the one nearest my ship (8192, 8192) is at (8200, 8300).
        self.assertRegex(text, r"\[\s*0\.5\ds\] prints: sound at 8200,8300")
        self.assertRegex(text, r"\[\s*0\.5\ds\] bursts 3 squares at \(8200, 8300\) in the world")
        # No flag drawn: the sound plays without a place and the burst, which needs one, is skipped.
        self.assertRegex(text, r"\[\s*1\.0\ds\] prints: sound at nil,nil")
        self.assertRegex(text, r"\[\s*1\.0\ds\] plays sounds/gg\.wav")
        self.assertEqual(len(re.findall(r"bursts 3 ", text)), 1, text)

    def test_a_design_on_top_keeps_the_packs_own_hooks(self):
        text = self.run_pack("ontop", "--duration", "1")
        hud = self.lines(text, "on_draw_hud")[0]
        self.assertIn('text(10, 700, "own hud"', hud)  # the pack's own hook, first
        self.assertIn('text(512, 40, "added", {align = "center"})', hud)  # then the design's
        self.assertLess(hud.index("own hud"), hud.index('"added"'))

    def test_a_design_made_in_the_editor_runs(self):
        # The client checks every option's range as it draws (a spin of 100 is "opts.spin must be
        # from -50 to 50"), and run_pack fails on any error, so a clean run means the client
        # accepts every value the inspector writes: font, pulse, from, spin, rotate, pivot, tint, src.
        text = self.run_pack("editor", "--duration", "1")
        hud = self.lines(text, "on_draw_hud")[0]
        self.assertIn('text(512, 40, "K 0", {align = "center"})', hud)
        self.assertIn("rect(0, 728, 160, 40, {fill = true})", hud)
        self.assertIn('panel(392, 324, 240, 120, "Panel")', hud)
        self.assertIn('image("assets/sheet.png"', self.lines(text, "on_draw_world")[0])
        self.assertIn("line(", self.lines(text, "on_draw_under")[0])

    def test_rules_made_in_the_when_tab_run(self):
        # run_pack fails on any error, so the client takes every burst look's ranges as written.
        text = self.run_pack("when", "--duration", "1.5")
        hud = self.lines(text, "on_draw_hud")
        self.assertIn('"S 0"', hud[0])
        self.assertTrue(any('"DOUBLE KILL!"' in h and '"Text"' in h for h in hud), text)  # set, then show
        self.assertEqual(len(re.findall(r"bursts \d+ ", text)), 4, text)  # one per look, at 2 kills only
        self.assertRegex(text, r"bursts 48 .* in the HUD")  # the ring, at the banner
        self.assertRegex(text, r"plays sounds/streak\.wav")
        self.assertIn('"Round over"', hud[-1])  # the arena message's rule

    def test_bursts_waiting_for_an_element_are_bounded(self):
        text = self.run_pack("waiting", "--duration", "2.4")
        times = [float(t) for t in re.findall(r"\[\s*([\d.]+)s\] bursts 4 ", text)]
        self.assertTrue(times, text)
        self.assertGreaterEqual(min(times), 1.5, text)  # nothing before the element is drawn
        for i, t in enumerate(times):  # never 9 inside one second, the backlog included
            self.assertLessEqual(sum(1 for u in times[i:] if u - t < 0.95), 8, times)

    def test_counter_add_set_and_tests(self):
        text = self.run_pack("counters", "--duration", "1")
        hud = self.lines(text, "on_draw_hud")
        sounds = re.findall(r"plays sounds/(\w+)\.wav", text)
        # Add and Set change the value without starting the counter; an Add that reaches the stop
        # value ends it; a range is above and below together; a started counter tests running.
        self.assertEqual(sounds, ["stopped", "between", "stopped", "end", "running"], text)
        self.assertTrue(any('"C 2"' in h for h in hud), text)
        self.assertTrue(any('"C 4"' in h for h in hud), text)
        self.assertIn('"C 5"', hud[-1])

    def test_one_at_a_time_fades_only_siblings(self):
        text = self.run_pack("siblings", "--duration", "2")
        hud = self.lines(text, "on_draw_hud")
        self.assertTrue(any('"First"' in h and '"Second"' not in h for h in hud), text)
        self.assertTrue(any('"First"' in h and '"Second"' in h for h in hud), text)
        self.assertNotIn('"First"', hud[-1])
        # The trace shows no alpha or ease, so the pack prints the options each text was given.
        texts = [line.split("prints: texts: ", 1)[1] for line in text.splitlines()
                 if "prints: texts: " in line]
        self.assertIn('"First" {}, "Left" {}', texts, text)  # shown alone: drawn as it is
        # Showing Second fades First out over its own fade; Second and the ordinary group's
        # Left and Right are drawn as they are.
        self.assertIn('"First" {alpha = 0, ease = 0.5}, "Second" {}, "Left" {}, "Right" {}', texts, text)
        self.assertNotIn('"First" {}, "Second"', " | ".join(texts))
        for label in ('"Second"', '"Left"', '"Right"'):
            self.assertIn(label, hud[-1])

    def test_multi_kill_in_nine_rules(self):
        text = self.run_pack("multikill", "--duration", "5")
        hud = self.lines(text, "on_draw_hud")
        sounds = re.findall(r"plays sounds/(\w+)\.wav", text)
        # Five kills in a row, then a gap: the first kill of each chain plays nothing.
        self.assertEqual(sounds, ["double", "triple", "quad", "penta", "double"], text)
        self.assertEqual([int(n) for n in re.findall(r"bursts (\d+) ", text)], [16, 24], text)
        self.assertRegex(text, r"bursts 16 .* in the HUD")  # at the Quad banner
        self.assertTrue(any('"DOUBLE KILL x2"' in h for h in hud), text)
        self.assertTrue(any('"PENTA KILL x5"' in h and "QUAD" not in h for h in hud), text)  # each tier hides the last

    def test_chain_edges(self):
        text = self.run_pack("edges", "--duration", "1")
        sounds = re.findall(r"plays sounds/(\w+)\.wav", text)
        # Ticks 1 and 5 are exactly 0.5 s apart: 2 in a row. Tick 10 is 0.625 s after 5: 1 again.
        # My death at 11 ends the chain, so the kill at 12 (0.25 s after 10) counts 1, and 13 counts 2.
        self.assertEqual(sounds, ["c1", "c2", "c1", "c1", "c2"], text)
        hud = self.lines(text, "on_draw_hud")
        # Vars a, c ... g are "{vars.b}": filled from the event, never from the show's own b, so
        # all are empty whatever order they're filled in; {chain} is the count that showed it.
        self.assertTrue(any('"[|B|2]"' in h for h in hud), text)

    def test_entering_an_arena_ends_my_kill_chains_but_not_my_deaths(self):
        text = self.run_pack("arena_chains", "--duration", "1")
        sounds = re.findall(r"plays sounds/(\w+)\.wav", text)
        # Two deaths, then kills 1 and 2 in a row; entering an arena ends the kill chain, so the
        # kill just after counts 1 (c1, not c3). My deaths in a row go on: the third is d3.
        self.assertEqual(sounds, ["d1", "d2", "c1", "c2", "c1", "d3"], text)
        self.assertIn("arena change", text)

    def effect_frames(self, text):
        """Each frame's texts as the effects pack prints them: a line each, then the frame's count."""
        frames, cur = [], []
        for line in text.splitlines():
            if "prints: fx: " in line:
                cur.append(line.split("prints: fx: ", 1)[1])
            elif "prints: count: " in line:
                frames.append(cur)
                cur = []
        return frames

    def test_text_outline_and_shadow_are_copies_beneath_the_text(self):
        frames = self.effect_frames(self.run_pack("effects", "--duration", "1"))
        self.assertTrue(frames, "the pack printed its frames")
        first = frames[0]
        # Shadow, then the outline's 8 copies 2 units off each side and corner, then the text. The
        # copies are normal blend in their own colour, keyed after the text, and come in from where
        # the text does, offset as they are; the text keeps its own glow.
        dirs = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (1, -1), (-1, 1), (1, 1)]
        self.assertEqual([s for s in first if s.startswith('"Outlined"')], [
            '"Outlined"@104,104{color=#000000,key=text~s,blend=nil,from=54,64}',
            *[f'"Outlined"@{100 + 2 * dx},{100 + 2 * dy}{{color=#102030,key=text~o{i},blend=nil,from={50 + 2 * dx},{60 + 2 * dy}}}'
              for i, (dx, dy) in enumerate(dirs, 1)],
            '"Outlined"@100,100{color=#ffffff,key=text,blend=add,from=50,60}',
        ])
        # A shadow's offset grows with the text's scale.
        self.assertEqual([s for s in first if s.startswith('"Shadowed"')], [
            '"Shadowed"@106,192{color=#00000099,key=text2~s,blend=nil,from=nil}',
            '"Shadowed"@100,200{color=#ffffff,key=text2,blend=nil,from=nil}',
        ])
        # A text without effects draws once, as before 1.5.0.
        for f in frames:
            self.assertEqual([s for s in f if s.startswith('"Plain"')],
                             ['"Plain"@100,400{color=#ffffff,key=text4,blend=nil,from=nil}'])
            self.assertEqual([s for s in f if s.startswith('"Flat"')],
                             ['"Flat"@100,500{color=#ffffff,key=text5,blend=nil,from=nil}'])

    def test_long_keys_stay_inside_the_clients_64_bytes(self):
        frames = self.effect_frames(self.run_pack("effects_long_keys", "--duration", "0.5"))
        self.assertTrue(frames, "the pack printed its frames")
        long_id = "a_very_long_hand_written_element_id_for_the_victory_banner_text"
        for f in frames:
            # A long hand-written id: the text keeps it (63 bytes), and its copies' keys are cut to
            # the client's 64 bytes, keeping the start and ending in a hash, each its own.
            keys = [re.search(r"key=([^,]*)", s).group(1) for s in f if s.startswith('"Long"')]
            self.assertEqual(len(keys), 9, f)
            self.assertEqual(keys[-1], long_id)
            for k in keys[:-1]:
                self.assertRegex(k, "^" + long_id[:55] + "~[0-9a-f]{8}$")
            self.assertEqual(len(set(keys)), 9, keys)
            # A key of two-byte letters is cut on a letter (54 bytes), never inside one.
            wide = [re.search(r"key=([^,]*)", s).group(1) for s in f if s.startswith('"Wide"')]
            self.assertEqual(wide[-1], "é" * 32)
            self.assertRegex(wide[0], "^" + "é" * 27 + "~[0-9a-f]{8}$")
            # Three- and four-byte letters: cut after the last whole one before byte 55.
            for name, ch, n, whole in (("Euro", "€", 21, 18), ("Face", "😀", 16, 13)):
                ks = [re.search(r"key=([^,]*)", s).group(1) for s in f if s.startswith('"%s"' % name)]
                self.assertEqual(ks[-1], ch * n, name)
                self.assertRegex(ks[0], "^" + ch * whole + "~[0-9a-f]{8}$", name)
                self.assertLessEqual(len(ks[0].encode()), 64, name)

    def test_text_shake_moves_the_text_and_its_outline(self):
        frames = self.effect_frames(self.run_pack("effects", "--duration", "2"))
        at = re.compile(r'^"Shaken"@(-?\d+),(-?\d+)\{color=([^,]+),key=([^,]+),')
        places = set()
        for f in frames:
            shaken = [at.match(s).groups() for s in f if s.startswith('"Shaken"')]
            self.assertEqual(len(shaken), 9, f)
            x, y, color, key = shaken[-1]
            x, y = int(x), int(y)
            self.assertEqual((color, key), ("#ffffff", "text3"))
            self.assertLessEqual(abs(x - 100), 5)
            self.assertLessEqual(abs(y - 300), 5)
            places.add((x, y))
            # The outline goes with it, 1 unit round wherever it is this frame.
            self.assertEqual(shaken[0][:3], (str(x - 1), str(y), "#ff0000"))
            self.assertEqual(shaken[7][:3], (str(x + 1), str(y + 1), "#ff0000"))
        self.assertGreater(len(places), 5, places)

    def test_text_effects_keep_to_the_clients_caps(self):
        # run_pack fails on a limit error; the copies that don't fit are left out, never the text.
        text = self.run_pack("effects_budget", "--duration", "0.5")
        counts = re.findall(r"prints: count: (\d+) keyed (\d+) texts (\d+) keyed (\d+) rects (\d+)", text)
        self.assertTrue(counts, text)
        for c in counts:
            n, keyed, texts, texts_keyed, rects = map(int, c)
            # Every text and rect is drawn, and the first 250 elements keep their keys: copies
            # never take the room of an element after them.
            self.assertEqual((texts, texts_keyed, rects), (400, 250, 10))
            # The keys run out first, so texts 0-249 have no copies (they'd take later texts'
            # keys). Texts 250 on get theirs while the calls leave room for the rest: text i
            # needs i + 8(i - 250) + 9 + (399 - i) + 10 <= 990, so 250-321, 72 outlines of 8.
            self.assertEqual((n, keyed), (400 + 72 * 8, 250))

    def test_text_effects_fill_the_keys_they_can(self):
        text = self.run_pack("effects_keys", "--duration", "0.3")
        counts = re.findall(r"prints: count: (\d+) keyed (\d+) texts (\d+) keyed (\d+)", text)
        self.assertTrue(counts, text)
        for c in counts:
            # Every outline is drawn and keyed: 27 texts of 9, within the 250 keys.
            self.assertEqual(tuple(map(int, c)), (243, 243, 27, 27))

    def drawn(self, name):
        """A pack's draw calls: every HUD call with all its arguments (the spy), and oss-pack's trace."""
        out = []
        for line in self.run_pack(name, "--duration", "0.3").splitlines():
            if "prints: call: " in line or "prints: frame end" in line or " draws " in line:
                out.append(re.sub(r"^\[\s*[\d.]+s\]\s*", "", line))
        return out

    def test_a_layer_turned_into_lua_draws_the_same(self):
        before, after = self.drawn("turn_before"), self.drawn("turn_after")
        spied = [c for c in after if c.startswith("prints: ")]
        first = spied[:spied.index("prints: frame end")]
        # The outline, shadow, glow, from, anchors, grid font (with its line height asked for),
        # image, group and the panel left in the design are all there: the title and its 9 copies,
        # 6 more, and then the design's panel.
        self.assertEqual(len(first), 18, first)
        self.assertIn('call: image_size("assets/digits.png")', first[11])
        self.assertIn('text(512, 706, "123", {align="center",color="#ffffff",font="assets/digits.png",key="text3",scale=2})', first[12])
        self.assertIn('call: panel(', first[17])
        self.assertTrue(any("on_draw_world draws" in c for c in after), after)
        self.assertEqual(before, after)

    def first_frame(self, calls):
        spied = [c for c in calls if c.startswith("prints: ")]
        return spied[:spied.index("prints: frame end")]

    def test_a_layer_turned_into_lua_keeps_its_place_over_a_panel(self):
        # The text and its bar are drawn over the panel: turned, they still are, and turning the
        # panel too keeps it beneath them.
        before = self.drawn("turn_over_before")
        first = self.first_frame(before)
        self.assertIn("call: panel(", first[0])
        self.assertEqual(len(first), 11, first)
        self.assertIn('"On the board"', first[9])
        self.assertIn("call: rect(", first[10])
        self.assertEqual(before, self.drawn("turn_over_after"))
        self.assertEqual(before, self.drawn("turn_both_after"))

    def test_the_map_layers_turned_into_lua_draw_the_same(self):
        # World and Under ships and names: each turned on its own, with the other and the HUD left
        # in the design. The spy watches the turned layer's own hook.
        for layer, hook, text in (("world", "on_draw_world", "Over ships"), ("under", "on_draw_under", "Under ships")):
            before = self.drawn("turn_%s_before" % layer)
            first = self.first_frame(before)
            # A rect, the text's 8 outline copies and the text, and a line, in map pixels.
            self.assertEqual(len(first), 11, (layer, first))
            self.assertIn("call: rect(200, ", first[0])
            self.assertIn('"%s"' % text, first[9])
            self.assertIn("call: line(200, ", first[10])
            self.assertTrue(any(hook + " draws" in c for c in before), (layer, before))
            self.assertEqual(before, self.drawn("turn_%s_after" % layer), layer)

    def test_a_packs_own_hud_stays_first_beside_a_turned_layer(self):
        before = self.drawn("turn_beside_before")
        first = self.first_frame(before)
        self.assertIn('key="own_box"', first[0])
        self.assertIn('key="own_text"', first[1])
        self.assertIn('"Design"', first[-1])
        self.assertEqual(before, self.drawn("turn_beside_after"))

    def stepped(self, name, frames=25, duration="6"):
        """A pack whose spied hook moves the design's clock 0.1 s a frame and fires that frame's
        moments: its draw calls and sounds, the same run to run. The spy's lines are paced under
        the client's prints-a-second cap (drawSpy), and every one of them must be here: `spy done
        <n>` says how many it printed. After the spied frames nothing changes, so the trace's
        draws and plays end with them however many frames the run's wall clock fits."""
        text = self.run_pack(name, "--duration", duration)
        done = re.findall(r"prints: spy done (\d+)$", text, re.M)
        self.assertEqual(len(done), 1, f"{name}: the spy's lines didn't all come out in {duration} s\n{text}")
        out = []
        for line in text.splitlines():
            if "prints: call: " in line or "prints: frame end" in line or " draws " in line or " plays " in line:
                out.append(re.sub(r"^\[\s*[\d.]+s\]\s*", "", line))
        spied = [line for line in out if line.startswith("prints: ")]
        self.assertEqual(len(spied), int(done[0]), f"{name}: a spy line was dropped\n{text}")
        self.assertEqual(spied.count("prints: frame end"), frames, text)
        return out

    def test_a_layer_rules_drive_turned_into_lua_draws_the_same(self):
        before, after = self.stepped("turn_driven_before"), self.stepped("turn_driven_after")
        seen = "\n".join(before)
        # A kill chain shows the banner with its vars and titles, again on each kill in the chain
        # (a new key); its life ends in a fade, and a death cuts the third short.
        self.assertIn('"x2 DOUBLE DOUBLE KILL", {align="center",ease=0.3,from={alpha=0,y=-20},key="banner#1",scale=2}', seen)
        self.assertIn('alpha=0,color="#000000",ease=0.2,key="banner#1~o1"', seen)
        self.assertIn('"x4 DOUBLE RAMPAGE", {align="center",alpha=0,ease=0.2,key="banner#3",scale=2}', seen)
        # A key and the clock take turns in the one-at-a-time group: A fades as B comes in.
        self.assertIn('"A", {align="center",alpha=0,ease=0.1,key="a#1"}', seen)
        self.assertIn('key="b#2"', seen)
        # A state by a counter, a Set's text (filled) and colour, a key cut to 64 bytes, the sound
        # the turned rule left in the design, and a shaking token text.
        self.assertIn('{color="#ff0000",fill=true,key="bar"}', seen)
        self.assertIn('"dead 1", {align="left",color="#ff8000",key="msg"}', seen)
        self.assertRegex(seen, r'key="shown-x{49}~[0-9a-f]{8}"')
        self.assertIn("plays sounds/a.wav", seen)
        self.assertGreater(len(set(re.findall(r'text\((\d+, \d+), "K ', seen))), 5)
        self.assertEqual(before, after)

    def test_a_banner_only_a_chain_shows_turned_into_lua_draws_the_same(self):
        before, after = self.stepped("turn_chain_before"), self.stepped("turn_chain_after")
        seen = "\n".join(before)
        # Kills 1-3 in a row (2 and 3 shown), a death, then 4 and 5 start a new chain (2 again,
        # not 4); kill 6, 1.2 s later, is past the second, so it starts another (not shown).
        self.assertIn('"2 in a row: DOUBLE", {align="center",key="combo#1"}', seen)
        self.assertIn('"3 in a row: TRIPLE", {align="center",key="combo#2"}', seen)
        self.assertIn('"2 in a row: DOUBLE", {align="center",key="combo#3"}', seen)
        self.assertNotIn('key="combo#4"', seen)
        self.assertNotIn("4 in a row", seen)
        self.assertEqual(before, after)

    def test_a_chain_banner_turned_into_lua_ends_its_chain_on_entering_an_arena(self):
        before, after = self.stepped("turn_arena_chain_before"), self.stepped("turn_arena_chain_after")
        seen = "\n".join(before)
        # Kills 1 and 2 in a row (DOUBLE); entering an arena ends the chain, so kills 3 and 4,
        # 0.6 and 0.8 s after kill 2, are 1 and 2 in a row again (DOUBLE), never 3 or 4.
        self.assertIn('"2 in a row: DOUBLE", {align="center",key="combo#1"}', seen)
        self.assertIn('"2 in a row: DOUBLE", {align="center",key="combo#2"}', seen)
        self.assertNotIn('key="combo#3"', seen)
        self.assertNotIn("TRIPLE", seen)
        self.assertEqual(before, after)

    def test_a_layer_of_more_shown_elements_than_a_function_has_locals_for_turned_into_lua_draws_the_same(self):
        # 3 frames of 210 texts each, every one compared: the kill at frame 2 shows them all. The
        # spy prints 8 lines a draw (10 draws a second), so the 633 lines take about 8 s: 16 s
        # leaves a loaded machine half the run spare.
        before = self.stepped("turn_many_before", frames=3, duration="16")
        after = self.stepped("turn_many_after", frames=3, duration="16")
        self.assertIn('text(2090, 10, "m209", {align="left",key="m209#1"})', "\n".join(after))
        self.assertIn('text(980, 10, "m98", {align="left",key="m98#1"})', "\n".join(after))
        self.assertEqual(before, after)

    def test_a_map_layer_that_follows_my_ship_turned_into_lua_draws_the_same(self):
        before, after = self.stepped("turn_follow_before"), self.stepped("turn_follow_after")
        seen = "\n".join(before)
        self.assertIn('"me 1", {align="left",follow=0,key="tag#1"}', seen)
        self.assertIn('"me 2", {align="left",follow=0,key="tag#2"}', seen)
        self.assertIn('rect(-20, -20, 40, 40, {follow=0,key="ring"})', seen)
        self.assertEqual(before, after)

    def test_a_big_design_stays_inside_the_limits(self):
        text = self.run_pack("budget", "--duration", "1")
        hud = self.lines(text, "on_draw_hud")[0]
        shown = 8 + int(re.search(r"and (\d+) more", hud).group(1))
        self.assertLess(shown, 1000)
        self.assertGreater(shown, 900)

    # Runtime 1.7.0: values from the pack's look. The manifest's defaults (what oss.look gives
    # offline) differ from those written in design.lua, so each line shows which was read.
    def look_frame(self, text):
        frame = []
        for line in text.splitlines():
            if "prints: frame end" in line:
                return frame
            if "prints: call: " in line:
                frame.append(line.split("prints: call: ", 1)[1])
        return frame

    def test_bound_values_come_from_oss_look(self):
        text = self.run_pack("look", "--key", "1:F5", "--duration", "1.5")
        frame = self.look_frame(text)
        # A text setting with its {player} and {team} filled; my team's colour (freq 0) of a
        # per_team setting; a scale and a number as size and opacity.
        self.assertIn('text(522, 386, "oss-pack ON 0", {align="center",alpha=0.25,color="#11AA11",key="title",scale=1.5})', frame)
        # An anchor setting: bottom-right, its dx and dy added.
        self.assertIn('text(1008, 744, "PLACED", {align="right",color="#ffffff",key="placed"})', frame)
        self.assertIn('text(522, 436, "BANNER", {align="center",color="#ffffff",key="banner"})', frame)  # shown_if: on
        self.assertIn('rect(512, 469, 20, 10, {alpha=0.5,color="#2222BB",fill=true,key="team1"})', frame)  # team 1
        # The image in the variant oss.variant_path picks (the set's default), not the written default.
        self.assertIn('image("assets/skin/red/flag.png", 522, 504, nil, nil, {key="flag"})', frame)
        self.assertIn("plays sounds/hits/loud/hit.wav", text)
        self.assertTrue(any(c.startswith("panel(") and '"oss-pack ON 0"' in c for c in frame), frame)
        self.assertIn('text(10, 150, "MINE", {align="left",key="mine"})', frame)  # team 0: on

    def test_a_team_past_a_per_team_settings_last_uses_the_last(self):
        frame = self.look_frame(self.run_pack("look", "--me", "8192,8192,1,7", "--duration", "0.2"))
        self.assertIn('text(522, 386, "oss-pack ON 7", {align="center",alpha=0.25,color="#2222BB",key="title",scale=1.5})', frame)
        self.assertFalse(any("MINE" in c for c in frame), frame)  # team 1's entry (the last): off

    def test_a_look_texts_tokens_are_filled_once(self):
        # A player whose name looks like a design token: drawn as written, never filled again.
        frame = self.look_frame(self.run_pack("look", "--name", "{me.kills}", "--duration", "0.2"))
        self.assertIn('text(522, 386, "{me.kills} ON 0", {align="center",alpha=0.25,color="#11AA11",key="title",scale=1.5})', frame)
        self.assertTrue(any(c.startswith("panel(") and '"{me.kills} ON 0"' in c for c in frame), frame)

    def test_variant_path_raising_draws_the_written_default(self):
        text = self.run_pack("look_novariant", "--key", "1:F5", "--duration", "1.5")
        frame = self.look_frame(text)
        self.assertIn('image("assets/skin/blue/flag.png", 522, 504, nil, nil, {key="flag"})', frame)
        self.assertIn("plays sounds/hits/loud/hit.wav", text)
        self.assertIn('color="#11AA11"', frame[0], "the look itself still read")

    def test_a_client_without_oss_look_draws_the_written_defaults(self):
        text = self.run_pack("look_none", "--key", "1:F5", "--duration", "1.5")
        frame = self.look_frame(text)
        self.assertIn('text(522, 386, "OLD TITLE", {align="center",alpha=0.75,color="#FF0000",key="title",scale=1})', frame)
        self.assertIn('text(0, 0, "PLACED", {align="left",color="#ffffff",key="placed"})', frame)
        self.assertFalse(any("BANNER" in c for c in frame), frame)  # its default is off
        self.assertIn('text(10, 150, "MINE", {align="left",key="mine"})', frame)  # a per_team default: team 0's
        self.assertIn('rect(512, 469, 20, 10, {alpha=0.5,color="#0000FF",fill=true,key="team1"})', frame)
        self.assertIn('image("assets/skin/blue/flag.png", 522, 504, nil, nil, {key="flag"})', frame)
        self.assertIn("plays sounds/hits/loud/hit.wav", text)

    def test_on_look_redraws_with_the_new_values(self):
        text = self.run_pack("look_change", "--duration", "1")
        after = text.split("prints: look changes", 1)[1]
        frame = self.look_frame(after)
        # The new text and colours; size given as text is of the wrong kind: the written default.
        self.assertIn('text(522, 386, "NEW 0 0", {align="center",alpha=0.25,color="#ABCDEF",key="title",scale=1})', frame)
        # A text fills the design's tokens too; a panel title fills only the look's own.
        self.assertTrue(any(c.startswith("panel(") and '"NEW 0 {me.deaths}"' in c for c in frame), frame)
        self.assertIn('text(516, 376, "PLACED", {align="center",color="#ffffff",key="placed"})', frame)  # mc, +4
        self.assertFalse(any("BANNER" in c for c in frame), frame)  # banners off
        self.assertIn('rect(512, 469, 20, 10, {alpha=0.5,color="#123456",fill=true,key="team1"})', frame)
        self.assertIn("oss-pack ON 0", self.look_frame(text)[0])  # before: the look as it loaded

    def test_a_group_the_player_moves_is_a_hud_panel(self):
        text = self.run_pack("panel", "--duration", "1")
        # Asked for at load and again on on_look, each once a time; the radar's name is refused.
        asks = [line.split("prints: ", 1)[1] for line in text.splitlines() if "prints: hud_panel" in line]
        self.assertEqual(asks, ["hud_panel clock 80x20 tr -8 120 box", "hud_panel two_part 60x16 bl 10 -30 none"] * 2, text)
        first = self.lines(text, "on_draw_hud")[0]
        # Drawn where the player put it: the panel's top-right point, then the child's own offset.
        self.assertIn('text(176, 202, "CLOCK", {align = "right"})', first)
        self.assertIn('text(300, 400, "FIRST", {align = "left"})', first)        # bottom-left of 300,400 60x16, lifted 16
        self.assertIn('text(6, 376, "SECOND", {align = "left"})', first)         # same panel name: at its anchor
        self.assertIn('text(512, 40, "SLOT", {align = "center"})', first)        # refused: at its anchor
        self.assertIn('text(20, 20, "PLAIN", {align = "left"})', first)
        # Hidden by the player at 0.5 s: not drawn at all, the others as they were.
        later = [line for line in self.lines(text, "on_draw_hud") if "FIRST" in line][-1]
        self.assertNotIn("CLOCK", later)
        self.assertIn('text(300, 400, "FIRST", {align = "left"})', later)

    def test_a_panel_the_player_resized_grows_what_is_in_it(self):
        text = self.run_pack("panel_resized", "--duration", "1")
        prints = [line.split("prints: ", 1)[1] for line in text.splitlines() if "prints: hud_" in line]
        # Asked for under its own name, resizable from its size up to 4 times; a rule's move isn't
        # sent as its default place on on_look.
        self.assertEqual(prints, ["hud_panel face 80x20 tr -8 120 box", "hud_range face 80-320 20-80"] * 2, text)
        frames = self.lines(text, "on_draw_hud")
        # The panel is 160 x 40 at 100,200: its top-right point is 260,200, and what's in the group
        # is twice as far from it and twice the size. The text keeps the client's own pivot, its
        # box's centre, so it's moved where the grown drawing has that: its 40 x 16 box at
        # 212..252 x 204..220 at k = 1's place, grown 2 times about 260,200, is 172..252 x 204..236,
        # whose centre is 212,220: drawn right-aligned at 232,212.
        first = frames[0]
        self.assertIn('text(232, 212, "CLOCK", {align = "right"})', first)
        self.assertIn("prints: text_scale CLOCK 2 pivot none", text)
        self.assertIn("rect(100, 220, 80, 8)", first)
        self.assertIn("line(180, 236, 240, 236)", first)
        # Moved 10 to the left by a rule: 20 within the grown panel.
        last = frames[-1]
        self.assertIn('text(212, 212, "CLOCK", {align = "right"})', last)
        self.assertIn("rect(80, 220, 80, 8)", last)

    def test_a_panel_four_times_bigger_keeps_to_the_clients_limits(self):
        text = self.run_pack("panel_big", "--duration", "1")
        first = self.lines(text, "on_draw_hud")[0]
        # 400 x 160 at 50,60: k = 4. The text's own Size 5 would be 20; it stops at 16 (k = 3.2 for
        # it), its pulse with it (1.08 x 3.2), at its own pivot, its top left.
        self.assertIn('text(58, 68, "HI", {align = "left"})', first)
        self.assertIn("prints: text_scale HI 16 pivot 0,0 pulse 3.456", text)
        # The image at its own size (64 x 16) is given 4 times that; the one with only a width of 32
        # gets 128 and its image's own height, 16, 4 times.
        self.assertIn('image("assets/sheet.png", 50, 140, 256, 64)', first)
        self.assertIn('image("assets/sheet.png", 50, 180, 128, 64)', first)
        # A text on its line at the bottom: 240 x 80 at 50,600, its bottom-left point 50,680. Its
        # 24 x 16 box sat on that line at k = 1; grown 4 times about it, it's 50..146 x 616..680,
        # whose centre is 98,648 (the client's pivot): drawn at 86,640.
        self.assertIn('text(86, 640, "LOW", {align = "left"})', first)

    # Runtime 1.10.0: rules that run only while a look setting has a value.
    def test_a_rule_runs_only_while_the_look_has_its_value(self):
        text = self.run_pack("look_rules", "--key", "0.2:F5", "--duration", "0.5")
        self.assertIn("plays sounds/voice.wav", text)  # oss.look: voice
        self.assertNotIn("plays sounds/tone.wav", text)
        self.assertIn("plays sounds/always.wav", text)  # a rule without a look test always runs
        self.assertNotIn("plays sounds/bad.wav", text)  # one naming no setting (or empty), or no value, never passes
        # A state's look test: green while sounds is voice.
        self.assertIn('text(10, 10, "STATE", {align="left",color="#00ff00",key="state"})', self.look_frame(text))

    def test_a_look_test_on_a_client_without_oss_look_tests_the_written_default(self):
        text = self.run_pack("look_rules_none", "--key", "0.2:F5", "--duration", "0.5")
        self.assertIn("plays sounds/tone.wav", text)
        self.assertNotIn("plays sounds/voice.wav", text)
        self.assertIn("plays sounds/always.wav", text)
        self.assertNotIn("plays sounds/bad.wav", text)
        self.assertIn('text(10, 10, "STATE", {align="left",color="#ffffff",key="state"})', self.look_frame(text))

    def test_a_look_test_follows_on_look(self):
        text = self.run_pack("look_rules_change", "--key", "0.2:F5", "--key", "0.7:F5", "--key", "1.2:F5", "--duration", "1.5")
        before, rest = text.split("prints: sounds off", 1)
        off, wrong = rest.split("prints: sounds 5", 1)
        self.assertIn("plays sounds/voice.wav", before)
        self.assertNotIn("plays sounds/tone.wav", before)
        # Off: neither tested rule runs; the other still does.
        self.assertNotIn("plays sounds/voice.wav", off)
        self.assertNotIn("plays sounds/tone.wav", off)
        self.assertIn("plays sounds/always.wav", off)
        # A value of the wrong kind: the default written with the test (tones).
        self.assertIn("plays sounds/tone.wav", wrong)
        self.assertNotIn("plays sounds/voice.wav", wrong)

    def test_a_panel_groups_place_from_the_look_follows_on_look(self):
        text = self.run_pack("panel_look", "--duration", "1")
        asks = [line.split("prints: ", 1)[1] for line in text.splitlines() if "prints: hud_panel" in line]
        self.assertEqual(asks, ["hud_panel clock 80x20 tr -8 100 box", "hud_panel clock 80x20 mc 4 0 box"], text)
        frames = self.lines(text, "on_draw_hud")
        # At the player's place either way: from its top-right point, then from its centre.
        self.assertIn('text(176, 202, "CLOCK", {align = "right"})', frames[0])
        moved = [f for f in frames if '"CLOCK", {align = "center"}' in f]
        self.assertTrue(moved, "\n".join(frames))
        self.assertIn('text(136, 204, "CLOCK", {align = "center"})', moved[0])

    def test_a_panel_the_runtime_cant_read_is_released(self):
        text = self.run_pack("panel_wrongid", "--duration", "1")
        prints = [line.split("prints: ", 1)[1] for line in text.splitlines() if "prints: hud_" in line and "hud_range" not in line]
        # Asked for once at load, released at the first draw, and not asked for again on on_look.
        self.assertEqual(prints, ["hud_panel clock 80x20 tr -8 120 box", "hud_panel two_part 60x16 bl 10 -30 none",
                                  "hud_release clock", "hud_release two_part"], text)
        first = self.lines(text, "on_draw_hud")[0]
        self.assertIn('text(1012, 122, "CLOCK", {align = "right"})', first)
        self.assertIn('text(10, 722, "FIRST", {align = "left"})', first)

    def test_a_group_the_player_moves_falls_back_to_its_anchor(self):
        for name in ("panel_nopack", "panel_old"):
            text = self.run_pack(name, "--duration", "1")
            self.assertNotIn("hud_panel", text.replace("on_draw_hud", ""), name)
            first = self.lines(text, "on_draw_hud")[0]
            self.assertIn('text(1012, 122, "CLOCK", {align = "right"})', first, name)  # top-right, -8 -4, 120 + 2
            self.assertIn('text(10, 722, "FIRST", {align = "left"})', first, name)     # bottom-left, 10, -30, lifted 16

    def snaps(self, text):
        """The feed packs' snapshots, by frame: {frame: [the `fd: ...` texts drawn in it]}."""
        out, cur = {}, None
        for line in text.splitlines():
            m = re.search(r"prints: snap (\d+)$", line)
            if m:
                cur = out.setdefault(int(m.group(1)), [])
            elif cur is not None and "prints: fd: " in line:
                cur.append(line.split("prints: fd: ", 1)[1])
            elif "prints: count " in line:
                cur = None
        return out

    def feed_counts(self, name, upto, duration="2.5"):
        """{frame: (text calls, keyed ones)} for the frames the run drew, frames 1 to `upto` among
        them (oss-pack draws 10 a second on the wall clock); every one within the client's caps."""
        text = self.run_pack(name, "--duration", duration)
        counts = {int(f): (int(n), int(k)) for f, n, k in re.findall(r"prints: count (\d+): (\d+) keyed (\d+)", text)}
        self.assertEqual([f for f in range(1, upto + 1) if f not in counts], [], f"{name}: frames missing\n{text}")
        for n, keyed in counts.values():
            self.assertLessEqual(n, 990)
            self.assertLessEqual(keyed, 250)
        return text, counts

    def test_a_kill_feed_and_the_kills_tokens(self):
        # Runtime 1.9.0, offline: four kills from several players (I'm pid 0 on frequency 0), on a
        # design clock the draw hook moves 0.1 s a frame (make_designer_packs.mjs: feedMain).
        text, counts = self.feed_counts("feed", 20, "3.5")
        snaps = self.snaps(text)
        self.assertEqual(sorted(snaps), [3, 6, 15, 20], text)
        first, full, fading, gone = (snaps[f] for f in (3, 6, 15, 20))
        # The first kill's line, right-aligned at the top-right corner (1014): the killer on an
        # enemy team in red, the " > " in the feed's own colour (a name), my teammate in green, and
        # the "{me.name}" in a name drawn as typed.
        self.assertIn('"Rival"@878,59{color=#ff0000,key=kills#1~p1,alpha=nil}', first)
        self.assertIn('" > "@918,59{color=yellow,key=kills#1~p2,alpha=nil}', first)
        self.assertIn('"{me.name}"@942,59{color=#00ff00,key=kills#1~p3,alpha=nil}', first)
        # The second, mine, came in on top and moved the first down a line.
        self.assertIn('"Me"@910,41{color=#00ff00,key=kills#2~p1,alpha=nil}', first)
        self.assertIn('"Br{ace}s"@950,41{color=#ff0000,key=kills#2~p3,alpha=nil}', first)
        # "low": newest at the bottom of its two lines, in its own colour.
        self.assertIn('"{me.name}"@10,720{color=#ffcc00,key=low#1~p1,alpha=nil}', first)
        self.assertIn('"Br{ace}s"@10,740{color=#ffcc00,key=low#2~p1,alpha=nil}', first)
        # A text the kill showed has the kill's names, bounty, frequencies and ship (none given: empty).
        self.assertIn('"Me > Br{ace}s $20 f0/1 s1"@10,10{color=nil,key=who#2,alpha=nil}', first)
        # A rule on load has no kill: its tokens, in the text and in its show's vars, are empty.
        self.assertIn('"[|x]"@10,50{color=nil,key=onload#1,alpha=nil}', first)
        # Four kills in a feed of three: the first went. My own death is the middle line; the last
        # killer's team isn't known, so his name takes the feed's colour.
        self.assertFalse([t for t in full if "kills#1~" in t], full)
        self.assertIn('"Me"@910,77{color=#00ff00,key=kills#2~p1,alpha=nil}', full)
        self.assertIn('"Cat{event.bounty}"@838,59{color=#ff0000,key=kills#3~p1,alpha=nil}', full)
        self.assertIn('"Me"@998,59{color=#00ff00,key=kills#3~p3,alpha=nil}', full)
        self.assertIn('"Rival"@926,41{color=yellow,key=kills#4~p1,alpha=nil}', full)
        self.assertIn('"Dee"@990,41{color=#ff0000,key=kills#4~p3,alpha=nil}', full)
        self.assertIn('"Me"@10,720{color=#ffcc00,key=low#3~p1,alpha=nil}', full)
        self.assertIn('"Dee"@10,740{color=#ffcc00,key=low#4~p1,alpha=nil}', full)
        self.assertIn('"Killed by Cat{event.bounty}"@10,30{color=nil,key=dead#1,alpha=nil}', full)
        self.assertIn('"Rival > Dee $5 f/1 s"@10,10{color=nil,key=who#4,alpha=nil}', full)
        # Each line stays its 1.05 s, then fades over 0.3: at 1.5 s the second and third are going,
        # the fourth (until 1.55) stays.
        for key in ("kills#2~p1", "kills#3~p1", "low#3~p1"):
            self.assertTrue([t for t in fading if f"key={key}," in t and t.endswith("alpha=0}")], (key, fading))
        for key in ("kills#4~p1", "low#4~p1"):
            self.assertTrue([t for t in fading if f"key={key}," in t and t.endswith("alpha=nil}")], (key, fading))
        # All gone once faded; the texts the kill showed stay their own 3 s.
        self.assertFalse([t for t in gone if "key=kills#" in t or "key=low#" in t], gone)
        self.assertIn('"Rival > Dee $5 f/1 s"@10,10{color=nil,key=who#4,alpha=nil}', gone)
        # The full feed's frame: 3 lines of 3 parts, each with its 8 outline copies (81), and 5 more.
        self.assertEqual(counts[6], (86, 86), counts)

    def test_a_full_feed_keeps_to_the_clients_caps(self):
        # Seven kills in frames 1-7; from frame 7 on, 6 lines of 3 parts, each with an outline of
        # 8: 162 texts, every one keyed.
        text, counts = self.feed_counts("feed_full", 10)
        self.assertEqual([counts[f] for f in range(7, 11)], [(162, 162)] * 4)
        self.assertEqual(len([t for t in self.snaps(text)[9] if "key=kills#" in t]), 18)
        # 10 outlined texts first (90 keys): the feed's 18 parts and 144 copies would need 252, so
        # the feed draws its lines without outlines, never some lines without theirs.
        _, counts = self.feed_counts("feed_keys", 10)
        self.assertEqual([counts[f] for f in range(7, 11)], [(90 + 18, 90 + 18)] * 4)
        # 100 outlined texts first: the 118 texts take their keys, and 16 outlines of 8 fit in the
        # rest (118 + 8m <= 250). Every line of the feed is still drawn, keyed.
        _, counts = self.feed_counts("feed_crowded", 10)
        self.assertEqual([counts[f] for f in range(7, 11)], [(118 + 16 * 8, 118 + 16 * 8)] * 4)

    def test_a_feed_isnt_a_turn_and_draws_on_the_hud_only(self):
        text, counts = self.feed_counts("feed_places", 5)
        at5 = self.snaps(text)[5]
        # "a" took the one-at-a-time group's turn after the kill: the feed's line stays.
        self.assertTrue([t for t in at5 if t.startswith('"A"@') and t.endswith("alpha=nil}")], at5)
        self.assertTrue([t for t in at5 if t.startswith('"Rival"@') and "key=kills#1~p1," in t and t.endswith("alpha=nil}")], at5)
        # The feed in the map's group draws nothing, on the map or the HUD.
        self.assertNotIn("FAR", text)

    def test_a_feeds_burst_flags_and_ship_and_leaving_the_arena(self):
        text, counts = self.feed_counts("feed_more", 6)
        snaps = self.snaps(text)
        # Through the design's own on_kill hook: a kill with flags and the killed player's ship.
        self.assertEqual(snaps[3], ['"Rival 3 s4"@934,41{color=#ffffff,key=kills#1~p1,alpha=nil}'], text)
        # The burst the same rule aimed at the feed waited for its first draw (frame 2, the kill's),
        # then went at its middle: 80 wide from 934, and 3 lines of 18 from 40. Placed by frame, not
        # by the clock: after frame 1's count and before frame 2's.
        self.assertEqual(len(re.findall(r"bursts ", text)), 1, text)
        burst = text.index("bursts 5 squares at (974, 67) in the HUD")
        self.assertLess(text.index("prints: count 1: "), burst, text)
        self.assertLess(burst, text.index("prints: count 2: "), text)
        # Leaving the arena clears the feed's lines at once (no fade).
        self.assertEqual(snaps[5], [], text)
        self.assertEqual(counts[5], (0, 0))

    def test_a_feed_in_a_panel_grows_with_it(self):
        text = self.run_pack("feed_panel", "--duration", "0.5")
        # The panel "foot" is at 50,600 and twice its 60x20; its group's point is the bottom-left
        # (50,640). The feed's two lines of 18 are 72 tall at twice the size, above that point; the
        # newest line, at scale 2 (32 tall), sits in the middle of its 36.
        self.assertIn("feed_text Rival@50,570 scale 2", text)

    def game_lines(self, text):
        """Each change of the game clock's texts: [(seconds, [text, ...])]."""
        return [(float(t), re.findall(r'"([^"]*)"', rest)) for t, rest in re.findall(r"\[\s*([\d.]+)s\] prints: game (.*)", text)]

    def test_the_game_clock_as_the_client_gives_it(self):
        text = self.run_pack("game_clock", "--duration", "3.1")
        seen = [texts for _, texts in self.game_lines(text)]
        self.assertEqual(seen, [
            ["-:--", "", "", "left -:--!"],        # no clock yet
            ["1:06", "66", "66", "left 1:06!"],    # 65.2 counting down: rounded up
            ["1:05", "65", "65", "left 1:05!"],    # 65.8 counting up: rounded down
            ["0:01", "1", "1", "left 0:01!"],      # 0.4 left, stopped: 0:01 until it is out
            ["0:00", "0", "0", "left 0:00!"],      # out
            # below 0: 0 as well, so no change is printed
            ["35791394:07", "2147483647", "2147483647", "left 35791394:07!"],  # huge: held
            ["-:--", "", "", "left -:--!"],        # not finite, not a number, a string, not a table
            ["10:00", "600", "600", "left 10:00!"],  # no up: counting down
        ], text)
        times = [t for t, _ in self.game_lines(text)]
        for at, want in zip(times[1:], [0.25, 0.5, 0.75, 1.0, 1.5, 1.75, 2.75]):
            self.assertTrue(want <= at < want + 0.15, (times, want))  # at the next draw
        self.assertNotIn("error", text.lower())

    def test_a_client_without_the_game_clock_holds_its_place(self):
        text = self.run_pack("game_clock_none", "--duration", "0.5")
        self.assertEqual([texts for _, texts in self.game_lines(text)], [["-:--", "", "", "left -:--!"]], text)
        self.assertNotIn("error", text.lower())

    def test_name_effects_from_the_zones_data(self):
        # Ten players in view, the nearest 8 with the full effect and 2 with a glow alone. ALL at
        # 1 s puts effects on them; a message that breaks the spec's rules is ignored; SET at 3 s
        # takes pid 1's off, and its glow fades out over half a second.
        players = []
        for i in range(10):
            players += ["--player", f"P{i + 1},{8192 + 40 * (i + 1)},{8192 + 30 * (i + 1)},1,1"]
        entries = "".join(f"{pid:02x}00{1 if pid % 2 else 2:02x}" for pid in range(1, 11))
        text = self.run_pack("name_effects", *players, "--arena", "0",
                             "--ext", f"1:110a{entries}",
                             "--ext", "2:1197",             # 151 entries promised: malformed, ignored
                             "--ext", "2.2:1201ffff01",      # pid 0xFFFF: malformed, ignored
                             "--ext", "3:1201010000",        # pid 1 takes its effect off
                             "--duration", "5")
        self.assertIn("sends the zone DATA 01", text)          # HELLO, on entering the arena
        wears = [line.split("wears ", 1)[1] for line in text.splitlines() if "prints: wears " in line]
        self.assertEqual(wears[0], "- - - - - - - - - -")
        self.assertIn("1 2 1 2 1 2 1 2 1 2", wears)
        self.assertEqual(wears[-1], "- 2 1 2 1 2 1 2 1 2")
        self.assertEqual(wears.count("1 2 1 2 1 2 1 2 1 2"), 4, wears)  # 1.5 s to 3 s: the bad messages changed nothing

        bursts = [line for line in text.splitlines() if "bursts " in line and "under layer" in line]
        self.assertTrue(bursts, text)
        per_second = {}
        for line in bursts:
            secs = float(re.search(r"\[\s*([\d.]+)s\]", line).group(1))
            per_second[int(secs)] = per_second.get(int(secs), 0) + 1
            n = int(re.search(r"bursts (\d+) ", line).group(1))
            self.assertLessEqual(n, 24, line)
        self.assertLessEqual(max(per_second.values()), 6, per_second)   # 6 of the client's 8 a second
        # Only round the 8 nearest labels. Player i's label is 12 high, its top 12 below the ship
        # at y 8192 + 30 i, so a burst's y says whose it is. While all 10 wear one, none at pids
        # 9 and 10; once pid 1 goes plain, pid 9 is among the 8 nearest; pid 10 never is.
        def whose(line):
            t = float(re.search(r"\[\s*([\d.]+)s\]", line).group(1))
            y = float(re.search(r"at \([-\d.]+, ([-\d.]+)\)", line).group(1))
            pids = [i for i in range(1, 11) if 8203.5 + 30 * i <= y <= 8216.5 + 30 * i]
            self.assertEqual(len(pids), 1, line)
            return t, pids[0]
        owners = [whose(line) for line in bursts]
        self.assertFalse([p for t, p in owners if t < 3.0 and p > 8], owners)
        self.assertIn(9, [p for t, p in owners if t > 3.0])
        self.assertNotIn(10, [p for t, p in owners], "pid 10 stays a glow alone")
        self.assertNotIn(1, [p for t, p in owners if t > 3.1], "pid 1 went plain")
        # At most 24 alive on a name: the particles a name started within its longest life add up
        # to 24 at most. Recipe 1's life is written { 1, 0.6 } (longest first), recipe 2's longest
        # is 5 s (its life 9, held to 5).
        counts = [int(re.search(r"bursts (\d+) ", line).group(1)) for line in bursts]
        for (t, p), n in zip(owners, counts):
            life = 1.0 if p % 2 else 5.0
            # Times print to 0.01 s: a burst its life before (to a tick) has just died.
            alive = sum(m for (u, q), m in zip(owners, counts) if q == p and t - life + 0.015 < u <= t)
            self.assertLessEqual(alive, 24, f"pid {p} at {t}s")
        self.assertRegex(text, r"bursts \d+ assets/name-effects/dot\.png at")

        glows = [line.split("prints: glow ", 1)[1] for line in text.splitlines() if "prints: glow " in line]
        self.assertTrue(any(g.startswith("image nfx:1 follow 1 ") and g.endswith(" pulse") for g in glows), glows)
        self.assertTrue(any(g.startswith("rect nfx:10 follow 10 alpha 0.250") for g in glows), glows)  # glow alone, no glow of its own
        self.assertFalse(any(g.startswith("rect nfx:2 ") for g in glows), "a recipe without a glow has none where the full effect is drawn")
        # pid 1's glow after SET: falling to nothing within half a second, then gone.
        after = [line for line in text.splitlines() if "prints: glow image nfx:1 " in line
                 and float(re.search(r"\[\s*([\d.]+)s\]", line).group(1)) >= 3.0]
        alphas = [float(re.search(r"alpha ([\d.]+)", line).group(1)) for line in after]
        self.assertTrue(alphas and alphas == sorted(alphas, reverse=True), alphas)
        self.assertTrue(all(float(re.search(r"\[\s*([\d.]+)s\]", line).group(1)) < 3.7 for line in after), after)

    def test_a_design_without_name_effects_sends_and_reads_no_data(self):
        text = self.run_pack("hud", "--arena", "0", "--ext", "1:1101050001", "--duration", "2")
        self.assertNotIn("sends the zone DATA", text)
        # An empty list (a cosmetic start's): no hook reads DATA, so after ALL names pid 1's
        # effect 5, no one wears one.
        text = self.run_pack("no_name_effects", "--arena", "0", "--ext", "1:1101010005", "--duration", "2")
        self.assertNotIn("sends the zone DATA", text)
        self.assertIn("prints: on_ext nil", text)
        self.assertIn("prints: at 1.5 pid 1 wears nil", text)

    def test_a_nil_first_in_the_list_hides_no_effect(self):
        text = self.run_pack("nfx_nil_first", "--arena", "0", "--ext", "1:1101010001", "--duration", "2")
        self.assertIn("sends the zone DATA 01", text)
        self.assertIn("prints: at 1.5 pid 1 wears 1", text)

    def test_huge_keys_by_hand_cost_the_loader_nothing(self):
        text = self.run_pack("nfx_huge_keys", "--arena", "0", "--ext", "1:1101010001", "--duration", "2")
        self.assertIn("prints: on_ext function", text)
        self.assertIn("sends the zone DATA 01", text)
        self.assertIn("prints: at 1.5 pid 1 wears 1", text)

    def test_a_hello_not_sent_is_tried_again_a_second_later(self):
        text = self.run_pack("nfx_hello_retry", "--arena", "0", "--duration", "4")
        tries = [(float(m.group(1)), int(m.group(2))) for m in re.finditer(r"\[\s*([\d.]+)s\] prints: send try (\d+)", text)]
        self.assertEqual([n for _, n in tries], [1, 2, 3], text)   # the third goes out, and that's all
        self.assertLess(tries[0][0], 0.1)
        # A second apart: never sooner (an every-tick retry is a tick later); later only if the
        # machine stalls a tick.
        for (a, _), (b, _) in zip(tries, tries[1:]):
            self.assertGreaterEqual(b - a, 0.98, tries)
            self.assertLess(b - a, 1.5, tries)
        self.assertIn("sends the zone DATA 01", text)

    def test_a_name_past_its_budget_keeps_24_alive(self):
        text = self.run_pack("nfx_capped", "--player", "P1,8232,8222,1,1", "--arena", "0",
                             "--ext", "0.5:1101010001", "--duration", "5")
        bursts = [(float(m.group(1)), int(m.group(2))) for m in
                  re.finditer(r"\[\s*([\d.]+)s\] .*bursts (\d+) .* in the under layer", text)]
        self.assertGreaterEqual(sum(n for _, n in bursts), 80, bursts)   # it keeps drawing
        for t, _ in bursts:
            # Times print to 0.01 s: a burst a second before (to a tick) has just died.
            alive = sum(n for u, n in bursts if t - 1 + 0.015 < u <= t)
            self.assertLessEqual(alive, 24, f"at {t}s: {bursts}")

    def test_a_label_that_comes_back_counts_the_particles_still_alive(self):
        text = self.run_pack("nfx_returns", "--player", "P1,8232,8222,1,1", "--arena", "0",
                             "--ext", "0.5:1101010001", "--duration", "7")
        bursts = [(float(m.group(1)), int(m.group(2))) for m in
                  re.finditer(r"\[\s*([\d.]+)s\] .*bursts (\d+) .* in the under layer", text)]
        self.assertGreaterEqual(sum(n for t, n in bursts if t < 2), 20, bursts)   # it drew before
        self.assertFalse([b for b in bursts if 2 <= b[0] < 2.8], bursts)          # none while gone
        for t, _ in bursts:
            # Times print to 0.01 s: a burst its life before (to a tick) has just died.
            alive = sum(n for u, n in bursts if t - 5 + 0.015 < u <= t)
            self.assertLessEqual(alive, 24, f"at {t}s: {bursts}")
        self.assertTrue([b for b in bursts if b[0] > 5.5], bursts)               # and again once they die

    def test_a_refused_burst_leaves_the_others_their_share(self):
        text = self.run_pack("nfx_refused", "--player", "P1,8232,8222,1,1", "--arena", "0",
                             "--ext", "0.5:1101010001", "--duration", "6")
        bursts = [line for line in text.splitlines() if "bursts " in line and "under layer" in line]
        self.assertFalse([b for b in bursts if "missing.png" in b], bursts)
        late = [b for b in bursts if float(re.search(r"\[\s*([\d.]+)s\]", b).group(1)) >= 1.5]
        # 12 a second in bursts of 4 is 3 a second, about 13 over 4.5 s; with the refused set
        # taking half the slots, about 7.
        self.assertGreaterEqual(len(late), 10, bursts)

    def test_bursts_go_round_every_name_when_they_ask_for_more_than_the_client_allows(self):
        players = []
        for i in range(8):
            players += ["--player", f"P{i + 1},{8192 + 40 * (i + 1)},{8192 + 30 * (i + 1)},1,1"]
        entries = "".join(f"{pid:02x}0001" for pid in range(1, 9))
        text = self.run_pack("nfx_crowd", *players, "--arena", "0", "--ext", f"0.5:1108{entries}",
                             "--duration", "4")
        owners = set()
        for line in text.splitlines():
            if "bursts " in line and "under layer" in line:
                y = float(re.search(r"at \([-\d.]+, ([-\d.]+)\)", line).group(1))
                owners |= {i for i in range(1, 9) if 8203.5 + 30 * i <= y <= 8216.5 + 30 * i}
        self.assertEqual(owners, set(range(1, 9)), text)

    def test_of_two_with_one_id_the_first_is_the_effect(self):
        players = []
        for i in range(3):
            players += ["--player", f"P{i + 1},{8192 + 40 * (i + 1)},{8192 + 30 * (i + 1)},1,1"]
        text = self.run_pack("nfx_duplicates", *players, "--arena", "0",
                             "--ext", "1:1103010001020002030003", "--duration", "3")
        self.assertIn("prints: at 1.5 pid 1 wears 1, pid 2 wears 2", text)   # as the zone says; drawn below
        owners = set()
        for line in text.splitlines():
            if "bursts " in line and "under layer" in line:
                y = float(re.search(r"at \([-\d.]+, ([-\d.]+)\)", line).group(1))
                owners |= {i for i in range(1, 4) if 8203.5 + 30 * i <= y <= 8216.5 + 30 * i}
        self.assertEqual(owners, {3}, text)

if __name__ == "__main__":
    unittest.main()
