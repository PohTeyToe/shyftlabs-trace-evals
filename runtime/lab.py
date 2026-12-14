"""Run the same deterministic audit on a saved step, a new result or a trace."""
import json
import re

from continuum.agent.execution.trace_capture import record_tool_steps
from continuum.agent.trace.recorder import TraceRecorder
from continuum.agent.trace.types import DecisionTrace


def inspect_output(output):
    """Conservative signals for this playground. Text alone cannot prove execution."""
    if isinstance(output, str):
        text = output.strip()
        if text.startswith("Error executing tool '") and "[MCP_TOOL_ERROR]" in text:
            return "MCP_TOOL_ERROR"
        if re.match(r"^(?:Tool execution error|Error|Exception|Timeout|Failed)\b", text, re.I):
            return "Error text"
        try:
            output = json.loads(text)
        except (ValueError, RecursionError):
            return "Unknown"
    if isinstance(output, dict):
        if output.get("error") or output.get("success") is False or output.get("isError") is True:
            return "Error object"
        if output:
            return "Data"
    return "Unknown"


def audit(step):
    signal = inspect_output(step["output"])
    return {
        "step": step["step_id"],
        "tool": (step["input"].get("tool") if isinstance(step["input"], dict) else None),
        "status": step["status"],
        "signal": signal,
        "flag": signal not in ("Data", "Unknown"),
    }


def replay(output):
    recorder = TraceRecorder("local", "probe")
    call = {"id": "a", "function": {"name": "compute_consolidation", "arguments": "{}"}}
    result = {"tool_call_id": "a", "role": "tool", "content": output}
    record_tool_steps(recorder, "probe", 1, [call], [result], None)
    return recorder.trace.steps[0].to_dict()


def run_lab(mode, text):
    if mode == "output":
        step = replay(text)
        return json.dumps({"calls": [audit(step)], "step": step})
    try:
        raw = json.loads(text)
        trace = raw.get("trace", raw)
        # DecisionStep supplies defaults. Never attribute a missing status to the runtime.
        if any(not isinstance(s.get("status"), str) for s in trace["steps"] if s["kind"] == "tool_call"):
            return json.dumps({"error": "A tool call has no status. Export a full trace."})
        steps = DecisionTrace.from_dict(trace).to_dict()["steps"]
        calls = [audit(s) for s in steps if s["kind"] == "tool_call"]
        if not calls:
            return json.dumps({"error": "This trace has no tool calls."})
        return json.dumps({"calls": calls})
    except (AttributeError, TypeError, ValueError, KeyError, RecursionError, OverflowError):
        return json.dumps({"error": "Paste a full Continuum v2.1.0 DecisionTrace or a harness run as JSON."})
