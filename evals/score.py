"""Score every saved run and write site/data.json for the page.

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
from checks import score  # noqa: E402

PRICES = {  # USD per 1M tokens: (input, output)
    "gemini/gemini-3.5-flash-lite": (0.30, 2.50),
}
CONFIGS = {
    "lite": "Gemini 3.5 Flash-Lite",
    "lite-strip-tools": "Flash-Lite, tools stripped (the old bug)",
}
TEXT_LIMIT = 1500  # trim long tool outputs and answers on the page


def trim(v):
    if isinstance(v, str) and len(v) > TEXT_LIMIT:
        return v[:TEXT_LIMIT] + f" ... [{len(v) - TEXT_LIMIT} more characters]"
    return v


def tail(v: str) -> str:
    """Answers are judged on their last line, so keep the end."""
    if len(v) > TEXT_LIMIT:
        return f"[{len(v) - TEXT_LIMIT} earlier characters cut] ... " + v[-TEXT_LIMIT:]
    return v


def slim_trace(trace: dict | None) -> list[dict]:
    if not trace:
        return []
    steps = []
    for s in trace["steps"]:
        steps.append({
            "kind": s["kind"],
            "agent": s["agent_name"],
            "decision": s["decision"],
            "input": trim(s["input"]) if not isinstance(s["input"], dict) else
            {k: trim(v) for k, v in s["input"].items()},
            "output": trim(s["output"]),
            "in_tokens": s["prompt_tokens"],
            "out_tokens": s["completion_tokens"],
            "at": s["started_at"],
            "status": s["status"],
        })
    return steps


def main() -> None:
    cases = {c["id"]: c for c in json.loads((ROOT / "evals" / "cases.json").read_text())["cases"]}
    runs = []
    for path in sorted((ROOT / "runs").glob("*/*.json")):
        run = json.loads(path.read_text())
        case = cases[run["case_id"]]
        steps = (run.get("trace") or {}).get("steps", [])
        tin = sum(s["prompt_tokens"] for s in steps)
        tout = sum(s["completion_tokens"] for s in steps)
        pin, pout = PRICES[run["model"]]
        runs.append({
            "config": run["config"],
            "model": run["model"],
            "case": case["id"],
            "mode": case["mode"],
            "repeat": run["repeat"],
            "message": case["message"],
            "expect": case["expect"],
            "answer": tail(run.get("final_response") or ""),
            "error": run.get("error"),
            "wall_ms": run["wall_ms"],
            "in_tokens": tin,
            "out_tokens": tout,
            "cost_usd": round(tin / 1e6 * pin + tout / 1e6 * pout, 6),
            "llm_calls": sum(1 for s in steps if s["kind"] == "llm_call"),
            "tool_calls": sum(1 for s in steps if s["kind"] == "tool_call"),
            "checks": score(run, case),
            "steps": slim_trace(run.get("trace")),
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
            "model": rs[0]["model"],
            "runs": len(rs),
            "runs_all_pass": len(all_pass),
            "cases": len(case_ids),
            "cases_all_repeats_pass": len(every_repeat),
            "by_check": by_check,
            "cost_usd_total": round(sum(r["cost_usd"] for r in rs), 4),
            "cost_usd_per_run": round(statistics.mean(r["cost_usd"] for r in rs), 5),
            "wall_ms_median": int(statistics.median(r["wall_ms"] for r in rs)),
            "tokens_per_run": int(statistics.mean(r["in_tokens"] + r["out_tokens"] for r in rs)),
        }

    out = {
        "generated": "2026-12-09",
        "continuum_commit": "fa2f7de",
        "summary": summary,
        "runs": runs,
    }
    (ROOT / "site").mkdir(exist_ok=True)
    (ROOT / "site" / "data.json").write_text(json.dumps(out, separators=(",", ":")))
    for cfg, s in summary.items():
        print(cfg, json.dumps({k: v for k, v in s.items() if k != "label"}))


if __name__ == "__main__":
    main()
