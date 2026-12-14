// Every number the page states, computed from the saved runs. The page renders these;
// build.mjs computes the same object and fails the build if a pinned one changes.
import { CHECKS, continuumView, ran, score, statedVerdict, toolName, toolSteps } from "./checks.js";

const allPass = (r) => r.results.every((c) => c.passed);

export function scoreAll(data) {
  for (const r of data.runs) r.results = score(r, r.expect);
  return data;
}

export function facts(data) {
  const lite = data.runs.filter((r) => r.config === "lite");
  const stripped = data.runs.filter((r) => r.config === "lite-strip-tools");
  const caseIds = [...new Set(lite.map((r) => r.case))];
  const calls = data.runs.flatMap((r) => toolSteps(r).map(([, s]) => ({ r, s })));
  const failed = calls.filter(({ s }) => !ran(s));
  const atTwoMillion = lite.filter((r) =>
    toolSteps(r).some(([, s]) => (s.input?.args || {}).threshold_usd === 2_000_000));
  const verdictLineNever = [...new Set(lite.map((r) => r.mode))].filter((m) =>
    lite.filter((r) => r.mode === m).every((r) => !r.results.find((c) => c.id === "verdict_line").passed));
  const unnamedRouter = lite.filter((r) => r.mode === "router" && r.case !== "router-strict");
  const thresholdsUsed = (r) => toolSteps(r).map(([, s]) => (s.input?.args || {}).threshold_usd).filter((t) => t !== undefined);
  const steps = data.runs.flatMap((r) => r.trace.steps);
  return {
    checks: CHECKS.length,
    modes: new Set(data.runs.map((r) => r.mode)).size,
    runs: data.runs.length,
    liteRuns: lite.length,
    liteCases: caseIds.length,
    tries: Math.max(...lite.map((r) => r.repeat)),
    litePass: lite.filter(allPass).length,
    casesAllTries: caseIds.filter((c) => lite.filter((r) => r.case === c).every(allPass)).length,
    strippedRuns: stripped.length,
    strippedSuccess: stripped.filter((r) => continuumView(r).clean).length,
    strippedPass: stripped.filter(allPass).length,
    strippedClean: stripped.filter((r) => statedVerdict(r.final_response) === "CLEAN").length,
    continuumClean: data.runs.filter((r) => continuumView(r).clean).length,
    toolCalls: calls.length,
    failedCalls: failed.length,
    failedCallsOk: failed.filter(({ s }) => s.status === "ok" && !s.error).length,
    failedCallRuns: new Set(failed.map(({ r }) => r.key)).size,
    errorCountZero: data.runs.filter((r) => (r.trace.metrics?.error_count ?? 0) === 0).length,
    failedOutsideStripped: failed.filter(({ r }) => r.config === "lite").length,
    failedStripped: failed.filter(({ r }) => r.config === "lite-strip-tools").length,
    failedOutsideStrippedTools: [...new Set(failed.filter(({ r }) => r.config === "lite").map(({ s }) => s.input.tool))],
    twoMillionRuns: atTwoMillion.length,
    twoMillionModes: [...new Set(atTwoMillion.map((r) => r.mode))],
    verdictLineNever,
    verdictUnreadable: lite.filter((r) => verdictLineNever.includes(r.mode) && statedVerdict(r.final_response) === null).length,
    verdictLineNeverRuns: lite.filter((r) => verdictLineNever.includes(r.mode)).length,
    unnamedRouterRuns: unnamedRouter.length,
    unnamedRouterStrict: unnamedRouter.filter((r) => {
      const t = thresholdsUsed(r);
      return t.length > 0 && t.every((x) => x === 1_000_000);
    }).length,
    steps: steps.length,
    latencyZero: steps.filter((s) => s.latency_ms === 0).length,
    costTotal: lite.reduce((a, r) => a + r.cost_usd, 0),
    costPerRun: lite.reduce((a, r) => a + r.cost_usd, 0) / lite.length,
  };
}
