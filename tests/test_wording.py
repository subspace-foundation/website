"""website#330: everything a visitor reads says bundle, never feature, for a signed server module and
its pack. "Feature" stays in machine names the spec owns (features.json, feature.toml, /features/…,
install_feature, [Features], ?features), in its everyday sense, and in a bundle's own README, which
is part of the signed bundle and changes only with the bundle's next version.

Where test_features.BundleWord checks a few pages and scripts, this reads all of them: every
template, every string in every script under static/, and every page a build writes."""

import re
import unittest

import build
from test_features import BundleWord, Fixture

WORD = BundleWord.WORD

# The everyday uses, as a visitor reads them. Each is a whole phrase, so a new use of the word
# needs its own line here.
EVERYDAY = (
    "gets their new features when you join",
)

# A bundle's own README, shown on its page: the signed bundle's text, kept as it was signed.
BUNDLE_README = re.compile(r'<div class="prose about">.*?</div>', re.S)


def visible(page: str) -> str:
    """What a visitor reads on a page: its title, its text outside <code>, scripts and styles, and the
    attributes that are read out or shown (aria-label, title, alt, placeholder)."""
    said = re.findall(r'\s(?:aria-label|title|alt|placeholder)="([^"]*)"', page)
    text = BUNDLE_README.sub(" ", page)
    text = re.sub(r"<code>.*?</code>|<(script|style)[^>]*>.*?</\1>", " ", text, flags=re.S)
    text = re.sub(r"<[^>]+>", " ", text)
    text = " ".join([text, *said])
    for ok in EVERYDAY:
        text = text.replace(ok, " ")
    return " ".join(text.split())


def hit(text: str) -> str:
    m = WORD.search(text)
    return "" if not m else text[max(0, m.start() - 80):m.end() + 30]


def said_in_scripts():
    """(file, string) for each string literal under static/ that reads as words: one with a space or a
    capital letter, and not an object key."""
    for js in sorted((build.ROOT / "static").rglob("*.js")):
        for t in BundleWord.js_text(js.read_text("utf-8")):
            if (" " in t or t[:1].isupper()) and not re.search(r"""["']\s*:""", t):
                yield js.relative_to(build.ROOT), t


class Pages(Fixture):
    def test_no_built_page_says_feature(self):
        self.run_build()
        pages = sorted(self.out.rglob("*.html"))
        self.assertGreater(len(pages), 20, "the build's pages were read")
        for p in pages:
            # "fixture features" is the test fixture's own source repository, named on its pages.
            found = hit(visible(p.read_text("utf-8")).replace("fixture features", " "))
            self.assertEqual(found, "", f"{p.relative_to(self.out)}: {found}")

    def test_the_page_check_would_catch_one(self):
        self.assertTrue(hit(visible('<p>Add a feature</p>')))
        self.assertTrue(hit(visible('<button aria-label="Remove the feature">x</button>')))
        self.assertTrue(hit(visible('<title>Features · Foundation</title>')))
        self.assertEqual(hit(visible('<p><code>install_feature</code> and features.json</p>')), "")
        self.assertEqual(hit(visible('<div class="prose about"><p>comes with the feature</p></div>')), "")
        self.assertEqual(hit(visible('<p>it gets their new features when you join</p>')), "")


class Sources(unittest.TestCase):
    def test_no_template_says_feature(self):
        templates = sorted((build.ROOT / "templates").rglob("*.html"))
        self.assertGreater(len(templates), 10)
        for t in templates:
            found = hit(visible(t.read_text("utf-8")))
            self.assertEqual(found, "", f"{t.relative_to(build.ROOT)}: {found}")

    def test_no_script_string_says_feature(self):
        seen = 0
        for js, t in said_in_scripts():
            seen += 1
            self.assertIsNone(WORD.search(t), f"{js}: {t[:120]!r}")
        self.assertGreater(seen, 1000, "every script's strings were read")


if __name__ == "__main__":
    unittest.main()
