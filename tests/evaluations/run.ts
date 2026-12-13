import 'dotenv/config';
import process from 'node:process';
import { reviewResultSchema } from '../../shared/schemas/review.ts';
import { loadConfig } from '../../server/config/env.ts';
import { createGemini, type Gemini } from '../../server/integrations/gemini/client.ts';
import { parseModelReport } from '../../server/integrations/gemini/schema.ts';
import { prepareFiles, runPipeline } from '../../server/modules/review/pipeline.ts';
import { examples } from './dataset.ts';

const live = process.argv.includes('--live');
const fixtureConfig = {
  DATABASE_URL: 'postgresql://isolated:isolated@localhost/isolated',
  JWT_SECRET: 'evaluation-only',
  GEMINI_API_KEY: live ? process.env.GEMINI_API_KEY : undefined,
  GEMINI_MODEL: live ? process.env.GEMINI_MODEL : undefined,
};
const config = loadConfig(fixtureConfig);
const provider = createGemini(config, fetch);
if (live && !provider) throw new Error('Set GEMINI_API_KEY and GEMINI_MODEL for live evaluation.');
const requestedCases = Number(
  process.argv.find((value) => value.startsWith('--cases='))?.slice(8) ?? examples.length,
);
if (!Number.isInteger(requestedCases) || requestedCases < 1 || requestedCases > examples.length)
  throw new Error('Invalid evaluation case limit.');

const strategies = ['ai', 'static', 'hybrid'] as const;
type Strategy = (typeof strategies)[number];
const stats = new Map(
  strategies.map((strategy) => [
    strategy,
    {
      tp: 0,
      fp: 0,
      fn: 0,
      exact: 0,
      valid: 0,
      providerValid: 0,
      latency: 0,
      tokens: 0,
      tokenCases: 0,
    },
  ]),
);
const signal = AbortSignal.timeout(240_000);
const options = { autoFix: false, deepDebug: true, saveHistory: false };
for (const example of examples.slice(0, requestedCases)) {
  const prepared = prepareFiles(example.files, [example.target]);
  let cached: Promise<Awaited<ReturnType<Gemini>>> | undefined;
  let aiLatency = 0;
  const gemini: Gemini = async (...args) => {
    if (!cached) {
      const started = performance.now();
      cached = (
        provider
          ? provider(...args)
          : Promise.resolve({
              report: parseModelReport(
                JSON.stringify({ summary: 'Synthetic fixture', overallScore: 85, issues: example.mocked }),
              ),
            })
      ).finally(() => {
        aiLatency = performance.now() - started;
      });
    }
    return cached;
  };
  for (const strategy of strategies) {
    const started = performance.now();
    const report = await runPipeline(
      prepared,
      'analyze',
      options,
      20_000,
      signal,
      `evaluation-${strategy}`,
      gemini,
      strategy,
    );
    const count = stats.get(strategy)!;
    count.latency += performance.now() - started + (strategy === 'hybrid' ? aiLatency : 0);
    const unmatched = [...example.expected];
    for (const issue of report.issues) {
      const match = unmatched.findIndex(
        (expected) =>
          expected.path === issue.path &&
          expected.type === issue.type &&
          Math.abs(expected.line - issue.line) <= 1,
      );
      if (match < 0) count.fp++;
      else {
        count.tp++;
        if (unmatched[match].line === issue.line) count.exact++;
        unmatched.splice(match, 1);
      }
    }
    count.fn += unmatched.length;
    if (reviewResultSchema.safeParse(report).success) count.valid++;
    if (report.ai.status === 'complete') count.providerValid++;
    if (report.ai.tokens !== undefined) {
      count.tokens += report.ai.tokens;
      count.tokenCases++;
    }
  }
}

const ratio = (numerator: number, denominator: number) =>
  denominator ? Number((numerator / denominator).toFixed(3)) : null;
function results(strategy: Strategy) {
  const count = stats.get(strategy)!;
  return {
    strategy,
    precision: ratio(count.tp, count.tp + count.fp),
    recall: ratio(count.tp, count.tp + count.fn),
    f1: ratio(2 * count.tp, 2 * count.tp + count.fp + count.fn),
    truePositives: count.tp,
    falsePositives: count.fp,
    falseNegatives: count.fn,
    exactLocation: ratio(count.exact, count.tp),
    schemaCompliance: ratio(count.valid, requestedCases),
    providerCompliance: strategy === 'static' ? null : ratio(count.providerValid, requestedCases),
    meanMs: Math.round((count.latency / requestedCases) * 100) / 100,
    tokens: count.tokenCases ? count.tokens : null,
    tokenCases: count.tokenCases,
  };
}
console.log(
  JSON.stringify(
    { mode: live ? 'live' : 'mock', cases: requestedCases, results: strategies.map(results) },
    null,
    2,
  ),
);
