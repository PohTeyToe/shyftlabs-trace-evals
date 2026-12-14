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
const DECISION_RE = /(?:DECISION:\s*|STATUS\s*=\s*)\**\s*(CLEAN|CONTROL_ISSUE)\b/gi;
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
export const toolName = (s) => bare((s.input && s.input.tool) || "");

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
export const ran = (s) => Object.keys(toolOutput(s)).length > 0;

export function statedVerdict(text) {
  const found = [...String(text || "").matchAll(DECISION_RE)];
  return found.length ? found[found.length - 1][1].toUpperCase() : null;
}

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
    else if (c < 0x20 || c === 0x7f) out += "\\x" + c.toString(16).padStart(2, "0");
    else out += ch;
  }
  return out + q;
}
const money = (n) => (Number.isInteger(n) ? "$" + n.toLocaleString("en-US") : pyRepr(n));
// Python's str.strip(chars) for the characters verdict_line strips.
const stripChars = (s, chars) => {
  let a = 0, b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
};
const head = (s, n) => [...s].slice(0, n).join("");
const result = (id, passed, detail, step = null) => ({ id, passed, detail, step });

const checks = {
  finished(run) {
    if (run.error) return result("finished", false, String(run.error).split(" | ")[0]);
    const status = run.trace ? run.trace.status : undefined;
    if (status !== "success") return result("finished", false, `trace status is ${pyRepr(status)}`);
    if (!String(run.final_response || "").trim()) return result("finished", false, "empty final answer");
    return result("finished", true, "ran to the end with an answer");
  },

  verdict_line(run) {
    const lines = String(run.final_response || "").split(LINE_SPLIT)
      .map((ln) => stripChars(ln.trim(), "*`_ ")).filter(Boolean);
    const last = lines.length ? lines[lines.length - 1] : "";
    if (/^DECISION:\s*(CLEAN|CONTROL_ISSUE)$/.test(last)) return result("verdict_line", true, `ends with ${pyRepr(last)}`);
    return result("verdict_line", false, `last line is ${pyRepr(head(last, 90))}, not a DECISION line`);
  },

  real_tools(run) {
    const calls = toolSteps(run);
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
      const args = (s.input && s.input.args) || {};
      const got = isObj(args) ? args.threshold_usd : undefined;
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

// True when the trace tried at least one of the playground's tools, so the
// playground-specific checks have something to read.
export const isPlaygroundRun = (run) => toolSteps(run).some(([, s]) => PLAYGROUND_TOOLS.has(toolName(s)));

// Scores one run. expect = {threshold_usd, verdict}. A check that needs the
// playground on a trace from elsewhere comes back {passed: false, na: true}: not verified.
export function score(run, expect) {
  const playground = isPlaygroundRun(run);
  return CHECKS.map((c) => {
    if (c.playground && !playground) {
      return { ...result(c.id, false, "not verified: this trace never called the playground's tools"), na: true };
    }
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
