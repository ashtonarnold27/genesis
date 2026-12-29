import { expect, type Page, test } from '@playwright/test';
import { open, pause } from './page';

type Finger = [x: number, y: number];

/** Moves fingers over the screen in small steps, as a hand would. */
async function glide(page: Page, from: Finger[], to: Finger[]) {
  const devtools = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', fingers: Finger[]) =>
    devtools.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: fingers.map(([x, y], id) => ({ x, y, id })),
    });
  await touch('touchStart', from);
  const steps = 12;
  for (let step = 1; step <= steps; step++) {
    const along = (a: number, b: number) => a + ((b - a) * step) / steps;
    await touch(
      'touchMove',
      from.map(([x, y], i): Finger => {
        const [goalX, goalY] = to[i] ?? [x, y];
        return [along(x, goalX), along(y, goalY)];
      }),
    );
    await page.waitForTimeout(20);
  }
  // Holding still first means that the map does not glide on.
  await page.waitForTimeout(150);
  await touch('touchEnd', []);
}

/** Kilometres in the scale bar, which phones have no room to show. */
const scale = async (page: Page) =>
  Number.parseFloat(
    (
      (await page
        .getByText(/^[\d.,]+ km$/)
        .last()
        .textContent()) ?? ''
    ).replace(',', ''),
  );

test('two fingers zoom the map, and one tap looks at a place', async ({ page }) => {
  const problems = await open(page, '/#seed=ember-coast');
  await pause(page);
  const before = await scale(page);
  await glide(
    page,
    [
      [180, 300],
      [220, 300],
    ],
    [
      [100, 300],
      [300, 300],
    ],
  );
  await expect.poll(() => scale(page)).toBeLessThan(before / 2);

  await page.touchscreen.tap(200, 300);
  const place = page.getByRole('complementary', { name: 'Selected place' });
  await expect(place).toBeVisible();
  // The panel leaves half of the map in sight.
  expect((await place.boundingBox())?.height).toBeLessThan(664 / 2);
  expect(problems).toEqual([]);
});
