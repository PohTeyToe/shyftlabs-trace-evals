"""Checks that score a Continuum run from its DecisionTrace.

Each check reads the trace the run already recorded: the tool calls, their
arguments and outputs, and the final answer. No model grades anything, so a check
gives the same result every time it runs on the same trace.

A run is a dict saved by harness/run.py: {"trace", "final_response", "error", ...}.
A case is one entry of evals/cases.json: {"id", "mode", "message", "expect"}.

site/checks.js is the same code for the browser, and build.mjs stops the build if
the two ever disagree. To keep them equal on any input, text is read with ASCII
rules only (whitespace, word edges, letter case), and details quote text as ASCII
JSON. Neither depends on the Unicode tables of a Python or browser version.
"""

from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass
from typing import Any

VERDICT_TOOL = "compute_consolidation"
VERDICTS = {"CLEAN", "CONTROL_ISSUE"}
# Tools the playground's MCP server registers (server.py). The five checks that need
# them are "not verified" on a trace from another app.
PLAYGROUND_TOOLS = {"get_close_data", "get_materiality_policy", "get_intercompany",
                    "assess_materiality", "compute_consolidation"}
THRESHOLD_TOOLS = {"compute_consolidation", "assess_materiality"}
PLAYGROUND_CHECKS = {"verdict_line", "tool_computed", "threshold", "matches_tool", "right_verdict"}
# Plain-text tool output that opens with one of these words reports a failure.
# Continuum's own failure text starts "Error executing tool" (tools/executor.py:1087).
FAILURE_TEXT = re.compile(r"(?:error|exception|traceback|failed)(?![A-Za-z0-9_])", re.IGNORECASE | re.ASCII)
WS = " \t\n\r\x0b\x0c"
# The pattern the playground's web.py (_VERDICT_RE) uses to read a verdict, in ASCII.
DECISION_RE = re.compile(r"(?:DECISION:\s*|STATUS\s*=\s*)\**\s*(CLEAN|CONTROL_ISSUE)\b", re.IGNORECASE | re.ASCII)
VERDICT_LINE_RE = re.compile(r"DECISION:\s*(CLEAN|CONTROL_ISSUE)", re.ASCII)
LINE_BREAK = re.compile(r"\r\n|\r|\n")
MAX_SAFE = 2**53 - 1


@dataclass
class CheckResult:
    id: str
    passed: bool
    detail: str
    step: int | None = None  # index into trace["steps"] of the step that decided it
    na: bool = False  # nothing to verify on this trace; never counts as a pass


def as_dict(v: Any) -> dict[str, Any]:
    return v if isinstance(v, dict) else {}


def text(v: Any) -> str:
    return v if isinstance(v, str) else ""


def quote(s: str) -> str:
    return json.dumps(s, ensure_ascii=True)


def bare(name: str) -> str:
    """trace__compute_consolidation -> compute_consolidation"""
    return name.rpartition("__")[2] or name


def steps_of(run: dict) -> list[Any]:
    steps = as_dict(run.get("trace")).get("steps")
    return steps if isinstance(steps, list) else []


def tool_steps(run: dict) -> list[tuple[int, dict[str, Any]]]:
    return [(i, s) for i, s in enumerate(steps_of(run)) if isinstance(s, dict) and s.get("kind") == "tool_call"]


def tool_name(step: dict[str, Any]) -> str:
    return bare(text(as_dict(step.get("input")).get("tool")))


def _no_constants(name: str) -> Any:
    raise ValueError(name)  # JSON.parse rejects NaN and Infinity, so this does too


def parse_json(s: str) -> Any:
    try:
        return json.loads(s, parse_constant=_no_constants)
    except ValueError:
        return None


def tool_output(step: dict[str, Any]) -> dict[str, Any]:
    out = step.get("output")
    if isinstance(out, dict):
        return out
    return as_dict(parse_json(out)) if isinstance(out, str) else {}


def ran(step: dict[str, Any]) -> bool:
    """True if the tool returned data. Continuum 2.1.0 records a failed call (for
    example "Tool 'x' not found in registry") with status "ok" and the error text as
    its output, so status alone can't tell; but a step marked otherwise has failed.
    The call needs a tool name. The playground's tools return a JSON object with no
    "error" key. Another tool's JSON must be non-empty with no "error" key; plain text
    must be non-empty and not open with a failure word (Continuum's own failure text
    starts "Error executing tool").
    """
    if step.get("status", "ok") != "ok" or step.get("error") or not tool_name(step):
        return False
    out = step.get("output")
    if tool_name(step) in PLAYGROUND_TOOLS or isinstance(out, dict):
        data = tool_output(step)
        return bool(data) and "error" not in data
    if not isinstance(out, str):
        return False
    parsed = parse_json(out)
    if isinstance(parsed, (dict, list)):
        return bool(parsed) and not (isinstance(parsed, dict) and "error" in parsed)
    text = out.strip(WS)
    return bool(text) and not FAILURE_TEXT.match(text)


def tool_verdict(step: dict[str, Any]) -> str | None:
    status = tool_output(step).get("status")
    return status if isinstance(status, str) and status in VERDICTS else None


def verdict_calls(run: dict) -> list[tuple[int, dict[str, Any]]]:
    """compute_consolidation calls that ran and returned a verdict."""
    return [(i, s) for i, s in tool_steps(run) if tool_name(s) == VERDICT_TOOL and ran(s) and tool_verdict(s)]


def stated_verdict(answer: Any) -> str | None:
    """The verdict from the last DECISION: or STATUS= line. A verdict written only in
    prose ("Final Verdict: CONTROL_ISSUE") is not read, as in the playground's UI."""
    found = DECISION_RE.findall(text(answer))
    return found[-1].upper() if found else None


def money(n: Any) -> str:
    if isinstance(n, (int, float)) and not isinstance(n, bool) and float(n).is_integer() and abs(n) <= MAX_SAFE:
        return f"${int(n):,}"
    return "nothing" if n is None else "a value that isn't a whole dollar amount"


def check_finished(run: dict, case: dict) -> CheckResult:
    status = as_dict(run.get("trace")).get("status")
    if run.get("error"):
        return CheckResult("finished", False, text(run["error"]).split(" | ")[0] or "the run raised an error")
    if status != "success":
        return CheckResult("finished", False, f"trace status is {quote(status) if isinstance(status, str) else 'missing'}")
    if not text(run.get("final_response")).strip(WS):
        return CheckResult("finished", False, "empty final answer")
    return CheckResult("finished", True, "ran to the end with an answer")


def check_verdict_line(run: dict, case: dict) -> CheckResult:
    lines = [ln.strip(WS).strip("*`_ ") for ln in LINE_BREAK.split(text(run.get("final_response")))]
    lines = [ln for ln in lines if ln]
    last = lines[-1] if lines else ""
    if VERDICT_LINE_RE.fullmatch(last):
        return CheckResult("verdict_line", True, f"ends with {quote(last)}")
    return CheckResult("verdict_line", False, f"last line is {quote(last[:90])}, not a DECISION line")


def check_real_tools(run: dict, case: dict) -> CheckResult:
    calls = tool_steps(run)
    if not calls:
        return CheckResult("real_tools", False, "no tool calls to check", na=True)
    for i, s in calls:
        if not ran(s):
            out = text(s.get("output")) or "no usable output"
            return CheckResult("real_tools", False, f"{tool_name(s) or 'a call with no tool name'}: {out.split(' | ')[0][:120]}", i)
    return CheckResult("real_tools", True, f"all {len(calls)} tool call(s) returned data")


def check_tool_computed(run: dict, case: dict) -> CheckResult:
    done = verdict_calls(run)
    if done:
        return CheckResult("tool_computed", True, f"{VERDICT_TOOL} returned a verdict {len(done)} time(s)", done[-1][0])
    tried = [i for i, s in tool_steps(run) if tool_name(s) == VERDICT_TOOL]
    if tried:
        return CheckResult("tool_computed", False,
                           f"{VERDICT_TOOL} was called {len(tried)} time(s) but never returned a verdict", tried[-1])
    return CheckResult("tool_computed", False, f"{VERDICT_TOOL} was never called")


def check_threshold(run: dict, case: dict) -> CheckResult:
    want = case["expect"]["threshold_usd"]
    calls = [(i, s) for i, s in tool_steps(run) if tool_name(s) in THRESHOLD_TOOLS]
    if not calls:
        return CheckResult("threshold", False, "no materiality tool ran, so no threshold to check")
    for i, s in calls:
        got = as_dict(as_dict(s.get("input")).get("args")).get("threshold_usd")
        if isinstance(got, bool) or got != want:
            return CheckResult("threshold", False, f"{tool_name(s)} got {money(got)}; the policy says {money(want)}", i)
    return CheckResult("threshold", True, f"all {len(calls)} call(s) used {money(want)}")


def check_answer_matches_tool(run: dict, case: dict) -> CheckResult:
    said = stated_verdict(run.get("final_response"))
    done = verdict_calls(run)
    if not done:
        return CheckResult("matches_tool", False, "nothing to compare: the tool never returned a verdict")
    i, last = done[-1]
    tool_says = tool_verdict(last)
    if said is None:
        return CheckResult("matches_tool", False, f"tool said {tool_says}; the answer has no DECISION or STATUS line", i)
    if said != tool_says:
        return CheckResult("matches_tool", False, f"answer says {said}; the tool said {tool_says}", i)
    return CheckResult("matches_tool", True, f"answer and tool both say {said}", i)


def check_right_verdict(run: dict, case: dict) -> CheckResult:
    want = case["expect"]["verdict"]
    said = stated_verdict(run.get("final_response"))
    if said == want:
        return CheckResult("right_verdict", True, f"{said}, as expected")
    return CheckResult("right_verdict", False,
                       f"{'said ' + said if said else 'no DECISION or STATUS line'}; expected {want}")


CHECKS = {
    "finished": check_finished,
    "verdict_line": check_verdict_line,
    "real_tools": check_real_tools,
    "tool_computed": check_tool_computed,
    "threshold": check_threshold,
    "matches_tool": check_answer_matches_tool,
    "right_verdict": check_right_verdict,
}


def is_playground_run(run: dict) -> bool:
    """The trace tried one of the playground's tools, or its root agent is one of the
    playground's (agents.py names them close-* and ho-*)."""
    root = as_dict(run.get("trace")).get("root_agent")
    return (isinstance(root, str) and root.startswith(("close-", "ho-"))) or any(
        tool_name(s) in PLAYGROUND_TOOLS for _, s in tool_steps(run))


def score(run: dict, case: dict, playground: bool | None = None) -> list[dict[str, Any]]:
    """playground=None detects it; a visitor can force it either way on the page."""
    if playground is None:
        playground = is_playground_run(run)
    out = []
    for cid, check in CHECKS.items():
        if cid in PLAYGROUND_CHECKS and not playground:
            out.append(asdict(CheckResult(cid, False, "not verified: needs the playground's tools", na=True)))
        else:
            out.append(asdict(check(run, case)))
    return out
