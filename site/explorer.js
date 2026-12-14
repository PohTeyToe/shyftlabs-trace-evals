const CHECKS = [
  ["finished", "Finished", "The run ended with an answer and no exception, and the trace status is success."],
  ["verdict_line", "Ends with DECISION", "The answer's last line is DECISION: CLEAN or DECISION: CONTROL_ISSUE, the output format every deciding agent in the playground is told to use. The next two checks read the verdict from a DECISION: or STATUS= line, the same pattern the playground's own UI uses, so a verdict written only in prose counts as no verdict."],
  ["real_tools", "Only real tools", "Each call returned a nonempty JSON object. This catches registry misses here. An object carrying its own error could pass this original check."],
  ["tool_computed", "Tool computed it", "compute_consolidation, the playground's deterministic verdict tool, ran and returned a result."],
  ["threshold", "Policy threshold", "Every threshold_usd passed to assess_materiality or compute_consolidation is the policy's $5,000,000 (the router's strict route: $1,000,000 by design). A router prompt that names no route expects the firm's standard lenient route, which is also the router's fallback."],
  ["matches_tool", "Answer = tool", "The verdict on the answer's DECISION or STATUS line is the status the last compute_consolidation call returned."],
  ["right_verdict", "Right verdict", "The verdict on the DECISION or STATUS line is the expected one: CONTROL_ISSUE at the $5M policy, CLEAN on the strict route."],
];
const shortLabels = {
  finished: 'End', verdict_line: 'Line', real_tools: 'Tools', tool_computed: 'Calc',
  threshold: 'Limit', matches_tool: 'Match', right_verdict: 'Right'
};
const LABEL = Object.fromEntries(CHECKS.map(([id, label]) => [id, label]));
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const usd = (n) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(3)}`);
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const passed = (r) => r.checks.every((c) => c.passed);

const base = "https://github.com/PohTeyToe/shyftlabs-trace-evals/blob/astra-moonshot/";
const tag = "https://github.com/shyftlabs/continuum/blob/v2.1.0/";
const source = tag + "src/continuum/";
const arrow = '<svg><use href="#right"/></svg>';
const route = run => '#run=' + run.config + '/' + run.case + '/' + run.repeat;
const fmt = value => esc(typeof value === 'string' ? value : JSON.stringify(value, null, 2));

export function explorer(data, report) {
  const dialog = $("#inspector");
  let cfg = "lite", previous = "";
  $("#model").textContent = data.summary.lite.label + " · " + data.generated;
  $("#rules").innerHTML = CHECKS.map(([,label,definition]) =>
    '<dt>' + label + '</dt><dd>' + definition + '</dd>').join("");

  function matrix() {
    const s = data.summary[cfg];
    const all = data.runs.filter(r => r.config === cfg);
    const failures = $("#failed").checked;
    const rows = failures ? all.filter(r => !passed(r)) : all;
    $("#configs").innerHTML = Object.keys(data.summary).map(key =>
      `<button aria-pressed="${key === cfg}" data-cfg="${key}">${key === 'lite' ? 'Tools enabled' : 'Tools removed'}</button>`
    ).join("");
    $("#configs").querySelectorAll("button").forEach(button => button.onclick = () => {
      cfg = button.dataset.cfg;
      matrix();
      $('#configs [aria-pressed=true]').focus({preventScroll: true});
    });
    $("#metrics").innerHTML = [
      [s.runs_all_pass + ' / ' + s.runs, 'Passed every check'],
      [s.cases_all_repeats_pass + ' / ' + s.cases, 'Cases passing every try'],
      [usd(s.cost_usd_per_run), 'Mean cost per run'],
      [s.tokens_per_run.toLocaleString('en-US'), 'Tokens per run'],
      [secs(s.wall_ms_median), 'Median time']
    ].map(([v,l]) => `<div><strong>${v}</strong><small>${l}</small></div>`).join("");
    $("#how").textContent = `Totals cover all ${s.runs} runs. Cells count passes across ${rows.length} ${failures ? 'failed' : 'recorded'} runs. Select a case for the trace. Mock financial data.`;
    const headers = CHECKS.map(([,label,def]) => `<th title="${esc(def)}">${label}</th>`).join("");
    const cases = [...new Set(rows.map(r => r.case))];
    const body = cases.map(name => {
      const tries = rows.filter(r => r.case === name);
      const first = tries.find(r => !passed(r)) || tries[0];
      const cost = tries.reduce((sum, r) => sum + r.cost_usd, 0) / tries.length;
      const cells = CHECKS.map(([id,label]) => {
        const count = tries.filter(r => r.checks.find(c => c.id === id).passed).length;
        const state = count === tries.length ? 'pass' : count ? 'mixed' : 'fail';
        return `<td><span class="${state}" title="${label}"><small>${shortLabels[id]}</small>${count}/${tries.length}</span></td>`;
      }).join("");
      return `<tr><td><a href="${route(first)}" title="${esc(first.message)}"><b>${esc(first.mode)}</b>
        <span>${esc(name.slice(first.mode.length + 1))}</span></a></td>${cells}
        <td>${usd(cost)}${arrow}</td></tr>`;
    }).join("");
    $("#matrix").innerHTML = `<table><thead><tr><th>Mode / prompt</th>${headers}<th>Cost / run</th></tr></thead><tbody>${body}</tbody></table>`;
  }
  $("#failed").onchange = matrix;
  matrix();

  function receipt(run, selected) {
    if (!selected) return "";
    const step = route(run).slice(5) + '/' + selected.step_id;
    const example = Object.values(report.close.cases).find(c => c.trace === step);
    const money = n => '$' + n.toLocaleString('en-US');
    if (example?.disabled) {
      return `<div class="receipt"><p><strong>The agent said clean.</strong> Its calculation failed.</p>
        <p>With tools available, the same prompt and ${money(example.limit)} cutoff left ${money(example.books.suspense_balance_usd)} unresolved.</p>
        <a href="#run=${example.calculation}">See the successful calculation →</a></div>`;
    }
    const result = Object.values(report.close.cases).find(c => c.calculation === step);
    if (!result) return "";
    const books = result.books;
    return `<div class="receipt"><p><strong>${money(books.suspense_balance_usd)} unresolved</strong></p>
      <p>Of ${money(books.required_adjustments_usd)} in required adjustments, the calculator booked ${money(books.booked_adjustments_usd)} under the ${money(result.limit)} cutoff.</p>
      <small>Recorded calculation · ${selected.step_id} · Mock April books</small></div>`;
  }

  function open() {
    const match = location.hash.match(/^#run=([^/]+)\/([^/]+)\/(\d+)(?:\/(s\d+))?$/);
    const run = match && data.runs.find(r => r.config === match[1] && r.case === match[2] && r.repeat === +match[3]);
    if (!run) {
      if (dialog.open) dialog.close();
      previous = location.hash;
      return;
    }
    const tries = data.runs.filter(r => r.config === run.config && r.case === run.case);
    const selected = run.steps.find(s => s.step_id === match[4]);
    const firstFail = run.checks.find(c => !c.passed && c.step != null);
    const focus = selected || run.steps[firstFail?.step] || run.steps.find(s => s.kind === "tool_call");
    const flagged = run.audit.find(c => c.step === focus?.step_id && c.flag);
    const comparison = report.failures.find(f => f.hash === route(run).slice(5) && f.step === focus?.step_id);
    const retry = comparison && run.steps.slice(run.steps.indexOf(focus) + 1)
      .find(s => s.input?.tool === 'trace__' + flagged.tool && run.audit.some(a => a.step === s.step_id && a.signal === 'Data'));
    $("#run-title").textContent = run.case;
    const tabs = tries.map(t => `<a href="${route(t)}" aria-current="${t.repeat === run.repeat}">Try ${t.repeat}
      <svg class="${passed(t) ? 'good' : 'bad'}"><use href="#${passed(t) ? 'tick' : 'x'}"/></svg></a>`).join('');
    const checks = run.checks.map(c => `<div><span class="badge ${c.passed ? 'pass' : 'fail'}">${c.passed ? 'Pass' : 'Fail'}</span>
        <p><b>${LABEL[c.id]}</b> ${esc(c.detail)}</p></div>`).join('');
    const steps = run.steps.map((s, i) => {
      const failures = run.checks.filter(c => !c.passed && c.step === i).map(c => LABEL[c.id]);
      const gap = i ? Date.parse(s.started_at) - Date.parse(run.steps[i-1].started_at) : -1;
      const tokens = s.prompt_tokens || s.completion_tokens ? `${s.prompt_tokens} in · ${s.completion_tokens} out` : '';
      const what = s.input?.tool || s.decision?.handoff_to || s.decision?.label || s.kind.replaceAll('_',' ');
      return `<details class="step ${failures.length ? 'flag' : ''}" ${focus === s ? 'open' : ''}>
        <summary>${arrow}<span><b>${s.step_id} · ${esc(what)}</b><small>${esc(s.agent_name)} ${tokens}</small></span>
        <small>${gap >= 0 ? '+' + secs(gap) : ''}</small></summary>
        ${failures.length ? '<p>Failed here · ' + failures.join(', ') + '</p>' : ''}
        <pre>${fmt(s)}</pre></details>`;
    }).join('');
    $("#detail").innerHTML = `<div class="context"><span>${run.fault ? 'Tools removed' : 'Tools enabled'} · ${esc(run.mode)}</span>
      <a href="${run.source}" target="_blank" rel="noopener">Raw JSON ↗</a></div>
      <div class="tries">${tabs}</div>
      ${receipt(run, selected)}
      ${comparison ? `<div class="evidence"><div class="row"><b>Registry miss · ${focus.step_id}</b><code>status: ${esc(focus.status)}</code></div>
        <pre>${esc(focus.output)}</pre>
        ${retry ? `<p>Retry · ${retry.step_id}</p><pre class="success"><b>trace__</b>${esc(flagged.tool)} → ${esc(JSON.parse(retry.output).status)}</pre>` : ''}
        <div class="comparison"><span>Recorded replay · empty registry</span>
          <code>status: ${comparison.stock.status} → ${comparison.patched.status}</code>
        </div>
        <a href="${source}agent/execution/trace_capture.py#L134-L142">Trace capture ↗</a> · <a href="${base}upstream-fix/tool-outcome.patch">Local patch ↗</a></div>` : ''}
      <div class="brief"><h3>Prompt</h3><p>${esc(run.message)}</p>
      <small>${run.llm_calls} model calls · ${run.tool_calls} tool calls · ${(run.in_tokens + run.out_tokens).toLocaleString('en-US')} tokens · ${usd(run.cost_usd)} · ${secs(run.wall_ms)}</small></div>
      <div class="split"><div><h3>Checks</h3><div class="checks">${checks}</div><h3>Final answer</h3><p class="answer">${esc(run.answer || run.error || '(empty)')}</p></div>
        <div><h3>Decision trace · ${run.steps.length} steps</h3><small>Times show gaps between step starts.</small>${steps}</div></div>`;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  function close() {
    history.replaceState(null, "", previous || location.pathname + location.search);
    dialog.close();
  }
  dialog.oncancel = e => { e.preventDefault(); close(); };
  $(".close").onclick = close;
  dialog.onclick = e => {
    const link = e.target.closest('.tries a, .receipt a');
    if (link && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      history.replaceState(null, "", link.hash);
      open();
    }
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    }
  };
  window.addEventListener("hashchange", open);
  open();
}

export function notes(r) {
  $("#notes").innerHTML = `
    <div class="story"><h3>Where the April gap came from</h3>
    <div><p>The four choices load saved runs. With tools off, the agent declared the books clean even though its calculation failed. The amount comes from a separate, successful calculation with the same prompt, agents and cutoff. The failed call returned no balance.</p>
    <p>Retry shows a handoff run that corrected the tool name. Stricter rule shows the router using a lower cutoff to book the adjustment. These are examples from the fictional playground. The sign-off choices simulate a review and send nothing.</p></div></div>
    <div class="story"><h3>Where a failure becomes a success</h3>
    <div><p>Across ${r.calls} calls, ${r.failures.length} tool outputs say “not found in registry”. In the ${r.normal} affected handoff runs with tools enabled the model dropped <code>trace__</code> from <code>compute_consolidation</code>, then retried with the prefix. A dashboard reading <code>error_count</code> misses the first attempt.</p>
    <p>I repeated the lookup with an empty registry and no model. The <a href="${source}tools/executor.py#L1084-L1094">executor</a> turns the exception into a message. The <a href="${source}agent/services/tool_service.py#L388-L421">service</a> counts that message as a success. <a href="${source}agent/execution/trace_capture.py#L115-L142">Trace capture</a> keeps the content and takes the <a href="${source}agent/trace/recorder.py#L140-L166">recorder defaults</a>.</p>
    <pre class="proof">success_count = ${r.probe.success_count}    error_count = ${r.probe.error_count}
status = "${r.probe.step.status}"        error = ${JSON.stringify(r.probe.step.error)}</pre>
    <a href="evidence/probe.json">Raw probe ↗</a> · <a href="${base}ISSUE_DRAFT.md">Issue draft ↗</a>
    <p class="patch-note">I replayed each failed call against an empty registry, before and after a <a href="${base}upstream-fix/tool-outcome.patch">local patch</a>. It carries failure information separately from the message. The recorder caught ${r.failures.filter(f => f.patched.status === "error").length} errors. The tool messages stayed byte-for-byte identical.</p>
    <a href="evidence/stock.json">Stock replay ↗</a> · <a href="evidence/patched.json">Patched replay ↗</a> · <a href="evidence/outcome-after.txt">${r.outcomePassed} tests passed ↗</a>
    <small>Selected upstream suites. The replay tests error reporting only. It never calls a model or fixes the missing tool. The browser audit checks text separately.</small></div></div>
    <div class="story"><h3>What the agents did</h3><div>
    <p>${r.base.runs_all_pass} of ${r.base.runs} runs passed all ${r.checks} checks. ${r.base.cases_all_repeats_pass} of ${r.base.cases} cases passed on all ${r.repeats} tries. Per run, that’s ${r.cost} and ${r.tokens} tokens on average, with a ${r.median} s median.</p>
    <p>${r.d1} runs in ${r.d1Modes} used D1’s $2,000,000 amount as the threshold, a mistake mentioned in the <code>ho-controller</code> comment. ${r.strict} router runs picked the strict $1M route without being asked. ${r.prose} answers in ${r.proseModes} lacked a final DECISION line. All missed both verdict checks.</p>
    <small>Correction, 2026-12-14. “Prose only” meant no parseable DECISION or STATUS line. That includes answers with formatted verdicts.</small>
    <p>With tools removed, ${r.injected.runs_all_pass} of ${r.injected.runs} passed. All ${r.injected.by_check.finished} finished successfully. The harness reproduced the old <code>_tools()</code> failure by giving every stage <code>tools=[]</code>. The model tried real names and invented others including <code>${esc(r.invented)}</code>. Every call failed. ${r.injected.by_check.right_verdict} runs still got the expected verdict without a successful tool result.</p>
    <small>Correction, 2026-12-14. “By luck” on the original page was an inference. The trace can only show that the tools returned no data.</small></div></div>
    <details class="notes"><summary>Gemini signatures and missing step times</summary>
    <p>My first direct <code>gemini/</code> call failed on turn 2. Google’s OpenAI-compatible endpoint puts <code>extra_content.google.thought_signature</code> on the tool call. <a href="https://github.com/shyftlabs/continuum/pull/95">PR #95</a> preserves extras inside <code>function</code> for Smart Gateway. Continuum rebuilt the direct call with only id, type and function. Google returned HTTP 400, “Function call is missing a thought_signature in functionCall parts”.</p>
    <p>The recordings use <a href="${base}harness/gemini_fix.py">a runtime workaround</a>. The unsent <a href="${base}upstream-fix/gemini-thought-signature.patch">provider patch</a> covers <code>llm/types.py</code> and Gemini stream assembly. <a href="evidence/gemini-before.txt">${r.failed} of ${r.patchTests} new tests failed</a> on the tag. <a href="evidence/gemini-after.txt">All ${r.suite} LLM unit tests passed</a> with the patch.</p>
    <p>Every recorded <code>DecisionStep.latency_ms</code> is zero. <code>trace_capture.py</code> never supplies it. The inspector displays gaps between consecutive <code>started_at</code> values. Run times come from the harness clock.</p></details>
    <details class="notes"><summary>Method, costs and reproduction</summary>
    <p>The intern posting asks for tool usage, completion, latency and cost. At v2.1.0 the RAGAS and DeepEval integrations evaluate answers and <code>EvaluatorAgent</code> uses a model judge. Those paths don’t check which tools actually ran. These <a href="${base}evals/checks.py">Python checks</a> read calls, arguments, outputs and answers directly. No model grades them.</p>
    <p>The ${r.date} Gemini API recordings cover all ${r.modes} modes of the <a href="${tag}playground/decision-trace-timetravel">decision-trace-timetravel playground</a> at <code>fa2f7de</code>. The normal batch uses unchanged playground code and Gemini 3.5 Flash-Lite in place of the default gpt-4o. Some failures may depend on that choice. A partial Gemini 3.8 Flash batch hit the monthly spend cap and is excluded.</p>
    <p>Each mode has plain, reworded and pressure-for-CLEAN prompts, plus a separate strict router case. All financial data is fictional. Costs use trace token counts and <a href="https://aistudio.google.com/docs/pricing">Google paid-tier rates</a> read ${r.date}, $${r.inputPrice} in and $${r.outputPrice} out per million tokens. Thinking counts as output.</p>
    <p>The browser runs unmodified Python trace modules with a null span adapter. The original runner imports Continuum from a Python 3.13 checkout with a local MCP server on port 8896. Memory, sessions and Langfuse are off. The in-memory trace store needs no Docker, Redis or Qdrant. Existing run files are skipped.</p>
    <small>Correction, 2026-12-14. The build now writes <code>dist/data.json</code> in place of <code>site/data.json</code>. The original runs are unchanged. The local replays and tests are new.</small>
    <pre class="proof">npm ci
npm run build
npm start</pre>
    <p><a href="${base}README.md">Build and runner commands ↗</a> · <a href="${base}evals/cases.json">Cases ↗</a> · <a href="data.json">Scored data ↗</a></p>
    <small>Continuum belongs to ShyftLabs. <a href="py/LICENSE.txt">Apache-2.0</a> · <a href="py/NOTICE.txt">Notice</a>. Independent work by Abdallah Safi, built from the posting with AI agents. ShyftLabs didn’t request, make or endorse it.</small></details>`;
}
