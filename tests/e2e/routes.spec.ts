import { expect, test } from '@playwright/test';
import { config, enabledTools } from '../../src/foliokit.config';
import { catalog } from '../../src/tools/catalog';

test('the starter sign-in, sign-up, and dashboard routes are gone', async ({ request }) => {
  for (const path of ['/sign-in', '/sign-up', '/sign-in/otp', '/forgot-password', '/dashboard', '/api/auth/get-session']) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(404);
  }
});

test('every tool page has a title, a heading, a how-to, FAQs, and structured data', async ({ page }) => {
  for (const id of enabledTools()) {
    const tool = catalog[id];
    await page.goto(tool.path);
    await expect(page).toHaveTitle(tool.seoTitle);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(tool.heading);
    await expect(page.locator('meta[name=description]')).toHaveAttribute('content', tool.seoDescription);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', new RegExp(`/og/${id}\\.png$`));
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', new RegExp(`${tool.path}$`));
    const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents();
    const types = jsonLd.map((s) => JSON.parse(s)['@type']);
    expect(types).toEqual(expect.arrayContaining(['SoftwareApplication', 'FAQPage']));
    await expect(page.getByRole('heading', { name: `How to use ${tool.name}` })).toBeVisible();
    for (const faq of tool.faqs) await expect(page.getByText(faq.q, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try with sample files' })).toBeVisible();
  }
});

test('the home page lists every tool, one line each', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(`${config.name} — ${config.tagline}`);
  const main = page.getByRole('main');
  for (const id of enabledTools()) await expect(main.getByRole('link', { name: new RegExp(catalog[id].name) })).toBeVisible();
});

test('the sitemap lists the home page and every visible tool', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  const paths = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  expect(paths).toEqual(['/', ...enabledTools().map((id) => `/${id}`)]);
});

test('public pages carry the Powered by Layerwise badge, also at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/', '/merge-pdf', '/no-such-page']) {
    await page.goto(path);
    const badge = page.locator('footer a[href="https://layerwise.app"]');
    await expect(badge).toHaveAttribute('target', '_blank');
    const img = badge.locator('img');
    await expect(img).toHaveAttribute('alt', 'Powered by Layerwise');
    await expect(img).toHaveAttribute('width', '174');
    await expect(img).toHaveAttribute('height', '28');
    await expect(img).toHaveAttribute('loading', 'lazy');
    await img.scrollIntoViewIfNeeded();
    await expect(img).toBeVisible();
  }
});
