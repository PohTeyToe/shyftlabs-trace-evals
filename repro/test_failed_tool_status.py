"""Repro: Continuum records a failed tool call with status "ok".

No model and no network. Uses Continuum's own ToolExecutor, Executor and
TraceRecorder, unchanged, at v2.1.0 (fa2f7de).

    pip install -e <continuum clone> pytest pytest-asyncio
    pytest -q repro/test_failed_tool_status.py

The test asserts what a trace reader would want. It fails on v2.1.0.
"""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from continuum.agent.base import BaseAgent
from continuum.agent.config import AgentConfig
from continuum.agent.execution.executor import Executor
from continuum.agent.trace import StepKind
from continuum.agent.trace.recorder import TraceRecorder
from continuum.agent.types import RunContext, RunState
from continuum.llm.types import FunctionCall, ToolCall
from continuum.tools.executor import ToolExecutor

pytestmark = pytest.mark.asyncio


def _llm_response(content: str, tool_calls=None):
    return SimpleNamespace(
        content=content,
        tool_calls=tool_calls,
        usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5, total_tokens=15),
        model="fake",
        finish_reason="stop",
    )


async def test_unregistered_tool_is_recorded_as_ok() -> None:
    call = ToolCall(id="c1", function=FunctionCall(name="get_policy", arguments="{}"))

    # 1. The real ToolExecutor with no tools turns the failure into tool content.
    results = await ToolExecutor(tool_registry={}).execute_tool_calls([call])
    content = results[0].content
    assert content.startswith("Error executing tool 'get_policy'")

    # 2. The real Executor records that result into the trace.
    llm = SimpleNamespace(
        chat=AsyncMock(side_effect=[_llm_response("", tool_calls=[call]), _llm_response("Done.")])
    )
    handler = SimpleNamespace(execute_tools_batch=AsyncMock(return_value=[r.to_dict() for r in results]))
    ctx = RunContext(run_id="run_x", session_id=None)
    ctx.recorder = TraceRecorder("run_x", "agent", "q")
    agent = BaseAgent(name="agent", instructions="help", config=AgentConfig())
    await Executor(llm_client=llm, tool_handler=handler).execute_loop(
        agent, [{"role": "user", "content": "q"}], ctx, RunState(run_id="run_x")
    )

    step = next(s for s in ctx.recorder.trace.steps if s.kind is StepKind.TOOL_CALL)
    print("status:", step.status, "| error:", step.error, "| output:", step.output[:80])
    assert step.status == "error", "a failed tool call is recorded with status 'ok'"
    assert step.error, "the failure text is in output, and error is empty"
