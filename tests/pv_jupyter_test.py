"""A cell's notebook commands run as in Jupyter: each cell below runs in real IPython and under
pv_capture.py, as the server runs it, and must say the same. Needs ipython (python-image.json `jupyter`)."""

import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
CAPTURE = os.path.join(HERE, "..", "public", "workers", "pv_capture.py")
REAL = """import sys
from IPython.core.interactiveshell import InteractiveShell
sys.exit(0 if InteractiveShell.instance(colors="nocolor").run_cell(open(sys.argv[1]).read(), store_history=True).success else 1)
"""

SAME = [
    # alone in a cell, with no mark
    "pip --version", "ls /etc/hostname", "ls -d /etc", "pwd", "cat /etc/hostname",
    # ! and what it fills in
    "!echo one; echo two", "v='etc'\n!echo /{v} /$v", "import math\n!echo {math.factorial(4)} $$HOME", "!echo ${HOME:0:1} $((1+1)) {missing}",
    "for i in range(2):\n    !echo {i}", "!echo a \\\n  b\nprint('c')", "!exit 3\nprint('on', _exit_code)", "!cd /tmp && pwd\n!pwd", "!ls /nope",
    # what it says, kept
    "a = !echo hi\nprint(a, a.s, a.n)", "files = !ls /etc | head -2\nlen(files)", "!!echo hi", "b = %sx echo hi\nprint(b)",
    # % commands
    "%pip --version", "%cd /tmp\n!pwd", "%env FOO=1\n!echo $FOO", "%pushd /tmp\n%popd", "%alias hh echo\n%hh hey", "x = 1\n%who", "%lsmagic",
    "%load_ext autoreload\n%autoreload 2\nprint(3)", "%nosuch\nprint(1)", "print?", "?len",
    # whole cells
    "%%bash\necho hi\necho there", "%%sh\necho s", "%%script bash\necho s", "%%bash --out o\necho k", "%%capture o\nprint(5)", "%%writefile w.py\nprint(7)",
    # Python stays Python
    "x = 5 # !no\nprint(x)", "s = '''\n!ls\n%pip\n'''\nprint(len(s))", ">>> x = 2\n>>> print(x)", "1 + 1", "x = 3\nx;", "{'b': 1, 'a': [1, 2]}", "None", "print(f'{1:>3}'\n  '%d'\n  % 2)",
]


# Not said here: what a cell installs is there for the next one.
NOTE = "\nNote: you may need to restart the kernel to use updated packages."


def said(p):
    out = p.stdout.split("\n\0PV-OUTPUTS\0")[0].strip()
    return p.returncode, re.sub(r"^Out\[\d*\]: ?", "", out, flags=re.M).strip()


class Jupyter(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        with open(os.path.join(self.dir.name, "real.py"), "w") as f:
            f.write(REAL)

    def run_cell(self, code, real=False, env=None, folder="cell"):
        at = os.path.join(self.dir.name, folder)
        os.makedirs(at, exist_ok=True)
        with open(os.path.join(at, "main.py"), "w") as f:
            f.write(code)
        args = [os.path.join(self.dir.name, "real.py"), "main.py"] if real else [CAPTURE, "main.py", os.path.join(self.dir.name, "out", folder)]
        return subprocess.run([sys.executable, *args], cwd=at, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=120, env={**os.environ, **(env or {})})

    def test_says_what_jupyter_says(self):
        def both(n):
            # The folder is named the same, as `pwd` says it.
            real, ours = (said(self.run_cell(SAME[n], real, folder=f"{who}{n}/c")) for who, real in (("real", True), ("ours", False)))
            return real, (ours[0], ours[1].replace(f"/ours{n}/", f"/real{n}/"))

        with ThreadPoolExecutor(4) as pool:
            for code, (real, ours) in zip(SAME, pool.map(both, range(len(SAME)))):
                with self.subTest(code):
                    self.assertEqual(ours, (real[0], real[1].replace(NOTE, "")))

    def test_times_and_measures(self):
        for code in ("%timeit -n1 -r1 1+1", "%%timeit -n1 -r1\n1+1"):
            self.assertRegex(said(self.run_cell(code))[1], r"per loop")
        self.assertRegex(said(self.run_cell("# gpu: T4\n%%time\nx = 1\nprint(x)"))[1], r"^1\nCPU times: [^\n]+\nWall time: ")

    def test_an_error_is_at_the_cells_own_line(self):
        r = self.run_cell("x = 1\n!echo a \\\n  b\n%env A=1\nboom\n")
        self.assertRegex(r.stderr, r'File "main\.py", line 5, in <module>\n    boom\nNameError')
        r = self.run_cell("print(1)\n%nosuch\n")
        self.assertIn('File "main.py", line 2', r.stderr)
        self.assertRegex(r.stderr, r"Line magic function `%nosuch` not found")
        self.assertEqual(r.stderr.count("  File "), 1, r.stderr)
        # A terminal program with no mark is no Jupyter command, so it is Python's error, as there.
        self.assertIn("SyntaxError", self.run_cell("modal setup").stderr)
        self.assertEqual(self.run_cell("import sys\n%env A=1\nsys.exit(4)").returncode, 4)
        self.assertEqual(self.run_cell("%env A=1\nexit()\nprint('no')").returncode, 0)

    def test_what_is_installed_is_the_notes(self):
        lab = os.path.join(self.dir.name, "lab")
        src = os.path.join(self.dir.name, "src")
        os.makedirs(src)
        with open(os.path.join(src, "pyproject.toml"), "w") as f:
            f.write("[build-system]\nrequires = []\nbuild-backend = 'b'\nbackend-path = ['.']\n[project]\nname = 'pvtiny'\nversion = '1'\n")
        with open(os.path.join(src, "b.py"), "w") as f:
            f.write(
                "import zipfile\ndef build_wheel(d, *a, **k):\n    n = 'pvtiny-1-py3-none-any.whl'\n    with zipfile.ZipFile(d + '/' + n, 'w') as z:\n"
                "        z.writestr('pvtiny.py', 'X = 42')\n        z.writestr('pvtiny-1.dist-info/METADATA', 'Metadata-Version: 2.1\\nName: pvtiny\\nVersion: 1\\n')\n"
                "        z.writestr('pvtiny-1.dist-info/WHEEL', 'Wheel-Version: 1.0\\nGenerator: x\\nRoot-Is-Purelib: true\\nTag: py3-none-any\\n')\n"
                "        z.writestr('pvtiny-1.dist-info/RECORD', '')\n    return n\n"
            )
        for n, how in enumerate(("pip install --no-index {}", "!pip install --no-index {}", "%pip install --no-index {}", "%%bash\npip install --no-index {}", "!Pip install --no-index {}")):
            env = {"PV_LAB": lab, "PV_ENV": os.path.join(lab, "env", f"n{n}")}
            os.makedirs(env["PV_ENV"])
            with self.subTest(how):
                r = self.run_cell(how.format(src), env=env)
                self.assertIn("Successfully installed pvtiny-1", r.stdout + r.stderr)
                self.assertEqual(said(self.run_cell("import pvtiny\npvtiny.X", env=env)), (0, "42"))
        r = self.run_cell("import pvtiny", env={"PV_LAB": lab, "PV_ENV": os.path.join(lab, "env", "other")})
        self.assertIn("ModuleNotFoundError", r.stderr)

    def test_figures_are_still_captured(self):
        r = self.run_cell("%matplotlib inline\nimport matplotlib.pyplot as plt\nplt.plot([1, 2])\n!echo ok\nplt.show()")
        self.assertEqual(said(r), (0, "ok"), r.stderr)
        items = json.loads(r.stdout.split("PV-OUTPUTS\0")[1])["manifest"]["items"]
        self.assertEqual([i["kind"] for i in items], ["image"])


if __name__ == "__main__":
    unittest.main()
