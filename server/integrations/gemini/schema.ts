import { z } from 'zod';
import { categories, severities } from '../../../shared/review.ts';

export const modelPatch = z.object({
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
  original: z.string().max(4000),
  replacement: z.string().max(4000),
});

const finding = z.object({
  path: z.string().min(1).max(240),
  line: z.number().int().min(1),
  endLine: z.number().int().min(1),
  type: z.enum(categories),
  severity: z.enum(severities),
  message: z.string().trim().min(1).max(500),
  suggestion: z.string().trim().min(1).max(800),
  relatedPaths: z.array(z.string().max(240)).max(5).optional(),
  patch: modelPatch.optional(),
});

const report = z.object({
  summary: z.string().trim().min(1).max(800),
  overallScore: z.number().min(0).max(100),
  issues: z.array(finding).max(20),
});
export type ModelReport = z.infer<typeof report>;
export const responseSchema = z.toJSONSchema(report, { target: 'draft-7', io: 'input' });

function removeUnsupportedKeywords(node: unknown) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach(removeUnsupportedKeywords);
    return;
  }
  const keywords = node as Record<string, unknown>;
  for (const key of ['$schema', 'minLength', 'maxLength', 'pattern']) delete keywords[key];
  for (const value of Object.values(keywords)) removeUnsupportedKeywords(value);
}

removeUnsupportedKeywords(responseSchema);

export function parseModelReport(text: string) {
  return report.parse(JSON.parse(text) as unknown);
}
