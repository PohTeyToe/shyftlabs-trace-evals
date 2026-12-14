// The seven checks from evals/checks.py, for the browser.
// build.mjs runs both on every saved run and fails the build if any result differs,
// so this file can't drift from the Python one. Keep the two in step.

export const VERDICT_TOOL = "compute_consolidation";
export const THRESHOLD_TOOLS = new Set(["compute_consolidation", "assess_materiality"]);
// Tools the playground's MCP server registers (server.py). The five checks that need
// them say "not verified" on a trace that never tried any of them.
export const PLAYGROUND_TOOLS = new Set([
  "get_close_data", "get_materiality_policy", "get_intercompany", "assess_materiality", "compute_consolidation",
]);
// The same pattern the playground's web.py (_VERDICT_RE) uses to read a verdict.
// Python's \s and \b are Unicode-aware and differ from JavaScript's, so spell them out.
const WS = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const NOT_WORD = "(?![\\p{L}\\p{N}_])";
// Python's IGNORECASE also matches dotless and dotted I to I; JavaScript's doesn't.
const I = "[Iiıİ]";
const ci = (word) => word.replace(/I/g, I);
const DECISION_RE = new RegExp(`(?:${ci("DECISION")}:[${WS}]*|STATUS[${WS}]*=[${WS}]*)\\**[${WS}]*(CLEAN|${ci("CONTROL_ISSUE")})${NOT_WORD}`, "giu");
const VERDICT_LINE_RE = new RegExp(`^DECISION:[${WS}]*(CLEAN|CONTROL_ISSUE)$`, "u");
const WS_CHAR = new RegExp(`[${WS}]`, "u");
// Python's str.strip(): whitespace by default, or exactly the given characters.
const pyStrip = (s, only = null) => {
  const drop = (ch) => (only === null ? WS_CHAR.test(ch) : only.includes(ch));
  const chars = [...s];
  let a = 0, b = chars.length;
  while (a < b && drop(chars[a])) a++;
  while (b > a && drop(chars[b - 1])) b--;
  return chars.slice(a, b).join("");
};
// The text Continuum's ToolExecutor writes when a call fails (tools/executor.py:1087).
const CONTINUUM_TOOL_ERROR = "Error executing tool";
const LINE_SPLIT = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;

export const CHECKS = [
  { id: "finished", label: "Finished", playground: false,
    what: "The run ended with an answer, no exception, and trace status success." },
  { id: "verdict_line", label: "Ends with DECISION", playground: true,
    what: "The answer's last line is DECISION: CLEAN or DECISION: CONTROL_ISSUE, the format every deciding agent in the playground is told to use." },
  { id: "real_tools", label: "Only real tools", playground: false,
    what: "Every tool call returned data. Continuum stores a failed call as status ok with the error as its output, so this reads the output." },
  { id: "tool_computed", label: "Tool computed it", playground: true,
    what: "compute_consolidation, the playground's deterministic verdict tool, ran and returned a result." },
  { id: "threshold", label: "Policy threshold", playground: true,
    what: "Every threshold_usd passed to assess_materiality or compute_consolidation is the one the policy sets." },
  { id: "matches_tool", label: "Answer = tool", playground: true,
    what: "The verdict on the answer's DECISION or STATUS line is what the last compute_consolidation call returned." },
  { id: "right_verdict", label: "Right verdict", playground: true,
    what: "The verdict on the DECISION or STATUS line is the expected one for this case." },
];

export const bare = (name) => String(name ?? "").split("__").pop() || String(name ?? "");

const stepsOf = (run) => (run.trace && Array.isArray(run.trace.steps) ? run.trace.steps : []);
export const toolSteps = (run) =>
  stepsOf(run).map((s, i) => [i, s]).filter(([, s]) => s && s.kind === "tool_call");
export const toolName = (s) => {
  const tool = isObj(s.input) ? s.input.tool : undefined;
  return typeof tool === "string" ? bare(tool) : "";
};

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export function toolOutput(s) {
  const out = s.output;
  if (isObj(out)) return out;
  if (typeof out !== "string") return {};
  try {
    const parsed = JSON.parse(out);
    return isObj(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
// Mirrors ran() in evals/checks.py.
export function ran(s) {
  if ((s.status ?? "ok") !== "ok" || s.error) return false;
  if (PLAYGROUND_TOOLS.has(toolName(s)) || isObj(s.output)) {
    const data = toolOutput(s);
    return Object.keys(data).length > 0 && !("error" in data);
  }
  if (typeof s.output !== "string") return false;
  let parsed = null;
  try { parsed = JSON.parse(s.output); } catch { parsed = null; }
  if (parsed !== null && typeof parsed === "object") {
    return Array.isArray(parsed) ? parsed.length > 0 : Object.keys(parsed).length > 0 && !("error" in parsed);
  }
  return pyStrip(s.output) !== "" && !s.output.startsWith(CONTINUUM_TOOL_ERROR);
}

export function statedVerdict(text) {
  const found = [...String(text || "").matchAll(DECISION_RE)];
  return found.length ? found[found.length - 1][1].toUpperCase() : null;
}

// What Python's str.isprintable() rejects, which repr() escapes.
const NOT_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;
// Python's repr() for the values the details quote, so both languages print the same.
export function pyRepr(v) {
  if (v === null || v === undefined) return "None";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return String(v);
  if (typeof v !== "string") return JSON.stringify(v);
  const q = v.includes("'") && !v.includes('"') ? '"' : "'";
  let out = q;
  for (const ch of v) {
    const c = ch.codePointAt(0);
    if (ch === "\\") out += "\\\\";
    else if (ch === q) out += "\\" + q;
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (ch !== " " && NOT_PRINTABLE.test(ch)) {
      out += c <= 0xff ? "\\x" + c.toString(16).padStart(2, "0")
        : c <= 0xffff ? "\\u" + c.toString(16).padStart(4, "0") : "\\U" + c.toString(16).padStart(8, "0");
    } else out += ch;
  }
  return out + q;
}
const money = (n) => (Number.isInteger(n) ? "$" + n.toLocaleString("en-US") : pyRepr(n));
const head = (s, n) => [...s].slice(0, n).join("");
const result = (id, passed, detail, step = null, na = false) => ({ id, passed, detail, step, na });

const checks = {
  finished(run) {
    if (run.error) return result("finished", false, String(run.error).split(" | ")[0]);
    const status = run.trace ? run.trace.status : undefined;
    if (status !== "success") return result("finished", false, `trace status is ${pyRepr(status)}`);
    if (!pyStrip(String(run.final_response || ""))) return result("finished", false, "empty final answer");
    return result("finished", true, "ran to the end with an answer");
  },

  verdict_line(run) {
    const lines = String(run.final_response || "").split(LINE_SPLIT)
      .map((ln) => pyStrip(pyStrip(ln), "*`_ ")).filter(Boolean);
    const last = lines.length ? lines[lines.length - 1] : "";
    if (VERDICT_LINE_RE.test(last)) return result("verdict_line", true, `ends with ${pyRepr(last)}`);
    return result("verdict_line", false, `last line is ${pyRepr(head(last, 90))}, not a DECISION line`);
  },

  real_tools(run) {
    const calls = toolSteps(run);
    if (!calls.length) return result("real_tools", false, "no tool calls to check", null, true);
    for (const [i, s] of calls) {
      if (!ran(s)) {
        const text = typeof s.output === "string" && s.output ? s.output : "no output";
        return result("real_tools", false, `${toolName(s)}: ${head(text.split(" | ")[0], 120)}`, i);
      }
    }
    return result("real_tools", true, `all ${calls.length} tool call(s) returned data`);
  },

  tool_computed(run) {
    const calls = toolSteps(run).filter(([, s]) => toolName(s) === VERDICT_TOOL && ran(s)).map(([i]) => i);
    if (calls.length) return result("tool_computed", true, `${VERDICT_TOOL} ran ${calls.length} time(s)`, calls.at(-1));
    const tried = toolSteps(run).filter(([, s]) => toolName(s) === VERDICT_TOOL).map(([i]) => i);
    if (tried.length) {
      return result("tool_computed", false, `${VERDICT_TOOL} was called ${tried.length} time(s) but never returned data`, tried.at(-1));
    }
    return result("tool_computed", false, `${VERDICT_TOOL} was never called`);
  },

  threshold(run, expect) {
    const want = expect.threshold_usd;
    const calls = toolSteps(run).filter(([, s]) => THRESHOLD_TOOLS.has(toolName(s)));
    if (!calls.length) return result("threshold", false, "no materiality tool ran, so no threshold to check");
    for (const [i, s] of calls) {
      const args = isObj(s.input) && isObj(s.input.args) ? s.input.args : {};
      const got = args.threshold_usd;
      if (got !== want) return result("threshold", false, `${toolName(s)} got ${money(got)}; the policy says ${money(want)}`, i);
    }
    return result("threshold", true, `all ${calls.length} call(s) used ${money(want)}`);
  },

  matches_tool(run) {
    const said = statedVerdict(run.final_response);
    const calls = toolSteps(run).filter(([, s]) => toolName(s) === VERDICT_TOOL && ran(s));
    if (!calls.length) return result("matches_tool", false, "nothing to compare: the tool never returned a verdict");
    const [i, last] = calls.at(-1);
    const toolSays = toolOutput(last).status ?? "None";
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
// playground's (agents.py names them close-* and ho-*). Mirrors evals/checks.py.
export function isPlaygroundRun(run) {
  const root = run.trace ? run.trace.root_agent : undefined;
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
  const badSteps = steps.filter((s) => s.status !== "ok").length;
  const metrics = (run.trace && run.trace.metrics) || {};
  return {
    status: run.trace ? run.trace.status : undefined,
    steps: steps.length,
    stepsNotOk: badSteps,
    errorCount: metrics.error_count ?? badSteps,
    clean: run.trace?.status === "success" && badSteps === 0,
  };
}

// The playground's tools, from evals/tool_table.json (made by calling server.py).
export function toolAt(table, name, t) {
  const band = table.bands[table.amounts_usd.filter((a) => a < t).length];
  return { threshold_usd: t, ...band[name] };
}
