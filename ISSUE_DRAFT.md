I found one case where the error count misses a failed call. In v2.1.0, calling `compute_consolidation` with an empty registry returns “not found in registry”, but the trace says `ok`.

Run this [reproduction](https://github.com/PohTeyToe/shyftlabs-trace-evals/blob/main/harness/reproduce.py) in a fresh Python 3.13 or later environment. It needs no model or MCP server.

```sh
git clone https://github.com/PohTeyToe/shyftlabs-trace-evals
cd shyftlabs-trace-evals
python -m pip install "git+https://github.com/shyftlabs/continuum.git@fa2f7de01ddeb1938985475490bd0abc9174eb03"
python harness/reproduce.py
```

[Actual output](https://github.com/PohTeyToe/shyftlabs-trace-evals/blob/main/evidence/probe.json) has `success_count=1`, `error_count=0`, `step.status="ok"` and `step.error=null`. I expected zero successes, one error and a failed step that keeps the message so the agent can retry.

[ToolService](https://github.com/shyftlabs/continuum/blob/v2.1.0/src/continuum/agent/services/tool_service.py#L388-L421) counts the returned message as a success. [Trace capture](https://github.com/shyftlabs/continuum/blob/v2.1.0/src/continuum/agent/execution/trace_capture.py#L115-L142) forwards only the content, so the recorder defaults to `ok`.

I replayed 49 registry misses with `python harness/reproduce.py --replay`. Two came from [ordinary handoffs](https://github.com/PohTeyToe/shyftlabs-trace-evals/blob/main/runs/lite/handoff-plain__r3.json) and 47 from runs where I removed the tools on purpose. [Stock](https://github.com/PohTeyToe/shyftlabs-trace-evals/blob/main/evidence/stock.json) counted 0 errors. [With the patch](https://github.com/PohTeyToe/shyftlabs-trace-evals/blob/main/evidence/patched.json) it counted 49. The messages were identical.

The [patch](https://github.com/PohTeyToe/shyftlabs-trace-evals/blob/main/upstream-fix/tool-outcome.patch) carries the failure flag separately. In the patched Continuum checkout, `python -B -m pytest -q tests/unit/agent/test_registry_miss.py` passed all 3 tests.
