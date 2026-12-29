import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { map, open, pause, year } from './page';

/** How many clearly different colours can be seen. A blank map has one or two. */
async function colours(page: Page) {
  const picture = (await page.screenshot()).toString('base64');
  return page.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    if (!context) return 0;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      const [red = 0, green = 0, blue = 0] = data.subarray(i, i + 3);
      seen.add(((red >> 4) << 8) | ((green >> 4) << 4) | (blue >> 4));
    }
    return seen.size;
  }, picture);
}

test('a world is drawn, and somebody in it can be met', async ({ page }) => {
  const problems = await open(page, '/#seed=ember-coast');
  await expect.poll(() => colours(page)).toBeGreaterThan(100);
  await expect(year(page)).toBeVisible();

  await page.getByRole('button', { name: 'Meet someone' }).click();
  const person = page.getByRole('complementary', { name: 'Selected person' });
  await expect(person.getByRole('heading', { name: 'Why' })).toBeVisible();
  await expect(map(page)).toBeVisible();
  expect(problems).toEqual([]);
});

test('a world can be saved and opened again', async ({ page }) => {
  const problems = await open(page, '/#seed=ember-coast');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).not.toHaveText('Year 1');
  await pause(page);
  const reached = (await year(page).textContent()) ?? '';
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('World saved in this browser.')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Saved worlds' }).click();
  const save = page.getByRole('button', { name: /^ember-coast Year/ });
  await expect(save.locator('img')).toHaveJSProperty('complete', true);
  expect(await save.locator('img').evaluate((it: HTMLImageElement) => it.naturalWidth)).toBe(480);
  await save.click();
  await expect(year(page)).toHaveText(reached);
  expect(problems).toEqual([]);
});

test('a browser that cannot draw the map is told so', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...all: unknown[]) {
      if (String(all[0]).startsWith('webgl')) return null;
      return Reflect.apply(original, this, all);
    } as typeof original;
  });
  await page.goto('/#seed=ember-coast');
  await expect(page.getByRole('alert')).toContainText('Genesis needs WebGL 2');
  // It has to stay when the world is ready.
  await page.waitForTimeout(6000);
  await expect(page.getByRole('alert')).toContainText('Genesis needs WebGL 2');
});

test('nothing on the page shuts anybody out', async ({ page }) => {
  await open(page, '/#seed=ember-coast');
  const check = async () => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
  };
  await check();
  await page.getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('button', { name: 'Meet someone' }).click();
  await expect(page.getByRole('complementary', { name: 'Selected person' })).toBeVisible();
  await check();
  await page.getByRole('button', { name: 'Family tree' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { level: 3 })).toBeVisible();
  await check();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByRole('radio', { name: 'Languages' }).click();
  await page.getByRole('button', { name: 'Compare', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await check();
  await page.keyboard.press('Escape');
  for (const name of ['New world', 'Analytics', 'Experiments', 'Saved worlds', 'Share', 'Help']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await check();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  }
  const timeline = page.getByRole('region', { name: 'Timeline' });
  if (await timeline.isHidden()) await page.getByRole('button', { name: 'Timeline' }).click();
  await timeline.getByRole('button', { name: 'Start a new timeline here' }).click();
  await timeline.getByRole('button', { name: 'Compare this timeline with another' }).click();
  await expect(page.getByRole('dialog', { name: 'Two timelines' })).toBeVisible();
  await check();
});
