import { expect, type Page, test } from '@playwright/test';

async function open(page: Page, address: string) {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  await page.goto(address);
  await expect(page.getByRole('region', { name: 'Map layers' })).toBeVisible();
  return problems;
}

const map = (page: Page) => page.getByRole('application');
const year = (page: Page) => page.getByRole('region', { name: 'Time' }).getByText(/^Year \d+$/);

test.describe('pictures of fixed worlds', () => {
  // `still` stops time, clouds and water, which makes frames repeatable.
  for (const layer of ['Terrain', 'Temperature']) {
    test(`${layer} layer`, async ({ page }) => {
      const problems = await open(page, '/?still#seed=ember-coast');
      await page.getByRole('radio', { name: layer }).click();
      await page.addStyleTag({ content: '[class*="interface"] { visibility: hidden }' });
      await expect(map(page)).toHaveScreenshot(`${layer.toLowerCase()}.png`);
      expect(problems).toEqual([]);
    });
  }
});

test('inspecting a place describes it and traces its water', async ({ page }) => {
  await open(page, '/?still#seed=ember-coast');
  await map(page).click({ position: { x: 380, y: 420 } });
  const place = page.getByRole('complementary', { name: 'Selected place' });
  await expect(place.getByText('Rainfall')).toBeVisible();
  await expect(place.getByText('Downstream to the sea')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(place).toBeHidden();
});

test('time passes, and a saved world continues where it stopped', async ({ page }) => {
  await open(page, '/#seed=genesis&land=0.3');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).not.toHaveText('Year 1');
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(300);
  const stopped = await year(page).textContent();

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('World saved in this browser.')).toBeVisible();

  await page.goto('about:blank');
  await open(page, '/#seed=aurora');
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Saved worlds' }).click();
  await page.getByRole('button', { name: /^genesis Year/ }).click();
  await expect(page.getByRole('banner').getByText('genesis', { exact: true })).toBeVisible();
  await expect(year(page)).toHaveText(stopped ?? '');
});

test('a new world can be made and its link shared', async ({ page }) => {
  await open(page, '/?still#seed=aurora');
  await map(page).focus();
  await page.keyboard.press('n');
  await page.getByLabel('Seed', { exact: true }).fill('test & trial');
  await page.getByRole('button', { name: 'Create world' }).click();
  await expect(page.getByRole('banner').getByText('test & trial')).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#seed=test+%26+trial');
});
