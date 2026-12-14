# The Paper Trail · Trace Checks for Continuum

[Continuum v2.1.0](https://github.com/shyftlabs/continuum/tree/v2.1.0) recorded 49 failed tool calls as `ok`. Two came from ordinary handoffs. Both recovered and reported CONTROL_ISSUE. The other 47 came from deliberately removing tools. In the [handoff example](runs/lite/handoff-plain__r3.json) the agent omits a prefix, gets a registry error, retries successfully and finishes. The trace reports zero errors.

The replay compares the stock runtime with a [proposed patch](upstream-fix/tool-outcome.patch). [Continuum issue #27](https://github.com/shyftlabs/continuum/issues/27) asks whether error counts match what happened. Neither patch has been submitted upstream. [Open the live application page](https://shyftlabs-trace-evals.vercel.app).

## The April report

In the [tools-off example](runs/lite-strip-tools/debate-plain__r1.json), the calculator failed at step s9. The agent still said CLEAN. The $2 million figure comes from [the same task with tools](runs/lite/debate-plain__r1.json), where step s7 found that much unresolved under the same $5 million cutoff. This is a simulated close. No money was lost.

The receipt shows the selected step, its UTC time, the calculator result and the status Continuum saved. **View record** opens that step’s complete JSON. **Replay** restarts the illustration. Pause and reduced motion leave the outcome in view.

**Restore tools** switches between the two recordings. The [comparison](evals/close.py) leaves the failed calculation and balance empty. The press opens a replay of the patch. The calculator opens the selected step, and the report opens the agent’s answer. The scale compares the control with a [strict router run](runs/lite/router-strict__r1.json) that books the adjustment at a $1 million cutoff. The prompts and modes differ. The [retry](runs/lite/handoff-plain__r3.json) is in the tools-enabled group.

## Revisions on 2026-12-14

- The earlier opening attributed the control’s balance to the failed run. The failed run returned no balance. The scale replaces the simulated approval question.
- The traces can’t tell us whether an agent got the right answer “by luck”. “Prose only” was also too broad. Formatting can prevent the parser from finding a DECISION or STATUS line.
- The old token average of 5,426 truncated the fractional part. Rounding gives 5,427.
- The build now writes `dist/data.json` in place of `site/data.json`. We added the patch replays and regression tests. The original run files retain the provider’s model identifiers.

## Build and serve

Use Node 22 or later, npm and Python 3.11 or later. From this checkout run

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:8000. The static build in `dist/` contains the Python runtime and fonts. No CDN, model key or backend is needed. The build reruns the evidence tests before generating the site. To exercise the running site in headless Chromium, use another terminal in the same directory.

```sh
npx playwright install chromium --only-shell
npm run test:browser
```

Screenshots go to the ignored `.work/screens/`. The browser test waits five seconds, tries the first control, enters a custom result, imports and downloads JSON, checks deep links and inspects overflow and console errors. At 1440 × 900 and 390 × 844 the original opening had 347 and 189 visible words respectively, measured on 2026-12-14. The guard allows 60. Correction on 2026-12-14. The original supported trace uploads, pasted traces and threshold controls. This version also runs the recorder on typed tool output and replays the proposed fix.

## What runs where

- **Recorded, reused.** All 93 normal and 10 tools-removed recordings in `runs/` are unchanged from 2026-12-09. No new model calls. All financial data is fictional and comes from the playground.
- **Recorded, new on 2026-12-14.** [The probe](evidence/probe.json) and [stock](evidence/stock.json) and [patched](evidence/patched.json) replays run the native Python executor, service and recorder. Each miss is replayed independently with its original tool name and arguments against an empty registry. Each result is keyed by configuration, case, repeat and step. The switch counts the two sets of recorded statuses. The replay tests error reporting, with no model, successful tool or MCP server involved.
- **Live in the browser.** The worker in `site/worker.js` runs CPython via Pyodide on the visitor’s input. It loads [three unmodified Python files](runtime/SHA256SUMS) from commit `fa2f7de01ddeb1938985475490bd0abc9174eb03`. The only adapter returns no active telemetry span. The tool output tab uses a mock call envelope to pass the supplied result through the actual `record_tool_steps` and `TraceRecorder`. Full trace mode reads a v2.1.0 `DecisionTrace` or harness JSON with `DecisionTrace.from_dict`. Inputs stay local. The downloadable audit flags known output patterns for review. Error-like text can be legitimate data and unfamiliar formats can go undetected.
- **Recomputed on build.** [Seven deterministic checks](evals/checks.py) read completion, final line, tool output, deterministic verdict computation, thresholds, answer agreement and expected verdict. No model grades them. [Scoring](evals/score.py) and [reporting](evals/report.py) rebuild the explorer, prices, timing and patch comparison. The site includes the complete trace objects. The original `#run=lite/handoff-plain/3` links still work.

## Reproduce the finding and patch

Use a fresh checkout of the tag with Python 3.13. The probe needs no provider credentials. Paths below assume the shell starts at this repository’s root.

```sh
git clone --depth 1 --branch v2.1.0 https://github.com/shyftlabs/continuum .work/continuum
python3.13 -m venv .venv
. .venv/bin/activate
python -m pip install -e .work/continuum pytest pytest-asyncio pytest-mock respx temporalio
python harness/reproduce.py
python harness/reproduce.py --replay > .work/stock.json
git -C .work/continuum apply ../../upstream-fix/tool-outcome.patch
python harness/reproduce.py --replay > .work/patched.json
(cd .work/continuum && python -m pytest -q tests/unit/agent/trace tests/unit/agent/test_registry_miss.py tests/unit/tools tests/unit/agent/test_tool_approval_wiring.py tests/unit/llm)
git -C .work/continuum apply -R ../../upstream-fix/tool-outcome.patch
```

The new regression tests [failed on stock](evidence/outcome-before.txt). The selected suites [passed all 898 tests](evidence/outcome-after.txt). The patch marks executable failures while preserving the serialized provider message. It relies on the in-process message type surviving until capture. Serializing and reloading the plain dictionary loses the marker. The evidence covers registry misses. No claim about all error paths or production failure rates.

## Original playground experiment

[31 cases](evals/cases.json) cover all 10 modes with plain, reworded and pressure-for-CLEAN prompts, plus the router’s strict route. Three tries per case. The normal batch used the unchanged `playground/decision-trace-timetravel` code, with a different model from the default. The harness imports a checkout. Only the signature workaround was active in the original runtime. The separate fault injection restored the old `_tools()` problem by assigning `tools=[]` at each stage.

- 62 of 93 normal runs passed every check. 19 of 31 cases passed every try. Three runs used D1’s $2M amount as the threshold, nine picked the strict $1M route without being asked and 18 lacked the required verdict line. The seeded policy is $5M.
- All 10 tools-removed runs finished. None passed every check. Four answered CLEAN. A different four got the expected CONTROL_ISSUE verdict without a successful tool call.
- The 93 normal runs cost $0.28 total, averaging $0.0031 and 5,427 tokens per run, with a 4.2 second median. [Google paid-tier prices](https://aistudio.google.com/docs/pricing) read 2026-12-09 were $0.30 input and $2.50 output per million tokens. Thinking bills as output. All 103 traces show zero errors. All 1,324 steps have `latency_ms=0`. The inspector uses gaps between starts because `trace_capture.py` omits latency.
- Gemini 3 tool calls fail on turn 2 through the direct `gemini/` provider. Continuum v2.1.0 [drops the signature](https://github.com/shyftlabs/continuum/blob/v2.1.0/src/continuum/llm/types.py#L163-L176) that [Google requires](https://aistudio.google.com/docs/thought-signatures?generate-content=true#function-calling) with the tool result. Here, turn 2 means the second request to the model. This finding comes from source and documentation. The live check stopped before the model returned a tool call.
- [The workaround](harness/gemini_fix.py) keeps `tool_calls[].extra_content.google.thought_signature`. [The unsent patch](upstream-fix/gemini-thought-signature.patch) also covers streaming. On 2026-12-14 [three of four new tests failed without it](evidence/gemini-before.txt) and [344 LLM tests passed with it](evidence/gemini-after.txt).

To check the two requests directly, use the restored tag above with `GEMINI_API_KEY` set in the environment. Each run can make up to two paid requests with retries off. Use a new output path each time. Only proceed to the patched run if the first run reached the tool result.

```sh
python harness/gemini_turns.py .work/direct-stock.json
git -C .work/continuum apply ../../upstream-fix/gemini-thought-signature.patch
python harness/gemini_turns.py --patched .work/direct-patched.json
git -C .work/continuum apply -R ../../upstream-fix/gemini-thought-signature.patch
```

For a separate model experiment the original [runner](harness/run.py) needs the restored upstream checkout above, a configured provider and the playground MCP server. It uses the in-memory trace store, disables memory, sessions and Langfuse and needs no Docker, Redis or Qdrant. Existing recordings are skipped so a batch can resume. The commands below describe the original batch.

```sh
(cd .work/continuum/playground/decision-trace-timetravel && python server.py)
# In another activated shell at the repository root
model=$(python -c 'import json; print(json.load(open("runs/lite/debate-plain__r1.json"))["model"])')
CONTINUUM_DIR=.work/continuum python harness/run.py --model "$model" --config lite
python evals/score.py
```

Independent application project by Abdallah Safi for the ShyftLabs AI Engineer Intern posting, built with AI assistance. ShyftLabs did not request, create or endorse this project. Continuum belongs to ShyftLabs. Its Apache-2.0 license and notice are in `runtime/continuum/` and ship with the site under `py/`.
