"""Run the playground's own materiality tools over every threshold band.

    CONTINUUM_DIR=../continuum python harness/tool_table.py          # writes evals/tool_table.json
    CONTINUUM_DIR=../continuum python harness/tool_table.py --check  # fails if the file is stale

assess_materiality and compute_consolidation in
playground/decision-trace-timetravel/server.py are pure functions of threshold_usd,
and their result only changes where the threshold crosses a discrepancy amount. So
one call per band covers every threshold. The page's threshold slider reads this
table instead of reimplementing their arithmetic. threshold_usd is echoed back by
both tools, so the table leaves it out and the page puts the slider value back in.
"""

from __future__ import annotations

import json
import os
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "evals" / "tool_table.json"
PLAYGROUND = Path(os.environ.get("CONTINUUM_DIR", ROOT.parent / "continuum")) / "playground" / "decision-trace-timetravel"
TOOLS = ("assess_materiality", "compute_consolidation")


def load_server():
    sys.path.insert(0, str(PLAYGROUND))
    import server  # the playground's MCP server module, unchanged

    return server


def band_of(amounts: list[int], t: int) -> int:
    """Index of the band t falls in: band i means amounts[:i] are below t."""
    return sum(1 for a in amounts if a < t)


def build(server) -> dict:
    amounts = sorted({d["amount_usd"] for d in server.DISCREPANCIES})
    # band i covers thresholds in (amounts[i-1], amounts[i]]; its top value represents it
    reps = amounts + [amounts[-1] + 1]
    bands = []
    for i, t in enumerate(reps):
        outs = {}
        for name in TOOLS:
            out = dict(getattr(server, name)(t))
            out.pop("threshold_usd")
            outs[name] = out
        bands.append({"min_exclusive": amounts[i - 1] if i else None, "max_inclusive": amounts[i] if i < len(amounts) else None, **outs})
    return {
        "source": "continuum playground/decision-trace-timetravel/server.py at v2.1.0 (fa2f7de), called unchanged",
        "policy_threshold_usd": server.BUGGY_MATERIALITY_THRESHOLD_USD,
        "amounts_usd": amounts,
        "bands": bands,
    }


def verify(server, table: dict) -> None:
    rng = random.Random(7)
    samples = table["amounts_usd"] + [a + d for a in table["amounts_usd"] for d in (-1, 1)]
    samples += [rng.randint(1, 10_000_000) for _ in range(500)]
    for t in samples:
        band = table["bands"][band_of(table["amounts_usd"], t)]
        for name in TOOLS:
            want = getattr(server, name)(t)
            got = {"threshold_usd": t, **band[name]}
            assert got == want, (name, t, got, want)


def main() -> None:
    server = load_server()
    table = build(server)
    verify(server, table)
    text = json.dumps(table, indent=1) + "\n"
    if "--check" in sys.argv:
        if OUT.read_text() != text:
            sys.exit("evals/tool_table.json is stale: rerun harness/tool_table.py")
        print("tool_table.json matches the playground's tools")
        return
    OUT.write_text(text)
    print(f"wrote {OUT.relative_to(ROOT)}: {len(table['bands'])} bands")


if __name__ == "__main__":
    main()
