"""The workspace's cloud machine (src/lib/server/pv_machine.py), run for real in a folder of its own.
    python -m unittest tests/pv_machine_test.py"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
PROGRAM = os.path.join(HERE, "../src/lib/server/pv_machine.py")


class Machine(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = os.path.realpath(self.tmp.name)
        self.work = os.path.join(d, "work", "note-1")
        self.env = {**os.environ, "PV_WORK": os.path.join(d, "work"), "PV_MACHINE": os.path.join(d, "machine"), "PV_KEPT": os.path.join(d, "kept"), "PV_IDLE": "2", "PV_ETC": os.path.join(d, "no-etc")}
        os.makedirs(self.work)
        self.d = d
        self.addCleanup(self.tmp.cleanup)

    def ask(self, op, space="note-1", **kw):
        r = subprocess.run([sys.executable, PROGRAM, "ask"], input=json.dumps({"op": op, "space": space, **kw}), env=self.env, cwd=self.d, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(r.stdout)

    def sh(self, command, **kw):
        r = self.ask("run", command=command, **{"wait": 15, **kw})
        self.assertTrue(r["ok"], r)
        return r

    def file(self, path, text=None):
        p = os.path.join(self.work, path)
        if text is None:
            with open(p) as f:
                return f.read()
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w") as f:
            f.write(text)

    def test_one_shell_that_lasts(self):
        r = self.sh("mkdir -p 'a b' && cd 'a b' && export NAME='it'\"'\"'s\nme' && echo hi; echo oops >&2; false")
        self.assertEqual((r["text"], r["done"]["exit"], r["cwd"]), ("hi\noops\n", 1, os.path.join(self.work, "a b")))
        self.assertEqual(self.sh('pwd; echo "$NAME"')["text"], f"{self.work}/a b\nit's\nme\n")
        self.sh("cd ..; exit 3")
        self.assertEqual(self.sh("pwd")["text"], self.work + "\n")
        self.sh("rm -rf 'a b'; mkdir gone; cd gone; rmdir ../gone")
        self.assertEqual(self.sh("pwd")["done"]["exit"], 0)

    def test_installs_are_kept_and_put_back(self):
        """What changes outside the storage is there again on the next machine, made from the same system."""
        root, kept = os.path.join(self.d, "usr"), os.path.join(self.d, "kept-system")
        fresh = lambda: (subprocess.run(["rm", "-rf", root, self.env["PV_MACHINE"]], check=True), os.makedirs(root + "/bin"), open(root + "/bin/old", "w").close(), open(root + "/bin/gone", "w").close(), subprocess.run(["sh", "-c", f"find {root} -xdev \\( -type f -o -type l \\) -printf '%y %s %Ts %p\\t%l\\n' > {self.d}/listed"], check=True))  # noqa: E731
        self.env.update(PV_SYSTEM=kept, PV_ROOTS=root, PV_LIFE="3600", PV_LISTED=os.path.join(self.d, "listed"))
        serve = lambda: subprocess.Popen([sys.executable, PROGRAM, "serve"], env=self.env)  # noqa: E731
        fresh()
        p = serve()
        self.assertEqual(self.sh(f"echo new > {root}/bin/tool; chmod 755 {root}/bin/tool; ln -s tool {root}/bin/link; mkdir -p {root}/share/x; echo d > {root}/share/x/d; rm {root}/bin/gone; echo more >> {root}/bin/old")["done"]["exit"], 0)
        self.assertGreater(self.ask("settle")["left"], 3500)
        self.assertEqual(p.wait(timeout=20), 0)
        fresh()
        p = serve()
        self.assertEqual(self.sh(f"cat {root}/bin/link {root}/share/x/d {root}/bin/old; ls {root}/bin; test -x {root}/bin/tool")["text"], "new\nd\nmore\nlink\nold\ntool\n")
        before = os.stat(os.path.join(kept, os.listdir(kept)[0])).st_mtime_ns
        self.assertEqual(p.wait(timeout=20), 0)
        self.assertEqual(os.stat(os.path.join(kept, os.listdir(kept)[0])).st_mtime_ns, before)  # nothing new: not written again
        # One that only reads them (a machine with a GPU) has them, and keeps nothing.
        fresh()
        self.env["PV_SYSTEM_READ"] = "1"
        p = serve()
        self.sh(f"cat {root}/bin/tool; echo x > {root}/bin/here")
        self.assertEqual(p.wait(timeout=20), 0)
        self.assertEqual(os.stat(os.path.join(kept, os.listdir(kept)[0])).st_mtime_ns, before)

    def test_beside_the_users_own(self):
        self.file("sub/a", "")
        self.env["PV_ON"] = "gpu"
        r = self.sh("pwd", cwd=os.path.join(self.work, "sub"))
        self.assertEqual(r["text"], self.work + "/sub\n")
        os.makedirs(self.env["PV_MACHINE"], exist_ok=True)
        with open(os.path.join(self.env["PV_MACHINE"], "until"), "w") as f:
            f.write(str(time.time() + 10))
        self.assertIn("about to reach its time limit", self.ask("run", command="ls")["said"])

    def test_each_tab_is_a_shell_of_its_own(self):
        self.sh("mkdir one two; cd one; X=1")
        self.assertEqual(self.sh("cd two; X=2; pwd", tab=2)["cwd"], self.work + "/two")
        self.assertEqual((self.sh("echo $X; pwd")["text"], self.sh("echo $X; pwd", tab=2)["text"]), (f"1\n{self.work}/one\n", f"2\n{self.work}/two\n"))
        self.file("two/data.csv", "")
        self.assertEqual((self.ask("complete", line="cat d", tab=2)["options"], self.ask("complete", line="cat d")["options"]), (["data.csv"], []))
        both = self.ask("jobs")
        self.assertEqual(([j["tab"] for j in both["jobs"]], both["cwd"], both["tabs"]), ([1, 2, 1, 2], self.work + "/one", [{"tab": 2, "cwd": self.work + "/two"}]))
        # Cleared, it stays as it is, without what it showed; closed, its programs end and it starts again.
        self.ask("clear", tab=1)
        self.assertEqual(([j["tab"] for j in self.ask("jobs")["jobs"]], self.sh("pwd")["text"]), ([2, 2], self.work + "/one\n"))
        on = self.ask("run", command="sleep 60", wait=0, tab=2, tty={"columns": 40, "lines": 9})
        self.ask("clear", tab=2, close=True)
        self.assertEqual(self.ask("poll", job=on["job"], wait=0)["done"]["why"], "stopped")
        now = self.ask("jobs")
        self.assertEqual(([j["tab"] for j in now["jobs"]], now["tabs"], self.sh("echo $X; pwd", tab=2)["text"]), ([1], [], "\n" + self.work + "\n"))
        # Closing the shared one leaves the Assistant's own command going.
        on = self.ask("run", command="sleep 60", wait=0)
        self.ask("clear", tab=1, close=True)
        self.assertIsNone(self.ask("poll", job=on["job"], wait=0)["done"])
        self.assertEqual(self.ask("jobs")["cwd"], self.work)
        self.ask("stop", job=on["job"])

    def test_functions_aliases_and_an_environment_carry_over(self):
        self.sh("python3 -m venv --without-pip env && . env/bin/activate; alias hi='echo hi there'; twice() { echo $1 $1; }; plain='a\nb'")
        self.assertEqual(self.sh('command -v python3; hi; twice x; echo "$plain"')["text"], f"{self.work}/env/bin/python3\nhi there\nx x\na\nb\n")
        self.sh("deactivate")
        self.assertNotIn(self.work, self.sh("command -v python3")["text"])

    def test_the_users_keys_are_never_written_down(self):
        self.env.update(HF_TOKEN="hf_zz", MY_KEY="s3cret", PV_PRIVATE="HF_TOKEN MY_KEY")
        self.sh("export KEPT=yes")
        with open(os.path.join(self.d, "machine", "note-1", "env")) as f:
            kept = f.read()
        self.assertIn("KEPT", kept)
        self.assertNotIn("hf_zz", kept)
        self.assertNotIn("s3cret", kept)

    def test_a_terminal_to_type_in(self):
        tty = {"columns": 61, "lines": 17}
        r = self.sh("python3 -c 'import os,sys; print(sys.stdin.isatty(), os.get_terminal_size()); print(\"hello\", input(\"name? \"))'; cd /tmp; exit 3", tty=tty, wait=2)
        self.assertIsNone(r["done"])
        self.assertTrue(self.ask("type", job=r["job"], text="Ad\u00e9\r")["ok"])
        e = self.ask("poll", job=r["job"], at=0, wait=10)
        while not e["done"]:
            e = self.ask("poll", job=r["job"], at=0, wait=10)
        self.assertIn("True os.terminal_size(columns=61, lines=17)", e["text"])
        self.assertIn("hello Ad\u00e9", e["text"])
        self.assertEqual((e["done"]["exit"], e["cwd"]), (3, "/tmp"))
        self.assertEqual(self.ask("jobs")["jobs"][-1]["columns"], 61)
        # Ctrl+C, as in any terminal; and one without a terminal can't be typed to.
        r = self.sh("sleep 50", tty=tty, wait=1)
        self.ask("type", job=r["job"], text="\u0003")
        self.assertEqual(self.ask("poll", job=r["job"], wait=10)["done"]["exit"], 130)
        r = self.sh("sleep 3", wait=0)
        self.assertFalse(self.ask("type", job=r["job"], text="x")["ok"])

    def test_tab_and_a_new_size(self):
        self.sh("mkdir -p 'my data' src && touch src/main.py src/make.sh 'my data/a.csv'; alias zzgo=ls; zzfun() { :; }; ZZVAR=1")
        tab = lambda line: self.ask("complete", line=line)
        self.assertEqual((tab("cat src/ma")["word"], tab("cat src/ma")["options"]), ("src/ma", ["src/main.py", "src/make.sh"]))
        self.assertEqual(tab("cd s")["options"], ["src/"])
        self.assertEqual(tab("ls my")["options"], ["my\\ data/"])
        self.assertEqual((tab("ls my\\ data/a")["word"], tab("ls my\\ data/a")["options"]), ("my\\ data/a", ["my\\ data/a.csv"]))
        self.assertEqual(tab("cd src && zz")["options"], ["zzfun", "zzgo"])
        self.assertEqual(tab("echo $ZZ")["options"], ["$ZZVAR"])
        self.assertIn("checkout", tab("git ch")["options"])
        self.assertEqual(self.sh("pwd; type zzgo")["done"]["exit"], 0)
        r = self.sh("python3 -c 'import os,signal,time\nsignal.signal(signal.SIGWINCH, lambda *a: print(os.get_terminal_size(), flush=True))\ntime.sleep(3)'", tty={"columns": 80, "lines": 24}, wait=1)
        self.ask("type", job=r["job"], text="\x1b[8;12;44t")
        end = self.ask("poll", job=r["job"], at=0, wait=10)
        self.assertIn("columns=44, lines=12", end["text"])

    def test_much_typed_at_once_arrives_whole(self):
        r = self.sh("python3 -c 'import sys,tty; tty.setraw(0); n=0\nwhile n<30000: n+=len(sys.stdin.buffer.read1(999))\nprint(n)'", tty={"columns": 80, "lines": 24}, wait=1)
        self.ask("type", job=r["job"], text="x" * 30000)
        self.assertIn("30000", self.ask("poll", job=r["job"], at=0, wait=10)["text"])

    def test_what_is_installed_lasts(self):
        self.env["PV_ENVS"] = os.path.join(self.d, "envs")
        at = os.path.join(self.d, "envs", "note-1")
        self.assertEqual(self.sh("command -v pip python3; echo ~; pip --version >/dev/null && python3 -c 'import sys; print(sys.prefix)'")["text"], f"{at}/py/bin/pip\n{at}/py/bin/python3\n{at}/home\n{at}/py\n")

    def test_a_program_from_npm_comes_before_pips_of_the_same_name(self):
        self.env["PV_ENVS"] = os.path.join(self.d, "envs")
        self.assertEqual(self.sh("""for d in "$VIRTUAL_ENV" "$NPM_CONFIG_PREFIX"; do mkdir -p "$d/bin"; printf '#!/bin/sh\\necho %s "$@"\\n' "${d##*/}" > "$d/bin/codex"; chmod +x "$d/bin/codex"; done; codex --version""")["text"], "npm --version\n")
        # A shell kept from when pip's came first, and a phone keyboard's large first letter.
        self.sh('export PATH="$VIRTUAL_ENV/bin:$NPM_CONFIG_PREFIX/bin:/usr/bin:/bin"')
        self.assertEqual(self.sh("Codex --version 'a b'")["text"], "npm --version a b\n")
        self.assertEqual(self.sh("nosuch")["text"], "bash: nosuch: command not found\n")

    def test_the_first_command_starts_in_the_workspace(self):
        self.assertEqual(self.sh("pwd")["text"], self.work + "\n")

    def test_each_note_has_its_own_shell_and_files(self):
        self.sh("mkdir x; cd x; export A=1; echo secret > f")
        self.env["HF_TOKEN"] = "hf_zz"
        other = self.sh('pwd; echo "[$A]"; ls', space="note-2")
        self.assertEqual(other["text"], os.path.join(self.d, "work", "note-2") + "\n[]\n")
        self.assertFalse(self.ask("run", space="../note-1", command="ls")["ok"])
        self.assertFalse(self.ask("run", space=None, command="ls")["ok"])
        self.sh("true")
        with open(os.path.join(self.d, "machine", "note-1", "env")) as f:
            self.assertNotIn("hf_zz", f.read())

    def test_storage_is_read_again_only_when_no_job_has_files_open(self):
        self.assertTrue(self.ask("settle")["free"])
        r = self.sh("sleep 30", wait=0)
        self.assertFalse(self.ask("settle", space="note-2")["free"])
        self.ask("stop", job=r["job"])
        self.assertTrue(self.ask("settle")["free"])

    def test_the_terminal_shows_every_command_without_keeping_it_awake(self):
        self.assertEqual(self.ask("jobs")["jobs"], [])
        self.sh("echo hi; exit 4")
        r = self.sh("printf 'é%.0s' $(seq 9000); sleep 30", wait=1)
        before = os.path.getmtime(os.path.join(self.d, "machine", "alive"))
        time.sleep(0.05)
        j = self.ask("jobs")
        self.assertEqual(os.path.getmtime(os.path.join(self.d, "machine", "alive")), before)
        self.assertEqual([(x["job"], x["text"][-4:], x["cut"], x["done"] and x["done"]["exit"]) for x in j["jobs"]], [("1", "hi\n", False, 4), ("2", "éééé", True, None)])
        self.ask("stop", job=r["job"])

    def test_one_that_never_pauses_is_seen_as_it_goes(self):
        r = self.sh("while :; do printf .; sleep 0.01; done", wait=1, tty={"columns": 61, "lines": 17})
        began = time.time()
        self.assertTrue(self.ask("poll", job=r["job"], at=r["at"], wait=8)["text"])
        self.assertLess(time.time() - began, 3)
        self.ask("stop", job=r["job"])

    def test_a_whole_screen_program_is_known_as_one_later(self):
        r = self.sh("printf '\\033[?1049h\\033[?2004h\\033[?1000;1006h\\033[?25l\\033[?25h'; for i in $(seq 3000); do printf '\\033[Hé%s' $i; done; sleep 30", wait=2, tty={"columns": 61, "lines": 17})
        j = self.ask("jobs")["jobs"][-1]
        self.assertEqual((j["cut"], j["text"].split("é")[0], j["text"][-5:]), (True, "\x1b[?1049h\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[H", "é3000"))
        self.ask("stop", job=r["job"])

    def test_a_program_is_answered_at_once_as_a_terminal_would(self):
        """What it is, what it can, its size and colours; where the cursor is, only the screen knows."""
        self.file("ask.py", """
import os, select, sys, time, tty
tty.setraw(0)
def ask(q):
    for part in q: os.write(1, part.encode()); time.sleep(0.15 if len(q) > 1 else 0)
    got = b""
    while select.select([0], [], [], 0.6 if not got else 0.1)[0]: got += os.read(0, 999)
    return got.decode().replace(chr(27), "^")
E = chr(27)
open("said", "w").write(repr([ask(q) for q in [[E+"[c"], [E+"[>c"], [E+"[?2026$p"+E+"[?9$p"], [E+"[18t"], [E+"]11;?"+E+chr(92)], [E+"[?20", "04$p"], [E+"[6n"], [E+"[5n"]]]))
""")
        r = self.sh("python3 ask.py", tty={"columns": 61, "lines": 17, "light": True})
        while not r["done"]:
            r = self.ask("poll", job="1", at=r["at"], wait=5)
        self.assertEqual(eval(self.file("said")), ["^[?1;2c", "^[>0;277;0c", "^[?2026;2$y^[?9;0$y", "^[8;17;61t", "^]11;rgb:e3e3/e9e9/ecec^\\", "^[?2004;2$y", "", "^[0n"])

    def test_a_long_job_is_read_as_it_grows(self):
        r = self.sh("echo one; sleep 3; echo two", wait=10)
        self.assertEqual((r["text"], r["done"], r["running"]), ("one\n", None, [r["job"]]))
        r2 = self.ask("poll", job=r["job"], at=r["at"], wait=10)
        self.assertEqual((r2["text"], r2["done"]["exit"]), ("two\n", 0))

    def test_stop_ends_everything_it_started(self):
        r = self.sh("trap '' TERM; (trap '' TERM; sleep 61) & echo up; sleep 62", wait=2)
        s = self.ask("stop", job=r["job"])
        self.assertEqual(s["done"]["why"], "stopped")
        self.assertEqual(subprocess.run(["pgrep", "-fx", "sleep 6[12]"], capture_output=True).stdout, b"")
        self.assertEqual(self.sh("sleep 63", limit=1)["done"]["why"], "limit")

    def test_output_arrives_whole(self):
        r = self.sh("python3 -c \"print('é🎉' * 30000)\"")
        got, n = r["text"], 0
        while not r["done"] and n < 20:
            r = self.ask("poll", job=r["job"], at=r["at"], wait=5)
            got += r["text"]
            n += 1
        self.assertEqual(got, "é🎉" * 30000 + "\n")
        self.assertEqual(self.sh("cat")["done"]["exit"], 0)  # nothing to read: it ends

    def test_a_server_left_running_doesnt_hold_the_shell(self):
        r = self.sh("nohup sleep 4 >/dev/null 2>&1 & echo started")
        self.assertEqual((r["text"], r["done"]["exit"]), ("started\n", 0))

    def test_files(self):
        w = self.ask("write", path="src/a.py", text="x = 1\ny = 1\n")
        self.assertEqual((w["made"], w["lines"]), (True, 2))
        self.assertEqual(self.ask("read", path="src/a.py")["text"], "1\tx = 1\n2\ty = 1")
        e = self.ask("edit", path="src/a.py", find="y = 1", replace="y = 2")
        self.assertEqual((e["line"], self.file("src/a.py")), (2, "x = 1\ny = 2\n"))
        self.assertIn("isn't in", self.ask("edit", path="src/a.py", find="z", replace="")["said"])
        self.assertIn("2 times", self.ask("edit", path="src/a.py", find=" = ", replace="=")["said"])
        self.assertEqual(self.ask("edit", path="src/a.py", find=" = ", replace="=", all=True)["count"], 2)
        self.assertIn("Did you mean a.py", self.ask("read", path="src/A.PY")["said"])
        with open(os.path.join(self.work, "w.txt"), "wb") as f:
            f.write(b"a\r\nb\r\n\xff")
        self.ask("edit", path="w.txt", find="a\nb", replace="a\nc")
        with open(os.path.join(self.work, "w.txt"), "rb") as f:
            self.assertEqual(f.read(), b"a\r\nc\r\n\xff")  # its line ends and odd bytes stay
        self.file("long.txt", "\n".join(f"line {i}" for i in range(5000)))
        r = self.ask("read", path="long.txt")
        nxt = int(r["text"].rsplit("line ", 1)[1].rstrip("."))
        self.assertTrue(self.ask("read", path="long.txt", line=nxt)["text"].startswith(f"{nxt}\tline {nxt - 1}\n"))

    def test_undo_takes_back_whatever_did_it(self):
        self.file("a.txt", "one")
        self.file("d/b.txt", "b")
        self.file(".gitignore", "secret.txt\n")
        self.file("secret.txt", "s")
        self.sh("git init -q . && git add -A && git -c user.name=u -c user.email=u@x commit -qm mine && chmod +x a.txt")
        head = self.sh("git rev-parse HEAD; git status --short -- ':!node_modules' | wc -l")["text"]
        m = self.ask("mark", label="before")["mark"]
        self.assertEqual(self.ask("diff", mark=m)["count"], 0)
        self.sh("echo two > a.txt; rm -r d; rm secret.txt; mkdir -p n/m node_modules/x; echo new > 'n/m/é .txt'; echo k > node_modules/x/i.js")
        d = self.ask("diff", mark=m)
        self.assertEqual(sorted((f["kind"], f["path"]) for f in d["files"]), [("added", "n/m/é .txt"), ("changed", "a.txt"), ("deleted", "d/b.txt"), ("deleted", "secret.txt")])
        self.assertIn("-one", d["text"])
        self.assertEqual(self.ask("undo", mark=m)["count"], 4)
        self.assertEqual((self.file("a.txt"), self.file("d/b.txt"), self.file("secret.txt"), os.path.exists(os.path.join(self.work, "n"))), ("one", "b", "s", False))
        self.assertTrue(os.access(os.path.join(self.work, "a.txt"), os.X_OK))
        self.assertTrue(os.path.exists(os.path.join(self.work, "node_modules/x/i.js")))
        self.assertEqual(self.sh("git rev-parse HEAD; git status --short -- ':!node_modules' | wc -l")["text"], head)  # the user's own git is untouched
        self.assertFalse(self.ask("undo", mark="0" * 40)["ok"])

    def test_a_command_says_what_it_changed_and_only_that_is_undone(self):
        self.file("mine.txt", "1")
        m = self.ask("mark")["mark"]
        self.assertEqual(self.sh("ls", mark=m)["files"], [])
        self.assertEqual(self.sh("echo x > agent.txt", mark=m)["files"], [{"path": "agent.txt", "kind": "added"}])
        self.file("mine.txt", "2")
        self.assertEqual(self.ask("undo", mark=m, only=["agent.txt"])["count"], 1)
        self.assertEqual((self.file("mine.txt"), os.path.exists(os.path.join(self.work, "agent.txt"))), ("2", False))

    def test_a_page_a_program_opens_is_told_to_the_terminal(self):
        # As a program finds it (gh, Python's webbrowser): a file on PATH that may be run.
        s = subprocess.Popen([sys.executable, PROGRAM, "serve"], env=self.env, cwd=self.d)
        self.addCleanup(s.kill)
        until = time.time() + 10
        while not os.path.exists(os.path.join(self.d, "machine", "tools", "on")) and time.time() < until:
            time.sleep(0.05)
        r = self.sh("python3 -c 'import shutil,subprocess; subprocess.run([shutil.which(\"open\"), \"https://github.com/login/device\"])'", tty={"columns": 61, "lines": 17})
        self.assertIn("\x1b]777;open;https://github.com/login/device\x07", r["text"])

    def test_what_the_user_runs_reaches_github_with_their_own_sign_in(self):
        gate = '[init]\n\tdefaultBranch = main\n[url "https://gate/"]\n\tinsteadOf = https://github.com/\n[http "https://gate/"]\n\textraHeader = "t: 1"\n[user]\n\tname = Ada\n'
        mine = gate.replace("//gate/", "//own/")
        home, etc = os.path.join(self.d, "home"), os.path.join(self.d, "etc")
        os.makedirs(home), os.makedirs(etc)
        self.env.update(PV_GITCONFIG=os.path.join(etc, "gitconfig"), GIT_CONFIG_SYSTEM=os.path.join(etc, "gitconfig"), PV_ETC=etc, HOME=home)
        where = lambda **kw: self.sh("git init -q r 2>/dev/null; git -C r ls-remote --get-url https://github.com/a/b; git config user.name", git=gate, **kw)["text"].split()  # noqa: E731
        tty = {"columns": 61, "lines": 17}
        self.assertEqual(where(tty=tty, own=mine), ["https://own/a/b", "Ada"])  # not signed in here
        os.makedirs(home + "/.config/gh")
        with open(home + "/.config/gh/hosts.yml", "w") as f:
            f.write("github.com:\n")
        self.assertEqual(where(tty=tty, own=mine), ["https://github.com/a/b", "Ada"])
        self.assertIn("!gh auth git-credential", self.sh("git config --get-all credential.https://github.com.helper", git=gate, tty=tty, own=mine)["text"])
        # The Assistant's, in the same shell after it: the gate still asks the user.
        self.assertEqual((where(tty=tty), where()), (["https://gate/a/b", "Ada"],) * 2)

    def test_programs_find_only_their_own_settings(self):
        etc = os.path.join(self.d, "etc")
        self.env["PV_ETC"], tty = etc, {"columns": 61, "lines": 17}
        def put(name, text):
            os.makedirs(os.path.dirname(os.path.join(etc, name)), exist_ok=True)
            with open(os.path.join(etc, name), "w") as f:
                f.write(text)
        os.makedirs(etc)
        self.sh("true", tty=tty)
        self.assertEqual(os.listdir(etc), [])
        # What an earlier version wrote goes; the user's own stays.
        put("a/config.toml", "# Kept by Pervestiga. An older one\n")
        put("b/CLAUDE.md", "<!-- Kept by Pervestiga. -->\nwords\n")
        put("c/config.toml", "mine = 1\n")
        self.sh("true", tty=tty)
        self.assertEqual(os.listdir(etc), ["c"])

    def test_only_debians_tools_come_by_themselves(self):
        at = os.path.join(self.d, "tools")
        os.makedirs(at)
        os.symlink(".get", os.path.join(at, "old"))  # a name an earlier version had
        with open(os.path.join(at, "sudo"), "w") as f:
            f.write("ours")
        get = os.path.join(os.path.dirname(PROGRAM), "pv_get.sh")
        subprocess.run(["bash", get, "--setup", at], check=True)
        names = set(os.listdir(at))
        self.assertTrue({"git", "node", "rg", "sudo", ".open", ".get"} <= names)
        self.assertFalse({"old", "claude", "codex", "modal"} & names)
        with open(get) as f:
            text = f.read()
        known = set(re.search(r'NAMES="([^"]+)"', text)[1].split())
        self.assertEqual(known, names - {"sudo", ".open", ".get"})
        # Every name leads to a package.
        of = text[text.index("of() {"):text.index("NAMES=")]
        lost = subprocess.run(["bash", "-c", of + 'for n in "$@"; do of "$n" >/dev/null || echo "$n"; done', "-", *known], capture_output=True, text=True, check=True).stdout
        self.assertEqual(lost, "")

    def test_debian_has_a_second_server(self):
        apt = os.path.join(self.d, "apt")
        sources = os.path.join(apt, "sources.list.d", "debian.sources")
        os.makedirs(os.path.dirname(sources))
        with open(os.path.join(os.path.dirname(PROGRAM), "pv_get.sh")) as f:
            text = f.read()
        servers = text[text.index("servers() {"):text.index("lists() {")].replace("ask=/usr/lib/apt/apt-helper", 'ask="$PV_ASK"')

        def run(ask):
            subprocess.run(["bash", "-uc", servers + "servers"], env={**os.environ, "PV_APT": apt, "PV_ASK": ask}, check=True)

        own = "Types: deb\nURIs: https://debian.example.org/debian\n"
        with open(sources, "w") as f:
            f.write(own)
        run("/bin/true")
        with open(sources) as f:
            self.assertEqual(f.read(), own)  # someone's own choice of servers is theirs
        with open(sources, "w") as f:
            f.write("Types: deb\nURIs: http://deb.debian.org/debian\n\nTypes: deb\nURIs: http://deb.debian.org/debian-security\n")
        # The one that answers comes first, also the next time, when the sources name the list of servers.
        for ask, order in (("/bin/true", ["deb", "cdn-aws.deb"]), ("/bin/false", ["cdn-aws.deb", "deb"]), ("/bin/true", ["deb", "cdn-aws.deb"])):
            run(ask)
            with open(sources) as f:
                self.assertEqual(re.findall("URIs: (.*)", f.read()), [f"mirror+file:{apt}/mirrors/{d}.list" for d in ("debian", "debian-security")])
            with open(os.path.join(apt, "mirrors", "debian-security.list")) as f:
                self.assertEqual(f.read(), "".join(f"http://{h}.debian.org/debian-security\tpriority:{n}\n" for n, h in enumerate(order, 1)))

    def test_half_of_debians_lists_isnt_taken_for_all_of_them(self):
        # A Debian of our own: its second list comes only from the [comes]-th time on, and git needs it.
        bin_, lists, at = (os.path.join(self.d, n) for n in ("bin", "lists", "tools"))
        for d in (bin_, lists):
            os.makedirs(d)
        with open(os.path.join(bin_, "apt-get"), "w") as f:
            f.write(f"""#!/bin/bash
echo "$1" >> {self.d}/log
if [ "$1" = update ]; then
  touch {lists}/main_Packages
  [ $(grep -c update {self.d}/log) -ge $(cat {self.d}/comes) ] && touch {lists}/security_Packages || {{ echo "E: Failed to fetch security: 503" >&2; exit 100; }}
elif [ -e {lists}/security_Packages ]; then printf '#!/bin/sh\\necho real git\\n' > {bin_}/git; chmod +x {bin_}/git
else echo "Reached two conflicting decisions" >&2; exit 100; fi
""")
        os.chmod(os.path.join(bin_, "apt-get"), 0o755)
        subprocess.run(["bash", os.path.join(os.path.dirname(PROGRAM), "pv_get.sh"), "--setup", at], check=True)
        plain = os.path.join(self.d, "plain")  # this machine's own programs, without its git
        os.makedirs(plain)
        for n in ("bash", "sh", "cat", "grep", "find", "touch", "chmod", "mktemp", "flock", "readlink", "dirname", "tail", "rm", "sleep"):
            os.symlink(shutil.which(n), os.path.join(plain, n))

        def git(comes):
            with open(os.path.join(self.d, "comes"), "w") as f:
                f.write(str(comes))
            open(os.path.join(self.d, "log"), "w").close()
            r = subprocess.run([os.path.join(at, "git")], env={"PATH": f"{bin_}:{plain}:{at}", "PV_LISTS": lists, "PV_WAIT": "0", "PV_APT": self.d}, capture_output=True, text=True)
            with open(os.path.join(self.d, "log")) as f:
                return r, f.read().split()

        r, did = git(9)
        self.assertEqual((r.returncode, did), (127, ["update", "install"] * 2))
        self.assertIn("most likely why:\nE: Failed to fetch security: 503\nTry again in a few minutes", r.stderr)
        # The next time they are asked for again, not taken as they are for a week.
        r, did = git(2)
        self.assertEqual((r.stdout, did), ("real git\n", ["update", "install"] * 2), r.stderr)
        # All there: nothing more is asked for.
        os.remove(os.path.join(bin_, "git"))
        self.assertEqual(git(1)[1], ["install"])

    def test_a_program_goes_on_through_an_update_and_one_of_a_machine_gone_is_over(self):
        mine = os.path.join(self.d, "opt")
        os.makedirs(mine)
        for name in ("pv_machine.py", "pv_shell.sh", "pv_complete.sh", "pv_get.sh", "pv_gh.py"):
            shutil.copy(os.path.join(os.path.dirname(PROGRAM), name), mine)
        s = subprocess.Popen([sys.executable, os.path.join(mine, "pv_machine.py"), "serve"], env=self.env, cwd=self.d)
        self.addCleanup(s.kill)
        time.sleep(1)
        got = os.path.join(self.env["PV_MACHINE"], "tools", ".get")
        job = self.sh("read x; echo got $x", wait=0, tty={"columns": 60, "lines": 10})["job"]
        with open(os.path.join(mine, "pv_get.sh"), "a") as f:
            f.write("# newer\n")
        subprocess.run([sys.executable, os.path.join(mine, "pv_machine.py"), "update"], env=self.env, check=True)
        self.assertTrue(open(got).read().endswith("# newer\n"))  # noqa: SIM115
        self.assertTrue(os.access(os.path.join(self.env["PV_MACHINE"], "tools", ".open", "gh"), os.X_OK))
        self.ask("type", job=job, text="it\r")
        self.assertIn("got it", self.ask("poll", job=job, at=0, wait=5)["text"] + self.ask("poll", job=job, at=4, wait=5)["text"])
        # Read from before, and not here: it ended with its machine. One never read from is only a wrong number.
        self.assertEqual(self.ask("poll", job="99", at=120, wait=5)["done"], {"exit": None, "why": "restarted", "seconds": 0})
        self.assertFalse(self.ask("poll", job="99", at=0)["ok"])

    def test_it_sleeps_when_nothing_happens_but_not_during_a_job(self):
        s = subprocess.Popen([sys.executable, PROGRAM, "serve"], env=self.env, cwd=self.d)
        self.addCleanup(s.kill)
        self.sh("sleep 5", wait=0)
        time.sleep(4)
        self.assertIsNone(s.poll())
        s.wait(timeout=12)


if __name__ == "__main__":
    unittest.main()
