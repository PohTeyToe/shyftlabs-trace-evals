import hashlib
import json
import statistics
import unittest
from pathlib import Path

from evals.report import report
from evals.score import ROOT, datasets
from lab import inspect_output, replay, run_lab


class Evidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = datasets()
        cls.report = report(cls.data)

    def test_finding_matches_full_outputs_and_native_metrics(self):
        found = []
        counts = {}
        for run in self.data["runs"]:
            raw = json.loads((ROOT / run["source"]).read_text())
            self.assertEqual(run["steps"], raw["trace"]["steps"])
            self.assertEqual(run["message"], raw["message"])
            self.assertEqual(raw["trace"]["metrics"]["error_count"], 0)
            self.assertEqual(raw["trace"]["status"], "success")
            self.assertTrue(raw["trace"]["created_at"].startswith(self.report["date"]))
            for step in run["steps"]:
                self.assertEqual(step["latency_ms"], 0)
                if step["kind"] != "tool_call":
                    continue
                self.assertEqual(step["status"], "ok")
                self.assertIsNone(step["error"])
                if "not found in registry" in step["output"]:
                    found.append((f'{run["config"]}/{run["case"]}/{run["repeat"]}', step["step_id"]))
                    counts[raw["fault"]] = counts.get(raw["fault"], 0) + 1
                else:
                    self.assertIsInstance(json.loads(step["output"]), dict)
        self.assertEqual(found, [(c["hash"], c["step"]) for c in self.report["failures"]])
        self.assertEqual(counts, {None: 2, "strip-tools": 47})
        self.assertEqual(self.report["calls"], 392)
        self.assertEqual(len(found), self.report["normal"] + self.report["stripped"])

    def test_patch_replay_preserves_messages_and_reports_each_failure(self):
        before, after = (json.loads(Path(f"evidence/{name}.json").read_text()) for name in ("stock", "patched"))
        misses = {item["hash"] + "/" + item["step"]: item for item in self.report["failures"]}
        self.assertEqual(misses.keys(), before.keys())
        self.assertEqual(before.keys(), after.keys())
        for key, item in misses.items():
            raw, fixed = before[key], after[key]
            self.assertEqual(raw["messages"], fixed["messages"])
            self.assertEqual(raw["messages"][0]["content"], item["output"])
            self.assertEqual(raw["step"]["output"], item["output"])
            self.assertEqual(fixed["step"]["output"], item["output"])
            self.assertEqual(raw["step"]["input"], fixed["step"]["input"])
            original = next(r for r in self.data["runs"] if f'{r["config"]}/{r["case"]}/{r["repeat"]}' == item["hash"])
            step = next(s for s in original["steps"] if s["step_id"] == item["step"])
            self.assertEqual(step["input"], raw["step"]["input"])
            self.assertEqual(item["stock"], {"status": "ok", "error": None})
            self.assertEqual(item["patched"], {"status": "error", "error": "tool_execution_failed"})
            self.assertEqual((raw["success_count"], raw["error_count"]), (1, 0))
            self.assertEqual((fixed["success_count"], fixed["error_count"]), (0, 1))
        self.assertEqual(self.report["outcomePassed"], 898)

    def test_archive_totals_and_price_calculation(self):
        for cfg, totals in self.data["summary"].items():
            runs = [r for r in self.data["runs"] if r["config"] == cfg]
            costs, tokens = [], []
            for r in runs:
                trace = json.loads(Path(r["source"]).read_text())["trace"]
                prompt = sum(s["prompt_tokens"] for s in trace["steps"])
                completion = sum(s["completion_tokens"] for s in trace["steps"])
                tokens.append(prompt + completion)
                cost = round(prompt / 1e6 * .30 + completion / 1e6 * 2.50, 6)
                costs.append(cost)
                self.assertEqual(r["cost_usd"], cost)
                self.assertEqual(len(r["checks"]), 7)
            self.assertEqual(totals["cost_usd_total"], round(sum(costs), 4))
            self.assertEqual(totals["tokens_per_run"], round(statistics.mean(tokens)))
            self.assertEqual(totals["cost_usd_per_run"], round(statistics.mean(costs), 5))
            self.assertEqual(totals["wall_ms_median"], int(statistics.median(r["wall_ms"] for r in runs)))
        r = self.report
        self.assertEqual((r["modes"], r["checks"], r["repeats"]), (10, 7, 3))
        self.assertEqual((r["d1"], r["strict"], r["prose"]), (3, 9, 18))
        self.assertEqual([r["base"][k] for k in ["runs", "runs_all_pass", "cases", "cases_all_repeats_pass"]], [93, 62, 31, 19])
        self.assertEqual(list(r["base"]["by_check"].values()), [93, 75, 91, 93, 81, 75, 64])
        self.assertEqual(list(r["injected"]["by_check"].values()), [10, 8, 0, 0, 1, 0, 4])
        self.assertEqual((r["injected"]["runs_all_pass"], r["injected"]["runs"]), (0, 10))
        self.assertEqual((r["cost"], r["tokens"], r["median"]), ("$0.0031", "5,427", "4.2"))
        self.assertEqual((r["noErrors"], r["zeroLatency"], r["clean"], r["total"]), (103, 1324, 4, "$0.28"))
        self.assertEqual((r["failed"], r["patchTests"], r["suite"]), (3, 4, 344))

    def test_gemini_capture_stopped_before_the_tool_result(self):
        raw = (ROOT / "evidence/gemini-direct-refusal.json").read_text()
        self.assertNotRegex(raw, r"(?i)authorization|x-goog-api-key|AIza[\w-]{30}|headers")
        attempt = json.loads(raw)
        self.assertEqual(attempt["continuum"], "fa2f7de01ddeb1938985475490bd0abc9174eb03")
        self.assertIsNone(attempt["patch_sha256"])
        first, = attempt["turns"]
        self.assertEqual(first["turn"], 1)
        self.assertEqual(first["endpoint"], "/v1beta/openai/chat/completions")
        self.assertEqual(attempt["model"], "gemini/" + first["request"]["model"])
        self.assertEqual(first["request"]["tool_choice"], "required")
        self.assertEqual(first["request"]["tools"][0]["function"]["name"], "get_close_status")
        self.assertEqual(first["status"], 402)
        error = first["response"][0]["error"]
        self.assertEqual((error["code"], error["status"]), (402, "RESOURCE_EXHAUSTED"))
        self.assertIn("prepayment credits are depleted", error["message"])
        self.assertEqual(self.report["gemini"], {"family": "3", "provider": "gemini/", "resultTurn": 2})
        self.assertNotIn(error["message"], json.dumps(self.report))

    def test_distinct_verdict_groups_and_recoveries(self):
        removed = [r for r in self.data["runs"] if r["fault"]]
        clean = {r["case"] for r in removed if r["answer"].endswith("DECISION: CLEAN")}
        right = {r["case"] for r in removed if r["answer"].endswith("DECISION: CONTROL_ISSUE")}
        self.assertEqual(len(clean), self.report["clean"])
        self.assertEqual(len(right), self.report["injected"]["by_check"]["right_verdict"])
        self.assertTrue(clean.isdisjoint(right))
        for r in removed:
            self.assertTrue(all(a["signal"] == "MCP_TOOL_ERROR" for a in r["audit"]))
        for r in self.data["runs"]:
            if r["fault"]:
                continue
            for index, call in enumerate(r["audit"]):
                if call["flag"]:
                    self.assertEqual(r["mode"], "handoff")
                    retry = r["audit"][index + 1]
                    self.assertEqual(retry["tool"], "trace__" + call["tool"])
                    self.assertEqual(retry["signal"], "Data")
                    self.assertTrue(r["answer"].endswith("DECISION: CONTROL_ISSUE"))

    def test_browser_recorder_matches_native_probe(self):
        probe = self.report["probe"]
        step = replay(probe["messages"][0]["content"])
        self.assertEqual((probe["success_count"], probe["error_count"]), (1, 0))
        for k in step.keys() - {"started_at"}:
            self.assertEqual(step[k], probe["step"][k])
        for line in Path("runtime/SHA256SUMS").read_text().splitlines():
            digest, file = line.split()
            self.assertEqual(hashlib.sha256(Path(file).read_bytes()).hexdigest(), digest)

    def test_trace_import_round_trips_all_runs(self):
        for run in self.data["runs"]:
            result = json.loads(run_lab("trace", Path(run["source"]).read_text()))
            self.assertEqual(result["calls"], run["audit"])
        for bad in ("garbage", "[]", '{"steps":[null]}', '{"steps":[{"kind":"tool_call"}]}'):
            self.assertIn("error", json.loads(run_lab("trace", bad)))

    def test_paste_names_missing_trace_and_step_fields(self):
        def problem(raw):
            return json.loads(run_lab("trace", json.dumps(raw)))["error"]

        self.assertIn("run_id, root_agent and steps", problem({}))
        self.assertIn("Add run_id and root_agent to the trace. Step 1 needs step_id, kind and agent_name", problem({"steps": [{}]}))
        self.assertIn("root_agent", problem({"trace": {"run_id": "a", "steps": []}}))
        trace = {"run_id": "a", "root_agent": "bot", "steps": []}
        self.assertIn("no tool calls", problem(trace))
        self.assertIn("JSON list", problem({**trace, "steps": None}))
        trace["steps"].append({"step_id": "one", "kind": "llm_call", "agent_name": "bot"})
        trace["steps"].append({"kind": "tool_call"})
        self.assertIn("Step 2 needs step_id, agent_name and status", problem(trace))
        trace["steps"][1].update(step_id="two", agent_name="bot", status=" ")
        self.assertIn("Step 2 needs status", problem({"trace": trace}))
        trace["steps"][1].update(status="ok", kind="bad")
        self.assertIn("Step 2 has an unknown kind", problem(trace))
        self.assertIn("line 2", json.loads(run_lab("trace", "{\n!"))["error"])

    def test_output_is_data_and_ambiguous_text_stays_unknown(self):
        for text, signal in [('{"error":"oops"}', "Error object"), ("Timeout", "Error text"),
                             ('{"ok":true}', "Data"), ("{}", "Unknown"),
                             ("<img src=x>", "Unknown"), ('{"text":"MCP_TOOL_ERROR"}', "Data")]:
            self.assertEqual(inspect_output(text), signal)
            self.assertEqual(replay(text)["output"], text)
