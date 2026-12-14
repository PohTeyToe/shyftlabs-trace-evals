# A missing MCP tool increments success_count and leaves DecisionStep.status at ok

Reproduced on Linux with CPython 3.13.18 and [Continuum v2.1.0](https://github.com/shyftlabs/continuum/tree/fa2f7de01ddeb1938985475490bd0abc9174eb03). No provider, network service or model is needed after installation.

From this repository, with the tag installed, run `python harness/reproduce.py`. It initializes an empty `ToolExecutor`, calls `compute_consolidation` through `ToolService.execute_tools_batch`, then passes that result to `record_tool_steps`.

Expected a failed call, a nonempty step error and one tool error in the summary. The model should still get the result so it can retry.

[Actual probe](evidence/probe.json), selected fields

```json
{
  "success_count": 1,
  "error_count": 0,
  "step": {
    "output": "Error executing tool 'compute_consolidation': [MCP_TOOL_ERROR] Tool 'compute_consolidation' not found in registry | Context: tool_name=compute_consolidation",
    "status": "ok",
    "error": null
  }
}
```

[ToolExecutor](https://github.com/shyftlabs/continuum/blob/v2.1.0/src/continuum/tools/executor.py#L740-L746) raises, then [returns the exception as a message](https://github.com/shyftlabs/continuum/blob/v2.1.0/src/continuum/tools/executor.py#L1083-L1094). [ToolService](https://github.com/shyftlabs/continuum/blob/v2.1.0/src/continuum/agent/services/tool_service.py#L388-L421) treats a returned message as success. [Trace capture](https://github.com/shyftlabs/continuum/blob/v2.1.0/src/continuum/agent/execution/trace_capture.py#L115-L142) forwards only content and takes [the recorder defaults](https://github.com/shyftlabs/continuum/blob/v2.1.0/src/continuum/agent/trace/recorder.py#L140-L165). [Trace metrics](https://github.com/shyftlabs/continuum/blob/v2.1.0/src/continuum/agent/trace/types.py#L196) therefore miss the error.

[An actual handoff](runs/lite/handoff-plain__r3.json) misses at s10 and succeeds at s12 with the prefix `trace__`. Both steps read ok. The run can legitimately finish successfully.

The [proposed patch](upstream-fix/tool-outcome.patch) carries an in-process failure marker through capture without adding provider fields. Replaying the 2 ordinary and 47 deliberately induced misses, [stock](evidence/stock.json) reports 0 errors and [patched](evidence/patched.json) reports 49. The tool messages match. The regression tests include a successful result quoting the identical error text.
