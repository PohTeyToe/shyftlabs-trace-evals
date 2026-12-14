"""Run the same deterministic audit on a saved step, a new result or a trace."""
import json
import re

from continuum.agent.execution.trace_capture import record_tool_steps
from continuum.agent.trace.recorder import TraceRecorder
from continuum.agent.trace.types import DecisionTrace, StepKind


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


def trace_problem(trace):
    """Identify missing fields before the recorder fills in defaults."""
    if not isinstance(trace, dict):
        return "Paste a JSON object with run_id, root_agent and steps."

    def missing_fields(obj, fields):
        return [key for key in fields if not isinstance(obj.get(key), str) or not obj[key].strip()]

    def names(items):
        return ", ".join(items[:-1]) + " and " + items[-1] if len(items) > 1 else items[0]

    missing = missing_fields(trace, ["run_id", "root_agent"])
    if "steps" not in trace:
        missing.append("steps")
    trace_error = f"Add {names(missing)} to the trace. " if missing else ""
    if "steps" not in trace:
        return trace_error + "Load a sample to see the format."
    if not isinstance(trace["steps"], list):
        return trace_error + "Put the steps in a JSON list, with one object per step."
    for position, step in enumerate(trace["steps"], 1):
        if not isinstance(step, dict):
            return trace_error + f"Step {position} needs to be a JSON object."
        fields = ["step_id", "kind", "agent_name"]
        # DecisionStep would silently supply 'ok' for a missing status.
        if step.get("kind") == "tool_call":
            fields.append("status")
        missing = missing_fields(step, fields)
        if missing:
            return trace_error + f"Step {position} needs {names(missing)}. Check the original trace."
        try:
            StepKind(step["kind"])
        except ValueError:
            return trace_error + f"Step {position} has an unknown kind. Use the kind from the original trace."
    return trace_error.strip()


def run_lab(mode, text):
    if mode == "output":
        step = replay(text)
        return json.dumps({"calls": [audit(step)], "step": step})
    try:
        raw = json.loads(text)
        trace = raw.get("trace", raw) if isinstance(raw, dict) else raw
        if problem := trace_problem(trace):
            return json.dumps({"error": problem})
        steps = DecisionTrace.from_dict(trace).to_dict()["steps"]
        calls = [audit(s) for s in steps if s["kind"] == "tool_call"]
        if not calls:
            return json.dumps({"error": "This trace has no tool calls."})
        return json.dumps({"calls": calls})
    except json.JSONDecodeError as error:
        return json.dumps({"error": f"Check the JSON at line {error.lineno}, column {error.colno}."})
    except (AttributeError, TypeError, ValueError, KeyError, RecursionError, OverflowError):
        return json.dumps({"error": "Paste a full Continuum v2.1.0 DecisionTrace or a harness run as JSON."})
