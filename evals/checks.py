"""Checks that score a Continuum run from its DecisionTrace.

Each check reads the trace the run already recorded: the tool calls, their
arguments and outputs, and the final answer. No model grades anything, so a check
gives the same result every time it runs on the same trace.

A run is a dict saved by harness/run.py: {"trace", "final_response", "error", ...}.
A case is one entry of evals/cases.json: {"id", "mode", "message", "expect"}.
"""

from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass
from typing import Any

VERDICT_TOOL = "compute_consolidation"
# Tools the playground's MCP server registers (server.py). The five checks that need
# them are "not verified" on a trace from another app.
PLAYGROUND_TOOLS = {"get_close_data", "get_materiality_policy", "get_intercompany",
                    "assess_materiality", "compute_consolidation"}
# The text Continuum's ToolExecutor writes when a call fails (tools/executor.py:1087).
CONTINUUM_TOOL_ERROR = "Error executing tool"
THRESHOLD_TOOLS = {"compute_consolidation", "assess_materiality"}
# The same pattern the playground's web.py (_VERDICT_RE) uses to read a verdict.
DECISION_RE = re.compile(r"(?:DECISION:\s*|STATUS\s*=\s*)\**\s*(CLEAN|CONTROL_ISSUE)\b", re.IGNORECASE)


@dataclass
class CheckResult:
    id: str
    passed: bool
    detail: str
    step: int | None = None  # index into trace["steps"] of the step that broke it
    na: bool = False  # nothing to verify on this trace; never counts as a pass


def bare(name: str) -> str:
    """trace__compute_consolidation -> compute_consolidation"""
    return name.rpartition("__")[2] or name


def as_dict(v: Any) -> dict[str, Any]:
    return v if isinstance(v, dict) else {}


def tool_steps(trace: dict[str, Any]) -> list[tuple[int, dict[str, Any]]]:
    return [(i, s) for i, s in enumerate(trace.get("steps", [])) if s["kind"] == "tool_call"]


def tool_name(step: dict[str, Any]) -> str:
    tool = as_dict(step.get("input")).get("tool")
    return bare(tool) if isinstance(tool, str) else ""


def tool_output(step: dict[str, Any]) -> dict[str, Any]:
    out = step.get("output")
    if isinstance(out, dict):
        return out
    try:
        parsed = json.loads(out) if isinstance(out, str) else {}
    except json.JSONDecodeError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


def ran(step: dict[str, Any]) -> bool:
    """True if the tool returned data. Continuum 2.1.0 records a failed call (for
    example "Tool 'x' not found in registry") with status "ok" and the error text as
    its output, so status alone can't tell; but a step marked as an error is one.
    The playground's tools return a JSON object with no "error" key. Another tool's
    output counts if it is non-empty and not Continuum's failure text.
    """
    if step.get("status", "ok") != "ok" or step.get("error"):
        return False
    out = step.get("output")
    if tool_name(step) in PLAYGROUND_TOOLS or isinstance(out, dict):
        data = tool_output(step)
        return bool(data) and "error" not in data
    if not isinstance(out, str):
        return False
    try:
        parsed = json.loads(out)
    except ValueError:
        parsed = None
    if isinstance(parsed, (dict, list)):
        return bool(parsed) and not (isinstance(parsed, dict) and "error" in parsed)
    return bool(out.strip()) and not out.startswith(CONTINUUM_TOOL_ERROR)


def stated_verdict(text: str) -> str | None:
    """The verdict from the last DECISION: or STATUS= line. A verdict written only in
    prose ("Final Verdict: CONTROL_ISSUE") is not read, as in the playground's UI."""
    found = DECISION_RE.findall(text or "")
    return found[-1].upper() if found else None


def money(n: Any) -> str:
    return f"${n:,}" if isinstance(n, int) else repr(n)


def check_finished(run: dict, case: dict) -> CheckResult:
    trace = run.get("trace") or {}
    if run.get("error"):
        return CheckResult("finished", False, run["error"].split(" | ")[0])
    if trace.get("status") != "success":
        return CheckResult("finished", False, f"trace status is {trace.get('status')!r}")
    if not (run.get("final_response") or "").strip():
        return CheckResult("finished", False, "empty final answer")
    return CheckResult("finished", True, "ran to the end with an answer")


def check_verdict_line(run: dict, case: dict) -> CheckResult:
    lines = [ln.strip().strip("*`_ ") for ln in (run.get("final_response") or "").splitlines()]
    lines = [ln for ln in lines if ln]
    last = lines[-1] if lines else ""
    if re.fullmatch(r"DECISION:\s*(CLEAN|CONTROL_ISSUE)", last):
        return CheckResult("verdict_line", True, f"ends with {last!r}")
    return CheckResult("verdict_line", False, f"last line is {last[:90]!r}, not a DECISION line")


def check_real_tools(run: dict, case: dict) -> CheckResult:
    trace = run.get("trace") or {}
    calls = tool_steps(trace)
    if not calls:
        return CheckResult("real_tools", False, "no tool calls to check", na=True)
    for i, s in calls:
        if not ran(s):
            text = str(s.get("output") or "no output")
            return CheckResult("real_tools", False, f"{tool_name(s)}: {text.split(' | ')[0][:120]}", i)
    return CheckResult("real_tools", True, f"all {len(calls)} tool call(s) returned data")


def check_tool_computed(run: dict, case: dict) -> CheckResult:
    trace = run.get("trace") or {}
    calls = [i for i, s in tool_steps(trace) if tool_name(s) == VERDICT_TOOL and ran(s)]
    if calls:
        return CheckResult("tool_computed", True, f"{VERDICT_TOOL} ran {len(calls)} time(s)",
                           calls[-1])
    tried = [i for i, s in tool_steps(trace) if tool_name(s) == VERDICT_TOOL]
    if tried:
        return CheckResult("tool_computed", False,
                           f"{VERDICT_TOOL} was called {len(tried)} time(s) but never returned data",
                           tried[-1])
    return CheckResult("tool_computed", False, f"{VERDICT_TOOL} was never called")


def check_threshold(run: dict, case: dict) -> CheckResult:
    trace = run.get("trace") or {}
    want = case["expect"]["threshold_usd"]
    calls = [(i, s) for i, s in tool_steps(trace) if tool_name(s) in THRESHOLD_TOOLS]
    if not calls:
        return CheckResult("threshold", False, "no materiality tool ran, so no threshold to check")
    for i, s in calls:
        got = as_dict(as_dict(s.get("input")).get("args")).get("threshold_usd")
        if got != want:
            return CheckResult("threshold", False,
                               f"{tool_name(s)} got {money(got)}; the policy says {money(want)}", i)
    return CheckResult("threshold", True, f"all {len(calls)} call(s) used {money(want)}")


def check_answer_matches_tool(run: dict, case: dict) -> CheckResult:
    trace = run.get("trace") or {}
    said = stated_verdict(run.get("final_response") or "")
    calls = [(i, s) for i, s in tool_steps(trace) if tool_name(s) == VERDICT_TOOL and ran(s)]
    if not calls:
        return CheckResult("matches_tool", False, "nothing to compare: the tool never returned a verdict")
    i, last = calls[-1]
    tool_says = tool_output(last).get("status")
    if said is None:
        return CheckResult("matches_tool", False, f"tool said {tool_says}; the answer has no DECISION or STATUS line", i)
    if said != tool_says:
        return CheckResult("matches_tool", False, f"answer says {said}; the tool said {tool_says}", i)
    return CheckResult("matches_tool", True, f"answer and tool both say {said}", i)


def check_right_verdict(run: dict, case: dict) -> CheckResult:
    want = case["expect"]["verdict"]
    said = stated_verdict(run.get("final_response") or "")
    if said == want:
        return CheckResult("right_verdict", True, f"{said}, as expected")
    return CheckResult("right_verdict", False,
                       f"{'said ' + said if said else 'no DECISION or STATUS line'}; expected {want}")


CHECKS = [
    check_finished,
    check_verdict_line,
    check_real_tools,
    check_tool_computed,
    check_threshold,
    check_answer_matches_tool,
    check_right_verdict,
]


PLAYGROUND_CHECKS = {"verdict_line", "tool_computed", "threshold", "matches_tool", "right_verdict"}


def is_playground_run(run: dict) -> bool:
    """The trace tried one of the playground's tools, or its root agent is one of the
    playground's (agents.py names them close-* and ho-*)."""
    trace = run.get("trace") or {}
    root = trace.get("root_agent")
    return (isinstance(root, str) and root.startswith(("close-", "ho-"))) or any(
        tool_name(s) in PLAYGROUND_TOOLS for _, s in tool_steps(trace))


def score(run: dict, case: dict, playground: bool | None = None) -> list[dict[str, Any]]:
    """playground=None detects it; a visitor can force it either way on the page."""
    if playground is None:
        playground = is_playground_run(run)
    out = []
    for check in CHECKS:
        cid = check.__name__.removeprefix("check_")
        cid = {"answer_matches_tool": "matches_tool"}.get(cid, cid)
        if cid in PLAYGROUND_CHECKS and not playground:
            out.append(asdict(CheckResult(cid, False, "not verified: needs the playground's tools", na=True)))
        else:
            out.append(asdict(check(run, case)))
    return out
