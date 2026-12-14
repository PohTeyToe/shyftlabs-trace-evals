import json
import unittest

from evals.close import close_examples
from evals.score import datasets, ROOT


class CloseComparison(unittest.TestCase):
    def test_illustration_matches_raw_steps(self):
        example = close_examples(datasets())
        cases = example["cases"]
        self.assertEqual(example["period"], "April 2026")
        for name, case in cases.items():
            config, prompt, repeat, step_id = case["trace"].split("/")
            run = json.loads((ROOT / "runs" / config / f"{prompt}__r{repeat}.json").read_text())
            self.assertEqual(run["final_response"].splitlines()[-1],
                             "DECISION: CLEAN" if case["clean"] else "DECISION: CONTROL_ISSUE")
            step = next(s for s in run["trace"]["steps"] if s["step_id"] == step_id)
            self.assertEqual(case["record"], {
                "number": run["trace"]["steps"].index(step) + 1,
                "started": step["started_at"],
                "tool": step["input"]["tool"].removeprefix("trace__"),
                "status": step["status"],
            })
            self.assertEqual(step["status"], "ok")
            self.assertTrue(case["loggedOk"])
            self.assertEqual(case["disabled"], name == "off")
            self.assertEqual(case["firstFailed"], name in ("off", "retry"))
            self.assertEqual("not found in registry" in step["output"], case["firstFailed"])
            self.assertEqual(case["clean"], name in ("off", "strict"))
            books = case["books"]
            if name == "off":
                self.assertIsNone(books)
                self.assertIsNone(case["calculation"])
                self.assertEqual(case["control"], "standard")
                self.assertEqual(case["limit"], step["input"]["args"]["threshold_usd"])
                self.assertEqual(case["limit"], cases["standard"]["limit"])
                for attempt in run["trace"]["steps"]:
                    if attempt["kind"] == "tool_call":
                        self.assertIn("not found in registry", attempt["output"])
                continue
            self.assertIsNone(case["control"])
            verified = next(s for s in run["trace"]["steps"] if s["step_id"] == case["calculation"].split("/")[-1])
            self.assertEqual(json.loads(verified["output"]), books)
            self.assertEqual(books["required_adjustments_usd"], 2_000_000)
            self.assertEqual(books["threshold_usd"], case["limit"])
            self.assertEqual(books["suspense_balance_usd"], 0 if name == "strict" else 2_000_000)
            self.assertEqual(books["balanced"], name == "strict")
            self.assertEqual(books["booked_adjustments_usd"], 2_000_000 if name == "strict" else 0)
