"""The Pack Manual under /docs/manual/ (website#34), as built.

The build reads the real chapters (docs/manual/), and the Reference from a spec repository and an
oss-client-like repository made here, which it fetches at their pinned commits the way it fetches the
real ones (sources.toml's [manual_reference]). The search index is queried with the page's own
script (static/manual-search.js) under node.
"""

import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import tomllib
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
MANUAL = ROOT / "docs" / "manual"
CHAPTERS = tomllib.loads((MANUAL / "manual.toml").read_text("utf-8"))["chapter"]
PAGES = [p for c in CHAPTERS for p in c["pages"]]
SPEC_PAGES = ["pack-format", "lua-client-api", "lua-sandbox", "pack-settings", "ship-visual", "name-effects"]

CLIENT_LUA = """---@meta
-- lua-client-api 0.18.0

---After the main chunk, when the pack starts.
function on_load() end

---Every client frame or logic tick.
---@param dt number seconds since the last tick
function on_tick(dt) end

---Send `payload` to the zone's server module.
---@param payload string what to send
function oss.send(payload) end

---Draw text in HUD units.
---@param x number
---@param y number
---@param s string
function Draw.text(x, y, s) end
"""
SANDBOX_LUA = """---@meta
-- lua-sandbox 0.4.0

---Call `fn` once after `seconds`.
---@param seconds number
---@param fn function
function timer.after(seconds, fn) end
"""
OPTIONS = """
### More options

| Option | On | Values |
|---|---|---|
| `glow` | text, rect | 0 to 1 |
| `pulse` | any | `{ speed }` |
"""
STALE_OPTIONS = """
### More options

| Option | On | Values |
|---|---|---|
| `stale_copy` | text | 0 to 1 |
"""


def git(repo: Path, *args) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, text=True,
                          env={**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.org",
                               "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.org"}).stdout.strip()


def commit_repo(repo: Path, files: dict[str, str]) -> str:
    repo.mkdir(parents=True, exist_ok=True)
    if not (repo / ".git").exists():
        git(repo, "init", "-q")
    for path, text in files.items():
        (repo / path).parent.mkdir(parents=True, exist_ok=True)
        (repo / path).write_text(text, "utf-8")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "fixture")
    return git(repo, "rev-parse", "HEAD")


def spec_links() -> dict[str, set[str]]:
    """The spec pages and sections the chapters link to (spec:page#section)."""
    out: dict[str, set[str]] = {}
    for p in PAGES:
        for page, anchor in re.findall(r"\]\(spec:([a-z0-9-]+)(?:#([^)]+))?\)", (MANUAL / f"{p}.md").read_text("utf-8")):
            out.setdefault(page, set())
            if anchor:
                out[page].add(anchor)
    return out


def spec_page(sid: str, version: str, sections: set[str], options: bool = True) -> str:
    heads = "".join(f"\n### {a.replace('-', ' ').capitalize()}\n\nText.\n" for a in sorted(sections))
    tail = OPTIONS if sid == "lua-client-api" and options else ""
    return (f"---\nid: {sid}\ntitle: The {sid} page\nversion: {version}\nstatus: draft\n---\n\n# The {sid} page\n\n"
            f"Intro.\n\n```\n## not a heading\n```\n\n## Linked parts\n{heads}\n## Limits\n\nOne.\n\n## Limits\n\nTwo.\n{tail}")


def make_sources(d: Path, client_version="0.18.0", extra_sections=None, options=True) -> str:
    """A spec repository and a luals repository, each one commit; the sources file that pins them."""
    links = spec_links()
    spec_files = {}
    for sid in SPEC_PAGES:
        version = {"lua-client-api": "0.18.0", "lua-sandbox": "0.4.0"}.get(sid, "1.0.0")
        sections = set(links.get(sid, set())) | (extra_sections or {}).get(sid, set())
        spec_files[f"spec/{sid}.md"] = spec_page(sid, version, sections, options)
    spec_files["spec/README.md"] = "# Spec\n"
    spec_rev = commit_repo(d / "spec-repo", spec_files)
    luals = "crates/oss-pack/luals"
    luals_rev = commit_repo(d / "client-repo", {
        f"{luals}/client.lua": CLIENT_LUA.replace("0.18.0", client_version),
        f"{luals}/sandbox.lua": SANDBOX_LUA,
        f"{luals}/spec/lua-client-api.md": "---\nid: lua-client-api\nversion: 0.18.0\n---\n" + STALE_OPTIONS,
    })
    return SOURCE_TOML + f"""
[manual_reference]
spec = {{ repo = "file://{d / 'spec-repo'}", rev = "{spec_rev}", path = "spec" }}
luals = {{ repo = "file://{d / 'client-repo'}", rev = "{luals_rev}", path = "{luals}" }}
pages = {json.dumps(SPEC_PAGES)}
"""


def fixture_build(d: Path, sources: str) -> Path:
    src = d / "src"
    (src / "examples").mkdir(parents=True, exist_ok=True)
    make_zip(src / "examples/hello.zip", {}, man=manifest({}))
    (src / "examples/README.md").write_text("")
    (d / "sources.toml").write_text(sources)
    out = d / "dist"
    build.build(out, local=src, sources_file=d / "sources.toml", cache=d / "c", releases={}, oss_pack=NO_OSS_PACK)
    return out


def main_of(page: str) -> str:
    return page[page.index("<main"):page.index("</main>")]


# After these, a "/" starts a regular expression, not a division.
REGEX_AFTER_WORDS = {"return", "typeof", "case", "do", "else", "in", "of", "void", "yield", "await", "delete", "new"}
REGEX_AFTER = set("(,=:[!&|?{};+-*%<>~^")


def js_strings(js: str) -> tuple[list[str], str]:
    """The strings in a script (each fixed part of a template string on its own, nested templates
    included), and the script with its comments taken out. Comments, regular expressions and
    template expressions are read as such, so a quote or a "//" in one doesn't shift what follows."""
    out, code, i, n = [], [], 0, len(js)
    depth: list[int] = []  # open braces in each template expression we are inside
    prev = ""  # the last thing read: "" at the start, "a" for a value, else the punctuation

    def unescape(s: str, j: int) -> tuple[str, int]:
        nxt = s[j + 1:j + 2]
        return (nxt if nxt in "'\"`\\$" else "\\" + nxt), j + 2

    def template(j: int) -> tuple[int, str]:
        """Reads a template's text up to its end or its next `${`; returns where it stopped and the
        `prev` to go on with: an expression opens as after "{", so a "/" there starts a regex."""
        buf, then = [], "a"
        while j < n:
            if js[j] == "\\":
                ch, j = unescape(js, j)
                buf.append(ch)
            elif js[j] == "`":
                j += 1
                break
            elif js.startswith("${", j):
                depth.append(0)
                j += 2
                then = "{"
                break
            else:
                buf.append(js[j])
                j += 1
        out.append("".join(buf))
        return j, then

    while i < n:
        c, start = js[i], i
        if js.startswith("//", i):
            end = js.find("\n", i)
            i = n if end < 0 else end
            continue
        if js.startswith("/*", i):
            end = js.find("*/", i + 2)
            i = n if end < 0 else end + 2
            continue
        if c in " \t\r\n":
            i += 1
        elif c in "\"'":
            j, buf = i + 1, []
            while j < n and js[j] not in (c, "\n"):
                if js[j] == "\\":
                    ch, j = unescape(js, j)
                    buf.append(ch)
                else:
                    buf.append(js[j])
                    j += 1
            out.append("".join(buf))
            i, prev = j + 1, "a"
        elif c == "`":
            i, prev = template(i + 1)
        elif c == "}" and depth and depth[-1] == 0:
            depth.pop()
            i, prev = template(i + 1)
        elif c == "/" and (prev == "" or prev in REGEX_AFTER):
            j, in_class = i + 1, False
            while j < n and js[j] != "\n":
                if js[j] == "\\":
                    j += 2
                    continue
                if js[j] == "[":
                    in_class = True
                elif js[j] == "]":
                    in_class = False
                elif js[j] == "/" and not in_class:
                    break
                j += 1
            i, prev = j + 1, "a"
        elif c.isalnum() or c in "_$":
            j = i
            while j < n and (js[j].isalnum() or js[j] in "_$"):
                j += 1
            prev = "(" if js[i:j] in REGEX_AFTER_WORDS else "a"
            i = j
        else:
            if depth and c == "{":
                depth[-1] += 1
            elif depth and c == "}":
                depth[-1] -= 1
            prev = c if c not in ")]" else "a"
            i += 1
        code.append(js[start:i])
    return [s.strip() for s in out], "".join(code)


def site_labels(out: Path, skip: tuple[str, ...]) -> set[str]:
    """Every whole label the built site's pages and the scripts they load hold, leaving out the pages
    under `skip` and any script only they load. A label is a whole string in a script (each fixed
    part of a template string on its own) or the whole text of an element, in a page or in a script's
    HTML. Comments don't count."""
    def element_texts(s: str) -> set[str]:
        return {html.unescape(x).strip() for x in re.findall(r">([^<>]+)<", s)}

    pages = [p for p in out.rglob("*.html") if not p.parent.relative_to(out).as_posix().startswith(skip)]
    labels, todo, seen = set(), [], set()
    for p in pages:
        t = re.sub(r"<!--.*?-->", "", p.read_text("utf-8"), flags=re.S)
        labels |= element_texts(t)
        todo += [ROOT / src.lstrip("/") for src in re.findall(r'<script[^>]*\bsrc="(/static/[^"]+\.m?js)"', t)]
    while todo:
        f = todo.pop().resolve()
        if f in seen or not f.is_file():
            continue
        seen.add(f)
        found, code = js_strings(f.read_text("utf-8"))
        labels.update(found)
        for s in found:
            labels |= element_texts(s)
        for d in re.findall(r'(?:from|import)\s*\(?\s*["\']((?:\.{1,2}|/static)/[^"\']+\.m?js)["\']', code):
            todo.append(ROOT / d.lstrip("/") if d.startswith("/") else f.parent / d)
    return labels


class ScriptStrings(unittest.TestCase):
    def test_comments_regexes_and_nested_templates_keep_the_strings_in_step(self):
        js = (
            "// don't read \"Commented\" as a label\n"
            "/* nor \"Blocked\" */ const url = \"https://example.org/x\";\n"
            "const re = /['\"]/g, half = a / 2;\n"
            "const t = `Save ${n === 1 ? `one` : \"many\"} now`;\n"
            "const cls = /[/\"]/, u = `Go ${/[\"}]/.test(s) ? \"on\" : \"off\"} ${{ a: 1 }.a} \"done\"`;\n"
            "el.textContent = \"Installed\"; import(\"/static/x.js\");\n"
        )
        found, code = js_strings(js)
        self.assertEqual(found, [
            "https://example.org/x", "Save", "one", "many", "now",
            "Go", "on", "off", "", '"done"', "Installed", "/static/x.js",
        ])
        self.assertNotIn("Commented", code)
        self.assertNotIn("Blocked", code)
        self.assertIn('import("/static/x.js")', code)


class ManualPages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.d = Path(cls.tmp.name)
        cls.sources = make_sources(cls.d)
        cls.out = fixture_build(cls.d, cls.sources)
        cls.root = cls.out / "docs" / "manual"
        cls.pin = tomllib.loads(cls.sources)["manual_reference"]
        cls.spec_base = f"file://{cls.d / 'spec-repo'}/blob/{cls.pin['spec']['rev']}/spec"

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def page(self, slug=""):
        return (self.root / slug / "index.html").read_text("utf-8")

    def test_the_contents_list_every_chapter_and_page_and_the_reference(self):
        text = self.page()
        self.assertEqual(text.count("<h1"), 1)
        self.assertIn("<title>Pack Manual · Docs · Foundation</title>", text)
        self.assertIn('<a href="/docs/" aria-current="page">Docs</a>', text)
        for n, c in enumerate(CHAPTERS, 1):
            self.assertIn(f"{n} · {c['title']}", text)
        for slug in PAGES + ["reference"]:
            self.assertIn(f'href="/docs/manual/{slug}/"', main_of(text))
        self.assertIn(f"{len(CHAPTERS) + 1} · Reference", text)

    def test_chapter_one_is_start_here_with_its_four_pages(self):
        self.assertEqual(CHAPTERS[0]["title"], "Start here")
        self.assertEqual(CHAPTERS[0]["pages"], ["what-a-pack-is", "what-packs-can-do", "how-packs-reach-players", "first-pack"])
        titles = {"what-a-pack-is": "What a pack is", "what-packs-can-do": "What packs can and can't do",
                  "how-packs-reach-players": "How a pack reaches players", "first-pack": "Your first pack in 10 minutes"}
        for i, (slug, title) in enumerate(titles.items(), 1):
            with self.subTest(slug):
                text = self.page(slug)
                self.assertEqual(text.count("<h1"), 1)
                self.assertIn(f"<title>{build.esc(title)} · Docs · Foundation</title>", text)
                self.assertIn(f"Start here · {i} of 4", text)
                self.assertIn(f'href="/docs/manual/{slug}/" aria-current="page"', text)
                self.assertIn('<p class="lede">', text)

    def test_chapter_two_is_for_zone_owners_with_one_task_a_page(self):
        # website#631: packs on a zone or an arena, for people who run one and have never written code.
        self.assertEqual(CHAPTERS[1]["title"], "For zone owners")
        titles = {"packs-on-your-zone": "Put a pack on your zone", "find-packs-and-bundles": "Find packs and bundles",
                  "set-an-arenas-look": "Set an arena's look", "cosmetics-on-your-zone": "Skins and name effects on your zone",
                  "an-arenas-own-art": "Give an arena its own art", "what-packs-cant-do": "What packs can't do to your players"}
        self.assertEqual(CHAPTERS[1]["pages"], list(titles))
        for i, (slug, title) in enumerate(titles.items(), 1):
            with self.subTest(slug):
                text = self.page(slug)
                self.assertEqual(text.count("<h1"), 1)
                self.assertIn(f"<title>{build.esc(title)} · Docs · Foundation</title>", text)
                self.assertIn(f"For zone owners · {i} of {len(titles)}", text)
                self.assertIn('<p class="lede">', text)
                # No pictures made by hand that would go stale.
                self.assertNotIn("<img", main_of(text))
        for slug, href in (("find-packs-and-bundles", "/bundles/"), ("find-packs-and-bundles", "/zones/"),
                           ("set-an-arenas-look", "/my-arenas/"), ("an-arenas-own-art", "/my-arenas/")):
            self.assertIn(f'href="{href}"', main_of(self.page(slug)))

    def test_for_zone_owners_names_only_controls_the_site_has(self):
        # Every control the chapter names in bold is a whole label on a page the site links (My zones, My
        # arenas, the bundle pages) or in a script such a page loads, so a renamed button fails here until
        # the chapter follows it. Pack creator 2 (/create/2/) isn't linked yet (website#629), so its labels
        # don't count, and nor do the manual's own pages, which hold the chapter's words.
        labels = site_labels(self.out, skip=("create/2", "docs/manual"))
        self.assertNotIn("For the zone", labels, "only pack creator 2 has it")
        self.assertNotIn("Reset to", labels, "part of a label is not a label")
        for slug in CHAPTERS[1]["pages"]:
            for words in re.findall(r"\*\*([^*]+)\*\*", (MANUAL / f"{slug}.md").read_text("utf-8")):
                with self.subTest(slug, words=words):
                    self.assertIn(words, labels, f"the site has no label {words!r}")

    def test_pages_lead_to_each_other_in_order(self):
        order = PAGES + ["reference"]
        for i, slug in enumerate(order):
            text = self.page(slug)
            if i:
                self.assertIn(f'href="/docs/manual/{order[i - 1]}/" rel="prev"', text)
            if i + 1 < len(order):
                self.assertIn(f'href="/docs/manual/{order[i + 1]}/" rel="next"', text)

    def test_the_first_pack_needs_no_code_and_uses_the_ship_lab(self):
        text = main_of(self.page("first-pack"))
        self.assertIn('href="/create/lab/"', text)
        for words in ("Random ship", "Download ship pack", "For your zone&#x27;s arena.conf",
                      "<code>ships.blue-fleet</code>", "<code>[[ship_sheet]]</code>", "<code>assets/ship-1.png</code>",
                      "<code>Optional = ships.blue-fleet 1.0.0</code>", "<code>WarbirdSheet = ships.blue-fleet:1</code>"):
            self.assertIn(words, text)
        # The pack itself (its id, version, asset, skin_ships and [ShipVisual] line) is checked against
        # what the Ship Lab's own code builds, in tests/create/manual-first-pack.test.mjs. Here: the
        # Lab's controls the page names.
        self.assertIn("<code>[ShipVisual]</code>", text)
        self.assertIn("<code>skin_ships</code>", text)
        page = (ROOT / "templates/lab.html").read_text("utf-8")
        for words in ('id="random">Random ship<', 'id="download-pack">Download ship pack<', '<label for="for-ship">For the<',
                      '<label for="sheet-id">Sheet id<', 'value="1"', "For your zone's arena.conf</h2>", ">Download</h2>"):
            self.assertIn(words, page)
        for words in ("<strong>For the</strong>", "<strong>Sheet id</strong>", "<strong>Download</strong>"):
            self.assertIn(words, text)

    def test_spec_links_go_to_the_pinned_spec_and_name_real_sections(self):
        # the sections exist as ### headings in the fixture: a link may name any heading, not only a ##
        self.assertIn(f'href="{self.spec_base}/lua-client-api.md#what-a-pack-can-see"',
                      main_of(self.page("what-packs-can-do")))
        text = main_of(self.page("how-packs-reach-players"))
        self.assertIn(f'href="{self.spec_base}/pack-format.md#zone-declaration"', text)
        self.assertIn(f'href="{self.spec_base}/pack-format.md#download-and-cache"', text)
        self.assertNotIn("spec:", text)

    def test_every_link_in_the_manual_goes_somewhere(self):
        for slug in [""] + PAGES + ["reference"]:
            text = main_of(self.page(slug))
            ids = set(re.findall(r'id="([^"]+)"', text))
            for href in re.findall(r'href="([^"]*)"', text):
                with self.subTest(slug, href=href):
                    if href.startswith("#"):
                        self.assertIn(href[1:], ids)
                    elif href.startswith("/"):
                        path = href.split("#")[0]
                        self.assertTrue((self.out / path.strip("/") / "index.html").is_file()
                                        or (self.out / path.strip("/")).is_file(), href)
                    else:
                        self.assertTrue(href.startswith(("https://", self.spec_base, f"file://{self.d}")), href)

    def test_the_reference_is_made_from_the_pinned_stubs_and_spec(self):
        text = main_of(self.page("reference"))
        for sig in ("on_load()", "on_tick(dt: number)", "oss.send(payload: string)", "ui.text(x: number, y: number, s: string)",
                    "timer.after(seconds: number, fn: function)"):
            self.assertIn(f"<code>{build.esc(sig)}</code>", text)
        self.assertIn("Send <code>payload</code> to the zone", text)
        self.assertIn("lua-client-api 0.18.0, lua-sandbox 0.4.0", text)
        for h in ("Hooks", "The oss table", "Drawing", "Timers", "Drawing options", "The spec"):
            self.assertIn(f">{h}</h2>", text)
        self.assertIn("<code>glow</code>", text)
        self.assertNotIn("stale_copy", text, "the options come from the pinned spec, not the stubs' copy")
        for sid in SPEC_PAGES:
            self.assertIn(f'href="{self.spec_base}/{sid}.md"', text)
        # each spec page's ## sections, by GitHub's anchors: a repeated heading's second is -1; ### aren't listed
        self.assertIn(f'href="{self.spec_base}/lua-client-api.md#linked-parts"', text)
        self.assertIn(f'href="{self.spec_base}/pack-format.md#limits"', text)
        self.assertIn(f'href="{self.spec_base}/pack-format.md#limits-1"', text)
        self.assertNotIn("#what-a-pack-can-see", text)
        self.assertNotIn("not a heading", text, "headings inside code blocks aren't sections")
        self.assertIn(self.pin["luals"]["rev"][:7], text)

    def test_the_search_index_finds_chapters_and_reference_entries(self):
        index = json.loads((self.root / "search.json").read_text("utf-8"))
        urls = {e["url"].split("#")[0] for e in index["entries"]}
        self.assertEqual(urls, {f"/docs/manual/{s}/" for s in PAGES + ["reference"]})
        first = next(e for e in index["entries"] if e["url"] == "/docs/manual/first-pack/")
        self.assertEqual((first["title"], first["chapter"], first["section"]), ("Your first pack in 10 minutes", "Start here", ""))
        node = shutil.which("node")
        if not node:
            if os.environ.get("CI"):
                self.fail("node is needed for the search test")
            self.skipTest("no node")
        script = (self.out / "static/manual-search.js").as_uri()
        query = ("import { search } from %s; import { readFileSync } from 'node:fs';"
                 "const idx = JSON.parse(readFileSync(%s, 'utf8'));"
                 "const out = {}; for (const q of ['first pack', 'ZONE declaration', 'oss.send', 'nothing-like-this'])"
                 "  out[q] = search(idx.entries, q).map(e => e.url);"
                 "console.log(JSON.stringify(out));") % (json.dumps(script), json.dumps(str(self.root / "search.json")))
        got = json.loads(subprocess.run([node, "--input-type=module", "-e", query], check=True,
                                        capture_output=True, text=True).stdout)
        self.assertEqual(got["first pack"][0], "/docs/manual/first-pack/")
        self.assertEqual(got["ZONE declaration"][0], "/docs/manual/how-packs-reach-players/#the-zone-lists-the-pack")
        self.assertEqual(got["oss.send"][0], "/docs/manual/reference/#ref-oss-send")
        self.assertEqual(got["nothing-like-this"], [])

    def test_search_is_hidden_until_its_script_runs(self):
        text = self.page("what-a-pack-is")
        self.assertRegex(text, r'<form class="manual-search" role="search" hidden>')
        self.assertIn('data-index="/docs/manual/search.json"', text)
        self.assertIn('<script type="module" src="/static/manual-search.js"></script>', text)

    def test_docs_the_hub_and_the_creator_link_the_manual(self):
        for page in ("docs/index.html", "index.html", "create/index.html", "create/2/index.html"):
            with self.subTest(page):
                self.assertIn('href="/docs/manual/"', main_of((self.out / page).read_text("utf-8")))

    def test_pack_creator_2_start_opens_with_the_manual(self):
        # website#513: the Start page's first line points newcomers to chapter 1, Start here.
        main = main_of((self.out / "create/2/index.html").read_text("utf-8"))
        start = main[main.index('<section id="start"'):]
        first = re.search(r"<p\b[^>]*>(.*?)</p>", start, re.S)
        self.assertIsNotNone(first)
        self.assertIn('href="/docs/manual/"', first.group(1))
        self.assertLess(start.index("/docs/manual/"), start.index('<h1'), "before the page's title")
        self.assertTrue((self.out / "docs/manual/index.html").is_file())


class ManualWithoutReference(unittest.TestCase):
    def test_a_build_without_pins_has_the_chapters_and_no_reference(self):
        with tempfile.TemporaryDirectory() as t:
            out = fixture_build(Path(t), SOURCE_TOML)
            root = out / "docs" / "manual"
            self.assertFalse((root / "reference").exists())
            self.assertTrue(all((root / s / "index.html").is_file() for s in PAGES))
            text = (root / "what-packs-can-do" / "index.html").read_text("utf-8")
            self.assertNotIn('href="/docs/manual/reference/"', text)
            self.assertIn(f'href="{build.SPEC_MAIN}/lua-client-api.md"', text)


class ManualPins(unittest.TestCase):
    def test_stubs_and_spec_at_different_versions_stop_the_build(self):
        with tempfile.TemporaryDirectory() as t:
            sources = make_sources(Path(t), client_version="0.19.0")
            with self.assertRaisesRegex(build.PackError, r"lua-client-api 0\.19\.0.*lua-client-api 0\.18\.0"):
                build.manual_reference(tomllib.loads(sources), Path(t) / "c")

    def test_no_drawing_options_in_the_pinned_spec_stops_the_build(self):
        with tempfile.TemporaryDirectory() as t:
            sources = make_sources(Path(t), options=False)
            with self.assertRaisesRegex(build.PackError, "found no drawing options in lua-client-api"):
                build.manual_reference(tomllib.loads(sources), Path(t) / "c")

    def test_a_spec_link_to_a_section_the_pinned_spec_lacks_stops_the_build(self):
        with tempfile.TemporaryDirectory() as t:
            d = Path(t)
            ref = build.manual_reference(tomllib.loads(make_sources(d)), d / "c")
            m = d / "manual"
            m.mkdir()
            (m / "manual.toml").write_text('[[chapter]]\ntitle = "T"\npages = ["a"]\n')
            (m / "a.md").write_text("# A\n\nSee [it](spec:pack-format#no-such-section).\n")
            with self.assertRaisesRegex(build.PackError, "no section #no-such-section"):
                build.read_manual(m, ref)
            (m / "a.md").write_text("# A\n\nSee [it](spec:no-such-page).\n")
            with self.assertRaisesRegex(build.PackError, "no spec page"):
                build.read_manual(m, ref)

    def test_a_link_to_a_section_no_manual_page_has_stops_the_build(self):
        with tempfile.TemporaryDirectory() as t:
            m = Path(t)
            (m / "manual.toml").write_text('[[chapter]]\ntitle = "T"\npages = ["a", "b"]\n')
            (m / "b.md").write_text("# B\n\nIntro.\n\n## Here\n\nText.\n")
            for link, why in (("b#here", None), ("#intro-part", None), ("b#nowhere", "no section #nowhere on docs/manual/b.md"),
                              ("#nowhere", "no section #nowhere on docs/manual/a.md")):
                (m / "a.md").write_text(f"# A\n\nSee [it]({link}).\n\n## Intro part\n\nText.\n")
                with self.subTest(link):
                    if why:
                        with self.assertRaisesRegex(build.PackError, why):
                            build.read_manual(m, None)
                    else:
                        build.read_manual(m, None)

    def test_the_real_pins(self):
        conf = tomllib.loads((ROOT / "sources.toml").read_text("utf-8"))["manual_reference"]
        self.assertEqual(conf["spec"]["repo"], "https://github.com/subspace-foundation/subspace-extensions")
        self.assertEqual(conf["luals"]["repo"], "https://github.com/subspace-foundation/oss-client")
        for part in ("spec", "luals"):
            self.assertRegex(conf[part]["rev"], r"^[0-9a-f]{40}$")
        self.assertEqual(conf["pages"], SPEC_PAGES)


class ManualMarkdown(unittest.TestCase):
    def render(self, text, known=("other",)):
        def link(href):
            if href.startswith(("/", "#", "https://")):
                return href
            slug, _, anchor = href.partition("#")
            if slug not in known:
                raise build.PackError(f"link {href!r}")
            return f"/docs/manual/{slug}/" + (f"#{anchor}" if anchor else "")
        return build.manual_markdown(text, link, "t.md")

    def test_the_subset(self):
        page = self.render("# Title\n\nFirst *para* with `code` and **bold**.\n\n## A part\n\n- one\n- two\n  more\n\n"
                           "1. first\n2. second\n\n> A note.\n\n```ini\n[Packs]\n```\n\n### Small\n\n[go](other#x)\n")
        h = page["html"]
        self.assertEqual(page["title"], "Title")
        self.assertIn('<p class="lede">First <em>para</em> with <code>code</code> and <strong>bold</strong>.</p>', h)
        self.assertIn('<h2 class="h2" id="a-part">A part</h2>', h)
        self.assertIn("<ul><li>one</li><li>two more</li></ul>", h)
        self.assertIn("<ol><li>first</li><li>second</li></ol>", h)
        self.assertIn('<aside class="manual-note"><p>A note.</p></aside>', h)
        self.assertIn('<pre class="manual-code"><code>[Packs]</code></pre>', h)
        self.assertIn('<a class="link" href="/docs/manual/other/#x">go</a>', h)
        self.assertEqual([s["id"] for s in page["sections"]], ["", "a-part"])

    def test_everything_is_escaped(self):
        h = self.render('# T\n\n<script>alert(1)</script> & [x](https://e.org/"q)\n')["html"]
        self.assertNotIn("<script>", h)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt; &amp;", h)
        self.assertIn('href="https://e.org/&quot;q"', h)

    def test_broken_pages_stop_the_build(self):
        for text, why in (("No title\n", "starts with its # title"), ("# T\n\n## S\n\ntext\n", "first paragraph"),
                          ("# T\n\nx\n\n# Again\n", "only the first line"), ("# T\n\nx\n\n#### Deep\n", "only #, ## and ###"),
                          ("# T\n\nx\n\n```\nopen\n", "never closed"), ("# T\n\nx\n\n## S\n\n## S\n", "name of its own"),
                          ("# T\n\n[x](nowhere)\n", "link 'nowhere'"),
                          ("# T\n\n- a\n  - nested\n", "lists don't nest"),
                          ("# T\n\nx\n\n## Manual chapters\n", "name of its own")):
            with self.subTest(why), self.assertRaisesRegex(build.PackError, why):
                self.render(text)

    def test_ordered_lists_keep_their_first_number_and_stray_asterisks_stay(self):
        page = self.render("# The `x` page\n\nSay 2*3 and 4*5, or *this*.\n\n3. third\n4. fourth\n")
        self.assertIn('<ol start="3"><li>third</li><li>fourth</li></ol>', page["html"])
        self.assertIn("Say 2*3 and 4*5, or <em>this</em>.", page["html"])
        self.assertEqual((page["title"], page["title_html"]), ("The x page", "The <code>x</code> page"))

    def test_github_anchors(self):
        self.assertEqual(build.github_anchors(["Graphics (API 2)", "The `hud_slots` operation", "Limits", "Limits"]),
                         {"graphics-api-2", "the-hud_slots-operation", "limits", "limits-1"})


if __name__ == "__main__":
    unittest.main()
