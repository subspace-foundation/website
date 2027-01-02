"""Your inbox page (/inbox/) and the header's inbox key, as built.

Their behaviour in the browser is static/inbox.js and static/inbox-head.js, tested under node in
tests/account/inbox.test.mjs and inbox-head.test.mjs. These tests check what the page promises: it
is built and linked from the account menu, it runs no inline code, it says what to do without
scripts, it never turns what pilots wrote into markup, and it talks only to the site service's inbox
routes, the name lookup and the account (site-service docs/api.md, "Inbox").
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

STATIC = build.ROOT / "static"
INBOX_JS = STATIC / "inbox.js"
HEAD_JS = STATIC / "inbox-head.js"
MENTIONS_JS = STATIC / "mentions.js"
MARKUP = r"innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment"


def api_paths(path):
    found = set()
    for m in re.findall(r'[`"](/api/[^`"?]*)', path.read_text()):
        found.add(re.sub(r"\$\{[^}]+\}", "{}", m))
    return found


class InboxPage(unittest.TestCase):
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
        cls.text = (cls.out / "inbox/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_with_one_heading_a_title_and_its_modules(self):
        self.assertIn("data-inbox", self.text)
        self.assertEqual(self.text.count("<h1"), 1)
        self.assertIn("<title>Inbox · Foundation</title>", self.text)
        for f in ("inbox.js", "inbox.css", "inbox-head.js", "mentions.js", "account.js"):
            self.assertTrue((self.out / "static" / f).is_file(), f)
        self.assertIn('href="/static/inbox.css"', self.text)
        site = (self.out / "static/site.js").read_text()
        self.assertIn('import("/static/inbox.js")', site)
        self.assertIn('import("/static/inbox-head.js")', site)

    def test_in_the_account_menu_and_the_key_is_its_current_page(self):
        home = (self.out / "index.html").read_text("utf-8")
        menu = home[home.index('<div class="acct-menu"'):]
        # hidden, as the key is, until the service answers for the inbox
        self.assertIn('<a href="/inbox/" class="acct-inbox" hidden>Inbox</a>', menu[:menu.index("</div>")])
        self.assertRegex(self.text, r'<a class="inbox-key" href="/inbox/"[^>]* aria-current="page" hidden>')
        self.assertNotRegex(self.text, r'acct-key" href="/sign-in/" aria-current')
        # every page has the key, hidden until a pilot is signed in
        self.assertRegex(home, r'<a class="inbox-key" href="/inbox/"[^>]*" hidden>')

    def test_the_key_loads_only_once_signed_in(self):
        site = (STATIC / "site.js").read_text()
        at = site.index('import("/static/inbox-head.js")')
        self.assertIn('if (state !== "in" || !$(".inbox-key")) return;', site[at - 200:at])
        # the pilot is read again at each check, so a page open while another signs in starts over
        self.assertIn("h.mount(document, { who: () => m.rememberedPilot() })", site[at:at + 200])

    def test_no_inline_code_and_says_so_without_scripts(self):
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.text), ["/static/site.js"])
        self.assertNotRegex(self.text, r"<script(?![^>]*\ssrc=)")
        self.assertNotIn(" style=", self.text)
        self.assertNotRegex(self.text, r"\son[a-z]+=")
        self.assertIn('class="acct-nojs notice"', self.text)
        self.assertIn("reads your messages and notes", self.text)

    def test_what_pilots_write_is_text_with_its_direction_isolated(self):
        self.assertRegex(self.text, r'id="ib-text"[^>]*dir="auto"')
        self.assertRegex(self.text, r'id="ib-to-name"[^>]*dir="auto"')
        self.assertRegex(self.text, r'id="ib-text"[^>]*maxlength="1000"')
        for path in (INBOX_JS, HEAD_JS, MENTIONS_JS):
            self.assertNotRegex(path.read_text(), MARKUP, path.name)
        js = INBOX_JS.read_text()
        self.assertIn('const bdi = (text) => el("bdi", "", text);', js)
        self.assertGreaterEqual(js.count('setAttribute("dir", "auto")'), 3)
        self.assertIn('el("bdi", "", name)', HEAD_JS.read_text())

    def test_the_tabs_are_tabs(self):
        self.assertEqual(self.text.count('role="tab"'), 2)
        self.assertEqual(self.text.count('role="tabpanel"'), 2)
        self.assertIn('aria-controls="ib-messages"', self.text)
        self.assertIn('aria-controls="ib-notes"', self.text)

    def test_dom_collections_are_made_arrays_before_array_methods(self):
        # The node tests' stand-in DOM uses arrays; a browser's children and querySelectorAll are
        # HTMLCollection and NodeList, which have no find, map, filter, some or every.
        for path in (INBOX_JS, HEAD_JS, MENTIONS_JS):
            bad = re.findall(r"(?:\.children|querySelectorAll\([^)]*\))\.(?:find|map|filter|some|every|reduce|entries|at)\(",
                             path.read_text())
            self.assertEqual(bad, [], path.name)

    def test_talks_only_to_the_inbox_routes_the_name_lookup_and_the_account(self):
        self.assertEqual(api_paths(INBOX_JS), {"/api/me", "/api/me/inbox", "/api/me/inbox/read", "/api/me/messages"})
        self.assertEqual(api_paths(HEAD_JS), {"/api/me/inbox/count"})
        self.assertEqual(api_paths(MENTIONS_JS), {"/api/names"})

    def test_copy_is_plain(self):
        self.assertNotIn("!", re.sub(r"<[^>]+>", " ", self.text))
        for path in (INBOX_JS, HEAD_JS):
            js = path.read_text()
            words = re.findall(r'"([A-Z][^"]{12,})"', js) + re.findall(r"`([^`]*)`", js)
            self.assertGreater(len(words), 3, path.name)
            for s in words:
                self.assertNotIn("!", s, s)


if __name__ == "__main__":
    unittest.main()
