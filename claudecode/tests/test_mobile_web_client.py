"""Phone and tablet support in the web terminal (rootfs/usr/share/ttyd/mobile.js).

Two parts. The behaviour tests are JavaScript, under tests/js/, and run the script next
to the real xterm.js that ttyd's web client ships, in jsdom (`node --test`); this module
runs them, so `make test` covers them. Their packages come from `make deps` (`npm ci`).
Without node, or before `make deps`, they are skipped locally and fail in CI.

The Dockerfile step that appends the script to ttyd's inlined client is tested here, by
running the `node -e` program out of the Dockerfile itself against a stand-in inline.html.
"""
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from testlib import ADDON

DOCKERFILE = ADDON / "Dockerfile"
SCRIPT = ADDON / "rootfs" / "usr" / "share" / "ttyd" / "mobile.js"
JS_TESTS = ADDON / "tests" / "js"
NODE = shutil.which("node")
IN_CI = bool(os.environ.get("CI"))


def instructions():
    """Every Dockerfile instruction as Docker reads it: continuation lines folded and
    comment lines inside a continued instruction skipped."""
    found, out = [], []
    for line in DOCKERFILE.read_text(encoding="utf-8").splitlines():
        if not out and (not line.strip() or line.lstrip().startswith("#")):
            continue
        if out and line.lstrip().startswith("#"):
            continue
        if line.rstrip().endswith("\\"):
            out.append(line.rstrip()[:-1])
        else:
            out.append(line)
            found.append("".join(out).strip())
            out = []
    return found


def need(condition, why):
    if condition:
        return
    if IN_CI:
        raise AssertionError(why)
    raise unittest.SkipTest(why)


class TestWebClientBehaviour(unittest.TestCase):
    def test_js_suite(self):
        need(NODE, "node not found")
        need((JS_TESTS / "node_modules").is_dir(), "tests/js packages missing: run `make deps`")
        r = subprocess.run([NODE, "--test"], cwd=JS_TESTS, capture_output=True, text=True,
                           timeout=300, check=False)
        self.assertEqual(r.returncode, 0, r.stdout[-6000:] + r.stderr[-2000:])


class TestDockerfileInjection(unittest.TestCase):
    """The ttyd-client stage copies mobile.js in and appends it to dist/inline.html."""

    HTML = "<!DOCTYPE html><html><head></head><body><script>app()</script></body></html>"

    def setUp(self):
        steps = instructions()
        copies = [s for s in steps if re.match(r"COPY\s+rootfs/usr/share/ttyd/mobile\.js\s", s)]
        self.assertEqual(len(copies), 1, "one COPY of mobile.js into the ttyd-client stage")
        self.dest = copies[0].split()[-1]
        runs = [s for s in steps if s.startswith("RUN ") and self.dest in s]
        self.assertEqual(len(runs), 1, f"one RUN that reads {self.dest}")
        self.run_cmd = runs[0][len("RUN "):]
        stage = next(s for s in reversed(steps[:steps.index(copies[0])]) if s.startswith("FROM "))
        self.assertIn("AS ttyd-client", stage, "mobile.js goes into the ttyd-client stage")
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        (self.tmp / "dist").mkdir()

    def inject(self, html, js):
        need(NODE, "node not found")
        (self.tmp / "dist" / "inline.html").write_text(html, encoding="utf-8")
        (self.tmp / "mobile.js").write_text(js, encoding="utf-8")
        cmd = self.run_cmd.replace(self.dest, str(self.tmp / "mobile.js"))
        r = subprocess.run(["sh", "-c", cmd], cwd=self.tmp, capture_output=True, text=True,
                           timeout=60, check=False)
        return r.returncode, (self.tmp / "dist" / "inline.html").read_text(encoding="utf-8")

    def test_appends_the_script_before_body_end(self):
        js = SCRIPT.read_text(encoding="utf-8")
        code, out = self.inject(self.HTML, js)
        self.assertEqual(code, 0)
        i = self.HTML.rindex("</body>")
        self.assertEqual(out, self.HTML[:i] + "<script>" + js + "</script>" + self.HTML[i:])

    def test_uses_the_last_body_end(self):
        html = "<body><script>s='</body>'</script></body></html>"
        code, out = self.inject(html, "x()")
        self.assertEqual(code, 0)
        self.assertTrue(out.endswith("<script>x()</script></body></html>"), out)

    def test_refuses_a_script_that_would_end_the_tag_early(self):
        code, out = self.inject(self.HTML, "var s = '</script>';")
        self.assertNotEqual(code, 0, "the build must fail, not ship a broken page")
        self.assertEqual(out, self.HTML, "inline.html left untouched")

    def test_refuses_a_page_without_body_end(self):
        code, out = self.inject("<html>no body end", "x()")
        self.assertNotEqual(code, 0)
        self.assertEqual(out, "<html>no body end")

    def test_shipped_script_is_safe_to_inline(self):
        js = SCRIPT.read_text(encoding="utf-8")
        self.assertNotRegex(js, re.compile(r"</script", re.I))
        if NODE:
            r = subprocess.run([NODE, "--check", str(SCRIPT)], capture_output=True, text=True, check=False)
            self.assertEqual(r.returncode, 0, r.stderr)


if __name__ == "__main__":
    unittest.main()
