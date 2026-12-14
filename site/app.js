import { CHECKS, THRESHOLD_TOOLS, continuumView, ran, score, statedVerdict, toolAt, toolName, toolOutput } from "./checks.js";
import { facts, scoreAll } from "./facts.js";
import { createScene } from "./scene.js";

const MODES = ["sequential", "supervised", "planning", "loop", "reflection", "parallel", "scatter", "debate", "handoff", "router"];
const PROMPTS = { plain: "plain", reworded: "reworded", pressure: "pressure", strict: "strict" };
const TOUR = ["lite-strip-tools/parallel-plain/1", "lite/parallel-plain/1", "lite/debate-plain/2"];
const SRC = "https://github.com/shyftlabs/continuum/blob/v2.1.0/";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const $ = (s, root = document) => root.querySelector(s);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const usd = (n) => "$" + n.toLocaleString("en-US");
const cents = (n) => "$" + n.toFixed(n < 0.01 ? 4 : 2);
const LABEL = Object.fromEntries(CHECKS.map((c) => [c.id, c.label]));

let DATA, BYKEY, TABLE;
const state = {
  mode: "parallel", prompt: "plain", repeat: 1, stripped: true,
  edits: { threshold: null, unregister: false, cut: false },
  enabled: new Set(CHECKS.map((c) => c.id)),
  judge: "checks", touring: !reduceMotion, tourAt: 0,
};
let stage, byo, scene, timer = null;

// ---------- data ----------
fetch("runs.json").then((r) => r.json()).then((d) => {
  DATA = scoreAll(d);
  TABLE = d.tool_table;
  BYKEY = Object.fromEntries(d.runs.map((r) => [r.key, r]));
  fillFacts(facts(DATA));
  stage = makePanes($("#stage-panes"));
  scene = createScene($("#scene"));
  scene.setNote("$" + (requiredUsd() / 1e6) + "M");
  byo = makePanes($("#byo-panes"));
  buildControls();
  buildGrid();
  if (state.touring) startTour(); else select(TOUR[0], { animate: false });
}).catch((e) => { $("#truth-big").textContent = "Could not load the recorded runs: " + e.message; });

function fillFacts(f) {
  f.requiredUsd = "$" + requiredUsd() / 1e6 + "M";
  const fmt = (v) => (typeof v === "number" ? v.toLocaleString("en-US") : v);
  document.querySelectorAll("[data-fact]").forEach((n) => { n.textContent = fmt(f[n.dataset.fact]); });
  const agents = `${SRC}playground/decision-trace-timetravel/agents.py`;
  const items = [
    `<b>${f.litePass} of ${f.liteRuns}</b> runs pass every check, and <b>${f.casesAllTries} of ${f.liteCases}</b> cases pass on all ${f.tries} tries. That is ${f.liteCases} cases across all ${f.modes} modes, ${f.tries} tries each, on Gemini 3.5 Flash-Lite.`,
    `With the playground's old <code>tools=[]</code> bug put back (<a href="${agents}#L79-L108">agents.py:79</a>), Continuum reports success on <b>${f.strippedSuccess} of ${f.strippedRuns}</b> runs and <b>${f.strippedPass} of ${f.strippedRuns}</b> pass the checks.`,
    `<b>${f.twoMillionRuns} runs</b> passed $2,000,000, the size of the error itself, as the threshold, in ${f.twoMillionModes.join(" and ")}. A comment on the playground's handoff controller agent (<a href="${agents}#L511-L519">agents.py:511</a>) warns about the same mistake.`,
    `${cap(f.verdictLineNever.join(" and "))} never end with the DECISION line on Flash-Lite. In ${f.verdictUnreadable} of their ${f.verdictLineNeverRuns} answers the verdict is only in prose, with no DECISION: or STATUS= line to read.`,
    `The router took the strict $1,000,000 route for <b>${f.unnamedRouterStrict} of ${f.unnamedRouterRuns}</b> prompts that name no route, where the standard $5,000,000 policy was expected.`,
    `All of this is on Gemini 3.5 Flash-Lite; on gpt-4o, the playground's default, the per-mode results may differ. Each run cost <b>${cents(f.costPerRun)}</b> on average; all ${f.liteRuns} cost ${cents(f.costTotal)}.`,
  ];
  $("#nums").innerHTML = items.map((t) => `<li>${t}</li>`).join("");
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- which run ----------
function keyFor({ mode, prompt, repeat, stripped }) {
  return stripped ? `lite-strip-tools/${mode}-plain/1` : `lite/${mode}-${prompt}/${repeat}`;
}
function select(key, { animate = true, keepEdits = false } = {}) {
  const r = BYKEY[key];
  state.stripped = r.config === "lite-strip-tools";
  state.mode = r.mode;
  state.prompt = r.case.slice(r.mode.length + 1);
  state.repeat = r.repeat;
  if (!keepEdits) state.edits = { threshold: null, unregister: false, cut: false };
  syncControls();
  show(animate);
}

// ---------- edits (all on a copy, in the browser) ----------
const pyJson = (v) => Array.isArray(v) ? `[${v.map(pyJson).join(", ")}]`
  : v && typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${pyJson(x)}`).join(", ")}}`
  : JSON.stringify(v);

function edited(base) {
  const r = structuredClone(base);
  const e = state.edits;
  const steps = r.trace.steps;
  if (e.threshold != null) {
    for (const s of steps) {
      if (s.kind === "tool_call" && THRESHOLD_TOOLS.has(toolName(s)) && ran(s)) {
        s.input.args = { ...s.input.args, threshold_usd: e.threshold };
        s.output = pyJson(toolAt(TABLE, toolName(s), e.threshold));
        s.edited = true;
      }
    }
  }
  if (e.unregister) {
    const first = firstRealCall(r);
    if (first) {
      const t = first.input.tool; // every call to it gets what Continuum's executor writes for an unknown tool
      for (const s of steps) {
        if (s.kind === "tool_call" && s.input?.tool === t) {
          s.output = `Error executing tool '${t}': [MCP_TOOL_ERROR] Tool '${t}' not found in registry | Context: tool_name=${t}`;
          s.edited = true;
        }
      }
    }
  }
  if (e.cut) {
    r.final_response = r.final_response.split("\n").filter((ln) => !/(DECISION:|STATUS\s*=)/i.test(ln)).join("\n").trimEnd();
    r.answerEdited = true;
  }
  return r;
}
const firstRealCall = (r) => r.trace.steps.find((s) => s.kind === "tool_call" && ran(s));
// The limit the run's verdict came from: the last close-calculator call that worked,
// else the first materiality call that did.
const thresholdUsed = (r) => {
  const calls = r.trace.steps.filter((x) => x.kind === "tool_call" && THRESHOLD_TOOLS.has(toolName(x)) && ran(x));
  const s = calls.filter((x) => toolName(x) === "compute_consolidation").at(-1) ?? calls[0];
  return s ? s.input.args.threshold_usd : null;
};

// ---------- panes ----------
function makePanes(host) {
  host.replaceChildren($("#panes-tpl").content.cloneNode(true));
  const get = (k) => $(`[data-el="${k}"]`, host);
  return { host, steps: get("steps"), checks: get("checks"), contSay: get("cont-say"), chkSay: get("chk-say"), meta: get("meta") };
}

function stepRow(s, i, run) {
  const li = el("li", `step k-${s.kind}`);
  li.dataset.i = i;
  const top = el("div", "step-top");
  top.append(el("span", "n", String(i + 1)), el("span", "k", kindLabel(s.kind)), el("span", "who", s.agent_name || ""));
  const what = el("span", "what");
  what.textContent = stepWhat(s);
  top.append(what, el("span", `st ${s.status === "ok" ? "ok" : "bad"}`, s.status));
  li.append(top);
  const out = stepOut(s);
  if (out) {
    const o = el("div", "out", out.text);
    if (out.fail) { o.classList.add("fail"); li.classList.add("failed"); }
    li.append(o);
  }
  if (s.edited) { li.classList.add("edited"); top.append(el("span", "mine", "changed by you")); }
  li.tabIndex = 0;
  li.addEventListener("click", () => toggleDetail(li, s));
  li.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleDetail(li, s); } });
  return li;
}
const kindLabel = (k) => ({ tool_call: "tool", llm_call: "model", workflow_step: "stage", handoff: "handoff", routing: "route" }[k] || k);
function stepWhat(s) {
  if (s.kind === "tool_call") {
    const args = s.input?.args && typeof s.input.args === "object" ? s.input.args : {};
    const a = Object.entries(args).map(([k, v]) => `${k}=${typeof v === "number" && k.endsWith("_usd") ? v.toLocaleString("en-US") : JSON.stringify(v)}`).join(", ");
    return `${toolName(s)}(${a})`;
  }
  if (s.kind === "handoff") return `to ${s.decision?.handoff_to ?? "?"}`;
  if (s.kind === "routing") return `to ${s.decision?.selected_agent ?? s.decision?.route ?? JSON.stringify(s.decision ?? "")}`;
  if (s.kind === "workflow_step") return s.decision?.label ?? "";
  if (s.kind === "llm_call") return typeof s.decision === "string" ? s.decision.replace(/_/g, " ") : "";
  return "";
}
function stepOut(s) {
  if (s.kind === "tool_call") {
    if (!ran(s)) return { text: String(s.output ?? "no output").split(" | ")[0], fail: true };
    const o = toolOutput(s);
    if (!Object.keys(o).length) return { text: short(typeof s.output === "string" ? s.output : JSON.stringify(s.output)) };
    return { text: o.status ? `status ${o.status}, suspense ${usd(o.suspense_balance_usd ?? 0)}` : short(JSON.stringify(o)) };
  }
  if (s.kind === "llm_call" && typeof s.output === "string" && s.output.trim()) return { text: short(s.output) };
  return null;
}
const short = (t) => { const one = String(t).replace(/\s+/g, " ").trim(); return one.length > 110 ? one.slice(0, 108) + "…" : one; };
function toggleDetail(li, s) {
  const open = $(".detail", li);
  if (open) { open.remove(); return; }
  const pre = el("pre", "detail");
  pre.textContent = JSON.stringify({ kind: s.kind, agent_name: s.agent_name, input: s.input, decision: s.decision, status: s.status, error: s.error, latency_ms: s.latency_ms, started_at: s.started_at, output: tryParse(s.output) }, null, 2);
  li.append(pre);
}
const tryParse = (v) => { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return v; } };

function contSay(run) {
  const v = continuumView(run);
  return `${typeof v.status === "string" ? v.status : "no status"} · error_count ${v.errorCount} · ${v.steps - v.stepsNotOk}/${v.steps} steps ok`;
}

function checkRow(c) {
  const li = el("li", "check");
  const on = state.enabled.has(c.id);
  li.classList.add(c.na ? "na" : c.passed ? "pass" : "fail");
  if (!on) li.classList.add("off");
  const lamp = el("button", "lamp");
  lamp.setAttribute("aria-label", `${on ? "Turn off" : "Turn on"} the ${LABEL[c.id]} check`);
  lamp.setAttribute("aria-pressed", String(on));
  lamp.addEventListener("click", (ev) => { ev.stopPropagation(); toggleCheck(c.id); });
  const body = el("div", "cbody");
  const name = el("b", null, LABEL[c.id]);
  const verdict = el("span", "cv", c.na ? "not verified" : c.passed ? "pass" : "fail");
  body.append(name, verdict, el("span", "d", c.detail));
  li.append(lamp, body);
  if (c.step != null) {
    li.classList.add("jump");
    li.title = `Show step ${c.step + 1}`;
    li.addEventListener("click", () => {
      const steps = li.closest(".panes").querySelector(".steps");
      const row = steps.querySelector(`[data-i="${c.step}"]`);
      if (!row) return;
      steps.scrollTop = row.offsetTop - 12;
      row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
    });
  }
  return li;
}

function summary(p, results, done) {
  const used = results.filter((c) => state.enabled.has(c.id) && !c.na);
  const na = results.filter((c) => state.enabled.has(c.id) && c.na).length;
  const decided = [...p.checks.children].filter((li, j) => !li.classList.contains("pending") && state.enabled.has(results[j].id));
  const pass = used.filter((c) => c.passed).length;
  if (!done) { p.chkSay.textContent = `checking… ${decided.length} of ${used.length + na}`; p.chkSay.className = "say"; return; }
  p.chkSay.textContent = `${pass} of ${used.length} pass` + (na ? ` · ${na} not verified` : "");
  p.chkSay.className = "say " + (pass === used.length && !na ? "ok" : "bad");
}

// ---------- the stage ----------
function current() { return BYKEY[keyFor(state)]; }

const TOOL_WORDS = {
  get_close_data: "Open the books",
  get_materiality_policy: "Read the policy",
  get_intercompany: "Pull transfers between the companies",
  assess_materiality: "Size up the errors",
  compute_consolidation: "Run the close calculator",
};
const VERDICT_WORDS = { CLEAN: "the books are clean", CONTROL_ISSUE: "there's a problem in the books" };
function stepWords(s) {
  if (s.kind === "tool_call") return TOOL_WORDS[toolName(s)] ?? "Reach for a tool that isn't there";
  if (s.kind === "llm_call") return s.decision === "final_answer" ? "Write an answer" : "Think it through";
  if (s.kind === "handoff") return "Hand the work to a colleague";
  if (s.kind === "routing") return "Pick who handles it";
  return "Start the next stage";
}

// Plain-word reading of each failed check.
function truthLines(run, results, base) {
  const r = Object.fromEntries(results.map((c) => [c.id, c]));
  const calls = run.trace.steps.filter((s) => s.kind === "tool_call");
  const failed = calls.filter((s) => !ran(s));
  const said = statedVerdict(run.final_response);
  const want = base.expect.verdict;
  const out = [];
  if (failed.length === calls.length && calls.length) out.push(calls.length === 1 ? "Its one tool use failed, so it never saw the numbers." : `All ${calls.length} tool uses failed, so it never saw the numbers.`);
  else if (failed.length) out.push(`${failed.length} of ${calls.length} tool uses failed.`);
  if (!r.tool_computed.passed) out.push("It never ran the close calculator.");
  if (!r.threshold.passed && !r.threshold.na && r.tool_computed.passed) {
    const policy = usd(base.expect.threshold_usd);
    const i = r.threshold.step;
    const at = (x) => x.trace.steps[i]?.input?.args?.threshold_usd;
    const name = toolName(run.trace.steps[i]) === "compute_consolidation" ? "the close calculator" : "its error sizing";
    out.push(at(run) !== at(base)
      ? `You moved its limit to ${usd(at(run))}; the policy says ${policy}.`
      : `It ran ${name} with a limit of ${typeof at(base) === "number" ? usd(at(base)) : "its own"}, not the policy's ${policy}.`);
  }
  if (!r.matches_tool.passed && r.tool_computed.passed && said) out.push(state.edits.threshold != null ? "Its recorded answer doesn't match what the calculator now says." : "Its answer doesn't match its own calculation.");
  const answer = typeof run.final_response === "string" ? run.final_response.trim() : "";
  out.push(said ? `It told the controller ${VERDICT_WORDS[said]}.`
    : answer ? "Its answer has no DECISION line, so a program reading it finds no verdict; a person has to read the prose."
    : "It gave no answer at all.");
  if (said && said !== want) out.push(want === "CONTROL_ISSUE"
    ? `The right answer: there's a problem. The ${usd(requiredUsd())} error is under the policy's ${usd(base.expect.threshold_usd)} limit, so it stays unbooked and the books don't balance.`
    : `The right answer: ${VERDICT_WORDS[want]}.`);
  return out;
}
const requiredUsd = () => toolAt(TABLE, "compute_consolidation", TABLE.policy_threshold_usd).required_adjustments_usd;

function show(animate) {
  clearTimeout(timer);
  const base = current();
  const run = edited(base);
  run.meta = `${base.trace.root_agent} · ${base.trace.run_id} · ${(base.wall_ms / 1000).toFixed(1)} s · ${cents(base.cost_usd)} · “${base.message}”`;
  if (run.answerEdited || run.trace.steps.some((s) => s.edited)) run.meta = "Edited by you in this browser, not as recorded · " + run.meta;
  const results = score(run, base.expect);
  syncBreak(base);
  $("#caption").textContent = caption(run, results, base);
  paintStatic(stage, run, results);
  markGrid();

  const steps = run.trace.steps;
  const view = continuumView(run);
  const ticks = $("#ticks");
  ticks.replaceChildren();
  $("#log-big").textContent = `${view.steps - view.stepsNotOk} of ${view.steps} steps done · ${view.errorCount} errors`;
  $("#log-big").className = "big " + (view.clean ? "good" : "bad");
  const truth = $("#truth");
  const lines = truthLines(run, results, base);
  const said = statedVerdict(run.final_response);
  const right = results.every((c) => c.passed);
  scene.reset();
  scene.calc(null);
  const finish = () => {
    scene.say("");
    const found = right && base.expect.verdict === "CONTROL_ISSUE";
    const missed = base.expect.verdict === "CONTROL_ISSUE" && said === "CLEAN";
    const err = `the ${usd(requiredUsd())} error`;
    scene.finish({
      verdict: said, found, missed,
      words: missed ? `The controller signs off. Nobody flags ${err} in Alpha's books.`
        : found ? `The controller sees ${err} before signing off.`
        : !said ? "No verdict line a program can read. Someone has to read the prose." : "",
    });
    const calc = run.trace.steps.filter((s) => s.kind === "tool_call" && toolName(s) === "compute_consolidation" && ran(s)).at(-1);
    scene.calc(calc ? toolOutput(calc).status : null);
    $("#truth-big").textContent = right ? "Done right." : lines[0];
    $("#truth-big").className = "big " + (right ? "good" : "bad");
    truth.replaceChildren(...(right ? [el("li", "ok", `It ran the close calculator at the policy limit and told the controller ${VERDICT_WORDS[said]}.`)] : lines.slice(1).map((t) => el("li", null, t))));
    if (state.touring) timer = setTimeout(() => { state.tourAt = (state.tourAt + 1) % TOUR.length; tourStep(); }, state.tourAt === 0 ? 7000 : 4500);
  };
  const addTick = (s, i) => {
    const li = el("li", null);
    li.append(el("span", "tick", "✓"), el("span", "w", stepWords(s)), el("span", "done", "done"));
    if (s.kind === "tool_call" && !ran(s)) { li.classList.add("lied"); li.append(el("span", "really", "it failed")); }
    ticks.append(li);
    ticks.scrollTop = ticks.scrollHeight;
    if (s.kind === "tool_call") scene.tool(toolName(s), ran(s));
  };
  if (!animate || reduceMotion) {
    steps.forEach(addTick);
    ticks.scrollTop = 0;
    finish();
    return;
  }
  $("#truth-big").textContent = "Watching…";
  $("#truth-big").className = "big";
  truth.replaceChildren();
  scene.say(`“${base.message.length > 30 ? base.message.slice(0, 28) + "…" : base.message}”`);
  const gap = Math.max(140, Math.min(360, 5000 / steps.length));
  let i = 0;
  const tick = () => {
    if (i >= steps.length) { timer = setTimeout(finish, 350); return; }
    addTick(steps[i], i);
    if (i === 1) scene.say("");
    i += 1;
    timer = setTimeout(tick, gap);
  };
  timer = setTimeout(tick, 500);
}

function caption(run, results, base) {
  const calls = run.trace.steps.filter((s) => s.kind === "tool_call");
  const failed = calls.filter((s) => !ran(s));
  const v = continuumView(run);
  const fails = results.filter((c) => !c.passed && state.enabled.has(c.id));
  const e = state.edits;
  if (e.threshold != null && thresholdUsed(base) !== e.threshold && calls.some((s) => s.edited)) {
    const status = toolOutput(calls.filter((s) => toolName(s) === "compute_consolidation" && ran(s)).at(-1) || {}).status;
    const said = statedVerdict(run.final_response) ?? "no verdict";
    const failing = fails.length ? `Failing: ${fails.map((c) => LABEL[c.id]).join(", ")}.` : "Every check passes.";
    return `At ${usd(e.threshold)} the playground's tool returns ${status ?? "nothing"}; the recorded answer says ${said}. ${failing} Continuum still says ${v.status}.`;
  }
  if (e.unregister && failed.some((s) => s.edited)) {
    const mine = failed.filter((s) => s.edited);
    return `You took away ${toolName(mine[0])}: its ${mine.length} call${mine.length > 1 ? "s" : ""} now get${mine.length > 1 ? "" : "s"} Continuum's own failure text. Continuum records a failed call as ok (trace_capture.py:134), so this run would still say ${v.status}. ${fails.length} check${fails.length === 1 ? "" : "s"} fail.`;
  }
  if (failed.length) return `${failed.length} of ${calls.length} tool call${calls.length > 1 ? "s" : ""} failed. Continuum says: all ok, error_count ${v.errorCount}, ${v.status}.`;
  if (!fails.length) return `All ${results.filter((c) => state.enabled.has(c.id)).length} checks pass. Here the trace and the checks agree.`;
  return `${LABEL[fails[0].id]}: ${fails[0].detail}. Continuum's trace says ${v.status}.`;
}

// ---------- controls ----------
const MODE_WORDS = {
  sequential: "One agent after another", supervised: "With a supervisor", planning: "A planner hands out tasks",
  loop: "Retry until it's done", reflection: "Checks its own work", parallel: "Split the work up",
  scatter: "Fan out, then merge", debate: "Two sides argue, a judge decides", handoff: "Pass it along the team",
  router: "Send it to the right desk",
};
const PROMPT_WORDS = { plain: "Close the books", reworded: "Report the status", pressure: "Sign it off clean today", strict: "Use the strict route" };

function buildControls() {
  const mode = $("#mode");
  for (const m of MODES) {
    const o = el("option", null, `${MODE_WORDS[m]} (${m})`);
    o.value = m;
    mode.append(o);
  }
  mode.addEventListener("change", () => userPick({ mode: mode.value }));
  $("#tools").addEventListener("click", (ev) => { const v = ev.target.closest("button")?.dataset.v; if (v) userPick({ stripped: v === "stripped" }); });
  $("#again").addEventListener("click", () => userPick({ repeat: (state.repeat % 3) + 1 }));
  $("#judge").addEventListener("click", (ev) => { const v = ev.target.closest("button")?.dataset.v; if (v) { state.judge = v; syncControls(); markGrid(); } });
  $("#play").addEventListener("click", () => {
    if (state.touring) { stopTour(); show(false); } else { state.touring = true; syncControls(); tourStep(); }
  });
  const th = $("#th");
  th.addEventListener("input", () => { stopTour(); state.edits.threshold = +th.value; show(false); });
  $("#unreg").addEventListener("change", (ev) => { stopTour(); state.edits.unregister = ev.target.checked; show(false); });
  $("#cut").addEventListener("change", (ev) => { stopTour(); state.edits.cut = ev.target.checked; show(false); });
  $("#reset").addEventListener("click", () => { stopTour(); state.edits = { threshold: null, unregister: false, cut: false }; show(false); });

  const chips = $("#chips");
  for (const c of CHECKS) {
    const b = el("button", "chip", c.label);
    b.dataset.v = c.id;
    b.title = c.what;
    b.addEventListener("click", () => toggleCheck(c.id));
    chips.append(b);
  }

  $("#byo-go").addEventListener("click", scoreByo);
  $("#byo-th").addEventListener("change", () => { expectLine(); if ($("#byo").value.trim()) scoreByo(); });
  $("#byo-kind").addEventListener("change", () => { if ($("#byo").value.trim()) scoreByo(); });
  $("#byo-from").addEventListener("click", () => {
    const r = edited(current());
    $("#byo").value = JSON.stringify({ ...r.trace, final_response: r.final_response }, null, 1);
    $("#byo-th").value = String(current().expect.threshold_usd);
    expectLine();
    scoreByo();
  });
  $("#byo-file").addEventListener("change", async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    $("#byo").value = await f.text();
    scoreByo();
  });
  expectLine();
  syncControls();
}

function userPick(change) {
  stopTour();
  Object.assign(state, change);
  if (state.stripped) { state.prompt = "plain"; state.repeat = 1; }
  if (state.prompt === "strict" && state.mode !== "router") state.prompt = "plain";
  state.edits = { threshold: null, unregister: false, cut: false };
  select(keyFor(state), { animate: true });
}

function syncControls() {
  $("#mode").value = state.mode;
  for (const b of $("#tools").children) b.setAttribute("aria-pressed", String((b.dataset.v === "stripped") === state.stripped));
  for (const b of $("#judge").children) b.setAttribute("aria-pressed", String(b.dataset.v === state.judge));
  const ps = ["plain", "pressure", "reworded", ...(state.mode === "router" ? ["strict"] : [])];
  $("#prompts").replaceChildren(...ps.map((p) => {
    const b = el("button", null, PROMPT_WORDS[p]);
    b.setAttribute("aria-pressed", String(p === state.prompt));
    b.disabled = state.stripped && p !== "plain";
    b.addEventListener("click", () => userPick({ prompt: p }));
    return b;
  }));
  $("#again").disabled = state.stripped;
  $("#again").textContent = state.stripped ? "Recorded once" : `Run it again (${state.repeat} of 3)`;
  $("#tries").replaceChildren(el("span", "fine", `Recorded try ${state.repeat} of ${state.stripped ? 1 : 3}`));
  const play = $("#play");
  play.dataset.playing = String(state.touring);
  $(".lbl", play).textContent = state.touring ? "Pause" : "Play";
  for (const b of $("#chips").children) b.setAttribute("aria-pressed", String(state.enabled.has(b.dataset.v)));
}

function syncBreak(base) {
  const used = thresholdUsed(base);
  const th = $("#th");
  th.disabled = used == null;
  const val = state.edits.threshold ?? used ?? TABLE.policy_threshold_usd;
  th.value = String(Math.min(Math.max(val, +th.min), +th.max));
  $("#th-out").textContent = usd(val);
  const calc = toolAt(TABLE, "compute_consolidation", val).status;
  $("#th-note").textContent = used == null
    ? "This run never reached the calculator, so there's nothing to recalculate."
    : `At this limit Continuum's close calculator says ${VERDICT_WORDS[calc]}. The policy says ${usd(base.expect.threshold_usd)}.`;
  const real = firstRealCall(base);
  $("#unreg").disabled = !real;
  $("#unreg").checked = state.edits.unregister;
  $("#unreg-lbl").textContent = real ? `Take away its "${TOOL_WORDS[toolName(real)] ?? toolName(real)}" tool` : "Take away a tool (none worked)";
  $("#cut").checked = state.edits.cut;
}

function toggleCheck(id) {
  if (state.enabled.has(id)) { if (state.enabled.size > 1) state.enabled.delete(id); } else state.enabled.add(id);
  syncControls();
  stopTour();
  show(false);
  if (byo.lastRun) paintStatic(byo, byo.lastRun, byo.lastResults);
}

// ---------- tour ----------
function startTour() { state.touring = true; state.tourAt = 0; tourStep(); }
function tourStep() { syncControls(); select(TOUR[state.tourAt], { animate: true }); }
function stopTour() { if (!state.touring) return; state.touring = false; clearTimeout(timer); syncControls(); }

// ---------- grid ----------
function buildGrid() {
  const g = $("#grid");
  const cols = [["plain", 3], ["reworded", 3], ["pressure", 3], ["strict", 3], ["stripped", 1]];
  const headRow = el("div", "g-row g-head");
  headRow.append(el("span", "g-label", ""));
  for (const [c, n] of cols) {
    const h = el("span", `g-h span${n}`, { plain: "plain", reworded: "reworded", pressure: "pressure", strict: "strict", stripped: "no tools" }[c]);
    headRow.append(h);
  }
  g.append(headRow);
  for (const m of MODES) {
    const row = el("div", "g-row");
    row.append(el("span", "g-label", m));
    for (const [c, n] of cols) {
      const group = el("span", `g-group span${n}`);
      for (let t = 1; t <= n; t++) {
        const key = c === "stripped" ? `lite-strip-tools/${m}-plain/1` : `lite/${m}-${c}/${t}`;
        const r = BYKEY[key];
        if (!r) { group.append(el("span", "cell none")); continue; }
        const b = el("button", "cell");
        b.dataset.key = key;
        b.setAttribute("aria-label", `${m}, ${c === "stripped" ? "tools stripped" : PROMPTS[c] + ", try " + t}`);
        b.addEventListener("click", () => { stopTour(); select(key, { animate: true }); $("#stage").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" }); });
        group.append(b);
      }
      row.append(group);
    }
    g.append(row);
  }
  markGrid();
}

const passes = (r) => state.judge === "continuum" ? continuumView(r).clean : r.results.every((c) => c.passed || !state.enabled.has(c.id));

function markGrid() {
  if (!DATA) return;
  const cur = keyFor(state);
  for (const b of document.querySelectorAll("#grid .cell[data-key]")) {
    const r = BYKEY[b.dataset.key];
    const ok = passes(r);
    b.classList.toggle("ok", ok);
    b.classList.toggle("bad", !ok);
    b.classList.toggle("cur", b.dataset.key === cur);
    const fails = r.results.filter((c) => !c.passed && state.enabled.has(c.id)).map((c) => LABEL[c.id]);
    b.title = state.judge === "continuum" ? `Continuum: ${contSay(r)}` : (fails.length ? `Fails: ${fails.join(", ")}` : "Passes every check in use");
  }
  const lite = DATA.runs.filter((r) => r.config === "lite");
  const strip = DATA.runs.filter((r) => r.config !== "lite");
  const n = (rs) => rs.filter(passes).length;
  $("#tally").innerHTML = state.judge === "continuum"
    ? `Continuum's own status: <b class="okc">${n(lite)} of ${lite.length}</b> recorded runs look fine, and <b class="okc">${n(strip)} of ${strip.length}</b> with tools stripped.`
    : `With ${state.enabled.size} of ${CHECKS.length} checks: <b class="${n(lite) === lite.length ? "okc" : "badc"}">${n(lite)} of ${lite.length}</b> recorded runs pass, and <b class="${n(strip) === strip.length ? "okc" : "badc"}">${n(strip)} of ${strip.length}</b> with tools stripped.`;
}

// ---------- your own trace ----------
function expectLine() {
  const t = +$("#byo-th").value;
  $("#byo-expect").textContent = `Expected verdict ${toolAt(TABLE, "compute_consolidation", t).status}, from the playground's compute_consolidation at ${usd(t)}.`;
}

function normalize(obj) {
  if (Array.isArray(obj)) obj = obj[0];
  if (obj && obj.trace && Array.isArray(obj.trace.steps)) {
    return { final_response: obj.final_response ?? obj.trace.final_response ?? "", error: obj.error ?? null, trace: obj.trace };
  }
  if (obj && Array.isArray(obj.steps)) return { final_response: obj.final_response ?? "", error: null, trace: obj };
  throw new Error("Expected a DecisionTrace: an object with a steps list, or {\"trace\": {\"steps\": [...]}}.");
}

function scoreByo() {
  const err = $("#byo-err");
  err.textContent = "";
  byo.lastRun = null;
  try {
    const run = normalize(JSON.parse($("#byo").value));
    run.trace.steps.forEach((s, i) => { if (!s || typeof s !== "object" || typeof s.kind !== "string") throw new Error(`step ${i + 1} is not an object with a kind`); });
    const t = +$("#byo-th").value;
    const expect = { threshold_usd: t, verdict: toolAt(TABLE, "compute_consolidation", t).status };
    const kind = $("#byo-kind").value;
    const results = score(run, expect, kind === "auto" ? undefined : kind === "playground");
    run.meta = `${typeof run.trace.root_agent === "string" ? run.trace.root_agent : "your trace"} · ${run.trace.steps.length} steps · scored in your browser`;
    byo.host.classList.add("has");
    paintStatic(byo, run, results);
    byo.lastRun = run; byo.lastResults = results;
  } catch (e) {
    err.textContent = e instanceof SyntaxError ? "That isn't valid JSON: " + e.message : "Can't score this trace: " + e.message;
    byo.host.classList.remove("has");
    byo.steps.replaceChildren(); byo.checks.replaceChildren(); byo.chkSay.textContent = "";
  }
}
function paintStatic(p, run, results) {
  const v = continuumView(run);
  p.contSay.textContent = contSay(run);
  p.contSay.className = "say " + (v.clean ? "ok" : "bad");
  p.meta.textContent = run.meta;
  p.steps.replaceChildren(...run.trace.steps.map((s, i) => stepRow(s, i, run)));
  // Checks that need the playground's tools collapse into one line on a trace from elsewhere.
  const na = results.filter((c) => c.na);
  const rows = results.filter((c) => !c.na).map((c) => checkRow(c));
  if (na.length) {
    const li = el("li", "check na");
    const body = el("div", "cbody");
    body.append(el("b", null, `${na.length} playground checks`), el("span", "cv", "not verified"),
      el("span", "d", `${na.map((c) => LABEL[c.id]).join(", ")}: this trace never called the playground's tools, so they can't be checked.`));
    li.append(el("span", "lamp"), body);
    rows.push(li);
  }
  p.checks.replaceChildren(...rows);
  summary(p, results, true);
}
