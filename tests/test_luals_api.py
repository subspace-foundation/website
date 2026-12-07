"""The stub parser behind the pack creator's API panel."""

import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from tools import luals_api  # noqa: E402

SPEC = """## Drawing

| `color` | text | not this table |

### More options

| Option | On | Values |
|---|---|---|
| `alpha` | all | 0 to 1, default 1: multiplied into the shape's opacity. |
| `pulse` | all | `{rate = r}`: the [element](#motion) swings. |

### Grid fonts

| `font` | text | not this one either |
"""

CLIENT = '''---@meta
-- lua-client-api 9.9.9
--
-- Header text.

--- Once, when the pack starts.
function on_load() end

--- Every tick.
---@param dt number seconds since the last tick
function on_tick(dt) end

---@class oss
oss = {}

--- Sends `payload` to the zone.
--- At most 20 a second.
---@param payload string
---@return boolean queued
function oss.send(payload) end

--- Plays a sound.
---@param asset string
---@param volume? number
function oss.sound(asset, volume) end

---@class oss.Me
---@field pid integer

---@class oss.Draw
local Draw = {}

---@param x number
---@param y number top of the text
---@param text string
function Draw.text(x, y, text) end
'''

SANDBOX = '''---@meta
-- lua-sandbox 1.2.3

---@class timer
timer = {}

--- Calls `fn` once.
---@param ms number
---@param fn fun()
---@return integer id
function timer.after(ms, fn) end
'''


class Parse(unittest.TestCase):
    def setUp(self):
        self.api = {e["name"]: e for e in luals_api.parse(CLIENT)["entries"]}

    def test_version(self):
        self.assertEqual(luals_api.parse(CLIENT)["version"], "lua-client-api 9.9.9")

    def test_hooks_insert_a_skeleton(self):
        e = self.api["on_tick"]
        self.assertEqual(e["group"], "Hooks")
        self.assertEqual(e["signature"], "on_tick(dt: number)")
        self.assertEqual(e["insert"], "function on_tick(dt)\n  \nend\n")
        self.assertEqual(e["doc"], "Every tick.")

    def test_functions_join_doc_lines_and_mark_optional(self):
        e = self.api["oss.send"]
        self.assertEqual(e["group"], "oss")
        self.assertEqual(e["doc"], "Sends `payload` to the zone. At most 20 a second.")
        self.assertEqual(e["signature"], "oss.send(payload: string) -> boolean queued")
        self.assertEqual(e["insert"], "oss.send(payload)")
        self.assertEqual(self.api["oss.sound"]["signature"], "oss.sound(asset: string, volume?: number)")

    def test_draw_methods_are_shown_on_ui(self):
        e = self.api["ui.text"]
        self.assertEqual(e["group"], "Drawing")
        self.assertEqual(e["insert"], "ui.text(x, y, text)")
        self.assertEqual(e["params"], [{"name": "y", "optional": False, "type": "number", "doc": "top of the text"}])

    def test_class_blocks_do_not_leak_into_the_next_function(self):
        self.assertEqual(self.api["ui.text"]["doc"], "")
        self.assertNotIn("oss", self.api)

    def test_spec_options_reads_the_more_options_table_only(self):
        opts = luals_api.spec_options(SPEC)
        self.assertEqual(opts, [
            {"name": "alpha", "on": "all", "values": "0 to 1, default 1: multiplied into the shape's opacity."},
            {"name": "pulse", "on": "all", "values": "`{rate = r}`: the element swings."},
        ])

    def test_build_api_reads_both_files_and_checks_the_basics(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            (p / "client.lua").write_text(CLIENT)
            (p / "sandbox.lua").write_text(SANDBOX)
            api = luals_api.build_api(p)
            self.assertEqual(api["versions"], ["lua-client-api 9.9.9", "lua-sandbox 1.2.3"])
            self.assertIn("timer.after", {e["name"] for e in api["entries"]})
            self.assertEqual(api["options"], [])  # no spec in the folder
            (p / "spec").mkdir()
            (p / "spec" / "lua-client-api.md").write_text(SPEC)
            api = luals_api.build_api(p)
            self.assertEqual([o["name"] for o in api["options"]], ["alpha", "pulse"])
            (p / "client.lua").write_text(CLIENT.replace("function oss.send(payload) end", ""))
            with self.assertRaisesRegex(ValueError, "oss.send not found"):
                luals_api.build_api(p)
            (p / "sandbox.lua").unlink()
            with self.assertRaises(FileNotFoundError):
                luals_api.build_api(p)


if __name__ == "__main__":
    unittest.main()
