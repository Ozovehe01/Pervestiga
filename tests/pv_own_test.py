"""pv_own.py: on the user's own account, the code's packages go in first, then pv_job.py runs it.
  python -m unittest tests/pv_own_test.py   (standard library only)"""
import io
import json
import os
import sys
import types
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src", "lib", "server"))
import pv_job  # noqa: E402
import pv_own  # noqa: E402


def runner(*codes):
    calls = []

    def run(cmd, **_):
        calls.append(cmd)
        return types.SimpleNamespace(returncode=codes[len(calls) - 1], stdout="", stderr="No matching distribution found for nosuch")

    return run, calls


class OwnTest(unittest.TestCase):
    def test_installs_with_uv_and_with_pip_when_uv_cannot_be_had(self):
        run, calls = runner(0, 0)
        self.assertEqual(pv_own.install(["numpy==2.5.5"], run), "")
        self.assertEqual((calls[0][-1], calls[1][2:5], calls[1][-1]), ("uv", ["uv", "pip", "install"], "numpy==2.5.5"))
        run, calls = runner(1, 0)
        self.assertEqual(pv_own.install(["numpy"], run), "")
        self.assertEqual(calls[1][2:4], ["pip", "install"])
        self.assertIn("No matching", pv_own.install(["nosuch"], runner(0, 1)[0]))

    def go(self, problem):
        job = json.dumps({"packages": ["nosuch"], "callback": "http://app", "token": "t"})
        with mock.patch("builtins.open", lambda *_a, **_k: io.StringIO(job)), mock.patch.object(pv_own, "install", return_value=problem), mock.patch.object(pv_job, "main") as main, mock.patch.object(pv_job, "send", return_value=True) as send:
            try:
                pv_own.main()
            except SystemExit as e:
                self.assertEqual(e.code, 0)
        return main, send

    def test_packages_that_do_not_install_are_the_result_and_the_code_is_not_run(self):
        main, send = self.go("No matching distribution found for nosuch")
        main.assert_not_called()
        url, result = send.call_args[0]
        self.assertEqual((url, result["token"], result["exitCode"]), ("http://app", "t", 1))
        self.assertIn("nosuch", result["stderr"])
        main, send = self.go("")
        main.assert_called_once()
        send.assert_not_called()


class LogTest(unittest.TestCase):
    """What the app reads from the machine's log, where it can't read its files."""

    def said(self, statuses):
        now = [0.0]
        out = io.StringIO()
        log = pv_job.LogStatus(True, lambda: now[0], out)
        for at, s, force in statuses:
            now[0] = at
            log.say(s, now=force)
        return [json.loads(line[len(pv_job.LOG_MARK):]) for line in out.getvalue().splitlines()]

    def test_says_it_now_and_then_and_the_end_at_once(self):
        got = self.said([(0, {"n": 0}, False), (2, {"n": 1}, False), (5, {"n": 2}, False), (700, {"n": 3}, False), (710, {"n": 4}, False), (711, {"n": 5}, True)])
        self.assertEqual([s["n"] for s in got], [0, 2, 3, 5])

    def test_a_long_series_is_thinned_to_one_short_line_that_keeps_its_ends(self):
        series = {f"loss{i}": [[s, 0.123456] for s in range(200)] for i in range(6)}
        out = io.StringIO()
        pv_job.LogStatus(True, out=out).say({"phase": "running", "series": series})
        self.assertLessEqual(len(out.getvalue()), pv_job.LOG_LINE + len(pv_job.LOG_MARK) + 1)
        got = json.loads(out.getvalue()[len(pv_job.LOG_MARK):])["series"]["loss5"]
        self.assertEqual((got[0][0], got[-1][0]), (0, 199))

    def test_nothing_is_said_on_pervestigas_own_server(self):
        out = io.StringIO()
        pv_job.LogStatus(False, out=out).say({"phase": "running"}, now=True)
        self.assertEqual(out.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
