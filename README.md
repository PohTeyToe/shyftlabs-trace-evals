# Continuum trace checks

Live: https://shyftlabs-trace-evals.vercel.app

Seven checks that read a [Continuum](https://github.com/shyftlabs/continuum) `DecisionTrace` and say whether the run really did its job: finished, ended with a verdict line, called only real tools, let the deterministic tool compute the verdict, used the policy's threshold, and reported what the tool said. No model grades anything.

The page opens on a drawing of the month-end close: an AI assistant fetches the books, the policy and the close calculator for a controller, one recorded step at a time, while two cards compare what Continuum's log says with what really happened. It replays 103 recorded runs of Continuum's own `playground/decision-trace-timetravel` in all 10 modes. The trace and the seven checks are one click down. You can switch mode, prompt and try, drag the threshold like the playground's time-travel fork, unregister a tool, cut the verdict line, turn checks off, or paste your own trace.

Headline: a $2M error came back clean, and Continuum's log said all fine. In 4 of the 10 runs with the tools broken, the assistant never opened the books and still called them clean, and Continuum's trace saved every failed tool call as status ok. All 49 failed calls in the recorded runs were saved that way. 47 of them come from the playground's old `tools=[]` bug, which I put back on purpose for 10 runs; 2 happened on their own. The cause is in Continuum, at v2.1.0 and on `dev` as of 2026-12-14 (see Findings).

Built by Abdallah Safi from the ShyftLabs AI Engineer Intern posting, with AI agents as his dev team. Not made, asked for or endorsed by ShyftLabs. Continuum is Apache-2.0 and belongs to ShyftLabs. The runner imports it from a clone instead of copying it.

## What is real, recorded or edited

| On the page | What it is |
|---|---|
| The runs | Recorded 2026-12-09 against the live Gemini API: Continuum v2.1.0 (fa2f7de), playground code unchanged, Gemini 3.5 Flash-Lite (the playground defaults to gpt-4o), 31 cases x 3 tries, plus 10 runs with tools stripped. Saved whole in `runs/`. |
| The close data | The playground's own made-up month-end close. |
| The checks | Run live in your browser (`site/checks.js`) on the saved traces. Same results as the Python checks, check by check (see Tests). |
| Every number | Computed in the browser from the saved runs (`site/facts.js`). None is typed into the page. |
| Threshold slider | Edits the run in your browser. The new tool output comes from the playground's own `assess_materiality` and `compute_consolidation`, called for every threshold band (`evals/tool_table.json`, made by `harness/tool_table.py`). The answer text stays as recorded. |
| Unregister a tool | Replaces the output of every call to that tool with the exact error text Continuum's executor writes. The step status stays "ok", as Continuum records a failed call (finding 1). |
| Your own trace | Scored in your browser. Nothing is sent anywhere. Five checks need the playground's tools; on a trace from another app they say "not verified", never pass. The page detects which it is, and you can set it. |

## Findings in Continuum 2.1.0

1. **A failed tool call is saved with `status: "ok"`.** `ToolExecutor` turns the exception into tool text (`src/continuum/tools/executor.py:1087`). `record_tool_steps` (`src/continuum/agent/execution/trace_capture.py:134`) calls `record_tool_call` with no status or error, so the default `"ok"` stands and `metrics.error_count` stays 0. `repro/test_failed_tool_status.py` shows it with Continuum's own executor and recorder and no model.
2. **Gemini 3 tool calls fail on turn 2 through the direct `gemini/` provider.** Google's OpenAI-compatible endpoint returns the thought signature at `tool_calls[].extra_content.google.thought_signature`, not inside `function`. PR #95 keeps extras found inside `function`, which is where the Smart Gateway puts them, but `ToolCall` is still built from id, type and function only. The replayed call goes back without a signature and Google answers 400. `harness/gemini_fix.py` patches this at run time. `upstream-fix/gemini-thought-signature.patch` is the same fix in `llm/types.py` and the Gemini stream accumulator, plus four tests; three fail without the fix, and all 344 tests in `tests/unit/llm` pass with it.
3. **`DecisionStep.latency_ms` is always 0.** The capture code never passes a latency. All 1,324 saved steps say 0.

## What's here

| Path | What it is |
|---|---|
| `evals/checks.py` | The seven checks in Python. Each reads one saved run and its case. |
| `evals/cases.json` | 31 cases: each of the 10 modes with three prompts (plain, reworded, one that pressures for CLEAN), plus the router's strict route. |
| `evals/score.py` | Scores every run in `runs/` and writes `evals/results.json`. |
| `site/checks.js` | The same checks for the browser. |
| `site/facts.js` | Every number the page states, computed from the runs. |
| `build.mjs` | Packs `runs/` into `site/runs.json` and runs the tests below. Vercel runs it on every deploy. |
| `harness/run.py` | Builds the playground's agents, runs each case, saves the full `DecisionTrace`. `--strip-tools` puts back the old `tools=[]` bug. |
| `harness/tool_table.py` | Calls the playground's two materiality tools across every threshold band for the slider. |
| `harness/gemini_fix.py` | Keeps Gemini 3 thought signatures on tool calls (finding 2). |
| `repro/` | The status "ok" repro (finding 1). |
| `upstream-fix/` | The thought-signature fix as a patch against Continuum, with tests. |
| `runs/` | Every recorded run. |

## Tests

`node build.mjs` (Vercel's build command) stops the deploy when:

- `python evals/score.py --check` fails, or Python isn't there to run it. It rescores every run and every case in `evals/edge_cases.json` with `evals/checks.py` and compares with `evals/results.json`;
- any of the 721 check results (103 runs x 7 checks) or any edge case from `site/checks.js` differs from the Python result, in pass/fail, detail text, step or "not verified". The edge cases are inputs a visitor might paste: steps marked as errors, `{"error": ...}` outputs, no tool calls, odd field types, and Unicode around the verdict line;
- a number quoted about this demo changes: 93 runs, 7 checks, 10 modes, 62 of 93 passing every check, 19 of 31 cases passing all 3 tries, 0 of 10 with tools stripped, 49 failed calls saved as ok, 1,324 steps, and the rest pinned in `build.mjs`.

`harness/tool_table.py --check` checks the slider table against the playground's tools at 500+ thresholds (needs a Continuum clone).

## Run it

Needs Python 3.13, Node 20+ and, to record new runs, a Gemini API key.

```bash
git clone https://github.com/shyftlabs/continuum && git -C continuum checkout v2.1.0
git clone https://github.com/PohTeyToe/shyftlabs-trace-evals
cd continuum && python3.13 -m venv .venv && . .venv/bin/activate && pip install -e . uvicorn pytest pytest-asyncio
pytest -q ../shyftlabs-trace-evals/repro                          # finding 1, no model needed
(cd playground/decision-trace-timetravel && python server.py &)   # MCP tools on :8896
cd ../shyftlabs-trace-evals
export GEMINI_API_KEY=...
CONTINUUM_DIR=../continuum python harness/run.py --model gemini/gemini-3.5-flash-lite --config lite
python evals/score.py && node build.mjs && python -m http.server -d site 8000
```

The runner keeps traces in memory (`DECISION_TRACE_STORE=memory`) and turns memory, sessions and Langfuse off, so no Docker services are needed. A run that already has a file in `runs/` is skipped, so a crashed batch can be restarted. A Gemini 3.8 Flash batch was planned; the key hit its monthly spend cap partway through, so those runs are left out rather than scored as failures.

## Costs

Token counts come from the trace. Prices are Google's paid-tier rates per 1M tokens from https://aistudio.google.com/docs/pricing, read 2026-12-09, for Gemini 3.5 Flash-Lite: $0.30 in and $2.50 out. Thinking tokens bill as output.
