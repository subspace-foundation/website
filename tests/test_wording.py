"""website#330: everything a visitor reads says bundle, never feature, for a signed server module and
its pack. "Feature" stays in machine names the spec owns (features.json, feature.toml, /features/…,
install_feature, [Features], ?features), in its everyday sense, and in a bundle's own README, which
is part of the signed bundle and changes only with the bundle's next version. Every README not yet
signed says bundle (Readmes); the page check skips a README only while a published bundle's newest
version still says feature (website#368).

Where test_features.BundleWord checks a few pages and scripts, this reads all of them: every
template, every string in every script under static/, and every page a build writes."""

import re
import tomllib
import unittest

import build
from test_features import BundleWord, Fixture

WORD = BundleWord.WORD

# The everyday uses, as a visitor reads them. Each is a whole phrase, so a new use of the word
# needs its own line here.
EVERYDAY = (
    "gets their new features when you join",
)

# A bundle's own README, shown on its page: the signed bundle's text, kept as it was signed. Skipped
# only while a published bundle's newest version still says "feature" in it (website#368):
# Readmes.test_the_readme_skip_is_still_needed fails once none does. Then this skip goes, with its
# use in visible(), the README assertion in Pages.test_the_page_check_would_catch_one and that test.
BUNDLE_README = re.compile(r'<div class="prose about">.*?</div>', re.S)

# The READMEs, as each was signed, that still say "feature". Each changes only in its bundle's next
# version, which says "bundle". Read with README_WORD. Exact: Readmes fails if one stops being listed in sources.toml or
# stops saying it, and if any other listed README says it.
SIGNED_SAYING_FEATURE = frozenset({
    "features/ctf-0.1.0",
    "features/ctf-0.2.0",
    "features/ctf-0.2.1",
    "features/ctf-0.2.2",
    "features/escort-0.1.0",
    "features/escort-0.2.0",
    "features/escort-0.3.0",
    "features/escort-0.4.0",
    "features/hold-base-0.1.0",
    "features/hold-base-0.2.1",
    "features/time-trial-1.0.0",
    "features/voice-menu-1.0.0",
})

# "Feature" in a README's prose. BundleWord.WORD lets "feature:" and "feature(" through, as a page's
# machine names (a key, a call) read that way; a README has none of those, so here only a file or
# path name (feature.toml, features/…, install_feature, [Features], ?features) is let through.
README_WORD = re.compile(r"(?<![\w.\-/=#\[@$?])[Ff]eatures?(?![\w\-/=\]])(?!\.\w)")


def listed_bundles():
    """(folder, version, published) for each bundle sources.toml lists with its own files here:
    [[features]] are published, [[feature_candidates]] wait for the maintainer's signature. An entry
    with `repo` has its folder in that repository, not here, and a `bundle` entry has none."""
    src = tomllib.loads((build.ROOT / "sources.toml").read_text("utf-8"))
    for table, published in (("features", True), ("feature_candidates", False)):
        for entry in src.get(table, []):
            folder = entry.get("folder")
            if folder and "repo" not in entry:
                toml = tomllib.loads((build.ROOT / folder / "feature.toml").read_text("utf-8"))
                yield folder, tuple(int(n) for n in toml["version"].split(".")), published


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


class Readmes(unittest.TestCase):
    """website#368: every bundle README sources.toml lists says "bundle", but for the signed ones it
    can't change."""

    def test_every_listed_readme_says_bundle_but_the_signed_ones(self):
        listed = [folder for folder, _, _ in listed_bundles()]
        self.assertGreater(len(listed), 15, "sources.toml's bundles were read")
        saying = {f for f in listed if README_WORD.search((build.ROOT / f / "README.md").read_text("utf-8"))}
        self.assertEqual(saying - SIGNED_SAYING_FEATURE, set(), "a README that isn't signed yet says feature")
        self.assertEqual(SIGNED_SAYING_FEATURE - saying, set(),
                         "no longer listed, or no longer says feature: take it off SIGNED_SAYING_FEATURE")

    def test_the_readme_skip_is_still_needed(self):
        # The newest published version of each bundle, by its folder without the version.
        newest = {}
        for folder, version, published in listed_bundles():
            name = re.sub(r"-\d+\.\d+\.\d+$", "", folder)
            if published and version > newest.get(name, ((), ""))[0]:
                newest[name] = (version, folder)
        self.assertIn("features/ctf", newest, "bundles grouped by name")
        still = sorted(f for _, f in newest.values() if f in SIGNED_SAYING_FEATURE)
        self.assertTrue(still, "no published bundle's newest README says feature any more: take "
                        "BUNDLE_README out of visible(), the README assertion out of "
                        "Pages.test_the_page_check_would_catch_one, this test away, and update the "
                        "module docstring and the BUNDLE_README comment (website#368)")


class ReadmeWord(unittest.TestCase):
    def test_it_catches_what_bundle_word_lets_through(self):
        for said in ("the feature: a route", "a feature (two teams)", "Features", "a feature.", "features,"):
            self.assertTrue(README_WORD.search(said), said)

    def test_it_lets_file_names_through(self):
        for name in ("feature.toml", "features/ctf", "install_feature", "[Features]", "?features",
                     "features.json", "/features/ctf"):
            self.assertIsNone(README_WORD.search(name), name)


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
