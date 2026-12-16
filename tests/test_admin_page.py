"""The admin page "Running the site" as built: its text (admin-pages/) is never in dist/, the shell
the build makes at /settings/running-the-site/ is the 404 page, and no built page links to it. The
site service serves the text to admins only (site-service docs/api.md, "Admins"); static/admin.js,
tested under node in tests/account/admin.test.mjs, puts it in place.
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

GUIDE = build.ADMIN_DIR / "running-the-site.html"
SHELL = "settings/running-the-site/index.html"


def text_lines(path: Path) -> list[str]:
    """The guide's lines of words, markup stripped, long enough to be its own."""
    out = []
    for line in path.read_text("utf-8").splitlines():
        words = re.sub(r"<[^>]+>", " ", line)
        words = re.sub(r"\s+", " ", words).strip()
        if len(words) >= 30:
            out.append(words)
    return out


class AdminPage(unittest.TestCase):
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

    def built(self):
        for f in self.out.rglob("*"):
            if f.is_file():
                yield f

    def test_the_guide_text_is_never_in_the_build(self):
        lines = text_lines(GUIDE)
        self.assertGreater(len(lines), 20, "the guide has text to look for")
        names = {f.name for f in self.built()}
        self.assertNotIn("running-the-site.html", names)
        for f in self.built():
            if f.suffix not in {".html", ".js", ".json", ".css", ".txt", ".md", ".xml"}:
                continue
            text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", f.read_text("utf-8", errors="replace")))
            for line in lines:
                with self.subTest(file=str(f.relative_to(self.out)), line=line[:40]):
                    self.assertNotIn(line, text)

    def test_the_shell_is_the_404_page(self):
        shell = (self.out / SHELL).read_text("utf-8")
        not_found = (self.out / "404.html").read_text("utf-8")
        self.assertIn('data-admin-page="running-the-site"', shell)
        self.assertIn("<title>Not found · Foundation</title>", shell)
        heading = re.search(r"<h1[^>]*>(.*?)</h1>", not_found).group(1)
        self.assertIn(heading, shell)
        self.assertNotIn("Running the site</h1>", shell)

    def test_no_built_page_links_to_it(self):
        for f in self.built():
            if f.suffix != ".html":
                continue
            with self.subTest(page=str(f.relative_to(self.out))):
                self.assertNotIn("running-the-site/\"", f.read_text("utf-8"))

    def test_the_build_refuses_a_build_that_holds_the_text(self):
        leaked = self.out / "docs" / "leak.html"
        leaked.write_text(GUIDE.read_text("utf-8"), "utf-8")
        try:
            with self.assertRaises(SystemExit):
                build.check_no_admin_text(self.out)
        finally:
            leaked.unlink()
        build.check_no_admin_text(self.out)


class GuideText(unittest.TestCase):
    """What the guide promises the person reading it (website#72)."""

    def setUp(self):
        self.text = GUIDE.read_text("utf-8")

    def test_it_covers_signing_releasing_features_and_where_things_are(self):
        for h in ("Signing features", "Releasing", "Adding or updating an official feature", "Where things are"):
            self.assertIn(h, self.text)
        for cmd in ("sign-features", "sign-features tool", "sign-features backup"):
            self.assertIn(f'data-copy="{cmd}"', self.text, cmd)
        for words in ("ready to sign", "signed", "nothing goes live until you say so",
                      "sources.toml", "[feature_catalogue] keys"):
            self.assertIn(words, self.text)

    def test_it_holds_no_secrets_or_addresses(self):
        self.assertNotRegex(self.text, r"\b\d{1,3}(\.\d{1,3}){3}\b", "no IP addresses")
        self.assertNotRegex(self.text, r"[0-9a-f]{64}", "no keys, not even the public one")
        self.assertNotIn("!", re.sub(r"<!--.*?-->", "", self.text, flags=re.S), "the site's voice")
        for host in re.findall(r"https?://([^/\"]+)", self.text):
            self.assertEqual(host, "github.com", host)


if __name__ == "__main__":
    unittest.main()
