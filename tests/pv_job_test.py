"""pv_job.py: a background run's sandbox runs the code and sends its result back.
  python -m unittest tests/pv_job_test.py   (standard library only)"""
import http.server
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src", "lib", "server"))
import pv_job  # noqa: E402


class App(http.server.BaseHTTPRequestHandler):
    """The app's /complete: answers each POST with the next status in `statuses`."""

    statuses = []
    bodies = []

    def do_POST(self):
        App.bodies.append(json.loads(self.rfile.read(int(self.headers["content-length"]))))
        self.send_response(App.statuses.pop(0) if App.statuses else 204)
        self.end_headers()

    def log_message(self, *args):
        pass


class JobTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = http.server.HTTPServer(("127.0.0.1", 0), App)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.server.server_port}/api/runs/x/complete"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def setUp(self):
        App.statuses, App.bodies = [], []

    def test_runs_the_command_and_reports_exit_code_output_and_time(self):
        with tempfile.TemporaryDirectory() as d:
            r = pv_job.run({"command": [sys.executable, "-c", "import sys; print('hi'); print('oops', file=sys.stderr); sys.exit(3)"], "token": "t"}, d)
        self.assertEqual((r["token"], r["exitCode"], r["stdout"], r["stderr"]), ("t", 3, "hi\n", "oops\n"))
        self.assertGreaterEqual(r["ms"], 0)

    def test_keeps_the_end_of_long_output_where_the_outputs_bundle_is(self):
        with tempfile.TemporaryDirectory() as d:
            code = "print('x' * 5000); print('BUNDLE')"
            old = pv_job.MAX_STDOUT
            pv_job.MAX_STDOUT = 100
            try:
                r = pv_job.run({"command": [sys.executable, "-c", code], "token": "t"}, d)
            finally:
                pv_job.MAX_STDOUT = old
        self.assertTrue(r["stdout"].startswith("[output truncated]\n"))
        self.assertTrue(r["stdout"].endswith("BUNDLE\n"))

    def test_reports_live_status_while_the_code_runs_then_saving(self):
        import threading
        import time

        seen = []
        with tempfile.TemporaryDirectory() as d:
            status = os.path.join(d, ".status.json")

            def watch():
                for _ in range(200):
                    try:
                        with open(status, encoding="utf-8") as f:
                            seen.append(json.load(f))
                    except (OSError, ValueError):
                        pass
                    time.sleep(0.02)

            t = threading.Thread(target=watch)
            t.start()
            code = "import time,sys; print('epoch 1: loss 0.5', flush=True); time.sleep(0.6); sys.stderr.write('10%\\r50%\\r90% done'); sys.stderr.flush(); time.sleep(0.6)"
            pv_job.run({"command": [sys.executable, "-c", code], "token": "t"}, d, status_every=0.1)
            t.join()
            with open(status, encoding="utf-8") as f:
                last = json.load(f)
        lines = [s["line"] for s in seen if s["phase"] == "running"]
        self.assertIn("epoch 1: loss 0.5", lines)
        self.assertIn("90% done", lines)  # only a progress bar's latest redraw
        self.assertEqual(last["phase"], "saving")
        self.assertGreater(last["elapsedSec"], 1.0)

    def test_last_line_skips_the_outputs_bundle_and_control_characters(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "out")
            with open(p, "wb") as f:
                f.write(b"real line\x1b[0m\n\n\x00PV-OUTPUTS\x00{\"manifest\": 1}\n")
            self.assertEqual(pv_job.last_line(p, os.path.join(d, "missing")), "real line[0m")

    def test_sends_once_the_app_takes_it(self):
        self.assertTrue(pv_job.send(self.url, {"token": "t", "exitCode": 0}, sleep=lambda s: None))
        self.assertEqual(App.bodies, [{"token": "t", "exitCode": 0}])

    def test_retries_server_errors_not_refusals(self):
        App.statuses = [503, 502]
        self.assertTrue(pv_job.send(self.url, {"token": "t"}, sleep=lambda s: None))
        self.assertEqual(len(App.bodies), 3)
        App.statuses, App.bodies = [403], []
        self.assertFalse(pv_job.send(self.url, {"token": "t"}, sleep=lambda s: None))
        self.assertEqual(len(App.bodies), 1)

    def test_gives_up_after_its_attempts_when_the_app_is_unreachable(self):
        waits = []
        self.assertFalse(pv_job.send("http://127.0.0.1:9/nothing", {"token": "t"}, attempts=3, sleep=waits.append))
        self.assertEqual(waits, [1, 2, 4])



class LiveSeriesTest(unittest.TestCase):
    def test_reads_logged_numbers_and_trainer_loss_lines_as_they_are_written(self):
        with tempfile.TemporaryDirectory() as d:
            live, out = os.path.join(d, ".live.jsonl"), os.path.join(d, ".stdout")
            s = pv_job.LiveSeries(live, out)
            with open(live, "w") as f:
                f.write('{"k": "acc", "v": 0.5}\n{"k": "acc", "v": 0.7}\n{"k": "acc", "v"')  # the last line is half written
            with open(out, "w") as f:
                f.write("Epoch 1\n{'loss': '2.31', 'learning_rate': 5e-05, 'epoch': 0.1}\n")
                f.write("{'train_runtime': 12.0, 'train_samples_per_second': 3.0, 'train_loss': 2.0, 'epoch': 1.0}\n")
                f.write("{'not': 'a loss dict'}\n")
            got = s.read()
            self.assertEqual(got["acc"], [[0, 0.5], [1, 0.7]])
            self.assertEqual(got["loss"], [[0, 2.31]])
            self.assertEqual(got["learning_rate"], [[0, 5e-05]])
            self.assertEqual(got["train_loss"], [[0, 2.0]])
            self.assertNotIn("epoch", got)
            self.assertNotIn("train_runtime", got)
            with open(live, "a") as f:
                f.write(': 0.9}\n')  # the rest of the line arrives
            self.assertEqual(s.read()["acc"][-1], [2, 0.9])

    def test_a_long_series_is_thinned_evenly_and_keeps_the_whole_run(self):
        s = pv_job.LiveSeries("/nonexistent/a", "/nonexistent/b")
        for i in range(1000):
            s.add("loss", float(i))
        pts = s.read()["loss"]
        self.assertLessEqual(len(pts), pv_job.SERIES_POINTS)
        self.assertEqual(pts[0], [0, 0.0])
        self.assertGreater(pts[-1][0], 900)
        steps = [p[0] for p in pts]
        self.assertEqual(len({b - a for a, b in zip(steps, steps[1:])}), 1)

    def test_ignores_non_numbers_and_caps_the_number_of_series(self):
        s = pv_job.LiveSeries("/nonexistent/a", "/nonexistent/b")
        s.add("x", True)
        s.add("x", float("nan"))
        s.add("x", None)
        for i in range(pv_job.MAX_SERIES + 3):
            s.add(f"m{i}", 1)
        got = s.read()
        self.assertNotIn("x", got)
        self.assertEqual(len(got), pv_job.MAX_SERIES)

    def test_a_run_s_log_calls_reach_the_status_file(self):
        capture = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "workers")
        code = f"import sys, time; sys.path.insert(0, {capture!r}); import pv_capture as b; b._session = b._Session('out')\nfor i in range(5): b.log(loss=1.0 / (i + 1))\ntime.sleep(0.6)"
        with tempfile.TemporaryDirectory() as d:
            pv_job.run({"command": [sys.executable, "-c", code], "token": "t"}, d, status_every=0.2)
            with open(os.path.join(d, ".live.jsonl")) as f:
                self.assertEqual(len(f.read().splitlines()), 5)



class WatchTest(unittest.TestCase):
    """The watch: stops only what can't recover, says the rest."""

    def setUp(self):
        self.now = 0.0
        self.w = pv_job.Watch(clock=lambda: self.now)

    def test_a_loss_that_stays_nan_ends_the_run_and_says_since_when(self):
        self.w.see("loss", 0.5)
        for _ in range(10):
            self.w.see("loss", float("nan"))
        self.assertIsNone(self.w.stop())  # not at once: a sweep moves on by itself
        self.now = 61
        self.assertIn("loss has been not a number (NaN) since value 2", self.w.stop())

    def test_a_sweep_that_moves_on_from_a_diverged_setting_is_left_alone(self):
        for _ in range(100):
            self.w.see("loss", float("inf"))
        self.w.see("loss", 0.9)
        self.now = 600
        self.assertIsNone(self.w.stop())

    def test_other_numbers_may_be_nan(self):
        for _ in range(100):
            self.w.see("accuracy", float("nan"))
        self.now = 600
        self.assertIsNone(self.w.stop())

    def test_warns_of_a_climbing_loss_an_idle_gpu_and_silence(self):
        self.assertIsNone(self.w.warn(True))
        for i in range(30):
            self.w.see("val_loss", 1.0 if i < 20 else 5.0)
        self.assertIn("val_loss is climbing: 5 now, 1 at its lowest", self.w.warn())
        idle = pv_job.Watch(clock=lambda: self.now)
        idle.output(10)
        self.now = 400
        self.assertIn("GPU has done nothing for 6 minutes", idle.warn(True))
        self.assertIsNone(idle.warn(False))
        self.now = 1000
        self.assertIn("No new output for 16 minutes", idle.warn(False))
        idle.output(11)
        self.assertIsNone(idle.warn(False))

    def test_reads_nan_from_trainer_lines_and_printed_losses(self):
        with tempfile.TemporaryDirectory() as d:
            out = os.path.join(d, ".stdout")
            with open(out, "w") as f:
                f.write("{'loss': nan, 'grad_norm': inf, 'epoch': 0.1}\nepoch 3 train_loss=nan acc: 0.1\nepoch 4 val_loss: 0.25\n")
            s = pv_job.LiveSeries(os.path.join(d, "live"), out, self.w)
            self.assertEqual(s.read(), {})
            self.assertEqual(set(self.w.bad), {"loss", "the printed train_loss"})
            self.assertEqual(self.w.recent, {"the printed val_loss": [0.25]})

    def stopped_run(self, **job):
        capture = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "workers", "pv_capture.py")
        code = "import time\nlog(kept=7)\nfor i in range(60):\n    log(loss=float('nan'))\n    time.sleep(0.05)\n"
        with tempfile.TemporaryDirectory() as d:
            shutil.copy(capture, d)
            with open(os.path.join(d, "main.py"), "w") as f:
                f.write(code)
            w = pv_job.Watch()
            w.BAD_SECONDS = 0.3
            command = ["sh", "-c", f"exec timeout -s TERM 60s sh -c '{sys.executable} -u pv_capture.py main.py out'"]
            return pv_job.run({"command": command, "token": "t", **job}, d, status_every=0.1, watch=w)

    def test_a_stopped_run_keeps_what_it_made_and_says_why(self):
        r = self.stopped_run()
        self.assertNotIn(r["exitCode"], (0, 124))
        self.assertLess(r["ms"], 20_000)
        self.assertIn('"kept": 7', r["stdout"].replace('":7', '": 7'))
        self.assertIn("[Pervestiga] Stopped early to save machine time: loss has been not a number (NaN) since value 1", r["stderr"].strip().splitlines()[-1])

    def test_watch_off_lets_it_go_on(self):
        r = self.stopped_run(watch=False)
        self.assertEqual(r["exitCode"], 0)
        self.assertNotIn("Stopped early", r["stderr"])


if __name__ == "__main__":
    unittest.main()
