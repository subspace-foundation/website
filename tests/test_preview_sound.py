"""Sound on previews (website#229): every preview that can make sound has its own key, and only those."""
import re
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build  # noqa: E402

SHOTS = build.ROOT / "static" / "shots"


def mp4_box(kind: bytes, body: bytes) -> bytes:
    return (8 + len(body)).to_bytes(4, "big") + kind + body


def hdlr(handler: bytes) -> bytes:
    return mp4_box(b"hdlr", b"\0" * 8 + handler + b"\0" * 12 + b"name\0")


class ClipSound(unittest.TestCase):
    def test_the_recorded_clips_with_an_audio_track(self):
        found = {f.stem: build.clip_has_sound(f) for f in SHOTS.glob("*.mp4")}
        for name in ("fireworks", "round-hud", "soundtrack"):
            self.assertTrue(found[name], name)
        for name in ("name-fx", "arena-board", "control-deck"):
            self.assertFalse(found[name], name)

    def test_reads_the_handler_box_not_a_list(self):
        with tempfile.TemporaryDirectory() as d:
            silent, loud = Path(d) / "a.mp4", Path(d) / "b.mp4"
            silent.write_bytes(mp4_box(b"ftyp", b"isom") + hdlr(b"vide"))
            loud.write_bytes(mp4_box(b"ftyp", b"isom") + hdlr(b"vide") + hdlr(b"soun"))
            self.assertFalse(build.clip_has_sound(silent))
            self.assertTrue(build.clip_has_sound(loud))
            self.assertFalse(build.clip_has_sound(Path(d) / "missing.mp4"))


class Scenes(unittest.TestCase):
    def test_sound_scenes_are_the_scenes_that_play_a_sound(self):
        js = (build.ROOT / "static/site.js").read_text()
        body = js.split("const SCENES = {", 1)[1].split("\n  };\n", 1)[0]
        parts = re.split(r"\n    (\w+): (?:\{|\(\(\) => \{)", body)[1:]
        loud = {name for name, text in zip(parts[::2], parts[1::2]) if re.search(r"\b(?:tone|clip): ", text)}
        self.assertEqual(build.SOUND_SCENES - {"chimes"}, loud)
        self.assertIn("chimes", build.SOUND_SCENES, "Chimes is sound only, drawn by mountChimes")

    def test_a_demo_has_sound_only_with_a_scene_that_plays_and_sounds_to_play(self):
        def pack(pid, sounds):
            return SimpleNamespace(pack_id=pid, sounds=sounds)
        self.assertTrue(build.demo_has_sound(pack("example.kill-streak", ["sounds/streak2.wav"])))
        self.assertFalse(build.demo_has_sound(pack("example.kill-streak", [])), "no sounds in the pack")
        self.assertFalse(build.demo_has_sound(pack("foundation.soundtrack", ["sounds/kill.ogg"])), "its scene is silent")
        self.assertFalse(build.demo_has_sound(pack("test.none", ["sounds/a.wav"])), "no demo")


class Key(unittest.TestCase):
    def test_one_key_per_preview_starting_off_and_named(self):
        k = build.preview_sound_key("Kill Streak")
        self.assertTrue(k.startswith('<button type="button" class="pv-sound" aria-pressed="false" '
                                     'aria-label="Sound for Kill Streak" data-motion>'))
        self.assertIn('class="on"', k)
        self.assertIn('class="off"', k)
        self.assertNotIn("data-motion", build.preview_sound_key("Fireworks", motion=False))
        self.assertIn("&amp;", build.preview_sound_key("A & B"))

    def test_clips_with_sound_start_muted_and_carry_their_own_key(self):
        p = SimpleNamespace(pack_id="foundation.fireworks", name="Fireworks")
        html = build.preview_canvas(p, large=True)
        self.assertIn(" controls muted ", html)
        self.assertIn('aria-label="Sound for Fireworks">', html, "no data-motion: it has the browser's controls")
        silent = build.preview_canvas(SimpleNamespace(pack_id="foundation.arena-board", name="Arena Board"), large=True)
        self.assertNotIn("pv-sound", silent)

    def test_the_graphics_reel_has_a_key_and_the_mode_strip_only_for_clips_with_sound(self):
        self.assertIn('aria-label="Sound for the graphics reel" data-motion>', build.graphics_reel())
        with tempfile.TemporaryDirectory() as d:
            name = build.MODE_REEL[0][0]
            (Path(d) / f"{name}.jpg").write_bytes(b"jpg")
            (Path(d) / f"{name}.mp4").write_bytes(hdlr(b"vide"))
            self.assertNotIn("pv-sound", build.mode_reel(Path(d)))
            (Path(d) / f"{name}.mp4").write_bytes(hdlr(b"vide") + hdlr(b"soun"))
            self.assertEqual(build.mode_reel(Path(d)).count('class="pv-sound"'), 1)

    def test_only_pages_with_a_key_load_its_script(self):
        with_key = build.render("features.html", "T", "/x/", build.preview_sound_key("X"))
        without = build.render("features.html", "T", "/x/", "<p>quiet</p>")
        self.assertIn(build.PREVIEW_SOUND_SCRIPT, with_key)
        self.assertNotIn("preview-sound.js", without)


if __name__ == "__main__":
    unittest.main()
