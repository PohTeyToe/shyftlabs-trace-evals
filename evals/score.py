"""Score every saved run and write dist/data.json for the page.

    python evals/score.py

Reads runs/<config>/*.json (from harness/run.py) and evals/cases.json. Prices are
Google's paid-tier standard rates per 1M tokens, read from
https://aistudio.google.com/docs/pricing on 2026-12-09. Thinking tokens bill as output;
the trace's completion_tokens is what the cost uses.
"""

from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "evals"))
sys.path.insert(0, str(ROOT / "runtime"))
from checks import score, stated_verdict  # noqa: E402
from lab import audit  # noqa: E402

PRICES = {  # USD per 1M tokens: (input, output)
    "gemini/gemini-3.5-flash-lite": (0.30, 2.50),
}
CONFIGS = {
    "lite": "Tools enabled",
    "lite-strip-tools": "Tools removed",
}


def datasets() -> dict:
    cases = {c["id"]: c for c in json.loads((ROOT / "evals" / "cases.json").read_text())["cases"]}
    runs = []
    rates = {}
    for path in sorted((ROOT / "runs").glob("*/*.json")):
        run = json.loads(path.read_text())
        case = cases[run["case_id"]]
        steps = (run.get("trace") or {}).get("steps", [])
        tin = sum(s["prompt_tokens"] for s in steps)
        tout = sum(s["completion_tokens"] for s in steps)
        pin, pout = PRICES[run["model"]]
        if rates.setdefault(run["config"], (pin, pout)) != (pin, pout):
            raise ValueError("Mixed prices within one batch")
        runs.append({
            "config": run["config"],
            "recorded_errors": run["trace"]["metrics"]["error_count"],
            "case": case["id"],
            "mode": case["mode"],
            "repeat": run["repeat"],
            "message": case["message"],
            "expect": case["expect"],
            "verdict": stated_verdict(run.get("final_response") or ""),
            "answer": run.get("final_response") or "",
            "source": path.relative_to(ROOT).as_posix(),
            "fault": run["fault"],
            "trace_status": run["trace"]["status"],
            "error": run.get("error"),
            "wall_ms": run["wall_ms"],
            "in_tokens": tin,
            "out_tokens": tout,
            "cost_usd": round(tin / 1e6 * pin + tout / 1e6 * pout, 6),
            "llm_calls": sum(1 for s in steps if s["kind"] == "llm_call"),
            "tool_calls": sum(1 for s in steps if s["kind"] == "tool_call"),
            "checks": score(run, case),
            "steps": steps,
            "audit": [audit(s) for s in steps if s["kind"] == "tool_call"],
        })

    summary = {}
    for cfg in CONFIGS:
        rs = [r for r in runs if r["config"] == cfg]
        if not rs:
            continue
        by_check = {}
        for r in rs:
            for x in r["checks"]:
                by_check.setdefault(x["id"], 0)
                by_check[x["id"]] += x["passed"]
        all_pass = [r for r in rs if all(x["passed"] for x in r["checks"])]
        case_ids = sorted({r["case"] for r in rs})
        every_repeat = [c for c in case_ids
                        if all(all(x["passed"] for x in r["checks"]) for r in rs if r["case"] == c)]
        summary[cfg] = {
            "label": CONFIGS[cfg],
            "rates": list(rates[cfg]),
            "runs": len(rs),
            "runs_all_pass": len(all_pass),
            "cases": len(case_ids),
            "cases_all_repeats_pass": len(every_repeat),
            "by_check": by_check,
            "cost_usd_total": round(sum(r["cost_usd"] for r in rs), 4),
            "cost_usd_per_run": round(statistics.mean(r["cost_usd"] for r in rs), 5),
            "wall_ms_median": int(statistics.median(r["wall_ms"] for r in rs)),
            "tokens_per_run": round(statistics.mean(r["in_tokens"] + r["out_tokens"] for r in rs)),
        }

    return {
        "generated": "2026-12-09",
        "continuum_commit": "fa2f7de",
        "summary": summary,
        "runs": runs,
    }


def main() -> None:
    data = datasets()
    (ROOT / "dist").mkdir(exist_ok=True)
    (ROOT / "dist" / "data.json").write_text(json.dumps(data, separators=(",", ":")))
    for cfg, s in data["summary"].items():
        print(cfg, json.dumps(s))


if __name__ == "__main__":
    main()
