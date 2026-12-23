// Jupyter's notation in a Python cell: which lines have it (shell-lines.ts), and running them through pv_capture.py
// where Jupyter's engine isn't installed. With it, as on the server: tests/pv_jupyter_test.py.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { missingOnDevice, serverOnlyImports } from "@/lib/run/python-imports";
import { parseDirectives, splitBundle } from "@/lib/run/server-languages";
import { commandsFor, installedHere, needsShell, shellLines, terminalCommand, withoutMagics } from "@/lib/run/shell-lines";

const hasPython = spawnSync("python3", ["--version"]).status === 0;

function run(code: string, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pv-"));
  copyFileSync(join(__dirname, "../public/workers/pv_capture.py"), join(dir, "pv_capture.py"));
  writeFileSync(join(dir, "main.py"), code);
  writeFileSync(join(dir, "IPython.py"), "raise ImportError"); // also where this machine has it
  const r = spawnSync("python3", ["-u", "pv_capture.py", "main.py", "out"], { cwd: dir, env: { ...process.env, ...env }, encoding: "utf8" });
  return { status: r.status, stderr: r.stderr, ...splitBundle(r.stdout) };
}

describe("which lines are Jupyter's", () => {
  it("knows the marked ones, as Jupyter does, and whole cells", () => {
    for (const c of ["!ls", "x = !ls *.csv", "%pip install a", "%cd /tmp", "%%bash\necho 1", "import os\n  !echo x", "%time f()", "%%writefile a.py\npip install x", "print?", "a = %sx ls", "pip install modal", "# gpu: T4\nls -la\n", "pwd", "anything --new"]) expect(needsShell(c), c).toBe(true);
    for (const c of ["import pip", "print(1)", "%matplotlib inline", "x != 3", "s = '''\n!ls\n'''", "x = 1", "x += 1", "a = (b\n  != c)", "pass", "print x", "f(2)", "import os\npip install modal", "x = 1\nx"]) expect(needsShell(c), c).toBe(false);
  });
  it("knows a command typed without the mark by Python's grammar, whatever the program is called", () => {
    // Alone in a cell it runs, as Jupyter may know it; among Python it can't.
    for (const c of ["pip install modal", "modal setup", "never-heard-of-it --fast run", "python -m pip install a", "git clone https://github.com/a/b", "cd data", "cd ./src", "cp a ~/b", "cat in.txt", "npm install y"]) {
      expect(terminalCommand(`x = 1\n${c}`)?.commands, c).toBe(c);
      if (!c.startsWith("never")) expect(terminalCommand(c), c).toBeNull(); // no command of Jupyter's has a - in its name
    }
    for (const c of ["import pip", "print(1)", "print x", "!git status", "%pip install a", "!apt install a \\\n  git b", "head", "ls -la", "s = '''\npip install x\n'''", "go = 1\ngo -1", "for node in nodes:\n    node", "%%bash\nls -la", "%%writefile a.py\npip install x", "# pip install x", "x if y else z", "a -1 or b", "match x:\n  case 1: pass", "type X = int"])
      expect(terminalCommand(`x = 1\n${c}`.replace(/^x = 1\n%%/, "%%")), c).toBeNull();
    expect(terminalCommand("import os\npip install modal\nmodal deploy \\\n  app.py")).toEqual({ commands: "pip install modal\nmodal deploy \\\napp.py", line: 2, message: "“pip install modal” isn’t Python. If it’s a command, run it in the Terminal, or write %pip instead of pip as in Jupyter." });
    expect(terminalCommand("x = 1\nmodal setup")!.message).toBe("“modal setup” isn’t Python. If it’s a command, run it in the Terminal, or start the line with ! as in Jupyter.");
  });
  it.skipIf(!hasPython)("never takes a line of working Python for a command", () => {
    const files = spawnSync("python3", ["-c", "import glob, os\nfor f in sorted(glob.glob(os.path.dirname(os.__file__) + '/*.py')): print(f)"], { encoding: "utf8" }).stdout.trim().split("\n");
    expect(files.length).toBeGreaterThan(100);
    for (const f of files) expect(terminalCommand(readFileSync(f, "latin1")), f).toBeNull();
  });
  it("hands the Terminal what Python took for sums with a name it doesn't have", () => {
    const missing = (n: string) => `Traceback\nNameError: name '${n}' is not defined`;
    for (const c of ["ls", "ls -la", "cd /tmp", "nvidia-smi", "df -h"]) expect(commandsFor(`import os\n${c}`, missing(/^\w+/.exec(c)![0])), c).toBe(c);
    for (const c of ["y = x", "x.fit(1)", "x - 1", "x[0]"]) expect(commandsFor(c, missing("x")), c).toBeNull();
    expect(commandsFor("# mine\nmodal setup", "SyntaxError: invalid syntax")).toBe("modal setup");
    expect(commandsFor("x = 1\nmodal setup", "")).toBe("modal setup");
    expect(commandsFor("ls -la", "ZeroDivisionError")).toBeNull();
  });
  it("leaves the rest Python for whoever only reads it, line for line", () => {
    expect(withoutMagics("%matplotlib inline\nfiles = !ls\n%time a = 1\n%pip install y\nb = a")).toBe("pass  # %matplotlib inline\nfiles = []  # files = !ls\na = 1\npass  # %pip install y\nb = a");
    expect(withoutMagics("%%bash\nls")).toBe("# %%bash\n# ls");
    expect(shellLines("x = 1").all).toEqual([]);
  });
  it("sends such a cell to the server, with the network open and each package installed once", () => {
    expect(serverOnlyImports("import numpy\n%pip install modal")).toEqual(["notebook commands"]);
    expect(installedHere('%pip install -q "modal>=1" rich[jupyter]\n!pip3 install foo; ls')).toEqual(["modal", "rich", "foo"]);
    const d = parseDirectives("python", "!pip install notinimage\nimport notinimage\nimport another");
    expect(d.auto).toEqual(["another"]);
    expect(d.network).toBe("on");
    expect(parseDirectives("python", "# network: off\n!ls").network).toBe("off");
    expect(parseDirectives("python", "print(1)").network).toBe("datasets");
    expect(missingOnDevice("ModuleNotFoundError: No module named 'torch'")).toBe("torch");
  });
});

const EVERYTHING = String.raw`import os
!mkdir -p shop/data
%cd shop
!echo 'a,b' > data/x.csv
%ls
!ls -la data
!ls /etc/hostname
!echo hello | tr a-z A-Z
n = 3
!echo {n} rows, {missing} $((1+1)) \${HOME:0:1}
files = !ls data
print(files, os.path.basename(os.getcwd()))
%env MODE=fast
print(os.environ['MODE'])
text = '''
!not a command
pip install not-this
'''
!false
for k in range(2):
    !echo in {k}
!echo one \
  two
%time total = 1 + 1
print('end', total)`.replace("\\${", "${");

describe.skipIf(!hasPython)("running them", () => {
  it("in place, among the Python", () => {
    const r = run(EVERYTHING);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^data\ntotal [^]*x\.csv\n\/etc\/hostname\nHELLO\n3 rows, \{missing\} 2 \/\n\['x\.csv'\] shop\nfast\nin 0\nin 1\none two\nend 2\n$/);
  });
  it("stops at the line of a command that fails; whole %%bash and %%writefile cells", () => {
    const r = run("print('a')\n%cat nothing-here\nprint('b')\n");
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/^a\ncat: nothing-here/);
    expect(r.stderr).toMatch(/main\.py", line 2[^]*ShellError: `cat nothing-here` failed \(exit 1\)/);
    expect(r.stderr).not.toContain("pv_capture.py\"");
    expect(run("%%bash\nx=5\nif [ $x = 5 ]; then\n  echo five\nfi\n").stdout).toBe("five\n");
    expect(run("# a file\n%%writefile m.py\nK = 7\n").stdout).toBe("Wrote m.py\n");
  });
  it("Python stays Python: mistakes, and names that are also programs", () => {
    expect(run("print 'x'\n").stderr).toContain("SyntaxError");
    expect(run("pip install modal\n").stderr).toContain("SyntaxError");
    expect(run("ls\n").stderr).toContain("NameError");
    expect(run("for x in [1]\n  pass\n").stderr).toContain("SyntaxError");
    expect(run("df\n").stderr).toContain("NameError");
    expect(run("head = 4\nl = 1\nhead -l\n")).toMatchObject({ status: 0, stdout: "3\n", stderr: "" });
  });
  it("a phone keyboard's first capital is the program's own name when there is no other", () => {
    expect(run("!Echo 'a  b' c\n").stdout).toBe("a  b c\n");
    expect(run("!Pip --version\n").stdout).toMatch(/^pip \d/);
    expect(run("!Pip install --no-index not-there-at-all\nprint('on')\n").stdout).toMatch(/ERROR: No matching distribution[^]*\non\n$/);
    expect(run("!nosuchprogram a\n").stdout).toBe("nosuchprogram: command not found\n");
  });
  it("what is left running with & doesn't hold the cell", () => {
    const at = Date.now();
    expect(run("!sleep 30 &\nprint('on')\n").stdout).toBe("on\n");
    expect(Date.now() - at).toBeLessThan(15_000);
  });
  it("what a cell installs is the note's: the next cell has it, another note doesn't", () => {
    const lab = mkdtempSync(join(tmpdir(), "lab-"));
    const pkg = join(lab, "src");
    mkdirSync(pkg);
    writeFileSync(join(pkg, "pyproject.toml"), "[build-system]\nrequires = []\nbuild-backend = 'b'\nbackend-path = ['.']\n[project]\nname = 'pvtiny'\nversion = '1'\n");
    writeFileSync(
      join(pkg, "b.py"),
      String.raw`import zipfile
def build_wheel(d, *a, **k):
    n = 'pvtiny-1-py3-none-any.whl'
    with zipfile.ZipFile(d + '/' + n, 'w') as z:
        z.writestr('pvtiny.py', 'X = 42')
        z.writestr('pvtiny-1.dist-info/METADATA', 'Metadata-Version: 2.1\nName: pvtiny\nVersion: 1\n')
        z.writestr('pvtiny-1.dist-info/WHEEL', 'Wheel-Version: 1.0\nGenerator: x\nRoot-Is-Purelib: true\nTag: py3-none-any\n')
        z.writestr('pvtiny-1.dist-info/RECORD', '')
    return n
`,
    );
    const env = { PV_LAB: lab, PV_ENV: join(lab, "env", "n1") };
    try {
      const r = run(`%pip install --no-index ${pkg}\nimport pvtiny\nprint(pvtiny.X)\n`, env);
      expect(r.stderr).toBe("");
      expect(r.stdout).toMatch(/Successfully installed pvtiny-1\n42\n$/);
      expect(run("import pvtiny\nprint(pvtiny.X)\n", env).stdout).toBe("42\n");
      expect(run("import pvtiny\n", { PV_LAB: lab, PV_ENV: join(lab, "env", "n2") }).status).toBe(1);
      expect(run("%pip install --no-index not-there-at-all\n", env).stderr).toMatch(/`pip install --no-index not-there-at-all` failed/);
    } finally {
      rmSync(lab, { recursive: true, force: true });
    }
  }, 60_000);
});
