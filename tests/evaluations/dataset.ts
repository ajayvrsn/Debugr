import type { Category, SourceFile } from '../../shared/review.ts';
import type { ModelReport } from '../../server/integrations/gemini/schema.ts';

interface Expected {
  path: string;
  line: number;
  type: Category;
}
interface Example {
  name: string;
  files: SourceFile[];
  target: string;
  expected: Expected[];
  mocked: ModelReport['issues'];
}

function suggestion(
  path: string,
  line: number,
  type: Category,
  message: string,
  action: string,
): ModelReport['issues'][number] {
  return { path, line, endLine: line, type, severity: 'medium', message, suggestion: action };
}

export const examples: Example[] = [
  {
    name: 'inclusive retry limit',
    target: 'retry.ts',
    files: [
      {
        path: 'retry.ts',
        content:
          'export function mayRetry(attempts: number, limit: number) {\n  return attempts <= limit; // attempts counts completed tries\n}',
      },
    ],
    expected: [{ path: 'retry.ts', line: 2, type: 'bug' }],
    mocked: [
      suggestion(
        'retry.ts',
        2,
        'bug',
        'The comparison permits one extra try.',
        'Use a strict less-than comparison.',
      ),
    ],
  },
  {
    name: 'dynamic evaluation',
    target: 'formula.ts',
    files: [
      {
        path: 'formula.ts',
        content:
          'export const buildFormula = (expression: string) => {\n  return new Function(expression);\n};',
      },
    ],
    expected: [{ path: 'formula.ts', line: 2, type: 'security' }],
    mocked: [
      suggestion(
        'formula.ts',
        2,
        'security',
        'A string is treated as executable JavaScript.',
        'Parse the allowed formula operations explicitly.',
      ),
    ],
  },
  {
    name: 'discarded failure',
    target: 'read.ts',
    files: [
      {
        path: 'read.ts',
        content:
          'export function read(text: string) {\n  try { return JSON.parse(text); } catch {}\n  return null;\n}',
      },
    ],
    expected: [{ path: 'read.ts', line: 2, type: 'bug' }],
    mocked: [],
  },
  {
    name: 'unused declaration',
    target: 'format.ts',
    files: [
      {
        path: 'format.ts',
        content: "import { join } from 'node:path';\nexport const format = (name: string) => name.trim();",
      },
    ],
    expected: [{ path: 'format.ts', line: 1, type: 'style' }],
    mocked: [
      suggestion(
        'format.ts',
        2,
        'style',
        'An unused import remains in this module.',
        'Remove the unused import.',
      ),
    ],
  },
  {
    name: 'blocking I/O',
    target: 'load.ts',
    files: [
      {
        path: 'load.ts',
        content:
          "import { readFileSync } from 'node:fs';\nexport function onRequest() {\n  return readFileSync('labels.txt', 'utf8');\n}",
      },
    ],
    expected: [{ path: 'load.ts', line: 3, type: 'performance' }],
    mocked: [],
  },
  {
    name: 'cross-file missing export',
    target: 'total.ts',
    files: [
      { path: 'total.ts', content: "import { round } from './money';\nexport const total = round(2.5);" },
      { path: 'money.ts', content: 'export const roundMoney = Math.round;' },
    ],
    expected: [{ path: 'total.ts', line: 1, type: 'bug' }],
    mocked: [
      suggestion('total.ts', 1, 'bug', 'The dependency exports a different name.', 'Import roundMoney.'),
    ],
  },
  {
    name: 'clean normalization',
    target: 'label.ts',
    files: [
      {
        path: 'label.ts',
        content: 'export function label(input: string) {\n  return input.trim().toLowerCase();\n}',
      },
    ],
    expected: [],
    mocked: [],
  },
  {
    name: 'clean defensive addition',
    target: 'sum.ts',
    files: [
      {
        path: 'sum.ts',
        content:
          'export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);',
      },
    ],
    expected: [],
    mocked: [suggestion('sum.ts', 1, 'bug', 'An empty list may throw.', 'Provide a reduce initial value.')],
  },
];
