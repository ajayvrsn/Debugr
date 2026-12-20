import { readFile } from 'node:fs/promises';
import { expect, test as base } from '@playwright/test';
import { mockPatchCode, zipFixture } from '../fixtures/support.ts';
import { startBrowserFixture } from './server.ts';

const test = base.extend<
  { baseURL: string },
  { workspaceServer: Awaited<ReturnType<typeof startBrowserFixture>> }
>({
  workspaceServer: [
    async ({ browserName: _browserName }, use) => {
      const fixture = await startBrowserFixture();
      try {
        await use(fixture);
      } finally {
        await fixture.close();
      }
    },
    { scope: 'worker' },
  ],
  baseURL: async ({ workspaceServer }, use) => {
    await use(workspaceServer.origin);
  },
});

test('register, review pasted code, filter findings, inspect a patch and sign in again', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Debugr QA');
  await page.getByLabel('Email').fill('qa@example.test');
  await page.getByLabel('Password').fill('isolated password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Editor' })).toBeVisible();
  await page.getByRole('button', { name: 'Paste code' }).click();
  await page.getByLabel('File name').fill('app.ts');
  await page.getByLabel('Source code').fill(`${mockPatchCode}\ndebugger;`);
  await page.getByRole('button', { name: 'Add to workspace' }).click();
  await page.getByRole('button', { name: 'Analyze' }).focus();
  await page.keyboard.press('Control+Enter');
  await expect(page.getByText('Review score', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Prefer block scoping for the declaration.' }),
  ).toBeVisible();
  const search = page.getByRole('searchbox', { name: 'Search findings' });
  await search.fill('  APP.TS ');
  await expect(page.getByText('Showing 2 of 2')).toBeVisible();
  await search.fill('BLOCK SCOPING');
  await expect(page.getByText('Showing 1 of 2')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'A debugger statement remains in the source.' }),
  ).toBeHidden();
  await search.fill('declare total');
  await expect(page.getByText('Showing 1 of 2')).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          document.body.dataset.copied = value;
        },
      },
    });
  });
  const copy = page.getByRole('button', { name: 'Copy visible findings' });
  await copy.click();
  await expect(page.getByText('Copied 1 finding.')).toBeVisible();
  const copied = await page.locator('body').getAttribute('data-copied');
  expect(copied).toContain('app.ts:1 · low · style · Unverified AI suggestion');
  expect(copied).toContain('Declare total with const.');
  expect(copied).not.toContain('debugger');
  expect(copied).not.toContain('var total = 2;');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await copy.click();
  await expect(page.getByText(/Unable to copy findings/)).toBeVisible();
  const reportDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download report' }).click();
  const download = await reportDownload;
  expect(download.suggestedFilename()).toBe('debugr-review.json');
  expect(JSON.parse(await readFile(await download.path(), 'utf8')).issues).toHaveLength(2);
  const markdownDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Markdown' }).click();
  const markdown = await markdownDownload;
  expect(markdown.suggestedFilename()).toBe('debugr-review.md');
  const reportText = await readFile(await markdown.path(), 'utf8');
  expect(reportText).toContain('app.ts:1');
  expect(reportText).toContain('A debugger statement remains in the source.');
  expect(reportText).toContain('Declare total with const.');
  expect(reportText).not.toContain('var total = 2;');
  await page.getByLabel('Severity').selectOption('high');
  await expect(page.getByText('No findings match these filters.')).toBeVisible();
  await expect(copy).toBeDisabled();
  await expect(page.getByText(/Unable to copy findings/)).toBeHidden();
  await page.getByLabel('Category').selectOption('bug');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByLabel('Severity')).toHaveValue('');
  await expect(page.getByLabel('Category')).toHaveValue('');
  await expect(page.getByText('Showing 2 of 2')).toBeVisible();
  await page.getByLabel('Severity').selectOption('low');
  await page.getByRole('button', { name: 'View diff' }).click();
  await expect(page.getByRole('region', { name: 'Refactor diff' })).toContainText('const total = 2;');
  await search.focus();
  const handled = await search.evaluate(
    (input) =>
      !input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }),
      ),
  );
  expect(handled).toBe(false);
  await page.getByRole('button', { name: 'Debug', exact: true }).focus();
  await page.keyboard.press('Meta+Shift+Enter');
  await expect(page.getByText('Debug score', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Import repository' }).click();
  await page.getByLabel('ZIP archive').setInputFiles({
    name: 'test.zip',
    mimeType: 'application/zip',
    buffer: zipFixture([
      { name: 'repo/src/first.ts', text: 'export const first = true;' },
      { name: 'repo/src/second.ts', text: 'export const second = true;' },
    ]),
  });
  await expect(page.getByText('Imported 2 files from repo.')).toBeVisible();
  const fileSearch = page.getByRole('searchbox', { name: 'Find workspace files' });
  const first = page.getByLabel('Select src/first.ts for review context');
  await first.uncheck();
  await page.locator('summary').filter({ hasText: /^src$/ }).click();
  await fileSearch.fill(' SRC/SEC ');
  await expect(page.getByText('1 of 3 files')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'src/first.ts' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'first.ts', exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'second.ts', exact: true }).click();
  await fileSearch.fill('missing.js');
  await expect(page.getByText('No matching files')).toBeVisible();
  await fileSearch.press('Escape');
  await expect(first).not.toBeChecked();
  await fileSearch.fill('repo');
  await expect(page.getByText('2 of 3 files')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(fileSearch).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'src/second.ts' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Email').fill('qa@example.test');
  await page.getByLabel('Password').fill('isolated password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Editor' })).toBeVisible();
});

test('searches saved reviews and clears an empty result', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Name', { exact: true }).fill('History QA');
  await page.getByLabel('Email').fill('history@example.test');
  await page.getByLabel('Password').fill('isolated password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('switch', { name: 'Save review history' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Paste code' }).click();
  await page.getByLabel('File name').fill('app.ts');
  await page.getByLabel('Source code').fill(mockPatchCode);
  await page.getByRole('button', { name: 'Add to workspace' }).click();
  await page.getByRole('button', { name: 'Analyze' }).click();
  await expect(page.getByText('Review score', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Review history' }).click();
  const dialog = page.getByRole('dialog', { name: 'Review history' });
  const input = dialog.getByRole('searchbox');
  const entry = dialog.getByRole('button', { name: /analyze/ });
  await expect(entry).toBeVisible();
  await input.fill('missing.ts');
  await input.press('Enter');
  await expect(dialog.getByText('No saved reviews match your search.')).toBeVisible();
  await input.fill('APP.TS');
  await input.press('Enter');
  await entry.click();
  await dialog.getByRole('button', { name: 'Back to history' }).click();
  await expect(input).toHaveValue('APP.TS');
  await dialog.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(input).toHaveValue('');
  await expect(entry).toBeVisible();
});

test('a mobile workspace can opt into browser persistence and clear the saved copy', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Mobile QA');
  await page.getByLabel('Email').fill('mobile@example.test');
  await page.getByLabel('Password').fill('isolated password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByRole('button', { name: 'Paste code' }).click();
  await page.getByLabel('Source code').fill('export const ready = true;');
  await page.getByRole('button', { name: 'Add to workspace' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('switch', { name: 'Remember workspace on this device' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'snippet.ts' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('switch', { name: 'Remember workspace on this device' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Open a source file' })).toBeVisible();
});
