// Build the page's data from the saved runs, and test it on the way.
//
//   node build.mjs
//
// 0. Runs the Python side first: evals/score.py --check rescores every run and the
//    edge cases with evals/checks.py and fails if evals/results.json is stale.
// 1. Packs runs/*/*.json into site/runs.json (the fields the page and the checks read).
// 2. Scores every run with site/checks.js and compares each check with the Python
//    result in evals/results.json. Any difference stops the build.
// 3. Computes site/facts.js over the runs and compares the numbers below, which are
//    quoted about this demo elsewhere. A change in the data has to fail here first.
// Vercel runs this as the build command, so a deploy can't go out with a mismatch.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { score } from "./site/checks.js";
import { facts, scoreAll } from "./site/facts.js";

const read = (p) => JSON.parse(readFileSync(p, "utf8"));

// 0. Python. A build without Python can't prove parity, so it stops.
const py = ["python3", "python"].map((bin) => spawnSync(bin, ["evals/score.py", "--check"], { encoding: "utf8" }))
  .find((r) => !r.error);
if (!py || py.status !== 0) {
  console.error("build stopped: evals/score.py --check " + (py ? "failed:\n" + py.stdout + py.stderr : "could not run: no python3 or python"));
  process.exit(1);
}
console.log(py.stdout.trim());
const PRICES = { "gemini/gemini-3.5-flash-lite": [0.30, 2.50] }; // USD per 1M tokens, in / out. Google paid tier, read 2026-12-09.
const STEP_FIELDS = ["kind", "agent_name", "input", "output", "status", "error", "started_at", "latency_ms", "prompt_tokens", "completion_tokens", "decision"];

const PINNED = {
  checks: 7, modes: 10, liteRuns: 93, liteCases: 31, tries: 3,
  litePass: 62, casesAllTries: 19, toolCalls: 392, steps: 1324, latencyZero: 1324,
  failedOutsideStripped: 2, verdictUnreadable: 18,
  strippedRuns: 10, strippedSuccess: 10, strippedPass: 0, strippedClean: 4,
  continuumClean: 103, failedCalls: 49, failedCallsOk: 49, failedStripped: 47, errorCountZero: 103,
  twoMillionRuns: 3, unnamedRouterRuns: 9, unnamedRouterStrict: 9,
};

const cases = Object.fromEntries(read("evals/cases.json").cases.map((c) => [c.id, c]));
const runs = [];
for (const config of readdirSync("runs").sort()) {
  for (const file of readdirSync(join("runs", config)).filter((f) => f.endsWith(".json")).sort()) {
    const raw = read(join("runs", config, file));
    const c = cases[raw.case_id];
    const steps = raw.trace?.steps ?? [];
    const tin = steps.reduce((a, s) => a + s.prompt_tokens, 0);
    const tout = steps.reduce((a, s) => a + s.completion_tokens, 0);
    const [pin, pout] = PRICES[raw.model];
    runs.push({
      key: `${raw.config}/${raw.case_id}/${raw.repeat}`,
      config: raw.config, case: c.id, mode: c.mode, message: c.message, expect: c.expect,
      repeat: raw.repeat, model: raw.model, wall_ms: raw.wall_ms, error: raw.error,
      final_response: raw.final_response,
      cost_usd: tin / 1e6 * pin + tout / 1e6 * pout,
      trace: {
        run_id: raw.trace.run_id, root_agent: raw.trace.root_agent, status: raw.trace.status,
        created_at: raw.trace.created_at, metrics: raw.trace.metrics,
        steps: steps.map((s) => Object.fromEntries(STEP_FIELDS.map((k) => [k, s[k]]))),
      },
    });
  }
}

// 2. Browser checks against the Python checks, field by field.
const python = read("evals/results.json");
const problems = [];
const pyRuns = Object.keys(python).filter((k) => !k.startsWith("edge/")).length;
if (pyRuns !== runs.length) problems.push(`results.json has ${pyRuns} runs, runs/ has ${runs.length}`);
for (const r of runs) {
  const py = python[r.key];
  if (!py) { problems.push(`${r.key}: no Python result`); continue; }
  compare(r.key, score(r, r.expect), py);
  if (score(r, r.expect).some((c) => c.na)) problems.push(`${r.key}: a check marked not verified on a playground run`);
}
const edge = read("evals/edge_cases.json");
for (const [name, run] of Object.entries(edge.cases)) {
  const key = `edge/${name}`;
  if (!python[key]) problems.push(`${key}: no Python result`);
  else compare(key, score(run, edge.expect), python[key]);
}
function compare(key, js, py) {
  js.forEach((c, i) => {
    for (const f of ["id", "passed", "detail", "step", "na"]) {
      if (c[f] !== py[i][f]) problems.push(`${key} ${py[i].id}.${f}: js ${JSON.stringify(c[f])} vs py ${JSON.stringify(py[i][f])}`);
    }
  });
}

// 3. The numbers.
const data = { runs: structuredClone(runs) };
const f = facts(scoreAll(data));
for (const [k, want] of Object.entries(PINNED)) {
  if (f[k] !== want) problems.push(`fact ${k}: computed ${JSON.stringify(f[k])}, pinned ${want}`);
}

if (problems.length) {
  console.error(`build stopped, ${problems.length} problem(s):\n` + problems.slice(0, 40).join("\n"));
  process.exit(1);
}

writeFileSync("site/runs.json", JSON.stringify({
  recorded: "2026-12-09",
  continuum: { tag: "v2.1.0", commit: "fa2f7de" },
  tool_table: read("evals/tool_table.json"),
  runs,
}));
console.log(`site/runs.json: ${runs.length} runs. JS and Python agree on all ${runs.length * 7} check results and ${Object.keys(edge.cases).length} edge cases. Pinned numbers hold.`);
