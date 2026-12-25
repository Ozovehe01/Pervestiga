"""The workspace's cloud machine, from the inside: one shell that lasts.

lib/server/machine.ts starts a Modal machine with `serve` as its command and asks it things with
`ask` (a JSON request on its input; the answer is one JSON line). The Assistant's shell and the user's own
terminal are the same one: its folder and exported variables carry over from command to command, jobs go
on after the request that started them, and their output is read as it grows.

    run    {command, wait, limit, mark, tty} start a command; its first output within `wait` seconds, and once
                                        it is over the files changed since `mark`. tty {columns, lines}: in a terminal
    type   {job, text}                  keys for a command in a terminal, as a keyboard sends them; ESC[8;lines;columns t: its new size
    poll   {job, at, wait}              more of a job's output, from byte `at`
    jobs   {}                           the last commands and how each stands (doesn't keep it awake)
    clear  {tab, close}                 what ended there isn't shown again; closed, its programs end and it is as new
    complete {line, tab}                what Tab offers for a line being typed
    stop   {job}                        end a job and everything it started
    read   {path, line}                 a text file, as numbered lines
    write  {path, text}  edit {path, find, replace, all}
    mark   {label}       undo {mark, only}  keep every file as it is now; put them back
    diff   {mark}                       what changed since
    settle {}                           save now; whether the storage may be read again, and how long this machine has left
Each request names its `space`: the note. `tab`, with run, complete and clear: which of its terminals, each a shell
with a folder and variables of its own; 1, when it isn't said, is the Assistant's too.

A user has one machine, and others beside it when they ask: one with a GPU, or a separate one by name (PV_ON).
What is installed outside the storage (apt-get, /usr/local, /opt, /etc) is kept there too, and put back when a
machine starts again (keep, put_back).
"""
import contextlib
import errno
import fcntl
import hashlib
import io
import json
import mmap
import os
import pty
import re
import select
import shutil
import signal
import stat
import struct
import subprocess
import sys
import tarfile
import tempfile
import termios
import time

# One machine per user; each note has a folder, a shell and jobs of its own in it (enter).
WORKS = os.environ.get("PV_WORK", "/lab/work")
ROOT = os.environ.get("PV_MACHINE", "/tmp/pv-machine")
KEEPS = os.environ.get("PV_KEPT", "/lab/.kept")
VOLUME = os.environ.get("PV_VOLUME", "")
# git's settings for every command here, sent with each (lib/server/github.ts); "" keeps the machine's own.
GITCONFIG = os.environ.get("PV_GITCONFIG", "")
WORK, HOME, KEPT, JOBS = WORKS, ROOT, KEEPS, os.path.join(ROOT, "jobs")
ALIVE = os.path.join(ROOT, "alive")
IDLE = int(os.environ.get("PV_IDLE", "600"))
CHUNK = 60_000
MAX_OUT = 50 * 1024 * 1024
MAX_FILE = 8 * 1024 * 1024
PAGE = 9_000
SHOWN_JOBS = 40
KEPT_JOBS = 200
TAIL = 12_000
LEFT_OUT = [".git/", "node_modules/", ".venv/", "venv/", "__pycache__/", ".cache/", ".next/", ".ipynb_checkpoints/", "target/", "*.pyc"]

# Next to this program (lib/server/machine.ts puts them there): the lasting shell, and the commands that install themselves.
HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.path.join(HERE, "pv_shell.sh")
COMPLETE = os.path.join(HERE, "pv_complete.sh")
GET = os.path.join(HERE, "pv_get.sh")
GH = os.path.join(HERE, "pv_gh.py")
TOOLS = os.path.join(ROOT, "tools")
# What is installed for a note stays in the user's storage: pip's and npm's packages, and the home folder's settings and sign-ins.
ENVS = os.environ.get("PV_ENVS", "")
# Which machine this is: "" the user's own, "gpu", or a separate one's name. The first has no word for itself.
ON = os.environ.get("PV_ON", "")
# How long it lives in all, in seconds: its provider ends it then, whatever it is doing.
LIFE = int(os.environ.get("PV_LIFE", "0"))
# Where the system's own changes are kept, whether this machine keeps its own, and the folders looked at for them.
SYSTEM = os.environ.get("PV_SYSTEM", "")
# Every file of the system as it was made, listed when its image was built (server-languages.ts machineLayers).
LISTED = os.environ.get("PV_LISTED", "/opt/pv.system")
KEEPS_SYSTEM = os.environ.get("PV_SYSTEM_READ", "") != "1"
ROOTS = os.environ.get("PV_ROOTS", "/usr:/etc:/opt:/var:/srv:/root:/home").split(":")
NOT_KEPT = ("/opt/pv", "/opt/pv.system", "/var/cache", "/var/log", "/var/tmp", "/var/run", "/var/lib/apt/lists", "/etc/hosts", "/etc/hostname", "/etc/resolv.conf", "/etc/mtab", "/etc/gitconfig", "/root/.cache")
SYSTEM_MOST = 20 * 1024**3


class Said(Exception):
    """An answer in words for whoever asked."""


def enter(space):
    """The note's own part of the machine."""
    global WORK, HOME, KEPT, JOBS
    if not isinstance(space, str) or not space or not all(c.isalnum() or c == "-" for c in space):
        raise Said("The machine doesn't know that note.")
    WORK, HOME, KEPT = (os.path.join(d, space) for d in (WORKS, ROOT, KEEPS))
    JOBS = os.path.join(HOME, "jobs")
    os.makedirs(WORK, exist_ok=True)
    os.makedirs(HOME, exist_ok=True)


def share():
    """What was written reaches the user's storage now, so a cell that runs next finds it."""
    if VOLUME:
        try:
            subprocess.run(["sync", VOLUME], capture_output=True, timeout=30)
        except (OSError, subprocess.TimeoutExpired):
            pass  # it is saved every few seconds anyway


def put(path, text):
    with open(path + ".part", "w") as f:
        f.write(text)
    os.replace(path + ".part", path)


def shell_of(tab):
    """Where one terminal of the note keeps its folder and variables."""
    return HOME if tab == 1 else os.path.join(HOME, "tabs", str(int(tab)))


def tab_of(d):
    return int(text_of(os.path.join(d, "tab"), "1"))


def cwd_of(tab):
    return text_of(os.path.join(shell_of(tab), "cwd"), WORK).strip()


def text_of(path, default=""):
    try:
        with open(path) as f:
            return f.read()
    except OSError:
        return default


def alive():
    os.makedirs(ROOT, exist_ok=True)
    with open(ALIVE, "a"):
        os.utime(ALIVE)


def left():
    """Seconds this machine still has; None when nobody said."""
    until = text_of(os.path.join(ROOT, "until"))
    return max(0, int(float(until) - time.time())) if until else None


# ------------------------------------------------------------------ what is installed, kept while the machine sleeps


def system():
    """Every file of the system, with what tells whether it changed: its size and time, or where a link points."""
    out, stack = {}, [r for r in ROOTS if os.path.isdir(r) and not os.path.islink(r)]
    mounts = {r: os.lstat(r).st_dev for r in stack}
    dev = set(mounts.values())
    while stack:
        try:
            entries = list(os.scandir(stack.pop()))
        except OSError:
            continue
        for e in entries:
            if e.path in NOT_KEPT or e.name == "__pycache__":
                continue
            try:
                s = e.stat(follow_symlinks=False)
            except OSError:
                continue
            if e.is_dir(follow_symlinks=False):
                if s.st_dev in dev:
                    stack.append(e.path)
            elif e.is_symlink():
                try:
                    out[e.path] = os.readlink(e.path)
                except OSError:
                    pass
            elif e.is_file(follow_symlinks=False):
                out[e.path] = (s.st_size, int(s.st_mtime))
    return out


def as_made():
    """The system before anything was installed on it."""
    try:
        with open(LISTED, encoding="utf-8", errors="surrogateescape") as f:
            rows = [r.rstrip("\n").split(" ", 3) for r in f]
    except FileNotFoundError:
        return system()
    out = {}
    for kind, size, at, p in (r for r in rows if len(r) == 4):
        p, _, link = p.partition("\t")
        if "/__pycache__/" not in p and not any(p == n or p.startswith(n + "/") for n in NOT_KEPT):
            out[p] = link if kind == "l" else (int(size), int(at))
    return out


def fits():
    """What the kept changes belong to: this system as it was made. Another one's packages would break it."""
    h = hashlib.sha256(sys.version.encode())
    for p in ("/var/lib/dpkg/status", "/etc/os-release"):
        h.update(text_of(p).encode("utf-8", "replace"))
    return h.hexdigest()[:12]


def put_back(kept):
    """What was installed the last time, back where it was. Returns what that is, as keep does."""
    had = None
    try:
        with tarfile.open(kept) as t:
            t.extraction_filter = tarfile.fully_trusted_filter  # the user's own files, on the user's own machine
            for m in t:
                if m.name == ".gone":
                    said = json.load(t.extractfile(m))
                    had = {p: v if isinstance(v, str) else tuple(v) for p, v in said["new"].items()}, said["gone"]
                    for p in had[1]:
                        if os.path.lexists(p):
                            os.remove(p)
                    continue
                try:
                    p = "/" + m.name
                    if os.path.lexists(p) and not (os.path.isdir(p) and not os.path.islink(p)):
                        os.remove(p)
                    t.extract(m, "/", numeric_owner=True)
                except OSError as e:
                    print("not put back:", m.name, e, file=sys.stderr)
    except FileNotFoundError:
        pass
    except (OSError, tarfile.TarError, ValueError) as e:
        print("what was installed wasn't put back:", e, file=sys.stderr)
    return had


def keep(first, kept, last):
    """The system's changes since it was made, in the user's storage. Returns what they were, to do it only when they differ."""
    now = system()
    new = {p: v for p, v in now.items() if first.get(p) != v}
    gone = [p for p in first if p not in now]
    if (new, gone) == last or not (new or gone or last):
        return new, gone
    if sum(v[0] for v in new.values() if isinstance(v, tuple)) > SYSTEM_MOST:
        print("what was installed is too large to keep", file=sys.stderr)
        return new, gone
    os.makedirs(os.path.dirname(kept), exist_ok=True)
    part = kept + ".part"
    with tarfile.open(part, "w") as t:
        said = json.dumps({"new": new, "gone": gone}).encode()
        info = tarfile.TarInfo(".gone")
        info.size = len(said)
        t.addfile(info, io.BytesIO(said))
        for p in sorted(new):
            try:
                t.add(p, recursive=False)
            except OSError:
                pass  # gone or changed while it was read: the next time has it
    os.replace(part, kept)
    for other in os.listdir(os.path.dirname(kept)):
        if other.endswith(".tar") and other != os.path.basename(kept):
            os.remove(os.path.join(os.path.dirname(kept), other))
    share()
    return new, gone


def ready(patience=100):
    """Waits until the machine has put back what was installed."""
    until = time.time() + patience
    while SYSTEM and not os.path.exists(os.path.join(ROOT, "ready")):
        if time.time() > until:
            raise Said("Restoring installed packages. Try again in a moment.")
        time.sleep(0.05)


# ------------------------------------------------------------------ jobs


def job_dir(job):
    if not isinstance(job, str) or not job.isalnum():
        raise Said("There is no such job.")
    d = os.path.join(JOBS, job)
    if not os.path.isdir(d):
        raise Said(f"Job {job} isn't on this machine. If it was running, it ended when the machine restarted.")
    return d


def busy():
    """Whether a job of any note is going."""
    notes = os.listdir(ROOT) if os.path.isdir(ROOT) else []
    for jobs in (os.path.join(ROOT, n, "jobs") for n in notes):
        for j in os.listdir(jobs) if os.path.isdir(jobs) else []:
            if not os.path.exists(os.path.join(jobs, j, "end")):
                return True
    return False


def running():
    out = []
    for j in os.listdir(JOBS) if os.path.isdir(JOBS) else []:
        if not os.path.exists(os.path.join(JOBS, j, "end")):
            out.append(j)
    return out


def lasting():
    """The note's own Python environment, npm folder and home in the user's storage, made the first time."""
    if not ENVS:
        return {}
    at = os.path.join(os.path.abspath(ENVS), os.path.basename(WORK))
    py, home = os.path.join(at, "py"), os.path.join(at, "home")
    os.makedirs(home, exist_ok=True)
    pip = os.path.join(py, "bin", "pip")
    if not os.path.exists(pip):
        # On top of the machine's own packages; without a pip of its own, which would be a second copy.
        subprocess.run([sys.executable, "-m", "venv", "--system-site-packages", "--without-pip", py], capture_output=True, timeout=120, check=False)
        for name in ("pip3", "pip") if os.path.isdir(os.path.dirname(pip)) else ():
            put(os.path.join(py, "bin", name), f'#!/bin/sh\nexec "{py}/bin/python3" -m pip "$@"\n')
            os.chmod(os.path.join(py, "bin", name), 0o755)
    return {"HOME": home, "VIRTUAL_ENV": py, "NPM_CONFIG_PREFIX": os.path.join(at, "npm"), "XDG_CACHE_HOME": "/tmp/cache", "PIP_CACHE_DIR": "/tmp/cache/pip", "NPM_CONFIG_CACHE": "/tmp/cache/npm",
            # npm's first: only what was asked for by name is there, where pip may have another program of the same name.
            "PATH": ":".join([os.path.join(at, "npm", "bin"), os.path.join(py, "bin"), os.path.join(home, ".local", "bin"), os.environ.get("PATH", os.defpath)])}


def surroundings(d, tty, tab=1):
    env = {**os.environ, **lasting(), "PV_HOME": shell_of(tab), "PV_RUN": d, "PV_WORKDIR": WORK, "TERM": "xterm-256color", "PAGER": "cat", "GIT_PAGER": "cat", "PYTHONUNBUFFERED": "1",
           # The storage is a disk of its own; without this git says more about that than about there being no repository.
           "GIT_DISCOVERY_ACROSS_FILESYSTEM": "1",
           # A file changed and run again within a second would run its old compiled copy (same time, same size).
           "PYTHONDONTWRITEBYTECODE": "1", "PIP_DISABLE_PIP_VERSION_CHECK": "1", "PIP_ROOT_USER_ACTION": "ignore", "PIP_BREAK_SYSTEM_PACKAGES": "1", "DEBIAN_FRONTEND": "noninteractive"}
    env.update({"GIT_TERMINAL_PROMPT": "1", "COLORTERM": "truecolor", "BROWSER": "open"} if tty else {"GIT_TERMINAL_PROMPT": "0", "CI": "1"})
    if tty:
        env.pop("CI", None)
    if os.path.exists(os.path.join(d, "own")):
        env["PV_OWN"] = "1"
    if os.path.isdir(TOOLS):
        env["PATH"] = env.get("PATH", os.defpath) + ":/usr/games:" + TOOLS
        env["PV_OPEN"] = os.path.join(TOOLS, ".open")
    return env


ASKED = re.compile(rb"\x1b\[(?:([>=]?)0?c|(>)0?q|(5)n|\?(\d+)\$p|(1[48])t)|\x1b\](1[012]);\?(?:\x07|\x1b\\)")
# What the terminal does, of the modes a program can ask about (screen.ts mode()), and its colours: on a dark ground, on a light one.
HAS = {1, 6, 7, 25, 1000, 1002, 1003, 1006, 1007, 1048, 1049, 2004, 2026}
GROUND = (("c9d1d5", "080a0b"), ("0b0d0f", "e3e9ec"))


def answers(raw, tty):
    """What a terminal says back to a program that asks what it is, how large, and its colours. Said here, at once: a program waits a moment for it, and takes what comes later for typing. Where the cursor is, only the screen knows (screen.ts)."""
    out = b""
    for m in ASKED.finditer(raw):
        kind, name, well, mode, size, colour = m.groups()
        if name:
            out += b"\x1bP>|Pervestiga\x1b\\"
        elif well:
            out += b"\x1b[0n"
        elif mode:
            out += b"\x1b[?%s;%d$y" % (mode, 2 if int(mode) in HAS else 0)
        elif size:
            out += b"\x1b[%d;%d;%dt" % ((8, tty["lines"], tty["columns"]) if size == b"18" else (4, tty["lines"] * 20, tty["columns"] * 8))
        elif colour:
            c = GROUND[bool(tty.get("light"))][colour == b"11"]
            out += b"\x1b]%s;rgb:%s\x1b\\" % (colour, "/".join(c[i : i + 2] * 2 for i in (0, 2, 4)).encode())
        elif kind != b"=":
            out += b"\x1b[>0;277;0c" if kind else b"\x1b[?1;2c"
    return out


def supervise(d, limit, tty=None):
    """Runs one command to its end, in a process of its own: its output to a file, its end to another."""
    out = open(os.path.join(d, "out"), "ab", buffering=0)
    keys = screen = None
    if tty:
        screen, inner = pty.openpty()
        fcntl.ioctl(inner, termios.TIOCSWINSZ, struct.pack("HHHH", tty["lines"], tty["columns"], 0, 0))
        keys = os.open(os.path.join(d, "keys"), os.O_RDWR | os.O_NONBLOCK)
        put(os.path.join(d, "tty"), os.ttyname(inner))
        p = subprocess.Popen(["bash", SHELL], env=surroundings(d, tty, tab_of(d)), cwd=WORK, preexec_fn=lambda: os.login_tty(inner), pass_fds=(inner,))
        os.close(inner)
    else:
        p = subprocess.Popen(["bash", SHELL], stdin=subprocess.DEVNULL, stdout=out, stderr=out, env=surroundings(d, tty, tab_of(d)), cwd=WORK, start_new_session=True)
    put(os.path.join(d, "pid"), str(p.pid))
    began, why, typed, half = time.time(), "", b"", b""

    def listen(wait):
        """What the terminal shows goes to the file, and what is typed to the terminal. False: nothing more."""
        nonlocal typed, half
        ready, room, _ = select.select([screen, keys], [screen] if typed else [], [], wait)
        if keys in ready:
            typed += os.read(keys, 65536)
        if typed and screen in room:
            typed = typed[os.write(screen, typed[:512]):]
        if screen in ready:
            try:
                raw = os.read(screen, 65536)
            except OSError as e:
                if e.errno == errno.EIO:
                    return False
                raise
            out.write(raw)
            if b"\x1b" in raw or half:
                raw = half + raw
                if ASKED.search(raw):
                    typed += answers(raw, {**tty, **columns(d)})
                last = raw.rfind(b"\x1b")
                # A question cut in two is read with its other half.
                half = raw[last:] if len(raw) - last < 12 and not ASKED.match(raw, last) else b""
            return bool(raw)
        return bool(ready or room)

    while p.poll() is None:
        if tty:
            if not listen(0.25):
                time.sleep(0.02)
        else:
            time.sleep(0.05 if time.time() - began < 5 else 0.5)
        if limit and time.time() - began > limit:
            why = "limit"
        elif os.path.exists(os.path.join(d, "stop")):
            why = "stopped"
        elif os.path.getsize(os.path.join(d, "out")) > MAX_OUT:
            why = "output"
        if why:
            end_group(p)
            break
    while tty and listen(0):
        pass
    share()
    # What a finished command left running in the background goes on (a server it started, say).
    put(os.path.join(d, "end"), json.dumps({"exit": None if why else p.returncode if p.returncode >= 0 else 128 - p.returncode, "why": why, "seconds": round(time.time() - began, 2)}))


def end_group(p):
    for sig, patience in ((signal.SIGTERM, 2), (signal.SIGKILL, 2)):
        try:
            os.killpg(p.pid, sig)
        except ProcessLookupError:
            pass
        until = time.time() + patience
        while time.time() < until:
            p.poll()
            try:
                os.killpg(p.pid, 0)
            except (ProcessLookupError, PermissionError):
                return
            time.sleep(0.05)


def run(command, wait=20, limit=0, mark=None, git=None, tty=None, tab=1, cwd=None, own=None, **_):
    if not isinstance(command, str) or not command.strip():
        raise Said("Give a command to run.")
    ready()
    more = left()
    if more is not None:
        if more < 60:
            raise Said("This machine is about to reach its time limit. Run the command again in a minute.")
        limit = min(limit or more, more - 20)
    if GITCONFIG and isinstance(git, str):
        try:
            put(GITCONFIG, git)
        except OSError:
            pass  # git then works as it would without a GitHub connection
    os.makedirs(JOBS, exist_ok=True)
    forget()
    job = str(max((int(j) for j in os.listdir(JOBS) if j.isdigit()), default=0) + 1)
    while True:
        d = os.path.join(JOBS, job)
        try:
            os.mkdir(d)
            break
        except FileExistsError:
            job = str(int(job) + 1)
    open(os.path.join(d, "out"), "w").close()
    put(os.path.join(d, "command"), command)
    if isinstance(own, str):
        put(os.path.join(d, "own"), own)  # typed by the user, not run by the Assistant: git's settings for it (pv_shell.sh)
    if tab != 1:
        put(os.path.join(d, "tab"), str(int(tab)))
        os.makedirs(shell_of(tab), exist_ok=True)
    # Beside the user's own machine: it starts in the folder that one is in.
    if cwd and os.path.isdir(cwd) and (ON == "gpu" or not os.path.exists(os.path.join(shell_of(tab), "cwd"))):
        put(os.path.join(shell_of(tab), "cwd"), cwd + "\n")
    if tty:
        put(os.path.join(d, "size"), f"cols {tty['columns']} rows {tty['lines']}")
        os.mkfifo(os.path.join(d, "keys"))
    if os.fork() == 0:
        try:
            os.setsid()
            null = os.open(os.devnull, os.O_RDWR)
            for fd in (0, 1, 2):
                os.dup2(null, fd)
            supervise(d, float(limit or 0), tty)
        except BaseException as e:  # noqa: BLE001 - the job must always end
            put(os.path.join(d, "end"), json.dumps({"exit": None, "why": f"error: {e}", "seconds": 0}))
        finally:
            os._exit(0)
    return poll(job, 0, wait, mark)


def poll(job, at=0, wait=20, mark=None, **_):
    if at and str(job).isalnum() and not os.path.isdir(os.path.join(JOBS, str(job))):
        # It has been read from, so it was there: on a machine that has ended since.
        return {"job": job, "text": "", "at": at, "cwd": "", "running": running(), "done": {"exit": None, "why": "restarted", "seconds": 0}}
    d = job_dir(job)
    until = time.time() + min(max(float(wait or 0), 0), 50)
    at = max(int(at or 0), 0)
    began = grew = time.time()
    had, typed_to, new = -1, os.path.exists(os.path.join(d, "keys")), None
    while True:
        alive()
        end = text_of(os.path.join(d, "end"))
        size = os.path.getsize(os.path.join(d, "out"))
        now = time.time()
        if size != had:
            had, grew = size, now
        if size > at and new is None:
            new = now
        # A quick command answers whole; a long one as soon as it has said something new, and paused.
        # In a terminal someone is watching: at once, and one that never pauses (an animation) isn't waited for.
        news = size > at and (now - grew > 0.03 or now - new > 0.12 if typed_to else now - began > 1.5 and (now - grew > 0.15 or now - began > 3))
        if end or size - at >= CHUNK or now >= until or news:
            break
        time.sleep(0.02 if typed_to else 0.05)
    with open(os.path.join(d, "out"), "rb") as f:
        f.seek(at)
        raw = f.read(CHUNK)
    # Never half a letter: its first bytes wait for the rest, unless nothing more is coming.
    if raw and not (end and at + len(raw) >= size):
        for back in range(1, 4):
            if len(raw) >= back and raw[-back] & 0xC0 == 0xC0:
                need = 2 if raw[-back] < 0xE0 else 3 if raw[-back] < 0xF0 else 4
                raw = raw[:-back] if need > back else raw
                break
    done = json.loads(end) if end and at + len(raw) >= size else None
    answer = {"job": job, "text": raw.decode("utf-8", "replace"), "at": at + len(raw), "done": done, "cwd": "" if ON and typed_to else cwd_of(tab_of(d)), "running": running(), **columns(d)}
    if done and mark:
        # What has changed since the mark, looked at rather than believed: the command may have done anything.
        try:
            answer["files"] = changed(mark)[:400]
        except Said:
            pass
    return answer


def type_in(job, text="", **_):
    d = job_dir(job)
    keys = os.path.join(d, "keys")
    if not os.path.exists(keys):
        raise Said("That command can't be typed to.")
    fit = re.fullmatch(r"\x1b\[8;(\d{1,3});(\d{1,3})t", str(text))
    if fit and not os.path.exists(os.path.join(d, "end")):
        # Not typed: the window is another size now, and the program is told.
        lines, columns = int(fit[1]), int(fit[2])
        put(os.path.join(d, "size"), f"cols {columns} rows {lines}")
        try:
            fd = os.open(text_of(os.path.join(d, "tty")).strip(), os.O_RDWR | os.O_NOCTTY)
            try:
                fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", lines, columns, 0, 0))
            finally:
                os.close(fd)
        except OSError:
            pass  # it is ending
        return {}
    if not os.path.exists(os.path.join(d, "end")):
        # Opened both ways, so it never waits for a reader that is only starting.
        fd = os.open(keys, os.O_RDWR)
        try:
            os.write(fd, str(text).encode())
        finally:
            os.close(fd)
    return {}


def complete(line="", tab=1, **_):
    """What Tab offers for a line being typed."""
    with tempfile.TemporaryDirectory() as d:
        put(os.path.join(d, "command"), text_of(COMPLETE))
        try:
            p = subprocess.run(["bash", SHELL], stdin=subprocess.DEVNULL, capture_output=True, timeout=6, cwd=WORK, env={**surroundings(d, None, tab), "PV_LINE": str(line)}, check=False)
        except subprocess.TimeoutExpired:
            return {"word": "", "options": []}
    word, *options = p.stdout.decode("utf-8", "replace").split("\n")
    return {"word": word, "options": [o for o in options if o]}


def stop(job, **_):
    d = job_dir(job)
    put(os.path.join(d, "stop"), "")
    until = time.time() + 6
    while time.time() < until and not os.path.exists(os.path.join(d, "end")):
        time.sleep(0.05)
    return poll(job, max(0, os.path.getsize(os.path.join(d, "out")) - CHUNK), 0)


MODES = re.compile(rb"\x1b(?:\[\?([\d;]+)([hl])|c)")
SCREENS = (b"1049", b"1047", b"47")
KEPT_MODES = (b"1", b"7", b"25", b"1000", b"1002", b"1003", b"1006", b"1007", b"2004")


def modes(path, end):
    """What a program had told its terminal in the first `end` bytes that still holds, told again: that it has the whole screen, whether the cursor shows, how keys, pastes and the mouse come."""
    on = {}
    with open(path, "rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as m:
        for x in MODES.finditer(m, 0, end):
            if x[1] is None:
                on.clear()
            for n in (x[1] or b"").split(b";"):
                if n in (*SCREENS, *KEPT_MODES):
                    on[b"1049" if n in SCREENS else n] = x[2]
    return "".join(f"\x1b[?{n.decode()}{on[n].decode()}" for n in (b"1049", *KEPT_MODES) if on.get(n) == (b"l" if n in (b"25", b"7", b"1007") else b"h"))


def jobs(**_):
    """The terminal as it stands: the last commands, whoever gave them, each with the end of its output."""
    have = sorted((int(j) for j in (os.listdir(JOBS) if os.path.isdir(JOBS) else []) if j.isdigit() and not os.path.exists(os.path.join(JOBS, j, "gone"))))[-SHOWN_JOBS:]
    out = []
    for j in have:
        d = os.path.join(JOBS, str(j))
        end = text_of(os.path.join(d, "end"))
        try:
            with open(os.path.join(d, "out"), "rb") as f:
                size = f.seek(0, 2)
                f.seek(max(0, size - TAIL))
                raw = f.read().decode("utf-8", "replace").lstrip("\ufffd")
            if size > TAIL and not end and os.path.exists(os.path.join(d, "keys")):
                # From where a code or a line begins, never within one.
                begin = re.search(r"\x1b|\n", raw)
                raw = raw[begin.start():] if begin else raw
                raw = modes(os.path.join(d, "out"), size - len(raw.encode())) + raw
        except OSError:
            continue
        out.append({"job": str(j), "command": text_of(os.path.join(d, "command"))[:4000], "text": raw, "cut": size > TAIL, "done": json.loads(end) if end else None, "size": size, "tab": tab_of(d), "began": os.path.getmtime(os.path.join(d, "command")), **columns(d)})
    tabs = os.path.join(HOME, "tabs")
    return {"jobs": out, "cwd": cwd_of(1), "tabs": [{"tab": int(n), "cwd": cwd_of(int(n))} for n in sorted(os.listdir(tabs) if os.path.isdir(tabs) else [], key=int)]}


def clear(tab=1, close=False, **_):
    """What ended in a terminal isn't shown again. Closed: what runs in it ends too, and its folder and variables go."""
    mine = [d for d in (os.path.join(JOBS, j) for j in (os.listdir(JOBS) if os.path.isdir(JOBS) else []) if j.isdigit()) if tab_of(d) == tab]
    ended = lambda d: os.path.exists(os.path.join(d, "end"))  # noqa: E731
    # In the one the Assistant shares, its own commands (which have no terminal to type in) go on.
    going = [d for d in mine if not ended(d) and (tab != 1 or os.path.exists(os.path.join(d, "keys")))] if close else []
    for d in going:
        put(os.path.join(d, "stop"), "")
    until = time.time() + 6
    while time.time() < until and not all(map(ended, going)):
        time.sleep(0.05)
    for d in mine:
        if ended(d) or d in going:
            put(os.path.join(d, "gone"), "")
    if close and tab != 1:
        shutil.rmtree(shell_of(tab), ignore_errors=True)
    elif close:
        for n in ("cwd", "env"):
            if os.path.exists(os.path.join(HOME, n)):
                os.remove(os.path.join(HOME, n))
    return {}


def columns(d):
    """How wide its terminal is, for a command in one."""
    words = text_of(os.path.join(d, "size")).split()
    return {"columns": int(words[1]), "lines": int(words[3])} if len(words) == 4 else {}


def forget():
    """Old commands' output goes, so a long day doesn't fill the disk."""
    ended = sorted(int(j) for j in os.listdir(JOBS) if j.isdigit() and os.path.exists(os.path.join(JOBS, j, "end")))
    for j in ended[:-KEPT_JOBS]:
        d = os.path.join(JOBS, str(j))
        for n in os.listdir(d):
            os.remove(os.path.join(d, n))
        os.rmdir(d)


# ------------------------------------------------------------------ files


def inside(path):
    if not isinstance(path, str) or not path.strip():
        raise Said("Give the file's path.")
    p = os.path.normpath(os.path.join(text_of(os.path.join(HOME, "cwd"), WORK).strip() or WORK, os.path.expanduser(path)))
    return p


def load(path):
    p = inside(path)
    if os.path.isdir(p):
        raise Said(f"{path} is a folder: list it with ls.")
    try:
        if os.path.getsize(p) > MAX_FILE:
            raise Said(f"{path} is too large to read whole ({os.path.getsize(p) // 1048576} MB): use head, sed -n or rg.")
        with open(p, "rb") as f:
            raw = f.read()
    except FileNotFoundError:
        near = [n for n in (os.listdir(os.path.dirname(p)) if os.path.isdir(os.path.dirname(p)) else []) if n.lower() == os.path.basename(p).lower() or os.path.splitext(n)[0] == os.path.splitext(os.path.basename(p))[0]]
        raise Said(f"There is no {path}." + (f" Did you mean {near[0]}?" if near else ""))
    if b"\0" in raw[:8000]:
        raise Said(f"{path} isn't text.")
    return p, raw.decode("utf-8", "surrogateescape")


def read(path, line=1, **_):
    p, t = load(path)
    lines = t.split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    first = max(int(line or 1), 1)
    if first > len(lines):
        return {"text": "The file is empty." if not lines else f"The file has {len(lines)} lines.", "lines": len(lines), "path": p}
    out, room = [], PAGE
    n = first
    for n in range(first, len(lines) + 1):
        s = lines[n - 1]
        row = f"{n}\t{s[:1500]}{'…' if len(s) > 1500 else ''}"
        room -= len(row) + 1
        if room < 0 and out:
            n -= 1
            break
        out.append(row)
    if n < len(lines):
        out.append(f"… {len(lines) - n} more lines: read again from line {n + 1}.")
    return {"text": "\n".join(out).encode("utf-8", "replace").decode(), "lines": len(lines), "path": p}


def save(p, t):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    mode = os.stat(p).st_mode if os.path.exists(p) else None
    real = os.path.realpath(p)
    with open(real + ".pv-part", "wb") as f:
        f.write(t.encode("utf-8", "surrogateescape"))
    if mode is not None:
        os.chmod(real + ".pv-part", mode)
    os.replace(real + ".pv-part", real)
    share()


def shown(t):
    return t.encode("utf-8", "replace").decode()[:12_000]


def write(path, text="", **_):
    p = inside(path)
    before = ""
    if os.path.exists(p):
        try:
            before = load(path)[1]
        except Said:
            before = ""
    made = not os.path.exists(p)
    save(p, text)
    return {"path": p, "made": made, "before": shown(before), "after": shown(text), "lines": text.count("\n") + (not text.endswith("\n") and text != "")}


def edit(path, find="", replace="", all=False, **_):  # noqa: A002
    p, t = load(path)
    crlf = "\r\n" in t and "\r\n" not in find
    body = t.replace("\r\n", "\n") if crlf else t
    n = body.count(find) if find else 0
    if not n:
        same = [i + 1 for i, line in enumerate(body.split("\n")) if find.strip() and line.strip() == find.strip().split("\n")[0].strip()]
        raise Said(f"That text isn't in {path}, so nothing changed." + (f" Line {same[0]} is close: check the spaces, and read the file again." if same else " Read the file again and copy the text exactly."))
    if n > 1 and not all:
        raise Said(f"That text is in {path} {n} times, so nothing changed. Give more of the lines around it, or set all to change every one.")
    new = body.replace(find, replace)
    save(p, new.replace("\n", "\r\n") if crlf else new)
    at = body[: body.index(find)].count("\n")
    b, a = body.split("\n"), new.split("\n")
    span = max(find.count("\n"), replace.count("\n")) + 4
    lo = max(0, at - 3)
    return {"path": p, "count": n, "line": at + 1, "before": shown("\n".join(b[lo : at + span])), "after": shown("\n".join(a[lo : at + span]))}


# ------------------------------------------------------------------ keeping and undoing (a git of its own, never the user's)


def git(*args, ok=(0,)):
    env = {**os.environ, "GIT_DIR": os.path.join(os.path.abspath(KEPT), "git"), "GIT_WORK_TREE": WORK, "GIT_INDEX_FILE": os.path.join(HOME, "index"), "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"}
    r = subprocess.run(["git", "-c", "core.autocrlf=false", "-c", "core.quotepath=false", "-c", "core.hooksPath=/dev/null", "-c", "gc.auto=0", *args], cwd=WORK, env=env, capture_output=True)
    if r.returncode not in ok:
        raise Said("The files couldn't be kept: " + r.stderr.decode("utf-8", "replace").strip()[-300:])
    return r.stdout.decode("utf-8", "replace")


def tree():
    kept = os.path.join(os.path.abspath(KEPT), "git")
    if not os.path.isdir(os.path.join(kept, "objects")):
        os.makedirs(kept, exist_ok=True)
        git("init", "-q")
    put(os.path.join(kept, "info/exclude") if os.path.isdir(os.path.join(kept, "info")) else os.path.join(kept, "exclude"), "\n".join(LEFT_OUT) + "\n")
    # -f: the user's own .gitignore doesn't decide what can be undone; the exclusions are given here.
    git("add", "-A", "-f", "--ignore-errors", "--", ".", *[f":(exclude,glob)**/{x.rstrip('/')}{'/**' if x.endswith('/') else ''}" for x in LEFT_OUT], ok=(0, 1))
    return git("write-tree").strip()


def mark(label="", **_):
    t = tree()
    m = git("-c", "user.name=pv", "-c", "user.email=pv@localhost", "commit-tree", t, "-m", (label or "kept")[:200]).strip()
    git("update-ref", f"refs/marks/{int(time.time() * 1000)}", m)
    return {"mark": m}


def known(m):
    if not isinstance(m, str) or len(m) != 40 or not all(c in "0123456789abcdef" for c in m):
        raise Said("That point isn't kept any more.")
    git("cat-file", "-e", m + "^{commit}")
    return m


def changed(m):
    rows = [r.split("\t") for r in git("diff", "--name-status", "--no-renames", "-z", known(m), tree()).replace("\0", "\t").strip("\t").split("\n") if r]
    flat = rows[0] if rows else []
    return [{"path": flat[i + 1], "kind": {"A": "added", "D": "deleted"}.get(flat[i], "changed")} for i in range(0, len(flat) - 1, 2)]


def diff(mark, **_):
    files = changed(mark)
    text = git("diff", "--no-renames", "--no-color", "--no-ext-diff", "-U2", mark, tree()) if files else ""
    return {"files": files[:400], "count": len(files), "text": text[:40_000], "cut": len(text) > 40_000}


def undo(mark, only=None, **_):
    """The files as they were at the mark; with `only`, just those (someone else may have changed the rest since)."""
    files = [f for f in changed(mark) if only is None or f["path"] in only]
    git("read-tree", mark)
    for f in files:
        p = os.path.join(WORK, f["path"])
        if f["kind"] == "added":
            if os.path.lexists(p):
                os.remove(p)
            d = os.path.dirname(p)
            while d != WORK and d.startswith(WORK) and os.path.isdir(d) and not os.listdir(d):
                os.rmdir(d)
                d = os.path.dirname(d)
    back = [f["path"] for f in files if f["kind"] != "added"]
    for i in range(0, len(back), 200):
        git("checkout-index", "-f", "--", *back[i : i + 200])
    share()
    return {"files": files[:400], "count": len(files)}


# ------------------------------------------------------------------ the machine


def settle(**_):
    """Whether the user's storage may be read again (what cells wrote): not while a job has files open in it."""
    share()
    return {"free": not busy(), "left": left(), "gpu": text_of(os.path.join(ROOT, "gpu"))}


ASK = {"settle": settle, "run": run, "poll": poll, "type": type_in, "stop": stop, "complete": complete, "jobs": jobs, "clear": clear, "read": read, "write": write, "edit": edit, "mark": mark, "diff": diff, "undo": undo}


def ask(request):
    # Looking doesn't keep the machine awake: a terminal left open on a page would, for good.
    if request.get("op") != "jobs":
        alive()
    try:
        enter(request.pop("space", None))
        op = ASK.get(request.pop("op", ""))
        if not op:
            raise Said("The machine doesn't know that request.")
        return {"ok": True, **op(**request)}
    except Said as e:
        return {"ok": False, "said": str(e)}
    except OSError as e:
        return {"ok": False, "said": f"The machine couldn't do that: {e.strerror or e}"}


def tools():
    """The programs that install themselves when called, and what stands for another machine."""
    if not os.path.exists(GET):
        return
    subprocess.run(["bash", GET, "--setup", TOOLS], check=False)
    # GitHub's own program, by the user's connection.
    if os.path.exists(GH):
        with open(GH) as f:
            put(os.path.join(TOOLS, ".open", "gh"), f.read())
        os.chmod(os.path.join(TOOLS, ".open", "gh"), 0o755)
    # They stand for a machine only at the start of a line (lib/server/machine.ts reads them there).
    for name in ("gpu", "on"):
        put(os.path.join(TOOLS, name), f"#!/bin/sh\necho 'Put {name} first on the line, before everything else in it.' >&2\nexit 2\n")
        os.chmod(os.path.join(TOOLS, name), 0o755)


def serve():
    """The machine's own command: it ends (and stops costing) when nothing runs and nobody has asked for a while."""
    os.makedirs(WORKS, exist_ok=True)
    # As every Linux has it: anyone may write there, each their own. Some programs refuse to work without that.
    with contextlib.suppress(OSError):
        if stat.S_IMODE(os.stat("/tmp").st_mode) == 0o777:
            os.chmod("/tmp", 0o1777)
    alive()
    if LIFE:
        put(os.path.join(ROOT, "until"), str(time.time() + LIFE))
    put(os.path.join(ROOT, "gpu"), os.environ.get("PV_GPU", ""))
    tools()
    last, kept = None, os.path.join(SYSTEM, fits() + ".tar") if SYSTEM else ""
    if SYSTEM:
        last = put_back(kept)
        put(os.path.join(ROOT, "ready"), "")
    seen, saved = 0, time.time()
    while True:
        going, given = busy(), commands()
        if going:
            alive()
        idle = time.time() - os.path.getmtime(ALIVE)
        # Soon after the work pauses; in a long one, every ten minutes.
        if SYSTEM and KEEPS_SYSTEM and given != seen and (time.time() - saved > 600 if going else idle >= min(IDLE / 2, 45)):
            seen, saved = given, time.time()
            try:
                last = keep(as_made(), kept, last)
            except OSError as e:
                print("what was installed wasn't kept:", e, file=sys.stderr)
        elif not going and idle >= IDLE:
            return
        time.sleep(1 if IDLE < 30 else 5)


def commands():
    """How many commands have started, and ended, for every note: whether there is something new to keep."""
    n = 0
    for note in os.listdir(ROOT) if os.path.isdir(ROOT) else []:
        jobs = os.path.join(ROOT, note, "jobs")
        for j in os.listdir(jobs) if os.path.isdir(jobs) else []:
            n += int(j) * 2 + os.path.exists(os.path.join(jobs, j, "end")) if j.isdigit() else 0
    return n


if __name__ == "__main__":
    if sys.argv[1:2] == ["serve"]:
        serve()
    elif sys.argv[1:2] == ["update"]:
        tools()  # the rest of this program is read anew with each request
    else:
        print(json.dumps(ask(json.load(sys.stdin))))
