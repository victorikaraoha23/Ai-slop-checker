import { test, expect } from '@playwright/test';

const AI_TEXT = `Delve into the future of seamless productivity. Our cutting-edge, all-in-one platform empowers teams to unlock next-level results. Furthermore, it is important to note that leveraging robust innovation has never been easier. In conclusion, this game-changer will supercharge your workflow like never before. Additionally, the seamless interface elevates every interaction. Moreover, our revolutionary approach streamlines success. Lastly, unlock your potential today.`;

test.describe('evaluation workspace', () => {
  test('homepage renders the website audit workflow and secondary tools', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Make your website/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What would you like to evaluate?' })).toBeVisible();
    for (const tab of ['Site URL', 'AI Text', 'Document', 'Screenshot']) {
      await expect(page.getByRole('tab', { name: tab })).toBeVisible();
    }
    await expect(page.getByRole('link', { name: 'How it works' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'From question to next step.' })).toBeVisible();
  });

  test('AI Text tab: full engine run shows gauge + engines + heatmap', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'AI Text' }).click();
    await page.getByPlaceholder(/suspect prose/)!.fill(AI_TEXT);
    await page.getByRole('button', { name: /Run 8 engines/ }).click();
    await expect(page.locator('.gauge-num b')).toBeVisible({ timeout: 15000 });
    const score = Number(await page.locator('.gauge-num b').innerText());
    expect(score).toBeGreaterThanOrEqual(35);
    await expect(page.locator('.engine')).toHaveCount(8);
    await expect(page.locator('.heatmap')).toBeVisible();
  });

  test('AI Text tab: quick score', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'AI Text' }).click();
    await page.getByPlaceholder(/suspect prose/)!.fill(AI_TEXT);
    await page.getByRole('button', { name: /Quick score/ }).click();
    await expect(page.locator('.quick')).toContainText(/Quick read/, { timeout: 15000 });
  });

  test('AI Text tab: short input shows validation', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'AI Text' }).click();
    await page.getByPlaceholder(/suspect prose/)!.fill('too short');
    await page.getByRole('button', { name: /Run 8 engines/ }).click();
    await expect(page.locator('.err').first()).toContainText(/50 characters/);
  });

  test('Screenshot tab: upload analyzes pixels locally', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Screenshot' }).click();
    // Generate a test image in-browser and upload it.
    const buf = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 400; c.height = 300;
      const x = c.getContext('2d')!;
      x.fillStyle = '#f5f4f0'; x.fillRect(0, 0, 400, 300);
      x.fillStyle = '#8b5cf6'; x.fillRect(40, 60, 320, 120);
      const b: Blob = await new Promise((res) => c.toBlob((v) => res(v!), 'image/png'));
      const ab = await b.arrayBuffer();
      return Array.from(new Uint8Array(ab));
    });
    await page.locator('input[type="file"]').setInputFiles({
      name: 'shot.png', mimeType: 'image/png', buffer: Buffer.from(buf),
    });
    await expect(page.locator('#result .verdict')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#result .receipt')).toContainText('shot');
    await expect(page.locator('#result .report')).toContainText('The evidence');
  });

  test('Document tab: txt upload runs engines', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('tab', { name: 'Document' }).click();
    await page.locator('.drop input[type="file"]').setInputFiles({
      name: 'essay.txt', mimeType: 'text/plain',
      buffer: Buffer.from(AI_TEXT + '\n\n' + AI_TEXT + '\n\n' + AI_TEXT),
    });
    await expect(page.locator('.gauge-num b')).toBeVisible({ timeout: 20000 });
  });

  test('Site tab: multi-page report shows crawl coverage and finding prevalence', async ({ page }) => {
    const scanId = '8d51d18e-ae1a-4a75-9e8f-1b1b8d01a412';
    await page.route('**/api/site', async (route) => {
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, data: { scanId, status: 'queued' } }),
      });
    });
    let statusPolls = 0;
    await page.route('**/api/site/' + scanId, async (route) => {
      statusPolls++;
      if (statusPolls === 1) {
        await route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({ ok: false, error: 'Rate limited' }),
        });
        return;
      }
      if (statusPolls === 2) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, data: { scanId, status: 'running', stage: 'crawling', progress: { scanned: 1, discovered: 2, failed: 0, skipped: 0, coverage: 50 } } }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          data: {
            scanId,
            status: 'completed',
            report: {
            host: 'example.com',
            url: 'https://example.com/',
            site: { builders: [], verdict: 'No known builder markers detected.' },
            design: {
              score: 8,
              findings: [{
                id: 'copy-placeholder',
                category: 'copy',
                title: 'Unfinished placeholder content',
                points: 8,
                roast: 'Draft content remains.',
                note: 'A TODO marker appears in visible page text.',
                evidence: [{ label: 'TODO: replace this' }],
                affectedPages: 2,
                sampleUrls: ['https://example.com/', 'https://example.com/about'],
              }],
              goodMarks: [],
            },
            text: null,
            aiAnalysis: null,
            plan: [],
            crawl: {
              discovered: 3,
              scanned: 2,
              failed: 0,
              skipped: 0,
              coverage: 67,
              complete: false,
              robotsTxt: 'found',
              limits: { maxPages: 6, maxDepth: 2, concurrency: 3 },
              rendering: { enabled: true, attempted: 1, rendered: 1, failed: 0, skipped: 1 },
              pages: [
                { url: 'https://example.com/', depth: 0, status: 'scanned', title: 'Home', rendered: true },
                { url: 'https://example.com/about', depth: 1, status: 'scanned', title: 'About' },
              ],
            },
            checkedAt: '2026-12-02T00:00:00.000Z',
            },
          },
        }),
      });
    });
    await page.goto('/');
    await page.getByRole('tab', { name: 'Site URL' }).click();
    await page.getByPlaceholder('https://yourwebsite.com').fill('https://example.com');
    await page.getByRole('button', { name: 'Start audit' }).click();
    await expect(page.locator('.scan-progress')).toContainText('Discovering and auditing pages', { timeout: 15000 });
    await expect(page.locator('.progress-metrics')).toContainText('50%');
    await expect(page.getByRole('heading', { name: 'Crawl coverage' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/2 of 3 discovered pages/)).toBeVisible();
    await expect(page.getByText(/JavaScript rendering: 1 rendered/)).toBeVisible();
    await expect(page.locator('.site-findings .ev h4')).toContainText('Unfinished placeholder content');
    await expect(page.locator('.finding-prevalence')).toContainText('2 of 2 scanned pages affected');
    await page.locator('.crawl-pages summary').click();
    await expect(page.getByRole('region', { name: 'Whole-site crawl coverage' }).getByText('https://example.com/about', { exact: true })).toBeVisible();
    await expect(page.getByText(/unscanned pages were not audited/)).toBeVisible();
    expect(statusPolls).toBe(3);
  });

  test('Site tab: resumes a saved scan after the page is reopened', async ({ page }) => {
    const scanId = '11111111-1111-4111-8111-111111111111';
    await page.addInitScript((id) => sessionStorage.setItem('slopcheck:active-site-scan', id), scanId);
    let createRequests = 0;
    await page.route('**/api/site', async (route) => {
      createRequests++;
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false }) });
    });
    await page.route('**/api/site/' + scanId, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          data: {
            scanId,
            status: 'completed',
            report: {
              host: 'example.com',
              url: 'https://example.com/',
              site: { builders: [], verdict: 'No known builder markers detected.' },
              design: { score: 0, findings: [], goodMarks: [] },
              text: null,
              aiAnalysis: null,
              plan: [],
              crawl: {
                discovered: 1, scanned: 1, failed: 0, skipped: 0,
                coverage: 100, complete: true, robotsTxt: 'missing',
                limits: { maxPages: 20, maxDepth: 3, concurrency: 3 },
                pages: [{ url: 'https://example.com/', depth: 0, status: 'scanned', title: 'Example' }],
              },
              checkedAt: '2026-12-03T00:00:00.000Z',
            },
          },
        }),
      });
    });
    await page.goto('/');
    await page.getByRole('tab', { name: 'Site URL' }).click();
    await expect(page.getByRole('button', { name: 'Resume scan' })).toBeVisible();
    await page.getByRole('button', { name: 'Resume scan' }).click();
    await expect(page.getByRole('heading', { name: 'Crawl coverage' })).toBeVisible({ timeout: 10000 });
    expect(createRequests).toBe(0);
    await expect(page.locator('footer')).toContainText(/retained for up to 30 days/i);
  });

  test('Site tab: invalid URL is rejected by browser validation', async ({ page }) => {
    let createRequests = 0;
    await page.route('**/api/site', async (route) => {
      createRequests++;
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false }) });
    });
    await page.goto('/');
    const urlInput = page.getByPlaceholder('https://yourwebsite.com');
    await urlInput.fill('not-a-url');
    await expect(urlInput).toHaveJSProperty('validity.valid', false);
    await page.getByRole('button', { name: 'Start audit' }).click();
    await expect(urlInput).toBeFocused();
    expect(createRequests).toBe(0);
  });

  test('Share button generates a slop receipt PNG', async ({ page }) => {
    await page.goto('/');
    // Use the Screenshot lab — it runs fully locally, no network needed.
    await page.getByRole('tab', { name: 'Screenshot' }).click();
    const buf = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 400; c.height = 300;
      const x = c.getContext('2d')!;
      x.fillStyle = '#f5f4f0'; x.fillRect(0, 0, 400, 300);
      x.fillStyle = '#8b5cf6'; x.fillRect(40, 60, 320, 120);
      const b: Blob = await new Promise((res) => c.toBlob((v) => res(v!), 'image/png'));
      return Array.from(new Uint8Array(await b.arrayBuffer()));
    });
    await page.locator('input[type="file"]').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: Buffer.from(buf) });
    await expect(page.locator('#result .verdict')).toBeVisible({ timeout: 15000 });
    // Desktop Chromium can't share/copy image files, so the deterministic
    // path is a PNG download. Assert a real PNG is produced.
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 8000 }),
      page.getByRole('button', { name: /Share your shame/ }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^slop-receipt-.*\.png$/);
    const path = await download.path();
    expect(path).toBeTruthy();
    await expect(page.locator('.toast')).toContainText(/receipt/i, { timeout: 5000 });
  });

  test('responsive: mobile layout stacks', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Make your website/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What would you like to evaluate?' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Site URL' })).toBeVisible();
  });
});
