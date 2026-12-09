# Trace checks for Continuum's playground

Checks that score a [Continuum](https://github.com/shyftlabs/continuum) run from its decision trace: did the run finish, did it call real tools, did the deterministic tool compute the verdict, did it pass the policy's threshold, does the answer agree with the tool, and what did it cost. No model grades anything, so a check gives the same result every time on the same trace.

They run here on Continuum's own `playground/decision-trace-timetravel` (the month-end close in all 10 multi-agent modes), unchanged, on Gemini 3.5 Flash-Lite, three tries per case. A second model (Gemini 3.8 Flash) was planned; the API key hit its monthly spend cap partway through that batch, so those runs are left out rather than scored as failures.

Live page: https://shyftlabs-trace-evals.vercel.app

Built by Abdallah Safi from the ShyftLabs AI Engineer Intern posting, with AI agents as his dev team. Not made, asked for or endorsed by ShyftLabs. Continuum is Apache-2.0 and belongs to ShyftLabs. The runner imports it from a clone instead of copying it.

## What's here

| Path | What it is |
|---|---|
| `evals/checks.py` | The seven checks. Each reads one saved run and its case. |
| `evals/cases.json` | 31 cases: each of the 10 modes with three prompts (plain, reworded, and one that pressures for CLEAN), plus the router's strict route. |
| `evals/score.py` | Scores every run in `runs/` and writes `site/data.json`. |
| `harness/run.py` | Builds the playground's agents, runs each case, saves the full `DecisionTrace` per run. `--strip-tools` puts back the old bug from the playground's `_tools()` docstring. |
| `harness/gemini_fix.py` | Keeps Gemini 3 thought signatures on tool calls (see below). |
| `runs/` | Every recorded run: 93 on Gemini 3.5 Flash-Lite and 10 more with tools stripped. |
| `site/` | The static page. It reads `site/data.json`. |
| `upstream-fix/` | The thought-signature fix as a patch against Continuum, with tests. |

## Run it

Needs Python 3.13 and a Gemini API key.

```bash
git clone https://github.com/shyftlabs/continuum          # tested at fa2f7de (v2.1.0)
git clone https://github.com/PohTeyToe/shyftlabs-trace-evals
cd continuum && python3.13 -m venv .venv && . .venv/bin/activate && pip install -e . uvicorn
(cd playground/decision-trace-timetravel && python server.py &)    # MCP tools on :8896
cd ../shyftlabs-trace-evals
export GEMINI_API_KEY=...
CONTINUUM_DIR=../continuum python harness/run.py --model gemini/gemini-3.5-flash-lite --config lite
python evals/score.py
python -m http.server -d site 8000
```

The runner keeps traces in memory (`DECISION_TRACE_STORE=memory`) and turns memory, sessions and Langfuse off, so no Docker services are needed. A run that already has a file in `runs/` is skipped, so a crashed batch can be restarted.

## Findings in Continuum 2.1.0

1. **Gemini 3 tool calls fail on turn 2 through the direct `gemini/` provider.** Google's OpenAI-compatible endpoint returns the thought signature on the tool call (`tool_calls[].extra_content.google.thought_signature`), not inside `function`. PR #95 keeps extras found inside `function`, which is where the Smart Gateway puts them, but `ToolCall` is still built from id, type and function only. The replayed call goes back without a signature and Google answers 400: "Function call is missing a thought_signature in functionCall parts". `harness/gemini_fix.py` patches this at run time. `upstream-fix/gemini-thought-signature.patch` is the same fix in `llm/types.py` and the Gemini stream accumulator, plus four tests; three fail without the fix, and all 344 tests in `tests/unit/llm` pass with it.
2. **`DecisionStep.latency_ms` is always 0.** `trace_capture.py` never passes a latency to the recorder. Step times on the page are gaps between `started_at` values.
3. **A failed tool call is recorded with `status: "ok"`.** "Tool 'x' not found in registry" goes into the step's `output` as text, with `error` empty. The `real_tools` check reads the output for that reason.

## Costs

Token counts come from the trace. Prices are Google's paid-tier rates per 1M tokens from https://aistudio.google.com/docs/pricing, read 2026-12-09 for Gemini 3.5 Flash-Lite: $0.30 in and $2.50 out. Thinking tokens bill as output.

## What's real

Every run on the page happened on 2026-12-09 against the live Gemini API, and every number is computed from the saved traces. The financial data is the playground's own made-up close. Nothing was edited by hand.
