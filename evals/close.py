"""Select specific recorded outcomes for the illustrated April report."""
import json
import re

from evals.checks import tool_name


def close_examples(data):
    by_id = {f'{r["config"]}/{r["case"]}/{r["repeat"]}': r for r in data["runs"]}
    examples = {
        "standard": "lite/debate-plain/1",
        "off": "lite-strip-tools/debate-plain/1",
        "retry": "lite/handoff-plain/3",
        "strict": "lite/router-strict/1",
    }
    standard = by_id[examples["standard"]]
    cases = {}
    for label, key in examples.items():
        run = by_id[key]
        attempts = [s for s in run["steps"] if s["kind"] == "tool_call"
                    and tool_name(s) == "compute_consolidation"]
        first, final = attempts[0], attempts[-1]
        failed = "not found in registry" in first["output"]
        if run["fault"]:
            # The failed call produced NO balance. Compare against the successful
            # run of exactly the same prompt, topology and dollar threshold.
            control = cases["standard"]
            if (standard["message"] != run["message"] or standard["case"] != run["case"]
                    or any('not found in registry' not in s['output'] for s in attempts)
                    or control["limit"] != first["input"]["args"]["threshold_usd"]):
                raise ValueError("No matching control for the finance comparison")
            books = calculation = None
        else:
            books = json.loads(final["output"])
            calculation = f'{key}/{final["step_id"]}'
        cases[label] = {
            "control": "standard" if run["fault"] else None,
            "trace": f'{key}/{first["step_id"]}',
            "record": {
                "number": run["steps"].index(first) + 1,
                "started": first["started_at"],
                "status": first["status"],
                "tool": tool_name(first),
            },
            "calculation": calculation,
            "limit": final["input"]["args"]["threshold_usd"],
            "books": books,
            "firstFailed": failed,
            "loggedOk": first["status"] == "ok",
            "clean": run["verdict"] == "CLEAN",
            "disabled": bool(run["fault"]),
        }
    period = re.search(r"([A-Z][a-z]+ \d{4}) month-end", standard["message"])[1]
    return {"period": period, "cases": cases}
