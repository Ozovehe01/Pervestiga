"""The workspace's cloud machine, from the inside: one shell that lasts.

lib/server/machine.ts starts a Modal machine with `serve` as its command and asks it things with
`ask` (a JSON request on its input; the answer is one JSON line). The Assistant's shell and the user's own
terminal are the same one: its folder and exported variables carry over from command to command, jobs go
on after the request that started them, and their output is read as it grows.

    run    {command, wait, limit, mark} start a command; its first output within `wait` seconds, and once it
                                        is over the files changed since `mark`
    poll   {job, at, wait}              more of a job's output, from byte `at`
    jobs   {}                           the last commands and how each stands (doesn't keep it awake)
    stop   {job}                        end a job and everything it started
    read   {path, line}                 a text file, as numbered lines
    write  {path, text}  edit {path, find, replace, all}
    mark   {label}       undo {mark, only}  keep every file as it is now; put them back
    diff   {mark}                       what changed since
    settle {}                           save now; whether the storage may be read again
Each request names its `space`: the note.
"""
import json
import os
import signal
import subprocess
import sys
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

# $1: the command. The folder and the exported variables of the last command come first and are kept at the end.
SHELL = r"""
at="$(cat "$PV_HOME/cwd" 2>/dev/null)"
# An empty name would leave it where it is, which must never be anywhere but the workspace.
{ [ -n "$at" ] && cd "$at" 2>/dev/null; } || cd "$PV_WORKDIR" || exit 1
unset at
[ -f "$PV_HOME/env" ] && . "$PV_HOME/env"
trap 'c=$?; pwd > "$PV_HOME/cwd.new" && mv "$PV_HOME/cwd.new" "$PV_HOME/cwd"; export -p | grep -vE "^declare -x (PWD|OLDPWD|SHLVL|_|PV_[A-Z_]*|HF_TOKEN)(=|$)" > "$PV_HOME/env.new" && mv "$PV_HOME/env.new" "$PV_HOME/env"; exit $c' EXIT
eval "$1"
"""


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


# ------------------------------------------------------------------ jobs


def job_dir(job):
    if not isinstance(job, str) or not job.isalnum():
        raise Said("There is no such job.")
    d = os.path.join(JOBS, job)
    if not os.path.isdir(d):
        raise Said(f"There is no job {job}: it ended with an earlier machine.")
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


def supervise(d, command, limit):
    """Runs one command to its end, in a process of its own: its output to a file, its end to another."""
    out = open(os.path.join(d, "out"), "ab", buffering=0)
    env = {**os.environ, "PV_HOME": HOME, "PV_WORKDIR": WORK, "TERM": "xterm-256color", "PAGER": "cat", "GIT_PAGER": "cat", "GIT_TERMINAL_PROMPT": "0", "PYTHONUNBUFFERED": "1", "CI": "1"}
    # A file changed and run again within a second would run its old compiled copy (same time, same size).
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    p = subprocess.Popen(["bash", "-c", SHELL, "bash", command], stdin=subprocess.DEVNULL, stdout=out, stderr=out, env=env, cwd=WORK, start_new_session=True)
    put(os.path.join(d, "pid"), str(p.pid))
    began, why = time.time(), ""
    while p.poll() is None:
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
    share()
    # What a finished command left running in the background goes on (a server it started, say).
    put(os.path.join(d, "end"), json.dumps({"exit": None if why else p.returncode, "why": why, "seconds": round(time.time() - began, 2)}))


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


def run(command, wait=20, limit=0, mark=None, git=None, **_):
    if not isinstance(command, str) or not command.strip():
        raise Said("Give a command to run.")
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
    if os.fork() == 0:
        try:
            os.setsid()
            null = os.open(os.devnull, os.O_RDWR)
            for fd in (0, 1, 2):
                os.dup2(null, fd)
            supervise(d, command, float(limit or 0))
        except BaseException as e:  # noqa: BLE001 - the job must always end
            put(os.path.join(d, "end"), json.dumps({"exit": None, "why": f"error: {e}", "seconds": 0}))
        finally:
            os._exit(0)
    return poll(job, 0, wait, mark)


def poll(job, at=0, wait=20, mark=None, **_):
    d = job_dir(job)
    until = time.time() + min(max(float(wait or 0), 0), 50)
    at = max(int(at or 0), 0)
    while True:
        alive()
        end = text_of(os.path.join(d, "end"))
        size = os.path.getsize(os.path.join(d, "out"))
        # A quick command answers whole; a long one as soon as it has said something new.
        if end or size - at >= CHUNK or time.time() >= until or (size > at and time.time() > until - float(wait or 0) + 1.5):
            break
        time.sleep(0.05)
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
    answer = {"job": job, "text": raw.decode("utf-8", "replace"), "at": at + len(raw), "done": done, "cwd": text_of(os.path.join(HOME, "cwd"), WORK).strip(), "running": running()}
    if done and mark:
        # What has changed since the mark, looked at rather than believed: the command may have done anything.
        try:
            answer["files"] = changed(mark)[:400]
        except Said:
            pass
    return answer


def stop(job, **_):
    d = job_dir(job)
    put(os.path.join(d, "stop"), "")
    until = time.time() + 6
    while time.time() < until and not os.path.exists(os.path.join(d, "end")):
        time.sleep(0.05)
    return poll(job, max(0, os.path.getsize(os.path.join(d, "out")) - CHUNK), 0)


def jobs(**_):
    """The terminal as it stands: the last commands, whoever gave them, each with the end of its output."""
    have = sorted((int(j) for j in (os.listdir(JOBS) if os.path.isdir(JOBS) else []) if j.isdigit()))[-SHOWN_JOBS:]
    out = []
    for j in have:
        d = os.path.join(JOBS, str(j))
        end = text_of(os.path.join(d, "end"))
        try:
            with open(os.path.join(d, "out"), "rb") as f:
                size = f.seek(0, 2)
                f.seek(max(0, size - TAIL))
                raw = f.read().decode("utf-8", "replace").lstrip("\ufffd")
        except OSError:
            continue
        out.append({"job": str(j), "command": text_of(os.path.join(d, "command"))[:4000], "text": raw, "cut": size > TAIL, "done": json.loads(end) if end else None})
    return {"jobs": out, "cwd": text_of(os.path.join(HOME, "cwd"), WORK).strip()}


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
    return {"free": not busy()}


ASK = {"settle": settle, "run": run, "poll": poll, "stop": stop, "jobs": jobs, "read": read, "write": write, "edit": edit, "mark": mark, "diff": diff, "undo": undo}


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


def serve():
    """The machine's own command: it ends (and stops costing) when nothing runs and nobody has asked for a while."""
    os.makedirs(WORKS, exist_ok=True)
    alive()
    while True:
        if busy():
            alive()
        elif time.time() - os.path.getmtime(ALIVE) >= IDLE:
            return
        time.sleep(1 if IDLE < 30 else 5)


if __name__ == "__main__":
    if sys.argv[1:2] == ["serve"]:
        serve()
    else:
        print(json.dumps(ask(json.load(sys.stdin))))
