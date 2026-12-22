"""A Python run on the user's own Hugging Face account: installs what the code uses, then runs it.

The machine starts from a plain Python image, so the packages the cell imports go in first
(src/lib/server/own-account.ts lists them, at the versions Pervestiga's own server has). Then
pv_job.py, next to this file, runs the code and sends its result back, as on Pervestiga's server.
If the packages won't install, that is the result, sent at once: the user pays for no more time.

Standard library only: it runs before anything is installed.
"""

import json
import os
import subprocess
import sys
import time

import pv_job


def install(packages, run=subprocess.run):
    """Installs the packages; why it couldn't, or ""."""
    pip = [sys.executable, "-m", "pip", "install", "--quiet", "--root-user-action=ignore", "--disable-pip-version-check"]
    try:
        # uv is several times faster than pip on large wheels (PyTorch); pip itself if it can't be had.
        if run([*pip, "uv"], capture_output=True, text=True).returncode == 0:
            pip = [sys.executable, "-m", "uv", "pip", "install", "--quiet", "--no-cache", "--python", sys.executable, "--break-system-packages"]
        done = run([*pip, *packages], capture_output=True, text=True)
    except OSError as e:
        return str(e)
    return "" if done.returncode == 0 else (done.stderr or done.stdout or "the installer gave no reason").strip()[-4000:]


def main():
    started = time.monotonic()
    with open(os.path.join(pv_job.HERE, ".job.json"), encoding="utf-8") as f:
        job = json.load(f)
    packages = job.get("packages") or []
    problem = install(packages) if packages else ""
    if problem:
        said = f"[Pervestiga] The packages this code uses didn't install, so it wasn't run ({', '.join(packages)}):\n{problem}\n"
        sent = pv_job.send(job["callback"], {"token": job["token"], "exitCode": 1, "stdout": "", "stderr": said, "ms": int((time.monotonic() - started) * 1000)})
        sys.exit(0 if sent else 1)
    pv_job.main()


if __name__ == "__main__":
    main()
