"""The account pages (sign up, confirm, sign in, forgot, reset, settings) as built.

Their behaviour in the browser is static/account.js, tested under node in tests/account/; these
tests check what the HTML promises that code and the site service: the pages exist, every form
field has its message slot, nothing can leak a password into a URL, and every page says what to do
without scripts.
"""

import re
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

PAGES = {
    "sign-up/index.html": "sign-up",
    "sign-up/confirm/index.html": "confirm",
    "sign-in/index.html": "sign-in",
    "sign-in/forgot/index.html": "forgot",
    "sign-in/reset/index.html": "reset",
    "settings/index.html": "settings",
}
# The site service's endpoints (site-service docs/api.md). account.js may call only these.
API = {
    ("POST", "/api/accounts"), ("POST", "/api/accounts/verify"), ("POST", "/api/accounts/verify/resend"),
    ("POST", "/api/sessions"), ("DELETE", "/api/sessions/current"), ("GET", "/api/me"),
    ("POST", "/api/me/names"), ("DELETE", "/api/me/names/{name}"), ("POST", "/api/me/password"), ("POST", "/api/me/email"), ("POST", "/api/me/game-pass"),
    ("POST", "/api/password/forgot"), ("POST", "/api/password/reset"),
}
ACCOUNT_JS = build.ROOT / "static" / "account.js"


class Elements(HTMLParser):
    """Every start tag as (tag, attrs dict), in order."""

    def __init__(self, text):
        super().__init__()
        self.tags = []
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))

    def handle_startendtag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))


class AccountPages(unittest.TestCase):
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

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def page(self, name):
        return (self.out / name).read_text("utf-8")

    def test_every_page_is_built_and_names_itself(self):
        for name, kind in PAGES.items():
            with self.subTest(page=name):
                text = self.page(name)
                self.assertIn(f'data-acct="{kind}"', text)
                self.assertEqual(text.count("<h1"), 1)
                self.assertRegex(text, r"<title>[^<]+ · Foundation</title>")

    def test_not_under_account(self):
        # /account/ belongs to other pages on the hosting site; the Hub's pages must not use it.
        self.assertFalse((self.out / "account").exists())
        for name in PAGES:
            self.assertNotRegex(self.page(name), r'href="/account', name)
        self.assertNotIn('"/account', ACCOUNT_JS.read_text())

    def test_without_scripts_every_page_says_so(self):
        nojs = (self.out / "static/nojs.css").read_text()
        self.assertRegex(nojs, r"\.acct-nojs \{ display: block; \}")
        self.assertRegex(nojs, r"\.acct-live \{ display: none !important; \}")
        for name in PAGES:
            with self.subTest(page=name):
                text = self.page(name)
                self.assertIn('class="acct-nojs notice"', text)
                self.assertIn("needs JavaScript", text)
                # the forms are inside .acct-live, which nojs.css hides
                live = text.index('class="acct-live')
                for m in re.finditer(r"<form\b", text):
                    self.assertGreater(m.start(), live, name)

    def test_forms_never_put_a_password_in_a_url(self):
        # A form submitted before the script runs must not GET the page with the password in the
        # query string (and so in logs and history): every form posts, to the page itself, and
        # cannot be submitted at all until account.js arms it (next test).
        for name in PAGES:
            for tag, a in Elements(self.page(name)).tags:
                if tag == "form":
                    with self.subTest(page=name, form=a.get("data-form")):
                        self.assertEqual(a.get("method"), "post")
                        self.assertNotIn("action", a)
                        self.assertIn("novalidate", a)

    def test_no_form_can_be_submitted_before_the_script_arms_it(self):
        # Every account form's submit button is rendered disabled, so neither a click nor Enter
        # submits it natively (no POST of a password to the static page); account.js enables
        # each button only after taking over its form's submit (armForm, tested under node).
        seen = 0
        for name in PAGES:
            text = self.page(name)
            for form in re.findall(r"<form\b.*?</form>", text, re.S):
                buttons = [a for tag, a in Elements(form).tags if tag == "button" and a.get("type") == "submit"]
                with self.subTest(page=name, form=form[:60]):
                    self.assertEqual(len(buttons), 1)
                    self.assertIn("disabled", buttons[0])
                    seen += 1
        self.assertGreaterEqual(seen, 9)
        js = ACCOUNT_JS.read_text()
        self.assertRegex(js, r"function onSubmit\(form, handler\) \{\s*armForm\(form,")

    def test_every_field_has_a_label_and_a_message_slot(self):
        for name in PAGES:
            tags = Elements(self.page(name)).tags
            ids = {a.get("id") for _, a in tags}
            labels = {a.get("for") for t, a in tags if t == "label"}
            form = None
            for tag, a in tags:
                if tag == "form":
                    form = a["data-form"]
                if tag == "input" and a.get("type") == "radio":
                    with self.subTest(page=name, input=a.get("id")):
                        # a choice: each option has its own label around it, named form-field-value
                        self.assertEqual(a["id"], f"{form}-{a['name']}-{a['value']}")
                    continue
                if tag == "input" and a.get("type") != "hidden":
                    with self.subTest(page=name, input=a.get("id")):
                        self.assertIn(a["id"], labels)
                        self.assertTrue(a.get("name"))
                        self.assertEqual(a["id"], f"{form}-{a['name']}" if form != "resend" else a["id"])
                        self.assertIn(f"m-{form}-{a['name']}", ids)  # account.js puts the error there
                        for ref in a.get("aria-describedby", "").split():
                            self.assertIn(ref, ids)

    def test_password_fields_say_what_they_are_for(self):
        want = {"current": "current-password", "password": None, "new": "new-password", "again": "new-password"}
        for name in PAGES:
            for tag, a in Elements(self.page(name)).tags:
                if tag == "input" and a.get("type") == "password":
                    with self.subTest(page=name, field=a["id"]):
                        auto = want[a["name"]] or ("current-password" if "sign-in" in a["id"] else "new-password")
                        self.assertEqual(a.get("autocomplete"), auto)
                        self.assertEqual(a.get("maxlength"), "31")

    def test_forgot_asks_for_a_pilot_name_or_an_email(self):
        page = self.page("sign-in/forgot/index.html")
        inputs = [a for t, a in Elements(page).tags if t == "input" and a.get("type") != "hidden"]
        self.assertEqual([a["name"] for a in inputs], ["login"])
        self.assertEqual(inputs[0].get("autocomplete"), "username")
        self.assertNotIn("type", inputs[0])  # a name is not an email address
        self.assertIn('<label for="forgot-login">Pilot name or email</label>', page)
        self.assertIn("the account’s email", page)
        js = (self.out / "static/account.js").read_text()
        self.assertIn('call("/api/password/forgot", { method: "POST", body: { login } })', js)

    def test_sign_up_offers_no_email_with_the_warning(self):
        page = self.page("sign-up/index.html")
        radios = [a for t, a in Elements(page).tags if t == "input" and a.get("type") == "radio"]
        self.assertEqual([(a["name"], a["value"]) for a in radios], [("mode", "email"), ("mode", "none")])
        self.assertIn("checked", radios[0], "with email is the default")
        self.assertIn("<legend class=\"label\">Recovery email</legend>", page)
        self.assertIn("No email</b> <span class=\"muted\">(fastest)", page)
        self.assertRegex(page, r'<p class="notice" id="no-email-warn" hidden><b>Without an email, a forgotten password cannot be recovered\.</b> Nobody')
        self.assertIn('<div class="field" id="email-field">', page)
        self.assertNotIn("guest", page.lower(), "guests are for Wormhole's own page")

    def test_settings_can_add_a_recovery_email(self):
        page = self.page("settings/index.html")
        self.assertIn('<section class="set-sec" aria-labelledby="email-h" id="add-email" hidden>', page)
        self.assertIn('data-form="add-email"', page)
        self.assertIn('id="email-none" hidden', page)
        # Adding an address asks for the password, like changing the password does.
        self.assertIn('<input id="add-email-current" name="current" type="password" autocomplete="current-password" maxlength="31" aria-describedby="m-add-email-current">', page)

    def test_header_has_the_account_key(self):
        home = self.page("index.html")
        self.assertIn('class="btn btn-secondary btn-sm acct-key" href="/sign-in/">Sign in</a>', home)
        self.assertNotIn('acct-key" href="/sign-in/" aria-current', home)
        self.assertIn('acct-key" href="/sign-in/" aria-current="page">', self.page("settings/index.html"))
        # On every page with the key, site.js loads account.js and asks /api/me who is signed in.
        site = (self.out / "static/site.js").read_text()
        self.assertIn("if (acctKey || $(\"[data-acct]\")) {", site)
        self.assertIn("m.refreshKey(document);", site)
        for name in ("index.html", "packs/index.html", "download/index.html", "docs/index.html"):
            self.assertIn('class="btn btn-secondary btn-sm acct-key" href="/sign-in/"', self.page(name), name)

    def test_only_site_js_and_no_inline_code(self):
        for name in PAGES:
            text = self.page(name)
            self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', text), ["/static/site.js"], name)
            self.assertNotRegex(text, r"<script(?![^>]*\ssrc=)", name)
            self.assertNotIn(" style=", text, name)
            self.assertNotRegex(text, r"\son[a-z]+=", name)  # no inline handlers
        self.assertTrue((self.out / "static/account.js").is_file())
        self.assertIn('import("/static/account.js")', (self.out / "static/site.js").read_text())

    def test_account_js_calls_only_the_services_endpoints(self):
        js = ACCOUNT_JS.read_text()
        used = set()
        for m in re.finditer(r'call\(\s*[`"](/api/[^`"]*)[`"](?:,\s*\{\s*method:\s*"([A-Z]+)")?', js):
            path = re.sub(r"\$\{[^}]+\}", "{name}", m.group(1))
            used.add((m.group(2) or "GET", path))
        self.assertTrue(used)
        self.assertLessEqual(used, API, used - API)
        # every page's own work is reachable: each endpoint but none unused
        self.assertEqual(used, API)

    def test_copy_is_plain(self):
        for name in PAGES:
            text = re.sub(r"<[^>]+>", " ", self.page(name))
            self.assertNotIn("!", text.replace("<!doctype", ""), name)
        js = ACCOUNT_JS.read_text()
        for s in re.findall(r'"([A-Z][^"]{12,})"', js) + re.findall(r"`([A-Z][^`]{12,})`", js):
            self.assertNotIn("!", s, s)


if __name__ == "__main__":
    unittest.main()


ROOT = Path(__file__).resolve().parent.parent


class PassPageTest(unittest.TestCase):
    """The game pass page: a zone's browser game signs in with the Foundation account through it."""

    @classmethod
    def setUpClass(cls):
        cls.html = (ROOT / "templates" / "account" / "pass.html").read_text("utf-8")

    def test_it_is_an_account_page_under_sign_in(self):
        self.assertIn('("sign-in/pass", "pass.html", "Fly with your account")', (ROOT / "build.py").read_text("utf-8"))
        self.assertIn('data-acct="pass"', self.html)

    def test_it_says_what_the_zone_gets_and_never_asks_for_a_password(self):
        self.assertNotIn("<input", self.html)
        self.assertIn("works once, for <span class=\"num\">60</span> seconds", self.html)
        self.assertIn("Never leaves this site", self.html)


class ArmoryPageTest(unittest.TestCase):
    """My Armory (/armory/, website#141, #333): the Dare zone Armory, ported (static/armory/, tested
    under node in tests/account/armory-*.test.mjs), hosting this site's Tilesets, Maps and Game
    modes (static/armory.js, tests/account/armory.test.mjs and armory-files.test.mjs)."""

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
        cls.html = (cls.out / "armory/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_built_as_an_account_page(self):
        self.assertIn("<title>My Armory · Foundation</title>", self.html)
        self.assertIn("data-armory", self.html)
        self.assertEqual(self.html.count("<h1"), 1)
        self.assertIn('acct-key" href="/sign-in/" aria-current="page">', self.html)
        self.assertIn('href="/static/armory.css"', self.html)
        self.assertIn('import("/static/armory.js")', (self.out / "static/site.js").read_text())

    def test_not_in_the_top_nav_but_linked_from_account_settings(self):
        home = (self.out / "index.html").read_text("utf-8")
        nav = re.search(r'<nav[^>]*id="nav"[^>]*>(.*?)</nav>', home, re.S)
        self.assertIsNotNone(nav)
        # the top nav's own links; the account key's menu (website#253) does list My Armory
        top = nav.group(1).split('<div class="acct-menu"', 1)[0]
        self.assertNotIn("/armory/", top)
        self.assertIn('<a href="/armory/">My Armory</a>', nav.group(1).split('<div class="acct-menu"', 1)[1])
        self.assertIn('<a class="btn btn-secondary" href="/armory/">All of my Armory</a>',
                      (self.out / "settings/index.html").read_text("utf-8"))

    def test_without_scripts_it_says_so_and_hides_the_live_part(self):
        self.assertIn('class="acct-nojs notice"', self.html)
        self.assertIn("needs JavaScript", self.html)
        live = self.html.index('id="armory-home"')
        self.assertGreater(self.html.index('id="am-file"'), live)
        self.assertRegex(self.html, r'<input type="file" id="am-file"[^>]* disabled>')

    def test_says_it_keeps_modes_and_files(self):
        self.assertIn("ships, weapons, items and effects, sets of them, banners, tilesets, maps and game modes.", self.html)
        self.assertIn('id="modes-h">Game modes</h2>', self.html)
        self.assertGreater(self.html.index('id="files-home"'), self.html.index('id="armory-home"'))
        # the sections' nav comes first; game modes are the last section, as in its order
        self.assertGreater(self.html.index('id="files-home"'), self.html.index('id="am-nav"'))
        self.assertGreater(self.html.index('data-sec="modes"'), self.html.index('id="files-home"'))

    def test_no_inline_code_and_calls_only_the_armory_and_account_reads(self):
        # the site's, then the ported Dare page's scripts in its order, after the adapter (website#333)
        self.assertEqual(re.findall(r'<script[^>]*src="([^"]+)"', self.html), ["/static/site.js",
            "/static/armory/api.js", "/static/armory/boot.js", "/static/armory/dropdown.js", "/static/armory/armory-kit.js",
            "/static/armory/armory-sets.js", "/static/armory/armory-icons.js", "/static/armory/armory.js"])
        self.assertNotRegex(self.html, r"<script(?![^>]*\ssrc=)[^>]*>", "no inline script")
        self.assertNotIn("<style", self.html)
        self.assertNotIn(" style=", self.html)
        self.assertNotRegex(self.html, r"\son[a-z]+=")
        js = (build.ROOT / "static/armory.js").read_text() + (build.ROOT / "static/armory-api.js").read_text()
        paths = set(re.findall(r'["`](/api/[^"`$?]*)', js))
        # armory-api.js also holds the Foundry's client (website#143): /api/foundry.
        self.assertEqual(paths, {"/api/me", "/api/me/zones", "/api/me/armory", "/api/foundry"})
        self.assertNotIn("innerHTML", js)
        for s in re.findall(r'"([A-Z][^"]{12,})"', js) + re.findall(r"`([A-Z][^`]{12,})`", js):
            self.assertNotIn("!", s, s)
