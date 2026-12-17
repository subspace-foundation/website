"""Wormhole's live chat panel (website#342) as built: the page's mount point, and the site's relay of
the zone's webstatus in deploy/Caddyfile.snippet. Its behaviour is static/chat.js, tested under node
in tests/chat/.
"""

import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402
from test_build import SOURCE_TOML, make_zip, manifest, NO_OSS_PACK  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SNIPPET = ROOT / "deploy/Caddyfile.snippet"


def relay_block(text):
    """The handle_path block for /live/wormhole/*, braces matched."""
    start = text.index("handle_path /live/wormhole/* {")
    depth = 0
    for i in range(start, len(text)):
        depth += {"{": 1, "}": -1}.get(text[i], 0)
        if depth == 0 and text[i] == "}":
            return text[start:i + 1]
    raise AssertionError("unclosed block")


class ChatPanelTest(unittest.TestCase):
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
        cls.html = (cls.out / "zones/wormhole/index.html").read_text("utf-8")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_wormhole_page_mounts_the_panel_on_the_relay(self):
        m = re.search(r'<div class="zone-chat" data-chat data-api="([^"]+)" data-play="([^"]+)">', self.html)
        self.assertIsNotNone(m)
        self.assertEqual(m.group(1), "/live/wormhole")
        self.assertEqual(m.group(2), build.WORMHOLE_URL)
        self.assertIn('<link rel="stylesheet" href="/static/chat.css">', self.html)
        self.assertIn("<noscript>", self.html[m.end():m.end() + 300])
        self.assertIn("Live chat", self.html)
        for f in ("chat.js", "chat.css"):
            self.assertTrue((self.out / "static" / f).is_file(), f)
        self.assertIn('import("/static/chat.js")', (self.out / "static/site.js").read_text())

    def test_the_panel_reads_only_through_the_relay(self):
        js = (ROOT / "static/chat.js").read_text()
        self.assertNotRegex(js, r'[`"]https?://', "no zone address in the script: the page says where")
        self.assertNotRegex(js, r'[`"]/api/', "nothing of the site service")
        self.assertNotRegex(js, r"method:\s*\"(POST|PUT|DELETE|PATCH)\"")
        self.assertNotIn("WebSocket", js, "read-only: no /chat/ws")

    def test_the_relay_passes_three_reads_and_nothing_of_the_visitor(self):
        text = SNIPPET.read_text()
        block = relay_block(text)
        self.assertIn("method GET", block)
        self.assertRegex(block, r"path /arenas /players /chat\n")
        self.assertIn("rewrite * /play/api{uri}", block)
        self.assertIn("reverse_proxy https://wormhole.example.org", block)
        self.assertIn("header_up -Cookie", block)
        self.assertIn("header_up -Authorization", block)
        self.assertIn("header_up Host {upstream_hostport}", block)
        self.assertIn("header_down -Set-Cookie", block, "a zone can't set a cookie on the site's origin")
        self.assertRegex(block, r"\n\t\trespond 404\n\t}$", "anything else under it: 404")
        # The relay keeps the page same-origin: the site's CSP is not widened for it.
        csp = re.search(r'header @site Content-Security-Policy "([^"]+)"', text).group(1)
        self.assertIn("connect-src 'self';", csp)
        self.assertNotIn("wormhole", csp)
        self.assertLess(text.index("handle_path /live/wormhole/*"), text.index("\n\tfile_server\n"))

    @unittest.skipUnless(shutil.which("caddy"), "caddy is not installed")
    def test_the_snippet_is_a_valid_caddyfile(self):
        r = subprocess.run(["caddy", "adapt", "--config", str(SNIPPET), "--adapter", "caddyfile"], capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        json.loads(r.stdout)
        # The one warning Caddy gives is that header_up Host is its default for https: kept on purpose.
        warns = [l for l in r.stderr.splitlines() if '"level":"warn"' in l]
        self.assertTrue(all("Unnecessary header_up Host" in w for w in warns), warns)


if __name__ == "__main__":
    unittest.main()
