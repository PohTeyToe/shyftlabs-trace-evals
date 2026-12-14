"""Run a lookup miss or replay every recorded miss. No model or MCP server."""
import argparse
import asyncio
import json
import logging
import os
from pathlib import Path

os.environ.update(LANGFUSE_ENABLED="false", MEMORY_ENABLED="false", SESSION_ENABLED="false")

from continuum import BaseAgent, ToolExecutor
from continuum.agent.execution.trace_capture import record_tool_steps
from continuum.agent.services.tool_service import ToolService
from continuum.agent.trace.recorder import TraceRecorder
from continuum.agent.types import ToolExecutionSummary
from continuum.agent.utils.context_utils import create_run_context


async def probe(service, name="compute_consolidation", args=None):
    agent = BaseAgent(name="probe")
    call = {"id": "a", "function": {"name": name, "arguments": json.dumps(args or {})}}
    summary = ToolExecutionSummary()
    ctx = create_run_context()
    results = await service.execute_tools_batch(agent, [call], ctx, tool_summary=summary)
    recorder = TraceRecorder(ctx.run_id, agent.name)
    record_tool_steps(recorder, agent.name, 1, [call], results, None)
    return {
        "messages": results,
        "success_count": summary.success_count,
        "error_count": summary.error_count,
        "step": recorder.trace.steps[0].to_dict(),
    }


async def run(replay):
    executor = ToolExecutor()
    await executor.initialize()
    service = ToolService(tool_executor=executor)
    if not replay:
        return await probe(service)
    captures = {}
    for file in sorted((Path(__file__).resolve().parents[1] / "runs").glob("*/*.json")):
        raw = json.loads(file.read_text())
        for step in raw["trace"]["steps"]:
            if step["kind"] != "tool_call" or "not found in registry" not in step["output"]:
                continue
            key = f'{raw["config"]}/{raw["case_id"]}/{raw["repeat"]}/{step["step_id"]}'
            captures[key] = await probe(service, step["input"]["tool"], step["input"]["args"])
    return captures


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--replay", action="store_true")
    print(json.dumps(asyncio.run(run(parser.parse_args().replay)), indent=2))
