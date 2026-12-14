"""Derive the page and the archive notes from the exact inputs shipped with it."""
import json
import re

from evals.score import ROOT


def report(data):
    normal = [r for r in data["runs"] if not r["fault"]]
    stripped = [r for r in data["runs"] if r["fault"]]
    failures = []
    for r in data["runs"]:
        steps = {s["step_id"]: s for s in r["steps"]}
        for item in r["audit"]:
            if item["signal"] == "MCP_TOOL_ERROR" and item["status"] == "ok":
                failures.append({
                    **item, "mode": r["mode"], "stripped": bool(r["fault"]),
                    "hash": f'{r["config"]}/{r["case"]}/{r["repeat"]}',
                    "output": steps[item["step"]]["output"],
                })

    def result(r, key):
        return next(c for c in r["checks"] if c["id"] == key)

    def wrong_amount(r, amount):
        check = result(r, "threshold")
        return not check["passed"] and f"${amount:,}" in check["detail"]

    d1 = [r for r in normal if wrong_amount(r, 2_000_000)]
    prose = [r for r in normal if not result(r, "verdict_line")["passed"]]
    known = {c["tool"].removeprefix("trace__") for r in normal for c in r["audit"] if not c["flag"]}
    invented = list(dict.fromkeys(c["tool"] for r in stripped for c in r["audit"]
                                   if c["tool"].split("__")[-1] not in known))
    evidence = ROOT / "evidence"
    stock = json.loads((evidence / "stock.json").read_text())
    patched = json.loads((evidence / "patched.json").read_text())
    for failure in failures:
        key = failure["hash"] + "/" + failure["step"]
        for name, capture in (("stock", stock[key]), ("patched", patched[key])):
            failure[name] = {k: capture["step"][k] for k in ["status", "error"]}
    outcome_log = (evidence / "outcome-after.txt").read_text()
    outcome_passed = int(re.search(r"(\d+) passed", outcome_log)[1])
    before = (evidence / "gemini-before.txt").read_text()
    after = (evidence / "gemini-after.txt").read_text()
    failed, passed = map(int, re.search(r"(\d+) failed, (\d+) passed", before).groups())
    suite = int(re.search(r"(\d+) passed", after)[1])
    attempt = json.loads((evidence / "gemini-direct-refusal.json").read_text())
    first, = attempt["turns"]
    provider, model = attempt["model"].split("/")
    # The tool result belongs on the next request. Only the initial refusal was recorded.
    gemini = {"provider": provider + "/", "family": re.match(r"gemini-(\d+)", model)[1],
              "resultTurn": first["turn"] + 1}
    base = data["summary"]["lite"]
    injected = data["summary"]["lite-strip-tools"]
    return {
        "failures": failures,
        "outcomePassed": outcome_passed,
        "normal": sum(not f["stripped"] for f in failures),
        "stripped": sum(f["stripped"] for f in failures),
        "noErrors": sum(r["recorded_errors"] == 0 for r in data["runs"]),
        "zeroLatency": sum(s["latency_ms"] == 0 for r in data["runs"] for s in r["steps"]),
        "clean": sum(r["verdict"] == "CLEAN" for r in stripped),
        "total": f'${base["cost_usd_total"]:.2f}',
        "calls": sum(len(r["audit"]) for r in data["runs"]),
        "modes": len({r["mode"] for r in normal}),
        "repeats": len({r["repeat"] for r in normal}),
        "checks": len(base["by_check"]),
        "cost": f'${base["cost_usd_per_run"]:.4f}',
        "tokens": f'{base["tokens_per_run"]:,}',
        "median": f'{base["wall_ms_median"] / 1000:.1f}',
        "d1": len(d1),
        "d1Modes": " and ".join(sorted({r["mode"] for r in d1})),
        "strict": sum(r["mode"] == "router" and wrong_amount(r, 1_000_000) for r in normal),
        "prose": len(prose),
        "proseModes": " and ".join(sorted({r["mode"] for r in prose})),
        "invented": ", ".join(invented[:3]),
        "base": base,
        "injected": injected,
        "probe": json.loads((evidence / "probe.json").read_text()),
        "failed": failed,
        "patchTests": failed + passed,
        "suite": suite,
        "gemini": gemini,
        "date": data["generated"],
        "inputPrice": f'{base["rates"][0]:.2f}',
        "outputPrice": f'{base["rates"][1]:.2f}',
    }
