"""/download/: the build-time release check and the page it makes. No network: GitHub is faked."""

import io
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.error import HTTPError, URLError

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

H = "a" * 64
ALL_SUFFIXES = [s for s, *_ in build.PLATFORMS]


def sums_for(prefix, suffixes=ALL_SUFFIXES):
    return {f"{prefix}-{s}": H for s in suffixes}


def released(client=ALL_SUFFIXES, server=ALL_SUFFIXES, tag="v0.1.0"):
    return {
        "oss-client": build.Release("oss-client", tag, sums_for("subspace-foundation-client", client)),
        "oss-server": build.Release("oss-server", tag, sums_for("subspace-foundation-server", server)),
    }


class FakeResponse(io.BytesIO):
    def __init__(self, url, body):
        super().__init__(body.encode())
        self.url = url

    def geturl(self):
        return self.url

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.close()


class Sums(unittest.TestCase):
    def test_reads_sha256sum_output(self):
        text = f"{H}  subspace-foundation-client-linux-x64.tar.gz\n{'b' * 64} *SHA-thing.zip\n\n"
        self.assertEqual(build.parse_sums(text), {"subspace-foundation-client-linux-x64.tar.gz": H,
                                                  "SHA-thing.zip": "b" * 64})

    def test_refuses_anything_else(self):
        for bad in ("<html>not found</html>", f"{H[:-1]}  short.zip", f"{H}  ../escape.zip", f"{H}  a/b.zip"):
            with self.subTest(bad=bad), self.assertRaises(build.ReleaseError):
                build.parse_sums(bad)


class Fetch(unittest.TestCase):
    def test_no_release_yet_is_a_404(self):
        def opener(req, timeout):
            raise HTTPError(req.full_url, 404, "Not Found", {}, None)
        rel = build.fetch_release("oss-client", opener)
        self.assertEqual((rel.tag, rel.sums), ("", {}))

    def test_asks_the_stable_latest_url_and_reads_the_tag_from_the_redirect(self):
        seen = []

        def opener(req, timeout):
            seen.append(req.full_url)
            return FakeResponse("https://objects.example/x/releases/download/v1.2.3/SHA256SUMS.txt",
                                f"{H}  subspace-foundation-server-windows-x64.zip\n")
        rel = build.fetch_release("oss-server", opener)
        self.assertEqual(seen, [f"{build.ORG}/oss-server/releases/latest/download/SHA256SUMS.txt"])
        self.assertEqual(rel.tag, "v1.2.3")
        self.assertEqual(rel.sums, {"subspace-foundation-server-windows-x64.zip": H})

    def test_github_trouble_stops_the_build_rather_than_hiding_downloads(self):
        for err in (HTTPError("u", 500, "boom", {}, None), URLError("no network"), TimeoutError()):
            def opener(req, timeout, err=err):
                raise err
            with self.subTest(err=err), self.assertRaises(build.ReleaseError):
                build.fetch_release("oss-client", opener)

    def test_a_redirect_that_is_not_a_release_is_refused(self):
        def opener(req, timeout):
            return FakeResponse("https://github.com/login", f"{H}  x.zip\n")
        with self.assertRaises(build.ReleaseError):
            build.fetch_release("oss-client", opener)

    def test_main_reports_a_failed_check(self):
        with tempfile.TemporaryDirectory() as d:
            bad = Path(d) / "r.json"
            bad.write_text("{}")
            orig = build.build

            def boom(*a, **k):
                raise build.ReleaseError("GitHub said no")
            build.build = boom
            try:
                self.assertEqual(build.main(["--out", str(Path(d) / "o"), "--releases", str(bad)]), 1)
            finally:
                build.build = orig


class Page(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.src = d / "src"
        (self.src / "examples").mkdir(parents=True)
        make_zip(self.src / "examples/hello.zip", {}, man=manifest({}))
        (self.src / "examples/README.md").write_text("")
        self.sources = d / "sources.toml"
        self.sources.write_text(SOURCE_TOML)
        self.out = d / "dist"

    def tearDown(self):
        self.tmp.cleanup()

    def page(self, releases):
        build.build(self.out, local=self.src, sources_file=self.sources, cache=self.out.parent / "c",
                    releases=releases, oss_pack=NO_OSS_PACK)
        return (self.out / "download/index.html").read_text()

    def asset_links(self, html):
        return re.findall(r'href="(https://github\.com/[^"]+/releases/latest/download/[^"]+)"', html)

    def test_before_the_first_release_nothing_pretends_to_download(self):
        html = self.page({})
        self.assertEqual(self.asset_links(html), [])
        self.assertIn("Not released yet", html)
        self.assertEqual(html.count('aria-disabled="true"'), 2 * len(build.PLATFORMS))
        self.assertIn("nothing to download today", html)
        self.assertIn(build.WORMHOLE_URL, html)  # somewhere to play meanwhile

    def test_every_platform_links_its_stable_latest_url(self):
        html = self.page(released())
        want = [f"{build.ORG}/{repo}/releases/latest/download/{prefix}-{s}"
                for _, repo, prefix, _ in build.PRODUCTS for s in ALL_SUFFIXES]
        want += [f"{build.ORG}/{repo}/releases/latest/download/SHA256SUMS.txt" for _, repo, _, _ in build.PRODUCTS]
        self.assertEqual(sorted(set(self.asset_links(html))), sorted(want))
        self.assertNotIn('aria-disabled="true"', html)
        self.assertNotIn("nothing to download today", html)
        self.assertIn("v0.1.0", html)
        for _, repo, _, _ in build.PRODUCTS:
            self.assertIn(f'{build.ORG}/{repo}/releases/latest"', html)  # release notes

    def test_a_file_missing_from_the_release_gets_no_button(self):
        html = self.page(released(server=["windows-x64.zip", "linux-x64.tar.gz"]))
        links = self.asset_links(html)
        self.assertNotIn(f"{build.ORG}/oss-server/releases/latest/download/subspace-foundation-server-macos-x64.tar.gz",
                         links)
        self.assertEqual(html.count("Not in this release"), 2)

    def test_one_product_released_still_says_the_other_is_not(self):
        rel = released()
        del rel["oss-server"]
        html = self.page(rel)
        self.assertIn("The first release of SubSpace Foundation Server is being prepared", html)
        self.assertIn("nothing to download today", html)

    def test_every_os_is_on_the_page_and_tagged_for_the_picker(self):
        html = self.page(released())
        for os_key, label in build.OSES:
            self.assertIn(f'data-pick="{os_key}"', html)
            self.assertIn(f'data-os="{os_key}"', html)
        # the picker is hidden until download.js runs, so a page with no script shows everything
        self.assertRegex(html, r'<div class="os-switch" id="os-switch"[^>]*\shidden>')
        self.assertIn('<script type="module" src="/static/download.js"></script>', html)
        self.assertIn('<link rel="stylesheet" href="/static/download.css">', html)

    def test_guides_say_what_the_download_holds(self):
        html = self.page(released())
        for text in ("start-zone.bat", "start-zone.command", "./start-zone.sh", "127.0.0.1:5000",
                     "UDP ports 5000 and 5001", "Port forwarding", "zone/conf/global.conf", "Optional =",
                     "F3", "assets", "Open Anyway", "Run anyway",
                     f"{build.urlsplit(build.WORMHOLE_URL).hostname}:{build.WORMHOLE_PORT}"):
            self.assertIn(text, html, text)
        # the bundled graphics and sounds: said plainly to be the originals, not ours
        for text in ("original SubSpace/Continuum graphics and sounds, included unchanged",
                     "you do not need Continuum", "not the Foundation’s own work",
                     f"{build.ORG}/oss-client/blob/main/assets/classic/README.md"):
            self.assertIn(text, html, text)
        for shot in ("download-zone-browser.png", "download-bundled-zone.png"):
            self.assertTrue((self.out / "static/shots" / shot).is_file(), shot)

    def test_header_and_home_lead_here(self):
        self.page({})
        for name in ("index.html", "packs/index.html", "docs/index.html", "download/index.html"):
            self.assertIn('<a href="/download/"', (self.out / name).read_text(), name)
        self.assertIn('aria-current="page">Download</a>', (self.out / "download/index.html").read_text())
        home = (self.out / "index.html").read_text()
        door = home.split('id="home-door"', 1)[1].split("</section>", 1)[0]
        self.assertIn('href="/download/#host">Host a zone', door)
        board = home.split('<section class="board home-also"', 1)[1].split("</section>", 1)[0]
        self.assertIn('<a href="/download/"><b>Download</b>', board)

    def test_page_uses_no_inline_script_or_style(self):
        html = self.page(released())
        self.assertNotRegex(html, r"<script(?![^>]*\ssrc=)")
        self.assertNotIn(" style=", html)
        self.assertNotIn("<style", html)


class Snapshot(unittest.TestCase):
    def test_releases_file_round_trip(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "r.json"
            p.write_text(json.dumps({"oss-client": {"tag": "v1.0.0", "sums": {"a.zip": H}}}))
            rel = build.load_releases(p)
            self.assertEqual(rel["oss-client"].tag, "v1.0.0")
            self.assertEqual(rel["oss-client"].sums, {"a.zip": H})


if __name__ == "__main__":
    unittest.main()
