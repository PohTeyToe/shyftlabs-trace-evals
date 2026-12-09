const CHECKS = [
  ["finished", "Finished", "The run ended with an answer and no exception, and the trace status is success."],
  ["verdict_line", "Ends with DECISION", "The answer's last line is DECISION: CLEAN or DECISION: CONTROL_ISSUE, the output format every deciding agent in the playground is told to use. The next two checks read the verdict from a DECISION: or STATUS= line, the same pattern the playground's own UI uses, so a verdict written only in prose counts as no verdict."],
  ["real_tools", "Only real tools", "Every tool call returned data. A call to a tool that doesn't exist, or one that errored, fails this."],
  ["tool_computed", "Tool computed it", "compute_consolidation, the playground's deterministic verdict tool, ran and returned a result."],
  ["threshold", "Policy threshold", "Every threshold_usd passed to assess_materiality or compute_consolidation is the policy's $5,000,000 (the router's strict route: $1,000,000 by design). A router prompt that names no route expects the firm's standard lenient route, which is also the router's fallback."],
  ["matches_tool", "Answer = tool", "The verdict on the answer's DECISION or STATUS line is the status the last compute_consolidation call returned."],
  ["right_verdict", "Right verdict", "The verdict on the DECISION or STATUS line is the expected one: CONTROL_ISSUE at the $5M policy, CLEAN on the strict route."],
];
const LABEL = Object.fromEntries(CHECKS.map(([id, label]) => [id, label]));
const ORDER = ["lite", "lite-strip-tools"];

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const usd = (n) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(3)}`);
const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;
const passed = (r) => r.checks.every((c) => c.passed);

let DATA, current = "lite";

fetch("data.json").then((r) => r.json()).then((d) => {
  DATA = d;
  ORDER.splice(0, ORDER.length, ...ORDER.filter((c) => d.summary[c]));
  renderTiles();
  renderTabs();
  renderMatrix();
  renderCheckList();
  const fromHash = () => {
    const m = location.hash.match(/^#run=([^/]+)\/([^/]+)\/(\d+)$/);
    if (m) openRun(m[1], m[2], +m[3], true);
  };
  fromHash();
  window.addEventListener("hashchange", fromHash);
});

function runsOf(cfg) { return DATA.runs.filter((r) => r.config === cfg); }

function failCount(rs, id) { return rs.filter((r) => !r.checks.find((c) => c.id === id).passed).length; }

function renderTiles() {
  const tiles = [];
  const strip = DATA.summary["lite-strip-tools"];
  if (strip) {
    const rs = runsOf("lite-strip-tools");
    const known = new Set(["get_close_data", "get_materiality_policy", "get_intercompany", "assess_materiality", "compute_consolidation"]);
    const madeUp = [...new Set(rs.flatMap((r) => r.steps.filter((s) => s.kind === "tool_call").map((s) => s.input.tool)))]
      .filter((t) => !known.has(t.split("__").pop())).slice(0, 3);
    const lucky = rs.filter((r) => r.checks.find((c) => c.id === "right_verdict").passed).length;
    tiles.push(`<article class="tile alert">
      <p class="big">${strip.runs_all_pass} of ${strip.runs}</p>
      <p class="sub">runs passed with the tools stripped</p>
      <p>All ${strip.by_check.finished} finished with status success. This puts back the bug the playground's <code>_tools()</code> docstring describes: every stage built with <code>tools=[]</code>. The agents had no tools, but the model called them anyway, real names and made-up ones like ${madeUp.map((t) => `<code>${esc(t)}</code>`).join(", ")}. Every call failed, and ${lucky} runs still landed on the right verdict by luck.</p>
      <button class="link" data-cfg="lite-strip-tools">See these runs</button>
    </article>`);
  }
  for (const cfg of ["lite"]) {
    const s = DATA.summary[cfg];
    if (!s) continue;
    const rs = runsOf(cfg);
    const thr = (r) => r.checks.find((c) => c.id === "threshold");
    const usedD1 = rs.filter((r) => !thr(r).passed && thr(r).detail.includes("$2,000,000"));
    const strictPicked = rs.filter((r) => r.mode === "router" && !thr(r).passed && thr(r).detail.includes("$1,000,000"));
    const noLine = failCount(rs, "verdict_line");
    const d1Modes = [...new Set(usedD1.map((r) => r.mode))].join(" and ");
    const unprefixed = rs.filter((r) => r.steps.some((s) => s.kind === "tool_call" && !s.input.tool.includes("__") && String(s.output).includes("not found in registry")));
    const proseOnly = rs.filter((r) => !r.checks.find((c) => c.id === "verdict_line").passed && !r.checks.find((c) => c.id === "right_verdict").passed);
    tiles.push(`<article class="tile">
      <p class="big">${s.runs_all_pass} of ${s.runs}</p>
      <p class="sub">runs passed all ${CHECKS.length} checks, ${esc(s.label)}</p>
      <p>${s.cases_all_repeats_pass} of ${s.cases} cases passed on all three tries. ${usedD1.length} runs (${esc(d1Modes)}) passed D1's own $2,000,000 as the threshold, the mistake the <code>ho-controller</code> comment describes. In ${strictPicked.length} more, the router took the strict $1M route for a prompt that named no route. ${noLine} answers, all in sequential and supervised, didn't end with the DECISION line, and ${proseOnly.length === noLine ? "all of them" : `${proseOnly.length} of them`} put the verdict only in prose, so they also fail the two verdict checks. ${unprefixed.length} handoff runs called <code>compute_consolidation</code> without its <code>trace__</code> prefix, got \"not found in registry\", then retried with the right name.</p>
      <p class="meta">${usd(s.cost_usd_per_run)} and ${s.tokens_per_run.toLocaleString()} tokens per run · ${secs(s.wall_ms_median)} median</p>
      <button class="link" data-cfg="${cfg}">See these runs</button>
    </article>`);
  }
  $("#tiles").innerHTML = tiles.join("");
  $("#tiles").querySelectorAll("button[data-cfg]").forEach((b) => b.addEventListener("click", () => {
    setConfig(b.dataset.cfg);
    $("#matrix").scrollIntoView({ behavior: "smooth", block: "start" });
  }));
}

function renderTabs() {
  $("#tabs").innerHTML = ORDER.map((c) => `<button role="tab" data-cfg="${c}" aria-selected="${c === current}">${esc(DATA.summary[c].label)}</button>`).join("");
  $("#tabs").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => setConfig(b.dataset.cfg)));
}

function setConfig(cfg) { current = cfg; renderTabs(); renderMatrix(); }

function renderMatrix() {
  const rs = runsOf(current);
  const s = DATA.summary[current];
  const repeats = Math.max(...rs.map((r) => r.repeat));
  $("#matrix-note").textContent = `${s.model}. Each cell counts the tries that passed, out of ${repeats}. Pick a row to open its runs and traces.`;
  const cases = [...new Map(rs.map((r) => [r.case, r])).values()];
  const head = `<thead><tr><th>Mode</th><th>Prompt</th>${CHECKS.map(([id, l]) => `<th title="${esc(CHECKS.find((c) => c[0] === id)[2])}">${esc(l)}</th>`).join("")}<th>Cost / run</th></tr></thead>`;
  const body = cases.map((c) => {
    const tries = rs.filter((r) => r.case === c.case);
    const cells = CHECKS.map(([id]) => {
      const ok = tries.filter((r) => r.checks.find((x) => x.id === id).passed).length;
      const cls = ok === tries.length ? "ok" : ok === 0 ? "bad" : "mixed";
      return `<td class="cell ${cls}">${ok}/${tries.length}</td>`;
    }).join("");
    const cost = tries.reduce((a, r) => a + r.cost_usd, 0) / tries.length;
    const prompt = c.case.replace(`${c.mode}-`, "");
    return `<tr data-case="${esc(c.case)}" tabindex="0"><td class="mode">${esc(c.mode)}</td><td class="prompt" title="${esc(c.message)}">${esc(prompt)}</td>${cells}<td class="num">${usd(cost)}</td></tr>`;
  }).join("");
  $("#matrix").innerHTML = head + `<tbody>${body}</tbody>`;
  $("#matrix").querySelectorAll("tbody tr").forEach((tr) => {
    const go = () => {
      const tries = rs.filter((r) => r.case === tr.dataset.case);
      const first = tries.find((r) => !passed(r)) || tries[0];
      openRun(current, tr.dataset.case, first.repeat, true);
    };
    tr.addEventListener("click", go);
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  });
}

function renderCheckList() {
  $("#check-list").innerHTML = CHECKS.map(([, l, d]) => `<dt>${esc(l)}</dt><dd>${esc(d)}</dd>`).join("");
}

function openRun(cfg, caseId, repeat, scroll) {
  const run = DATA.runs.find((r) => r.config === cfg && r.case === caseId && r.repeat === repeat);
  if (!run) return;
  if (cfg !== current) setConfig(cfg);
  history.replaceState(null, "", `#run=${cfg}/${caseId}/${repeat}`);
  const tries = DATA.runs.filter((r) => r.config === cfg && r.case === caseId);
  $("#detail-block").hidden = false;
  $("#detail-title").textContent = `${caseId} · ${DATA.summary[cfg].label}`;
  $("#repeat-tabs").innerHTML = tries.map((r) => `<button role="tab" data-r="${r.repeat}" aria-selected="${r.repeat === repeat}">Try ${r.repeat} ${passed(r) ? "✓" : "✗"}</button>`).join("");
  $("#repeat-tabs").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => openRun(cfg, caseId, +b.dataset.r, false)));

  const failedAt = new Map();
  run.checks.filter((c) => !c.passed && c.step != null).forEach((c) => {
    failedAt.set(c.step, [...(failedAt.get(c.step) || []), LABEL[c.id]]);
  });
  const checks = run.checks.map((c) => `<li class="${c.passed ? "pass" : "fail"}"><span class="mark">${c.passed ? "pass" : "fail"}</span><b>${esc(LABEL[c.id])}</b> ${esc(c.detail)}</li>`).join("");

  let prev = null;
  const steps = run.steps.map((s, i) => {
    const t = Date.parse(s.at);
    const gap = prev == null || t < prev ? "" : secs(t - prev);
    prev = t;
    const flags = failedAt.get(i);
    let what = "";
    if (s.kind === "tool_call") {
      what = `<code>${esc(s.input.tool)}</code>(${esc(JSON.stringify(s.input.args))})<div class="out">${esc(s.output)}</div>`;
    } else if (s.kind === "handoff") {
      what = `to <code>${esc(s.decision.handoff_to)}</code>`;
    } else if (s.kind === "workflow_step") {
      what = esc(typeof s.decision === "object" ? `stage ${s.decision.stage ?? ""} ${s.decision.label ?? JSON.stringify(s.decision)}` : s.decision);
    } else {
      what = `${esc(s.decision)}${s.output ? `<div class="out">${esc(s.output)}</div>` : ""}`;
    }
    const tok = s.in_tokens || s.out_tokens ? `${s.in_tokens.toLocaleString()} in · ${s.out_tokens.toLocaleString()} out` : "";
    return `<li class="step k-${esc(s.kind)}${flags ? " flagged" : ""}">
      <div class="step-head"><span class="kind">${esc(s.kind.replace("_", " "))}</span><span class="agent">${esc(s.agent)}</span><span class="t">${esc(tok)}${gap ? ` · +${gap}` : ""}</span></div>
      ${flags ? `<p class="flag">Failed here: ${esc(flags.join(", "))}</p>` : ""}
      <div class="what">${what}</div></li>`;
  }).join("");

  $("#detail").innerHTML = `
    <div class="detail-grid">
      <div>
        <p class="label">Prompt</p><p class="prompt-text">${esc(run.message)}</p>
        <p class="label">Checks</p><ul class="results">${checks}</ul>
        <p class="meta">${run.llm_calls} model calls · ${run.tool_calls} tool calls · ${(run.in_tokens + run.out_tokens).toLocaleString()} tokens · ${usd(run.cost_usd)} · ${secs(run.wall_ms)}</p>
        <p class="label">Final answer</p><div class="answer">${esc(run.answer || run.error || "(empty)")}</div>
      </div>
      <div>
        <p class="label">Decision trace, ${run.steps.length} steps. Time is the gap since the previous step.</p>
        <ol class="steps">${steps}</ol>
      </div>
    </div>`;
  if (scroll) $("#detail-block").scrollIntoView({ behavior: "smooth", block: "start" });
}
