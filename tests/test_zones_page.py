"""The My zones page (/zones/) as built.

Its behaviour in the browser is static/zones.js, tested under node in tests/zones/; these tests
check what the page promises: it is built among the account pages, it runs no inline code, it says
what to do without scripts, and zones.js calls only the site service's zone link endpoints
(site-service docs/api.md).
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

ZONES_JS = build.ROOT / "static" / "zones.js"
FEATURES_JS = build.ROOT / "static" / "zone-features.js"
ARENAS_JS = build.ROOT / "static" / "zone-arenas.js"
OWNER_JS = build.ROOT / "static" / "zone-owner.js"
# The owner editors' map, level-file and pack parts, which zone-owner.js and My arenas both show.
OWNER_PARTS_JS = (build.ROOT / "static" / "arena-map.js", build.ROOT / "static" / "arena-look.js")
MY_ARENAS_JS = build.ROOT / "static" / "my-arenas.js"
UPLOADS_JS = build.ROOT / "static" / "uploads.js"
BOTS_JS = build.ROOT / "static" / "zone-bots.js"
OWNER_FEATURES_JS = build.ROOT / "static" / "zone-owner-features.js"
MAP_PLACE_JS = build.ROOT / "static" / "map-place.js"
CONTROLS_JS = build.ROOT / "static" / "arena-controls.js"
LAYOUTS_JS = build.ROOT / "static" / "layout-picker.js"
# The arena controls of zone-link 0.16.0 (website#148), and list_arenas to see whether the arena runs.
# archive_arena and revive_arena: the owner's Discard and Reopen of their own arena (zone-link 0.40.0,
# website#487).
CONTROL_OPS = {"arena_controls", "set_arena_privacy", "restart_arena", "cancel_restart", "set_arena_messages", "list_arenas",
               "archive_arena", "revive_arena"}
# The owner feature ops of zone-link 0.5.0 the Features part asks for, and arena_content to read the
# arena again (site-service docs/api.md, "Owner features").
# list_features (read only): the zone-wide bundles shown under "Bundles running here" (website#475).
# set_arena_settings: the classic modes (soccer, flag games) the wizard sets up from the arena's own
# settings (website#436).
OWNER_FEATURE_OPS = {"arena_content", "install_arena_feature", "set_arena_feature_settings", "remove_arena_feature", "list_features",
                     "set_arena_settings", "arena_zone_packs", "set_arena_zone_pack"}
# The ops the Bots tab asks for: the player's own arenas, zone-link 0.6.0's bot ops, and the map for
# a patrol's waypoints and a guard's regions (site-service docs/api.md, the ops endpoint).
BOTS_OPS = {"list_my_arenas", "list_bots", "set_bots", "get_map"}
# The owner writes of zone-link 0.4.0 the owner editors ask for (site-service docs/api.md, "Owner writes").
OWNER_OPS = {"arena_content", "set_arena_settings", "set_arena_map", "add_arena_file", "remove_arena_file",
             "set_arena_pack"}
API = {
    ("POST", "/api/me/link-codes"), ("GET", "/api/me/zones"), ("DELETE", "/api/me/zones/{}"),
    ("POST", "/api/me/zones/{}/ops"), ("DELETE", "/api/me/bindings/{}"),
    # The public arena directory, for the names of zones with open arenas (#zone-name=).
    ("GET", "/api/arenas?limit=100"),
}
# The arena ops of zone-link 0.3.0 the Arena requests tab asks for (site-service docs/api.md,
# "Arenas"), and the co-moderator ops of 0.10.0 (its Step down, and the owner's part on My arenas).
ARENA_OPS = {"request_arena", "arena_status", "list_my_arenas", "arena_log", "approve_arena",
             "decline_arena", "suspend_arena", "archive_arena", "revive_arena", "transfer_arena",
             "add_arena_comod", "remove_arena_comod",
             # zone-link 0.21.0: staff make arenas and set a player's limit (My arenas)
             "create_arena", "list_arena_limits", "set_arena_limit"}
# The zone link's ops the pages ask for (spec zone-link: Operations, Feature operations). The Features
# tab installs, configures, updates and removes; it does not read a feature's log (feature_log).
# An arena's own views (its settings, map and files) are on My arenas. Its Zone packs part reads the
# zone's own packs and sets their look (zone-link 0.23.0, website#360).
OPS = {"zone_info", "list_arenas",
       "list_features", "check_feature", "install_feature", "configure_feature", "update_feature",
       "remove_feature", "list_zone_packs", "configure_zone_pack"}


class ZonesPage(unittest.TestCase):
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
        cls.text = (cls.out / "zones/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_one_heading_and_a_title(self):
        self.assertIn("data-zones", self.text)
        self.assertEqual(self.text.count("<h1"), 1)
        self.assertIn("<title>My zones · Foundation</title>", self.text)
        self.assertTrue((self.out / "static/zones.js").is_file())
        self.assertTrue((self.out / "static/zones.css").is_file())
        self.assertTrue((self.out / "static/lvl-view.js").is_file())
        self.assertIn('import("/static/zones.js")', (self.out / "static/site.js").read_text())

    def test_settings_links_here(self):
        self.assertIn('href="/zones/"', (self.out / "settings/index.html").read_text("utf-8"))

    def test_no_inline_code(self):
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.text), ["/static/site.js"])
        self.assertNotRegex(self.text, r"<script(?![^>]*\ssrc=)")
        self.assertNotIn(" style=", self.text)
        self.assertNotRegex(self.text, r"\son[a-z]+=")

    def test_without_scripts_it_says_so_and_buttons_wait(self):
        self.assertIn('class="acct-nojs notice"', self.text)
        self.assertIn("needs JavaScript", self.text)
        for b in re.findall(r"<button[^>]*data-code=[^>]*>", self.text):
            self.assertIn("disabled", b)

    def test_zones_js_calls_only_the_link_endpoints(self):
        used = set()
        for m in re.finditer(r'call\(\s*[`"](/api/[^`"]*)[`"](?:,\s*\{\s*method:\s*"([A-Z]+)")?', ZONES_JS.read_text()):
            used.add((m.group(2) or "GET", re.sub(r"\$\{[^}]+\}", "{}", m.group(1))))
        self.assertEqual(used, API)

    def test_the_features_tab_calls_only_the_catalogue_and_the_ops(self):
        js = FEATURES_JS.read_text()
        used = {re.sub(r"\$\{[^}]+\}", "{}", m) for m in re.findall(r'[`"](/api/[^`"]*)[`"]', js)}
        self.assertEqual(used, {"/api/me/zones/{}/catalogue", "/api/me/zones/{}/ops"})
        self.assertTrue((self.out / "static/zone-features.js").is_file())
        self.assertTrue((self.out / "static/map/elvl.js").is_file(), "the map's regions come from the map editor's reader")

    def test_the_pages_ask_only_known_ops(self):
        asked = set()
        for js in (ZONES_JS, FEATURES_JS):
            asked |= set(re.findall(r'ask\([^,]+,\s*"([a-z_]+)"', js.read_text()))
            asked |= set(re.findall(r'op:\s*"([a-z_]+)"', js.read_text()))
        self.assertEqual(asked, OPS)

    def test_the_arena_requests_tab_asks_only_the_arena_ops_and_calls_no_endpoint_itself(self):
        js = ARENAS_JS.read_text()
        self.assertNotRegex(js, r'[`"]/api/', "it asks through zones.js, which posts to the ops endpoint")
        asked = set(re.findall(r'ask\([^,]+,\s*"([a-z_]+)"', js)) | set(re.findall(r'op:\s*"([a-z_]+)"', js))
        asked |= set(re.findall(r'\bop\("([a-z_]+)"', js))  # the co-moderators part's own helper
        self.assertEqual(asked, ARENA_OPS)
        self.assertTrue((self.out / "static/zone-arenas.js").is_file())

    def test_the_owner_editors_ask_only_the_owner_writes_and_upload_through_uploads_js(self):
        js = "\n".join(p.read_text() for p in (OWNER_JS, *OWNER_PARTS_JS))
        self.assertNotRegex(js, r'[`"]/api/', "it asks through zones.js, and uploads through uploads.js")
        # Every op name it holds: those it asks for, and those it hands to sendFile.
        asked = set(re.findall(r'"((?:[a-z]+_)?arena_[a-z_]+)"', js))
        self.assertEqual(asked, OWNER_OPS)
        for f in ("zone-owner.js", "arena-map.js", "arena-look.js", "uploads.js"):
            self.assertTrue((self.out / "static" / f).is_file(), f)

    def test_the_owner_features_ask_only_their_ops_and_read_only_the_catalogue(self):
        js = OWNER_FEATURES_JS.read_text()
        asked = set(re.findall(r'ask\([^,]+,\s*"([a-z_]+)"', js))
        self.assertEqual(asked, OWNER_FEATURE_OPS)
        used = {re.sub(r"\$\{[^}]+\}", "{}", m) for m in re.findall(r'[`"](/api/[^`"?]*)', js)}
        # /api/me: the pilot names a mode saved to the Armory may be credited to (website#142); the
        # Armory itself only through armory-api.js.
        self.assertEqual(used, {"/api/me/zones/{}/catalogue", "/api/me"})
        self.assertIn('from "./armory-api.js"', js)
        self.assertTrue((self.out / "static/zone-owner-features.js").is_file())

    def test_the_arena_controls_ask_only_their_ops_and_call_no_endpoint_itself(self):
        js = CONTROLS_JS.read_text()
        self.assertNotRegex(js, r'[`"]/api/', "zone-owner.js hands it its ask")
        self.assertEqual(set(re.findall(r'ask\(\s*"([a-z_]+)"', js)), CONTROL_OPS)
        self.assertNotIn("innerHTML", js)
        self.assertIn('from "./arena-controls.js"', OWNER_JS.read_text())
        self.assertTrue((self.out / "static/arena-controls.js").is_file())

    def test_the_layout_picker_asks_nothing_itself_and_sets_only_text(self):
        js = LAYOUTS_JS.read_text()
        self.assertNotRegex(js, r'[`"]/api/', "zone-owner-features.js hands it its save")
        self.assertNotRegex(js, r'ask\(', "it asks the zone only through the save it is given")
        self.assertNotIn("innerHTML", js)
        self.assertIn('from "./layout-picker.js"', OWNER_FEATURES_JS.read_text())
        self.assertTrue((self.out / "static/layout-picker.js").is_file())

    def test_map_placing_reads_only_the_map_and_calls_no_endpoint_itself(self):
        js = MAP_PLACE_JS.read_text()
        self.assertNotRegex(js, r'[`"]/api/', "its callers hand it their ask")
        self.assertEqual(set(re.findall(r'ask\(\s*"([a-z_]+)"', js)), {"get_map"})
        self.assertTrue((self.out / "static/map-place.js").is_file())

    def test_the_bots_tab_asks_only_the_bot_ops_and_calls_no_endpoint_itself(self):
        js = BOTS_JS.read_text()
        self.assertNotRegex(js, r'[`"]/api/', "it asks through zones.js, which posts to the ops endpoint")
        asked = set(re.findall(r'ask\([^,]+,\s*"([a-z_]+)"', js))
        self.assertEqual(asked, BOTS_OPS)
        self.assertTrue((self.out / "static/zone-bots.js").is_file())

    def test_uploads_js_calls_only_the_upload_endpoints(self):
        js = UPLOADS_JS.read_text()
        used = {re.sub(r"\$\{[^}]+\}", "{}", m) for m in re.findall(r'[`"](/api/[^`"?]*)', js)}
        self.assertEqual(used, {"/api/me/uploads"})

    def test_zone_text_is_never_markup(self):
        for js in (ZONES_JS, FEATURES_JS, ARENAS_JS, OWNER_JS, *OWNER_PARTS_JS, MY_ARENAS_JS, UPLOADS_JS, BOTS_JS, OWNER_FEATURES_JS, MAP_PLACE_JS):
            self.assertNotRegex(js.read_text(), r"innerHTML|outerHTML|insertAdjacentHTML|document\.write", js.name)

    def test_copy_is_plain(self):
        self.assertNotIn("!", re.sub(r"<[^>]+>", " ", self.text).replace("<!doctype", ""))
        for path in (ZONES_JS, FEATURES_JS, ARENAS_JS, OWNER_JS, *OWNER_PARTS_JS, MY_ARENAS_JS, UPLOADS_JS, BOTS_JS, OWNER_FEATURES_JS, MAP_PLACE_JS):
            js = path.read_text()
            for s in re.findall(r'"([A-Z][^"]{12,})"', js) + re.findall(r"`([A-Z][^`]{12,})`", js):
                self.assertNotIn("!", s, s)


if __name__ == "__main__":
    unittest.main()
