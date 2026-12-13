import { z } from 'zod';
import { categories, limits, severities, type ReviewOptions } from '../review.ts';

export const defaultReviewOptions: ReviewOptions = { autoFix: false, deepDebug: true, saveHistory: false };
const options = z.object({
  autoFix: z.boolean().default(false),
  deepDebug: z.boolean().default(true),
  saveHistory: z.boolean().default(false),
});
const source = z.object({
  path: z.string().min(1).max(240),
  content: z.string().max(limits.fileBytes),
});
const line = z.number().int().min(1).max(limits.fileBytes);
const range = z
  .object({ startLine: line, endLine: line })
  .refine((value) => value.startLine <= value.endLine);
export const reviewSchema = z
  .object({
    code: z.string().max(limits.fileBytes).optional(),
    fileName: z.string().min(1).max(240).optional(),
    files: z.array(source).min(1).max(limits.files).optional(),
    targets: z.array(z.string().min(1).max(240)).min(1).max(10).optional(),
    focusRanges: z.record(z.string().min(1).max(240), z.array(range).min(1).max(50)).optional(),
    options: options.default(defaultReviewOptions),
  })
  .refine((value) =>
    value.files
      ? value.code === undefined && value.fileName === undefined
      : !!value.fileName &&
        !!value.code?.trim() &&
        value.targets === undefined &&
        value.focusRanges === undefined,
  );

const count = z.number().int().nonnegative();
export const reviewResultSchema = z.object({
  summary: z.string().min(1),
  overallScore: z.number().min(0).max(100),
  issues: z
    .array(
      z
        .object({
          id: z.string().min(1),
          path: z.string().min(1),
          line,
          endLine: line,
          type: z.enum(categories),
          severity: z.enum(severities),
          message: z.string().min(1),
          evidence: z.string(),
          suggestion: z.string().min(1),
          source: z.enum(['static', 'ai']),
          verification: z.enum(['rule-matched', 'unverified']),
          relatedPaths: z.array(z.string()).optional(),
          patch: z.object({ startLine: line, endLine: line, replacement: z.string() }).optional(),
          refactoredCode: z.string().optional(),
        })
        .refine(
          (issue) =>
            issue.line <= issue.endLine &&
            (issue.source === 'static'
              ? issue.verification === 'rule-matched'
              : issue.verification === 'unverified'),
        ),
    )
    .max(100),
  analysis: z.object({ files: count, parsed: count, edges: count, contextFiles: count }),
  ai: z.object({ status: z.enum(['complete', 'unavailable', 'disabled']), tokens: count.optional() }),
  historyId: count.optional(),
  historyWarning: z.string().optional(),
});
