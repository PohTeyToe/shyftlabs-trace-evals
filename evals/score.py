"""Score every saved run with the Python checks and write evals/results.json.

    python evals/score.py           # writes evals/results.json
    python evals/score.py --check   # fails if results.json no longer matches the runs

The page scores the same runs in the browser with site/checks.js. build.mjs compares
its results with this file, check by check, and stops the build on any difference.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "evals"))
from checks import score  # noqa: E402

OUT = ROOT / "evals" / "results.json"


def main() -> None:
    cases = {c["id"]: c for c in json.loads((ROOT / "evals" / "cases.json").read_text())["cases"]}
    results = {}
    for path in sorted((ROOT / "runs").glob("*/*.json")):
        run = json.loads(path.read_text(encoding="utf-8"))
        key = f"{run['config']}/{run['case_id']}/{run['repeat']}"
        results[key] = score(run, cases[run["case_id"]])
    edge = json.loads((ROOT / "evals" / "edge_cases.json").read_text(encoding="utf-8"))
    for name, run in edge["cases"].items():
        results[f"edge/{name}"] = score(run, {"expect": edge["expect"]})
    text = json.dumps(results, indent=0, sort_keys=True) + "\n"
    if "--check" in sys.argv:
        if OUT.read_text(encoding="utf-8") != text:
            sys.exit("evals/results.json is stale: rerun python evals/score.py")
        print(f"results.json matches {len(results)} runs")
        return
    OUT.write_text(text, encoding="utf-8")
    runs = {k: r for k, r in results.items() if not k.startswith("edge/")}
    passing = sum(all(c["passed"] for c in r) for r in runs.values())
    print(f"wrote {OUT.relative_to(ROOT)}: {len(runs)} runs ({passing} pass every check), {len(results) - len(runs)} edge cases")


if __name__ == "__main__":
    main()
