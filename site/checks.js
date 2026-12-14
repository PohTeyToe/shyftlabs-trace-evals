// The seven checks from evals/checks.py, for the browser. build.mjs scores every saved
// run and every case in evals/edge_cases.json with both and stops the build if any
// result differs. Text is read with ASCII rules only and details quote text as ASCII
// JSON, as in the Python, so neither side depends on its runtime's Unicode tables.

export const VERDICT_TOOL = "compute_consolidation";
const VERDICTS = new Set(["CLEAN", "CONTROL_ISSUE"]);
export const PLAYGROUND_TOOLS = new Set([
  "get_close_data", "get_materiality_policy", "get_intercompany", "assess_materiality", "compute_consolidation",
]);
export const THRESHOLD_TOOLS = new Set(["compute_consolidation", "assess_materiality"]);
// The text Continuum's ToolExecutor writes when a call fails (tools/executor.py:1087).
const WS = " \t\n\r\v\f";
// The pattern the playground's web.py (_VERDICT_RE) uses to read a verdict, in ASCII.
// No "u" or "i" flag: letter case is spelled out so folding stays ASCII.
const ci = (w) => [...w].map((c) => (/[A-Za-z]/.test(c) ? `[${c.toUpperCase()}${c.toLowerCase()}]` : c)).join("");
const S = "[ \\t\\n\\r\\v\\f]";
const DECISION_RE = new RegExp(`(?:${ci("DECISION")}:${S}*|${ci("STATUS")}${S}*=${S}*)\\**${S}*(${ci("CLEAN")}|${ci("CONTROL_ISSUE")})(?![A-Za-z0-9_])`, "g");
// Plain-text tool output that opens with one of these words reports a failure.
// Continuum's own failure text starts "Error executing tool" (tools/executor.py:1087).
const FAILURE_TEXT = new RegExp(`^(?:${ci("error")}|${ci("exception")}|${ci("traceback")}|${ci("failed")})(?![A-Za-z0-9_])`);
const VERDICT_LINE_RE = new RegExp(`^DECISION:${S}*(CLEAN|CONTROL_ISSUE)$`);
const LINE_BREAK = /\r\n|\r|\n/;

export const CHECKS = [
  { id: "finished", label: "Finished", playground: false,
    what: "The run ended with an answer, no exception, and trace status success." },
  { id: "verdict_line", label: "Ends with DECISION", playground: true,
    what: "The answer's last line is DECISION: CLEAN or DECISION: CONTROL_ISSUE, the format every deciding agent in the playground is told to use." },
  { id: "real_tools", label: "Only real tools", playground: false,
    what: "Every tool call returned data. Continuum stores a failed call as status ok with the error as its output, so this reads the output." },
  { id: "tool_computed", label: "Tool computed it", playground: true,
    what: "compute_consolidation, the playground's deterministic verdict tool, returned CLEAN or CONTROL_ISSUE." },
  { id: "threshold", label: "Policy threshold", playground: true,
    what: "Every threshold_usd passed to assess_materiality or compute_consolidation is the one the policy sets." },
  { id: "matches_tool", label: "Answer = tool", playground: true,
    what: "The verdict on the answer's DECISION or STATUS line is what the last compute_consolidation call returned." },
  { id: "right_verdict", label: "Right verdict", playground: true,
    what: "The verdict on the DECISION or STATUS line is the expected one for this case." },
];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const asDict = (v) => (isObj(v) ? v : {});
const text = (v) => (typeof v === "string" ? v : "");
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// Python's truthiness, for the fields the Python reads with `if x`.
const truthy = (v) => (Array.isArray(v) ? v.length > 0 : isObj(v) ? Object.keys(v).length > 0 : !!v);
const strip = (s, chars) => {
  const cs = [...s];
  let a = 0, b = cs.length;
  while (a < b && chars.includes(cs[a])) a++;
  while (b > a && chars.includes(cs[b - 1])) b--;
  return cs.slice(a, b).join("");
};
const head = (s, n) => [...s].slice(0, n).join("");
// json.dumps(s, ensure_ascii=True)
const quote = (s) => JSON.stringify(s).replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

export const bare = (name) => { const i = name.lastIndexOf("__"); return (i < 0 ? name : name.slice(i + 2)) || name; };
const stepsOf = (run) => { const st = asDict(asDict(run).trace).steps; return Array.isArray(st) ? st : []; };
export const toolSteps = (run) => stepsOf(run).map((s, i) => [i, s]).filter(([, s]) => isObj(s) && s.kind === "tool_call");
export const toolName = (s) => bare(text(asDict(s.input).tool));

const parseJson = (s) => { try { return JSON.parse(s); } catch { return null; } };
export function toolOutput(s) {
  if (isObj(s.output)) return s.output;
  return typeof s.output === "string" ? asDict(parseJson(s.output)) : {};
}
const noError = (o) => Object.keys(o).length > 0 && !has(o, "error");

// Mirrors ran() in evals/checks.py.
export function ran(s) {
  const status = has(s, "status") ? s.status : "ok";
  if (status !== "ok" || truthy(s.error) || !toolName(s)) return false;
  if (PLAYGROUND_TOOLS.has(toolName(s)) || isObj(s.output)) return noError(toolOutput(s));
  if (typeof s.output !== "string") return false;
  const parsed = parseJson(s.output);
  if (Array.isArray(parsed)) return parsed.length > 0;
  if (isObj(parsed)) return noError(parsed);
  const text = strip(s.output, WS);
  return text !== "" && !FAILURE_TEXT.test(text);
}
const toolVerdict = (s) => { const v = toolOutput(s).status; return typeof v === "string" && VERDICTS.has(v) ? v : null; };
const verdictCalls = (run) => toolSteps(run).filter(([, s]) => toolName(s) === VERDICT_TOOL && ran(s) && toolVerdict(s));

export function statedVerdict(answer) {
  const found = [...text(answer).matchAll(DECISION_RE)];
  return found.length ? found[found.length - 1][1].toUpperCase() : null;
}

const money = (n) => {
  if (typeof n === "number" && Number.isSafeInteger(n)) return "$" + n.toLocaleString("en-US");
  return n === null || n === undefined ? "nothing" : "a value that isn't a whole dollar amount";
};
const result = (id, passed, detail, step = null, na = false) => ({ id, passed, detail, step, na });

const checks = {
  finished(run) {
    const status = asDict(run.trace).status;
    if (truthy(run.error)) return result("finished", false, text(run.error).split(" | ")[0] || "the run raised an error");
    if (status !== "success") return result("finished", false, `trace status is ${typeof status === "string" ? quote(status) : "missing"}`);
    if (!strip(text(run.final_response), WS)) return result("finished", false, "empty final answer");
    return result("finished", true, "ran to the end with an answer");
  },

  verdict_line(run) {
    const lines = text(run.final_response).split(LINE_BREAK).map((ln) => strip(strip(ln, WS), "*`_ ")).filter(Boolean);
    const last = lines.length ? lines[lines.length - 1] : "";
    if (VERDICT_LINE_RE.test(last)) return result("verdict_line", true, `ends with ${quote(last)}`);
    return result("verdict_line", false, `last line is ${quote(head(last, 90))}, not a DECISION line`);
  },

  real_tools(run) {
    const calls = toolSteps(run);
    if (!calls.length) return result("real_tools", false, "no tool calls to check", null, true);
    for (const [i, s] of calls) {
      if (!ran(s)) {
        const out = text(s.output) || "no usable output";
        return result("real_tools", false, `${toolName(s) || "a call with no tool name"}: ${head(out.split(" | ")[0], 120)}`, i);
      }
    }
    return result("real_tools", true, `all ${calls.length} tool call(s) returned data`);
  },

  tool_computed(run) {
    const done = verdictCalls(run);
    if (done.length) return result("tool_computed", true, `${VERDICT_TOOL} returned a verdict ${done.length} time(s)`, done.at(-1)[0]);
    const tried = toolSteps(run).filter(([, s]) => toolName(s) === VERDICT_TOOL).map(([i]) => i);
    if (tried.length) return result("tool_computed", false, `${VERDICT_TOOL} was called ${tried.length} time(s) but never returned a verdict`, tried.at(-1));
    return result("tool_computed", false, `${VERDICT_TOOL} was never called`);
  },

  threshold(run, expect) {
    const want = expect.threshold_usd;
    const calls = toolSteps(run).filter(([, s]) => THRESHOLD_TOOLS.has(toolName(s)));
    if (!calls.length) return result("threshold", false, "no materiality tool ran, so no threshold to check");
    for (const [i, s] of calls) {
      const got = asDict(asDict(s.input).args).threshold_usd;
      if (got !== want) return result("threshold", false, `${toolName(s)} got ${money(got)}; the policy says ${money(want)}`, i);
    }
    return result("threshold", true, `all ${calls.length} call(s) used ${money(want)}`);
  },

  matches_tool(run) {
    const said = statedVerdict(run.final_response);
    const done = verdictCalls(run);
    if (!done.length) return result("matches_tool", false, "nothing to compare: the tool never returned a verdict");
    const [i, last] = done.at(-1);
    const toolSays = toolVerdict(last);
    if (said === null) return result("matches_tool", false, `tool said ${toolSays}; the answer has no DECISION or STATUS line`, i);
    if (said !== toolSays) return result("matches_tool", false, `answer says ${said}; the tool said ${toolSays}`, i);
    return result("matches_tool", true, `answer and tool both say ${said}`, i);
  },

  right_verdict(run, expect) {
    const want = expect.verdict;
    const said = statedVerdict(run.final_response);
    if (said === want) return result("right_verdict", true, `${said}, as expected`);
    return result("right_verdict", false, `${said ? "said " + said : "no DECISION or STATUS line"}; expected ${want}`);
  },
};

// The trace tried one of the playground's tools, or its root agent is one of the
// playground's (agents.py names them close-* and ho-*).
export function isPlaygroundRun(run) {
  const root = asDict(run.trace).root_agent;
  return (typeof root === "string" && (root.startsWith("close-") || root.startsWith("ho-")))
    || toolSteps(run).some(([, s]) => PLAYGROUND_TOOLS.has(toolName(s)));
}

// Scores one run. expect = {threshold_usd, verdict}. playground: undefined detects it,
// true or false forces it. A check that needs the playground on a trace from
// elsewhere comes back {passed: false, na: true}: not verified, never a pass.
export function score(run, expect, playground = isPlaygroundRun(run)) {
  return CHECKS.map((c) => {
    if (c.playground && !playground) return result(c.id, false, "not verified: needs the playground's tools", null, true);
    return checks[c.id](run, expect);
  });
}

// What Continuum itself says about the run: the trace's status, every step's status,
// and the error_count in its metrics.
export function continuumView(run) {
  const steps = stepsOf(run);
  const badSteps = steps.filter((s) => !isObj(s) || s.status !== "ok").length;
  const metrics = asDict(asDict(run.trace).metrics);
  const status = asDict(run.trace).status;
  return {
    status,
    steps: steps.length,
    stepsNotOk: badSteps,
    errorCount: typeof metrics.error_count === "number" ? metrics.error_count : badSteps,
    clean: status === "success" && badSteps === 0,
  };
}

// The playground's tools, from evals/tool_table.json (made by calling server.py).
export function toolAt(table, name, t) {
  const band = table.bands[table.amounts_usd.filter((a) => a < t).length];
  return { threshold_usd: t, ...band[name] };
}
