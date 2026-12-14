const CHECKS = [
  ["finished", "Finished", "The run ended with an answer and no exception, and the trace status is success."],
  ["verdict_line", "Ends with DECISION", "The final line must be DECISION: CLEAN or DECISION: CONTROL_ISSUE. The verdict checks accept a DECISION or STATUS line, just like the playground."],
  ["real_tools", "Only real tools", "Each call returned a nonempty JSON object. This catches registry misses here. An object carrying its own error could pass this original check."],
  ["tool_computed", "Tool computed it", "compute_consolidation, the playground's deterministic verdict tool, ran and returned a result."],
  ["threshold", "Policy threshold", "Every threshold passed to assess_materiality or compute_consolidation must match the case policy. The router defaults to the standard cutoff unless the prompt asks for strict."],
  ["matches_tool", "Answer = tool", "The verdict on the answer's DECISION or STATUS line is the status the last compute_consolidation call returned."],
  ["right_verdict", "Right verdict", "The standard policy expects CONTROL_ISSUE. The strict route expects CLEAN."],
];
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const usd = (n) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(3)}`);
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const passed = (r) => r.checks.every((c) => c.passed);

const tag = "https://github.com/shyftlabs/continuum/blob/v2.1.0/";
const source = tag + "src/continuum/";
const arrow = '<svg><use href="#right"/></svg>';
const route = run => '#run=' + run.config + '/' + run.case + '/' + run.repeat;
const fmt = value => esc(typeof value === 'string' ? value : JSON.stringify(value, null, 2));

const LABEL = Object.fromEntries(CHECKS.map(([id, label]) => [id, label]));
const palette = ['#ffd25d','#8be1c9','#ffa989','#a8cbff','#d0b6ff'];
const toggles = (title, body) => `<details class="notes"><summary>${title}</summary><div>${body}</div></details>`;

export function explorer(data, report) {
  const dialog = $("#inspector");
  let cfg = 'lite', mode = 'handoff', previous = '';
  const modes = [...new Set(data.runs.map(r => r.mode))];
  $('#rules').innerHTML = CHECKS.map(([,label,definition]) => toggles(label, definition)).join('');
  $('#configs').innerHTML = Object.entries(data.summary).map(([key,s]) =>
    `<button data-cfg="${key}">${s.label}</button>`).join('');
  $('#configs').querySelectorAll('button').forEach(button => button.onclick = () => {
    cfg = button.dataset.cfg;
    matrix();
  });

  function matrix() {
    const s = data.summary[cfg];
    const all = data.runs.filter(r => r.config === cfg);
    const rows = all.filter(r => !$('#failed').checked || !passed(r));
    if (!rows.some(r => r.mode === mode)) mode = rows[0].mode;
    $('#how').textContent = $('#failed').checked
      ? 'Showing the ' + rows.length + ' runs that missed at least one check.'
      : s.runs_all_pass + ' of ' + s.runs + ' runs passed all ' + report.checks + ' checks. Pick a folder.';
    $('#configs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.cfg === cfg));
    $('#folders').innerHTML = modes.map((name,i) => {
      const group = rows.filter(r => r.mode === name);
      const marks = group.map(t => `<i class="${passed(t) ? 'hit' : 'miss'}"></i>`).join('');
      return `<button data-folder="${name}" style="--folder:${palette[i%palette.length]};--delay:${i*35}ms" ${group.length ? '' : 'disabled'}>
        <b>${name}</b><small>${$("#failed").checked ? group.length + " failed" : group.filter(passed).length + "/" + group.length + " passed"}</small>
        <span class="marks" aria-hidden="true">${marks}</span></button>`;
    }).join('');
    $('#folders').querySelectorAll('button').forEach(button => button.onclick = () => {
      mode = button.dataset.folder;
      dossier();
      $('#dossier').scrollIntoView({block:'nearest'});
    });
    $('#metrics').innerHTML = [
      [s.runs_all_pass + ' / ' + s.runs, 'Runs passed'],
      [s.cases_all_repeats_pass + ' / ' + s.cases, 'Cases passed every try'],
      [usd(s.cost_usd_per_run), 'Mean cost per run'],
      [s.tokens_per_run.toLocaleString('en-US'), 'Mean tokens'],
      [secs(s.wall_ms_median), 'Median time'],
      ['$' + s.cost_usd_total.toFixed(2), 'Batch cost']
    ].map(([v,l]) => `<div><strong>${v}</strong><small>${l}</small></div>`).join('') +
      CHECKS.map(([key,label]) => `<label>${label}<meter max="${s.runs}" value="${s.by_check[key]}"></meter>${s.by_check[key]} / ${s.runs}</label>`).join('');

    function dossier() {
      const group = rows.filter(r => r.mode === mode);
      $('#folders').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.folder === mode));
      const prompts = [...new Set(group.map(r => r.case))];
      $('#dossier').style.setProperty('--folder',palette[modes.indexOf(mode)%palette.length]);
      $('#dossier').innerHTML = `<h3>${mode}</h3><small>${group.length} visible · Choose a try to open its trace</small>
      <div class="prompts">${prompts.map(name => {
        const tries = group.filter(r => r.case === name);
        const cost = tries.reduce((sum, r) => sum + r.cost_usd, 0) / tries.length;
        const checks = CHECKS.map(([id,label]) => {
          const count = tries.filter(r => r.checks.find(c => c.id === id).passed).length;
          return `<span>${label} <b>${count}/${tries.length}</b></span>`;
        }).join('');
        return `<div><h4>${name.slice(mode.length + 1)}</h4>
         ${tries.map(t => `<a href="${route(t)}" class="${passed(t) ? 'pass' : 'fail'}">Try ${t.repeat}
         <svg><use href="#${passed(t) ? 'tick' : 'x'}"/></svg></a>`).join('')}
         <details><summary>Checks · ${usd(cost)}/run</summary>${checks}</details></div>`;
      }).join('')}</div>`;
    }
    dossier();
  }
  $('#failed').onchange = matrix;
  matrix();
  function receipt(run, selected) {
    if (!selected) return "";
    const step = route(run).slice(5) + '/' + selected.step_id;
    const example = Object.values(report.close.cases).find(c => c.trace === step);
    const money = n => '$' + n.toLocaleString('en-US');
    if (example?.disabled) {
      const control = report.close.cases[example.control];
      return `<div class="receipt"><p><strong>The agent said clean.</strong> Its calculation failed.</p>
        <p>Separate control with tools · ${money(control.books.suspense_balance_usd)} unresolved at the same ${money(control.limit)} cutoff.</p>
        <a href="#run=${control.calculation}">See the successful calculation →</a></div>`;
    }
    const result = Object.values(report.close.cases).find(c => c.calculation === step);
    if (!result) return "";
    const books = result.books;
    return `<div class="receipt"><p><strong>${money(books.suspense_balance_usd)} unresolved</strong></p>
      <p>At the ${money(result.limit)} cutoff, the calculator booked ${money(books.booked_adjustments_usd)} of ${money(books.required_adjustments_usd)}.</p>
      <small>${result === report.close.cases.standard ? 'Control run with tools' : 'Recorded calculation'} · ${selected.step_id} · Mock April books</small></div>`;
  }

  function open() {
    const match = location.hash.match(/^#run=([^/]+)\/([^/]+)\/(\d+)(?:\/(s\d+))?(?:\/(answer|raw))?$/);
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
    const decision = run.verdict || 'No verdict line';
    const current = run.steps.indexOf(focus);
    const steps = run.steps.map((s,i) => {
      const fail = run.audit.some(a => a.step === s.step_id && a.flag);
      const kind = fail ? 'error' : s.kind === 'tool_call' ? 'tool' : '';
      return `<a class="frame ${kind}" aria-current="${i === current}" href="${route(run)}/${s.step_id}" aria-label="Step ${i+1}, ${s.kind}"></a>`;
    }).join('');
    const stepLink = (direction,label) => {
      const step = run.steps[current + direction];
      return `<a class="square ${direction < 0 ? 'back' : ''}" aria-label="${label}" ${step ? 'href="'+route(run)+'/'+step.step_id+'"' : 'aria-disabled="true"'}>${arrow}</a>`;
    };
    const title = focus.input?.tool || focus.decision?.handoff_to || focus.decision?.label || focus.kind.replaceAll('_',' ');
    const gap = current ? secs(Date.parse(focus.started_at) - Date.parse(run.steps[current-1].started_at)) : '';
    const failures = run.checks.filter(c => !c.passed && c.step === current).map(c => LABEL[c.id]);
    // Put the original outcome first. Preserve every field and value in the step.
    const raw = toggles('Raw step · '+focus.step_id, '<pre>'+fmt({
      step_id:focus.step_id, status:focus.status, error:focus.error, output:focus.output, ...focus
    })+'</pre>');
    const showRaw = match[5] === 'raw';
    $("#detail").innerHTML = `<div class="context"><span>${run.fault ? 'Tools removed' : 'Tools enabled'} · ${esc(run.mode)}</span>
      <a href="${run.source}" target="_blank" rel="noopener">Raw JSON ↗</a></div>
      <div class="row run-line"><div class="tries">${tabs}</div><span class="decision">Agent · ${esc(decision)}</span></div>
      ${showRaw ? raw : ''}
      <div class="timeline">
       <div class="steps">${steps}</div>
       <div class="legend"><span>Agent</span><span>Tool</span><span>Tool error</span></div>
       <div class="row">${stepLink(-1,'Previous step')}<b>${esc(title)}<small>Step ${current+1} of ${run.steps.length}</small></b>${stepLink(1,'Next step')}</div>
       <small>${esc(focus.agent_name)} · ${focus.prompt_tokens} in · ${focus.completion_tokens} out ${gap ? '· '+gap+' since prior start' : ''}</small>
       ${failures.length ? '<p>Check failed · '+failures.join(', ')+'</p>' : ''}
      </div>
      ${receipt(run, focus)}
      ${comparison ? `<div class="evidence"><div class="row"><b>Registry miss · ${focus.step_id}</b><code>status: ${esc(focus.status)}</code></div>
        <pre>${esc(focus.output)}</pre>
        ${retry ? `<p>Retry · <a href="${route(run)}/${retry.step_id}">${retry.step_id}</a></p><pre class="success"><b>trace__</b>${esc(flagged.tool)} → ${esc(JSON.parse(retry.output).status)}</pre>` : ''}
        <div class="comparison"><span>Recorded replay · empty registry</span>
          <code>status: ${comparison.stock.status} → ${comparison.patched.status}</code>
        </div>
        <a href="${source}agent/execution/trace_capture.py#L134-L142">Trace capture ↗</a> · <a href="upstream-fix/tool-outcome.patch">Local patch ↗</a></div>`
        : `<pre class="preview">${fmt(focus.output ?? focus.decision ?? focus.input)}</pre>`}
      ${showRaw ? '' : raw}
      ${toggles('Final answer','<p class="answer">'+esc(run.answer || run.error || '(empty)')+'</p>')}
      ${toggles('Checks · '+run.checks.filter(c=>c.passed).length+' / '+run.checks.length,'<div class="checks">'+checks+'</div>')}
      ${toggles('Prompt and cost',`<p>${esc(run.message)}</p>
       <small>${run.llm_calls} model calls · ${run.tool_calls} tool calls · ${(run.in_tokens + run.out_tokens).toLocaleString('en-US')} tokens · ${usd(run.cost_usd)} · ${secs(run.wall_ms)}</small>`)}`;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('.frame[aria-current=true]').focus({preventScroll:true});
    dialog.scrollTop = 0;
    if (showRaw) {
      $('#detail details').open = true;
      $('#detail summary').focus({preventScroll:true});
    }
    if (match[5] === 'answer') {
      const answer = dialog.querySelector('.answer').closest('details');
      answer.open = true;
      answer.scrollIntoView({block:'center'});
    }
  }
  function close() {
    history.replaceState(null, "", previous || location.pathname + location.search);
    dialog.close();
  }
  dialog.onkeydown = e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const direction = {ArrowLeft: 'Previous', ArrowRight: 'Next'}[e.key];
    if (!direction) return;
    e.preventDefault();
    dialog.querySelector('[aria-label="'+direction+' step"][href]')?.click();
  };
  dialog.oncancel = e => { e.preventDefault(); close(); };
  $(".close").onclick = close;
  dialog.onclick = e => {
    const link = e.target.closest('a[href^="#run="]');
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

export function notes(r, runs) {
  const stages = [
    ['Lookup','off','The calculator is missing.', 'The executor turns the exception into a message.', 'tools/executor.py#L1084-L1094'],
    ['Service','tick','A message counts as a success.', 'The service saw a reply and counted it. The reply contained the error.', 'agent/services/tool_service.py#L388-L421'],
    ['Capture','file-icon','Only the text gets through.', 'The message goes into the output field. No failure flag goes with it.', 'agent/execution/trace_capture.py#L115-L142'],
    ['Recorder','print','The recorder defaults to success.', 'The missing tool disappears from the error count.', 'agent/trace/recorder.py#L140-L166']
  ];
  let current = 0;
  $('#stations').innerHTML = stages.map(([title,icon],i) =>
    `<button data-stop="${i}"><svg><use href="#${icon}"/></svg>${title}</button>`).join('');
  function show(i) {
    current = i;
    const [title,,result,description,link] = stages[i];
    $('.walk').style.setProperty('--stop',i);
    $('.walk').dataset.station = i;
    $('#stations').querySelectorAll('button').forEach((b,j) => b.setAttribute('aria-pressed', i === j));
    $('#explain').innerHTML = `<h3>${result}</h3><p>${description}</p><a href="${source+link}">${title} in v2.1.0 ↗</a>`;
    $('#advance').firstChild.textContent = i === stages.length - 1 ? 'Start over ' : 'Next stop ';
  }
  $('#stations').querySelectorAll('button').forEach((b,i) => b.onclick = () => show(i));
  $('#advance').onclick = () => show((current+1)%stages.length);
  show(0);

  const {standard,off,retry,strict} = r.close.cases;
  const money = n => '$'+n.toLocaleString('en-US');
  const list = (...lines) => '<ul>'+lines.map(text=>'<li>'+text+'</li>').join('')+'</ul>';
  const probe = r.probe;
  const {family, provider, resultTurn} = r.gemini;
  const stripped = runs.filter(run => run.fault);
  const answers = ['CLEAN', 'CONTROL_ISSUE', null].map(verdict => {
    const group = stripped.filter(run => run.verdict === verdict);
    return `<div><strong>${group.length} · ${verdict || 'No verdict line'}</strong>
      ${group.map(t => `<a href="${route(t)}/answer">${esc(t.mode)} ↗</a>`).join('')}</div>`;
  }).join('');
  $('#notes').innerHTML = [
    toggles('Open the '+r.close.period+' books', list(
      `<a href="#run=${off.trace}">Tools removed</a> · The agent said CLEAN without a balance. We deliberately removed every tool.`,
      `<a href="#run=${standard.trace}">Separate control</a> · Same prompt, agents and ${money(standard.limit)} cutoff. With tools, ${money(standard.books.suspense_balance_usd)} remained unresolved.`,
      `<a href="#run=${retry.trace}">Retry</a> · The handoff agent fixed the name. <a href="#run=${retry.calculation}">The second attempt</a> flagged the gap.`,
      `<a href="#run=${strict.trace}">Strict route</a> · At ${money(strict.limit)}, the tool booked ${money(strict.books.booked_adjustments_usd)}. The books balanced.`,
      'These accounts are fictional.',
      '<strong>Correction</strong> · We previously showed the control’s balance on the failed run. That run returned no balance.')),
    toggles('See the error counts and the local fix', list(
      `${r.noErrors} traces recorded zero errors. Of ${r.calls} tool calls, ${r.failures.length} returned “not found in registry”.`,
      `We forced ${r.stripped} failures. The other ${r.normal} were handoffs. Both retried <code>compute_consolidation</code> with <code>trace__</code> and ended in CONTROL_ISSUE.`,
      `<a href="evidence/probe.json">Empty registry probe</a> · No model. The service counted ${probe.success_count} success and ${probe.error_count} errors. The step kept <code>status: ${probe.step.status}</code> and <code>error: ${probe.step.error}</code>.`,
      `<a href="evidence/stock.json">Original replay</a> · <a href="evidence/patched.json">Patched replay</a> · Identical messages. The patch carries a separate failure flag in memory.`,
      `<a href="evidence/outcome-after.txt">${r.outcomePassed} selected tests passed</a> · <a href="https://github.com/shyftlabs/continuum/issues/27">Upstream issue #27</a> · <a href="upstream-fix/tool-outcome.patch">Local patch</a>`)),
    toggles('What happened without tools?', list(
      `${r.injected.by_check.finished} of ${r.injected.runs} finished with tools removed. Every tool call failed. No run passed all ${r.checks} checks.`,
      `${r.clean} of ${r.injected.runs} answers said CLEAN. Another ${r.injected.by_check.right_verdict} gave the expected answer, CONTROL_ISSUE.`,
      `We put the old <code>_tools()</code> bug back on purpose with <code>tools=[]</code> at each stage. Agents tried real names and invented others, including <code>${esc(r.invented)}</code>.`) +
      `<div class="verdicts" aria-label="Read each agent’s answer">${answers}</div>`),
    toggles('Which checks failed with tools?', list(
      `${r.d1} runs in ${r.d1Modes} used D1’s ${money(standard.books.required_adjustments_usd)} as the cutoff. The <code>ho-controller</code> comment warns about this.`,
      `${r.strict} router runs picked the strict ${money(strict.limit)} route without being asked.`,
      `${r.prose} answers in ${r.proseModes} lacked the required final line and failed both verdict checks.`)),
    toggles('Tokens, timing and prices', list(
      `With tools, ${r.base.runs_all_pass} of ${r.base.runs} runs passed. ${r.base.cases_all_repeats_pass} of ${r.base.cases} cases passed all ${r.repeats} tries.`,
      `${r.total} total · ${r.cost} and ${r.tokens} tokens per run · ${r.median} s median.`,
      `All ${r.zeroLatency.toLocaleString('en-US')} steps have zero latency in the trace. Capture omits <code>latency_ms</code>. The player uses gaps between starts. Run times use the harness clock.`,
      `<a href="https://aistudio.google.com/docs/pricing">Google paid rates</a> on ${r.date} · $${r.inputPrice} in, $${r.outputPrice} out per million tokens. Thinking counts as output.`)),
    toggles(`Why Gemini ${family} tool calls fail on turn ${resultTurn} with ${esc(provider)}`, list(
      `Turn ${resultTurn} fails because Continuum’s direct <code>${esc(provider)}</code> provider drops the signature Google requires with the tool result.`,
      `<a href="${source}llm/types.py#L163-L176">Source code</a> and <a href="https://aistudio.google.com/docs/thought-signatures?generate-content=true#function-calling">Google’s docs</a> · No live recording`,
      `The <a href="${source}llm/providers/gemini_provider.py#L146-L156">provider</a> rebuilds the call with <a href="${source}llm/types.py#L62-L77">only its ID, type and function</a>. That leaves out <code>extra_content.google.thought_signature</code>.`,
      '<a href="https://github.com/shyftlabs/continuum/pull/95">PR #95</a> keeps fields inside <code>function</code> for Smart Gateway. Gemini puts its signature on the call itself.',
      'The recordings used a <a href="harness/gemini_fix.py">workaround</a> to keep the signature. The <a href="upstream-fix/gemini-thought-signature.patch">unsent patch</a> also handles streaming.',
      `<a href="evidence/gemini-before.txt">Before the patch</a> · ${r.failed} of ${r.patchTests} new tests failed.`,
      `<a href="evidence/gemini-after.txt">After the patch</a> · All ${r.suite} LLM tests passed.`)),
    toggles('Reproduce the experiment', list(
      `<a href="${tag.replace('/blob/', '/tree/')}playground/decision-trace-timetravel">Continuum playground</a> · v2.1.0 · fa2f7de · ${r.date}. The ${r.modes} modes use plain, reworded and pressure-for-CLEAN prompts, plus a strict router case.`,
      'We reused the live API recordings. The normal batch ran unchanged playground code with a different model from the default. Results may vary.',
      'The posting asks for tool use, completion, latency and cost. Continuum’s EvaluatorAgent uses a model judge.',
      '<a href="evals/checks.py">These checks</a> read calls, arguments, outputs and answers directly. No model grades them. <a href="evals/cases.json">Cases</a> · <a href="data.json">Scores</a>',
      'The browser uses unchanged Python trace modules with a null span adapter. The original runner imports a Python 3.13 checkout and uses a local MCP server on port 8896.',
      'Memory, sessions and Langfuse are off. Traces stay in memory without Docker, Redis or Qdrant. Existing recordings are skipped.',
      '<code>npm ci</code> → <code>npm run build</code> → <code>npm start</code> · <a href="runner-commands.txt">Runner commands</a>')),
    toggles('Credits and license',list(
      'Independent project by Abdallah Safi, built with AI assistance. ShyftLabs did not request, make or endorse it.',
      'ShyftLabs owns Continuum. <a href="py/LICENSE.txt">Apache-2.0</a> · <a href="py/NOTICE.txt">Notice</a> · <a href="https://github.com/PohTeyToe/shyftlabs-trace-evals">Project on GitHub</a>'))
  ].join('');
}
