// What the trial results say, as data: per task and condition medians over the repetitions, the difference between
// two conditions, and the groups of the report. Failed runs (no answer to score) are left out of every number and
// counted separately. A measure a run did not take is missing, never zero.

export const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return NaN;
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Relative change from a to b as a fraction; NaN when it cannot be told. */
export const change = (a, b) =>
  Number.isFinite(a) && Number.isFinite(b) && a !== 0 ? (b - a) / a : NaN;

/**
 * The quality of one run: the share of the truth's edges and entities the DIAGRAM contains (edge F1 when the truth
 * names edges, else coverage of its entities); the answer line's F1 is the separate `claim`.
 */
export function quality(run) {
  const s = run.score ?? {};
  return Number.isFinite(s.edgeF1) ? s.edgeF1 : Number.isFinite(s.coverage) ? s.coverage : s.f1;
}

/** Numbers of one task under one condition: medians over its valid runs. */
export function cell(runs) {
  const ok = runs.filter((r) => r.ok);
  const pick = (f) => median(ok.map(f));
  return {
    n: ok.length,
    quality: pick(quality),
    claim: pick((r) => r.score?.f1),
    edgePrecision: pick((r) => r.score?.edgePrecision),
    edgeRecall: pick((r) => r.score?.edgeRecall),
    images: pick((r) => r.score?.artifactImages),
    cost: pick((r) => r.costUsd),
    output: pick((r) => r.tokens?.output),
    turns: pick((r) => r.turns),
    seconds: pick((r) => r.durationMs / 1000),
    calls: pick((r) => r.diagramCalls),
    errors: pick((r) => r.diagramErrors),
    callsSum: ok.reduce((n, r) => n + (r.diagramCalls ?? 0), 0),
    errorsSum: ok.reduce((n, r) => n + (r.diagramErrors ?? 0), 0),
    spread: ok.length > 1 ? Math.max(...ok.map(quality)) - Math.min(...ok.map(quality)) : NaN,
  };
}

/** Quality decides (a gap above 0.05 is a difference); at equal quality the output tokens say who did less work. */
export function verdict(a, b) {
  if (!a.n || !b.n || !Number.isFinite(a.quality) || !Number.isFinite(b.quality))
    return 'not compared';
  if (b.quality > a.quality + 0.05) return 'better';
  if (b.quality < a.quality - 0.05) return 'worse';
  return 'equal';
}

/**
 * Group the results for the report. `base` and `against` are condition ids. Returns tasks (one row each, by group),
 * errors by code, failed runs and the over-trigger count of the controls.
 */
export function summarizeRuns(all, { base = 'A', against = 'C' } = {}) {
  const runs = all.filter((r) => r.ok);
  const failed = all.filter((r) => !r.ok);
  const ids = [...new Set(runs.map((r) => r.task))];
  const rows = ids.map((task) => {
    const mine = runs.filter((r) => r.task === task);
    const a = cell(mine.filter((r) => r.condition === base));
    const b = cell(mine.filter((r) => r.condition === against));
    return {
      task,
      group: mine[0].group ?? (mine[0].mode === 'diagram' ? 'diagram' : mine[0].mode),
      a,
      b,
      verdict: verdict(a, b),
      costChange: change(a.cost, b.cost),
      outputChange: change(a.output, b.output),
    };
  });
  const codes = new Map();
  let measured = 0;
  for (const r of runs) {
    if (r.diagramErrors === undefined) continue;
    measured += r.diagramCalls ?? 0;
    for (const c of r.diagramErrorCodes ?? []) codes.set(c, (codes.get(c) ?? 0) + 1);
  }
  const controls = runs.filter((r) => r.mode === 'control');
  const withTools = controls.filter((r) => r.condition === against);
  const baseControls = controls.filter((r) => r.condition === base);
  return {
    rows,
    errors: { codes: [...codes].sort((x, y) => y[1] - x[1]), measuredCalls: measured },
    failed,
    counts: { valid: runs.length, failed: failed.length },
    controls: {
      runs: withTools.length,
      overtriggered: withTools.filter((r) => r.score?.overtrigger).length,
      extraFirstTurnInput:
        median(withTools.map((r) => r.firstTurnInput)) -
        median(baseControls.map((r) => r.firstTurnInput)),
    },
  };
}

/**
 * The runs the report is about. Runs made by the redesigned trial carry a `seed`; earlier ones scored diagrams by
 * names in a file, which is not comparable with edge scores, so they are left out unless `includeOld` is set.
 */
export function selectTrial(all, { includeOld = false } = {}) {
  const current = all.filter((r) => r.seed !== undefined);
  if (includeOld || !current.length) return { runs: all, excluded: 0 };
  return { runs: current, excluded: all.length - current.length };
}
