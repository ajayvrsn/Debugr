import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewMarkdown } from '../../client/src/features/review/markdown.ts';

test('Markdown keeps generated text literal and explains an empty review', () => {
  const text = reviewMarkdown({
    overallScore: 100,
    summary: 'Fine\r\n![external](https://example.test)\r# heading',
    issues: [],
    ai: { status: 'disabled' },
    analysis: { files: 1, parsed: 1, edges: 0, contextFiles: 0 },
  });
  assert.ok(text.includes('    Fine\n    ![external](https://example.test)\n    # heading'));
  assert.match(text, /No findings in this review/);
});
