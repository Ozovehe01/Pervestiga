// Shell lines in a Python cell: which they are (shell-lines.ts), and running them for real through
// pv_capture.py with this machine's python3, as the server does.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { missingOnDevice, serverOnlyImports } from "@/lib/run/python-imports";
import { parseDirectives, splitBundle } from "@/lib/run/server-languages";
import { installedHere, needsShell, shellLines, terminalCommand, withoutMagics } from "@/lib/run/shell-lines";

const hasPython = spawnSync("python3", ["--version"]).status === 0;

function run(code: string, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "pv-"));
  copyFileSync(join(__dirname, "../public/workers/pv_capture.py"), join(dir, "pv_capture.py"));
  writeFileSync(join(dir, "main.py"), code);
  const r = spawnSync("python3", ["-u", "pv_capture.py", "main.py", "out"], { cwd: dir, env: { ...process.env, ...env }, encoding: "utf8" });
  return { status: r.status, stderr: r.stderr, ...splitBundle(r.stdout) };
}

describe("which lines are for the shell", () => {
  it("knows the marked ones, as Jupyter does, and whole cells", () => {
    for (const c of ["!ls", "x = !ls *.csv", "%pip install a", "%cd /tmp", "%%bash\necho 1", "import os\n  !echo x"]) expect(needsShell(c), c).toBe(true);
    for (const c of ["import pip", "print(1)", "%matplotlib inline", "%time f()", "x != 3", "s = '''\n!ls\n'''", "%%writefile a.py\npip install x", "pip install modal", "ls -la"]) expect(needsShell(c), c).toBe(false);
  });
  it("knows a command typed without the mark, which is the Terminal's", () => {
    for (const c of ["pip install modal", "modal setup", "python -m pip install a", "git clone https://github.com/a/b", "ls", "ls -la", "cd data", "cd /tmp", "nvidia-smi", "df -h", "x = 1\nnpm install y"])
      expect(terminalCommand(c), c).not.toBeNull();
    for (const c of ["import pip", "print(1)", "!git status", "%pip install a", "!apt install a \\\n  git b", "head = 3\nhead", "find = {}\nfind", "df", "s = '''\npip install x\n'''", "go = 1\ngo -1", "tree = Tree()\ntree", "for node in nodes:\n    node", "%%bash\nls -la", "%%writefile a.py\npip install x", "echo = 1\necho - 2", "# pip install x", "ls = [1]\nls", "from sh import *\nls -1"])
      expect(terminalCommand(c), c).toBeNull();
    expect(terminalCommand("import os\npip install modal\nmodal deploy \\\n  app.py")).toEqual({ commands: "pip install modal\nmodal deploy \\\napp.py", line: 2, message: "“pip install modal” is a terminal command, and a cell runs Python. Run it in the Terminal, or write %pip instead of pip to run it here." });
    expect(terminalCommand("modal setup")!.message).toBe("“modal setup” is a terminal command, and a cell runs Python. Run it in the Terminal, or start the line with ! to run it here.");
  });
  it("leaves the rest Python for whoever only reads it, line for line", () => {
    expect(withoutMagics("%matplotlib inline\nfiles = !ls\n%time a = 1\n%pip install y\nb = a")).toBe("pass  # %matplotlib inline\nfiles = []  # files = !ls\na = 1\npass  # %pip install y\nb = a");
    expect(withoutMagics("%%bash\nls")).toBe("# %%bash\n# ls");
    expect(shellLines("x = 1").all).toEqual([]);
  });
  it("sends such a cell to the server, with the network open and each package installed once", () => {
    expect(serverOnlyImports("import numpy\n%pip install modal")).toEqual(["shell commands"]);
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
    expect(run("head = 4\nl = 1\nhead -l\n")).toMatchObject({ status: 0, stdout: "", stderr: "" });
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
      expect(run("!pip install --no-index not-there-at-all\n", env).stderr).toMatch(/`pip install --no-index not-there-at-all` failed/);
    } finally {
      rmSync(lab, { recursive: true, force: true });
    }
  }, 60_000);
});
