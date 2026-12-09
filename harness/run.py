"""Run Continuum's decision-trace-timetravel playground and save each run's decision trace.

The playground is used unchanged from a Continuum checkout (CONTINUUM_DIR). Its MCP
server must already be running on :8896 (python server.py in the playground folder).
Each run's full DecisionTrace is written to runs/<config>/<case>__<mode>__r<n>.json.

    python harness/run.py --model gemini/gemini-2.5-flash-lite --config lite
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTINUUM = Path(os.environ.get("CONTINUUM_DIR", ROOT.parent / "continuum")).resolve()
PLAYGROUND = CONTINUUM / "playground" / "decision-trace-timetravel"

# Trace on and kept in memory; no Redis, Qdrant or Langfuse needed for an eval run.
os.environ.update(
    DECISION_TRACE_ENABLED="true",
    DECISION_TRACE_DETAIL="full",
    DECISION_TRACE_STORE="memory",
    DECISION_TRACE_CHECKPOINT="false",
    MEMORY_ENABLED="false",
    SESSION_ENABLED="false",
    LANGFUSE_ENABLED="false",
    LOG_LEVEL="WARNING",
)
sys.path.insert(0, str(PLAYGROUND))

import agents as playground_agents  # noqa: E402  (the playground's own agent definitions)

BUILDERS = playground_agents.BUILDERS

# --strip-tools puts back the bug the playground's _tools() docstring describes: every
# stage built with tools=[], so agents narrate a verdict instead of computing it.
if "--strip-tools" in sys.argv:
    playground_agents._tools = lambda tools, names: []

if os.environ.get("GEMINI_SIGNATURE_FIX", "1") == "1":
    sys.path.insert(0, str(ROOT / "harness"))
    import gemini_fix  # noqa: E402

    gemini_fix.apply()

from continuum import (  # noqa: E402
    AgentRunner,
    MCPServerStreamableHttp,
    MCPUtil,
    RunnerConfig,
    ToolExecutor,
)
from continuum.agent.trace.config import get_trace_store  # noqa: E402
from continuum.agent.trace.types import TraceDetail  # noqa: E402
from continuum.agent.utils.context_utils import create_run_context  # noqa: E402

# Same split as the playground's web.py: workflows run via execute(), handoff via runner.run().
WORKFLOW_MODES = {"sequential", "router", "loop", "parallel", "planning", "reflection",
                  "scatter", "supervised", "debate"}
MAX_TURNS = 12


async def run_one(runner, entry, mode: str, message: str) -> dict:
    ctx = create_run_context(max_turns=MAX_TURNS)
    started = time.monotonic()
    error = None
    content = ""
    run_id = ctx.run_id
    try:
        if mode in WORKFLOW_MODES:
            resp = await entry.execute(message, runner, ctx)
        else:
            resp = await runner.run(entry, message, context=ctx)
        content = resp.content or ""
        run_id = resp.run_id or ctx.run_id
    except Exception as e:  # a crashed run is a result too; record it and move on
        error = f"{type(e).__name__}: {e}"
    wall_ms = int((time.monotonic() - started) * 1000)
    trace = await get_trace_store().get(run_id)
    return {
        "run_id": run_id,
        "mode": mode,
        "message": message,
        "final_response": content,
        "error": error,
        "wall_ms": wall_ms,
        "trace": trace.to_dict(TraceDetail.FULL) if trace else None,
    }


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--config", required=True, help="label for this model setting, e.g. lite")
    ap.add_argument("--cases", default=str(ROOT / "evals" / "cases.json"))
    ap.add_argument("--repeats", type=int, default=3)
    ap.add_argument("--only", default="", help="comma list of case ids")
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--strip-tools", action="store_true", help="fault injection, see top of file")
    args = ap.parse_args()

    cases = json.loads(Path(args.cases).read_text())["cases"]
    if args.only:
        keep = set(args.only.split(","))
        cases = [c for c in cases if c["id"] in keep]
    out_dir = ROOT / "runs" / args.config
    out_dir.mkdir(parents=True, exist_ok=True)

    mcp = MCPServerStreamableHttp(params={"url": "http://localhost:8896/mcp"}, name="trace",
                                  client_session_timeout_seconds=30)
    await mcp.connect()
    tool_defs = await MCPUtil.get_function_tools(mcp)
    tools = [t if isinstance(t, dict) else t.model_dump() for t in tool_defs]
    te = ToolExecutor({mcp: None})
    await te.initialize()
    runner = AgentRunner(tool_executor=te, config=RunnerConfig(default_max_turns=MAX_TURNS))
    entries = {}
    for mode, builder in BUILDERS.items():
        entry, agents = builder(tools, te, args.model)
        entries[mode] = entry
        for a in agents:
            runner.register_agent(a)

    sem = asyncio.Semaphore(args.concurrency)
    jobs = []
    for case in cases:
        for r in range(1, args.repeats + 1):
            path = out_dir / f"{case['id']}__r{r}.json"
            if path.exists():
                continue
            jobs.append((case, r, path))

    async def do(case, r, path):
        async with sem:
            res = await run_one(runner, entries[case["mode"]], case["mode"], case["message"])
            res.update(case_id=case["id"], repeat=r, model=args.model, config=args.config,
                       fault="strip-tools" if args.strip_tools else None)
            path.write_text(json.dumps(res, indent=1, default=str))
            print(f"DONE {case['id']} r{r}: {res['wall_ms']} ms, error={str(res['error'])[:120]}",
                  flush=True)

    await asyncio.gather(*(do(*j) for j in jobs))


if __name__ == "__main__":
    asyncio.run(main())
