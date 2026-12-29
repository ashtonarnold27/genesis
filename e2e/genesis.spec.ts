import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { from, map, open, pause, year } from './page';

test.describe('pictures of fixed worlds', () => {
  test.use({ deviceScaleFactor: 1 });

  // `still` stops time, clouds and water, which makes frames repeatable.
  for (const layer of ['Terrain', 'Temperature', 'Population']) {
    test(`${layer} layer`, async ({ page }) => {
      const problems = await open(page, '/?still#seed=ember-coast');
      await page.getByRole('radio', { name: layer }).click();
      await page.addStyleTag({ content: '[class*="interface"] { visibility: hidden }' });
      await expect(map(page)).toHaveScreenshot(`${layer.toLowerCase()}.png`);
      expect(problems).toEqual([]);
    });
  }

  test('Night', async ({ page }) => {
    const problems = await open(page, '/?still#seed=ember-coast');
    await page.getByRole('switch', { name: 'Night' }).click();
    await page.addStyleTag({ content: '[class*="interface"] { visibility: hidden }' });
    await expect(map(page)).toHaveScreenshot('night.png');
    expect(problems).toEqual([]);
  });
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

test('a person can be met, understood and left again', async ({ page }) => {
  const problems = await open(page, '/#seed=ember-coast');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Meet someone' }).click();
  const person = page.getByRole('complementary', { name: 'Selected person' });
  await expect(person.getByText(/years old, of the/)).toBeVisible();
  await expect(person.getByRole('heading', { name: 'Why' })).toBeVisible();
  await expect(person.getByRole('img', { name: /^Hunger: \d+%$/ })).toBeVisible();

  // Family and friends lead on to each other.
  const name = await person.getByRole('heading', { level: 2 }).textContent();
  const friend = person.locator('li button').first();
  const friendName = await friend.textContent();
  await friend.click();
  await expect(person.getByRole('heading', { level: 2 })).toHaveText(friendName ?? '');
  expect(friendName).not.toBe(name);

  await page.keyboard.press('Escape');
  await expect(person).toBeHidden();
  await expect(page.getByRole('complementary', { name: 'Population' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('people settle down, and a settlement can be visited', async ({ page }) => {
  // Farming is invented early in this world, but it still takes some decades.
  test.setTimeout(180_000);
  const problems = await open(page, '/#seed=early-17');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  const visit = page.getByRole('button', { name: 'Visit the largest settlement' });
  await expect(visit).toBeVisible({ timeout: 140_000 });
  await pause(page);
  await visit.click();

  const place = page.getByRole('complementary', { name: 'Selected place' });
  await expect(place.getByText('Homes', { exact: true })).toBeVisible();
  await expect(place.getByText(/^Founded by/)).toBeVisible();
  const market = place.getByRole('region', { name: 'Market' });
  await expect(
    market.getByRole('img', { name: /^Tools is (very )?(cheap|fair|dear)$/ }),
  ).toBeVisible();
  await page.getByRole('radio', { name: 'Trade' }).click();
  await expect(page.getByText('5,000 days of food')).toBeVisible();
  await place.getByRole('button', { name: /^Meet .+, the eldest$/ }).click();
  await expect(page.getByRole('complementary', { name: 'Selected person' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('a realm can be looked into, and its history retraced', async ({ page }) => {
  test.setTimeout(120_000);
  // People gather early in this world, so their first realm does not take long.
  const problems = await open(page, '/#seed=early-12');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  const realms = page.getByRole('region', { name: 'Realms' }).getByRole('listitem');
  await expect(realms.first()).toBeVisible({ timeout: 80_000 });
  await pause(page);

  await realms.first().getByRole('button').click();
  const realm = page.getByRole('complementary', { name: 'Selected realm' });
  await expect(realm.getByRole('heading', { name: /^Council of / })).toBeVisible();
  await expect(realm.getByRole('listitem').filter({ hasText: /Ruler$/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Realms' })).toBeChecked();
  await expect(realm.getByText(/^It shows .+ all divide the cloth this way\.$/)).toBeVisible();
  await realm.getByRole('button', { name: /^Visit / }).click();
  const place = page.getByRole('complementary', { name: 'Selected place' });
  await expect(place.getByRole('button', { name: /^Council of / })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Read the chronicle' }).click();
  const chronicle = page.getByRole('dialog', { name: 'Chronicle' });
  await chronicle.getByRole('button', { name: 'Wars' }).click();
  await expect(chronicle.getByRole('listitem')).toHaveCount(0);
  await chronicle.getByRole('button', { name: 'Realms' }).click();
  const founding = chronicle.getByRole('button', { name: /became a realm of its own/ });
  const then = (await founding.textContent())?.match(/^\d+/)?.[0];
  await founding.click();
  await expect(chronicle).toBeHidden();
  await expect(year(page)).toHaveText(`Year ${then}`);
  expect(problems).toEqual([]);
});

test('newcomers are shown around once', async ({ page }) => {
  const problems = await open(page, '/#seed=ember-coast');
  const tour = page.getByRole('region', { name: 'Guided tour' });
  await tour.getByRole('button', { name: 'Take the tour' }).click();
  await expect(tour.getByRole('heading', { name: 'Nobody designed this' })).toBeVisible();
  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour.getByRole('heading', { name: 'Everyone has reasons' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Selected person' })).toBeVisible();
  // How many stops there are depends on what the world has to show.
  while (await tour.getByRole('button', { name: 'Next' }).isVisible()) {
    await tour.getByRole('button', { name: 'Next' }).click();
  }
  await tour.getByRole('button', { name: 'Done' }).click();
  await expect(tour).toBeHidden();

  await open(page, '/?again#seed=ember-coast');
  await page.waitForTimeout(500);
  await expect(tour).toBeHidden();
  expect(problems).toEqual([]);
});

test('analytics shows history and leads back into it', async ({ page }) => {
  const problems = await open(page, '/#seed=genesis');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(/^Year ([5-9]|\d\d+)$/);
  await pause(page);
  await page.getByRole('button', { name: 'Analytics' }).click();
  const analytics = page.getByRole('dialog', { name: 'Analytics' });
  await expect(analytics.getByRole('img', { name: /^People, year \d+\. \d+\.$/ })).toBeVisible();
  await analytics.getByRole('slider', { name: 'Year' }).fill('0');
  await expect(analytics.getByRole('img', { name: /^Births, year 1\./ })).toBeVisible();

  const file = page.waitForEvent('download');
  await analytics.getByRole('button', { name: 'CSV' }).click();
  expect((await file).suggestedFilename()).toBe('genesis-original.csv');
  await analytics.getByRole('button', { name: 'Show table' }).click();
  await expect(analytics.getByRole('rowheader', { name: '1', exact: true })).toBeVisible();

  const hardest = analytics.getByRole('button', { name: /The hardest year/ });
  const then = (await hardest.textContent())?.match(/^\d+/)?.[0];
  await hardest.click();
  await expect(analytics).toBeHidden();
  await expect(year(page)).toHaveText(`Year ${then}`);
  expect(problems).toEqual([]);
});

test('time passes, and a saved world continues where it stopped', async ({ page }) => {
  await open(page, '/#seed=genesis&land=0.3');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).not.toHaveText('Year 1');
  await pause(page);
  const stopped = await year(page).textContent();

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('World saved in this browser.')).toBeVisible();

  await page.goto('about:blank');
  await open(page, '/#seed=aurora');
  await pause(page);
  await page.getByRole('button', { name: 'Saved worlds' }).click();
  await page.getByRole('button', { name: /^genesis Year/ }).click();
  await expect(page.getByRole('banner').getByText('genesis', { exact: true })).toBeVisible();
  await expect(year(page)).toHaveText(stopped ?? '');
});

test('a world can be handed on as a file', async ({ page, browser }) => {
  await open(page, '/#seed=genesis&land=0.3');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(from(2));
  await pause(page);
  const stopped = (await year(page).textContent()) ?? '';
  const people = await page.getByRole('complementary', { name: 'Population' }).textContent();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('World saved in this browser.')).toBeVisible();
  await page.getByRole('button', { name: 'Saved worlds' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download genesis' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^genesis-genesis-year-\d+\.genesis$/);
  const path = await file.path();

  // Somebody else, who has never seen this world.
  const other = await (await browser.newContext()).newPage();
  await open(other, '/#seed=aurora');
  await pause(other);
  await other.getByRole('button', { name: 'Saved worlds' }).click();
  await other.getByLabel('World file').setInputFiles({
    name: 'notes.genesis',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a world'),
  });
  await expect(other.getByText('This file does not hold a world')).toBeVisible();
  await other.getByLabel('World file').setInputFiles(path);
  await expect(other.getByRole('banner').getByText('genesis', { exact: true })).toBeVisible();
  await expect(year(other)).toHaveText(stopped);
  await expect(other.getByRole('complementary', { name: 'Population' })).toHaveText(people ?? '');
  await other.context().close();
});

test('a new world can be made and its link shared', async ({ page }) => {
  await open(page, '/?still#seed=aurora');
  await map(page).focus();
  await page.keyboard.press('n');
  await page.getByLabel('Seed', { exact: true }).fill('test & trial');
  await page.getByRole('button', { name: 'Create world' }).click();
  await expect(page.getByRole('banner').getByText('test & trial')).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#seed=test+%26+trial');

  await page.keyboard.press('n');
  await page.getByLabel('Seed', { exact: true }).fill('atoll');
  await page.getByRole('button', { name: 'Islands', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Islands' })).toHaveValue('1');
  await page.getByRole('button', { name: 'Create world' }).click();
  await expect(page.getByRole('banner').getByText('atoll')).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#seed=atoll&land=0.32&islands=1');
});

test('history can be revisited, changed and saved', async ({ page }) => {
  const problems = await open(page, '/#seed=genesis&land=0.3');
  const timeline = page.getByRole('region', { name: 'Timeline' });
  const playhead = timeline.getByRole('slider', { name: 'Point in history' });
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(from(5));
  await pause(page);
  const stopped = (await year(page).textContent()) ?? '';
  const people = page.getByRole('complementary', { name: 'Population' }).locator('p').first();
  const latest = await people.textContent();

  // Back to the beginning, and forward again to exactly the same present.
  await playhead.press('Home');
  await expect(year(page)).toHaveText('Year 1');
  await expect(people).toHaveText('120');
  await expect(timeline.getByText('Watching the past')).toBeVisible();
  await playhead.press('End');
  await expect(timeline.getByText('Latest day')).toBeVisible();
  await expect(people).toHaveText(latest ?? '');

  // Dragging the playhead travels too.
  const box = await playhead.boundingBox();
  if (!box) throw new Error('The timeline has no size');
  await page.mouse.move(box.x + box.width * 0.05, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.15, box.y + 10, { steps: 4 });
  await page.mouse.up();
  await expect(year(page)).not.toHaveText('Year 1');
  await expect(year(page)).not.toHaveText(stopped);
  await expect(timeline.getByText('Watching the past')).toBeVisible();

  // A change in the past leaves the original alone.
  await page.getByRole('button', { name: 'Climate' }).click();
  await page.getByRole('slider', { name: 'Temperature' }).press('ArrowRight');
  const warmer = timeline.getByRole('button', { name: 'Watch 0.5° warmer' });
  await expect(warmer).toHaveAttribute('aria-pressed', 'true');
  await timeline.getByRole('button', { name: 'Watch Original' }).click();
  await playhead.press('End');
  await expect(year(page)).toHaveText(stopped);
  await expect(people).toHaveText(latest ?? '');

  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('World saved in this browser.')).toBeVisible();
  await page.goto('about:blank');
  await open(page, '/?still#seed=aurora');
  await page.getByRole('button', { name: 'Saved worlds' }).click();
  await page.getByRole('button', { name: `genesis ${stopped}, 2 timelines` }).click();
  await expect(warmer).toBeVisible();
  await expect(people).toHaveText(latest ?? '');
  await warmer.click();
  await expect(warmer).toHaveAttribute('aria-pressed', 'true');
  expect(problems).toEqual([]);
});

test('land can be shaped and put back', async ({ page }) => {
  const problems = await open(page, '/?still#seed=ember-coast');
  const spot = { x: 380, y: 420 };
  const place = page.getByRole('complementary', { name: 'Selected place' });
  const height = async () => {
    const text = await place.locator('dt', { hasText: 'Elevation' }).locator('+ dd').textContent();
    return Number(text?.replace(/[^\d-]/g, ''));
  };
  await map(page).click({ position: spot });
  const before = await height();

  await page.keyboard.press('g');
  const tools = page.getByRole('region', { name: 'Shape the world' });
  const undo = tools.getByRole('button', { name: 'Undo' });
  await expect(undo).toBeDisabled();
  await tools.getByRole('button', { name: 'Volcano' }).click();
  await map(page).click({ position: spot });
  await expect(undo).toBeEnabled();
  await expect.poll(height).toBeGreaterThan(before + 800);

  // A stroke of the brush is one step, however long it is.
  const volcano = await height();
  await tools.getByRole('button', { name: 'Lower' }).click();
  await page.mouse.move(spot.x - 40, spot.y);
  await page.mouse.down();
  await page.mouse.move(spot.x + 40, spot.y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(height).toBeLessThan(volcano);
  await page.keyboard.press('Control+z');
  await expect.poll(height).toBe(volcano);
  await undo.click();
  await expect.poll(height).toBe(before);
  await expect(undo).toBeDisabled();

  // Without a tool, a click looks at places again.
  await page.keyboard.press('Escape');
  await map(page).click({ position: { x: spot.x + 60, y: spot.y } });
  await expect(undo).toBeDisabled();
  expect(problems).toEqual([]);
});

test('a disaster in the past starts a timeline of its own', async ({ page }) => {
  const problems = await open(page, '/#seed=genesis&land=0.3');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(from(3));
  await pause(page);
  await page.keyboard.press('[');
  const timeline = page.getByRole('region', { name: 'Timeline' });
  await expect(timeline.getByText('Watching the past')).toBeVisible();

  await page.getByRole('button', { name: 'Shape the world' }).click();
  await page.getByRole('button', { name: 'Meteor' }).click();
  await expect(page.getByText('it starts a new timeline')).toBeVisible();
  await map(page).click({ position: { x: 640, y: 300 } });
  // The full stop sets it apart from "Most died of" among the figures.
  await expect(page.getByText(/(died|hurt|lost)\.$/)).toBeVisible();
  await expect(page.getByText('Ash and dust darken the sky.')).toBeVisible();

  await page.getByRole('button', { name: 'Close tools' }).click();
  await expect(timeline.getByRole('button', { name: 'Watch meteor' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await timeline.getByRole('button', { name: 'Watch Original' }).click();
  await expect(page.getByText('Ash and dust darken the sky.')).toBeHidden();
  expect(problems).toEqual([]);
});

test('two timelines can be compared on the same day', async ({ page }) => {
  test.slow();
  const problems = await open(page, '/#seed=genesis&land=0.3');
  const compare = page.getByRole('button', { name: 'Compare this timeline with another' });
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(from(4));
  await pause(page);
  // There is nothing to compare with yet.
  await expect(compare).toBeHidden();
  await page.keyboard.press('[');
  await expect(page.getByText('Watching the past')).toBeVisible();
  await page.getByRole('button', { name: 'Climate' }).click();
  await page.getByRole('slider', { name: 'Temperature' }).press('ArrowRight');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(from(5));
  await pause(page);
  const stopped = (await year(page).textContent()) ?? '';
  await compare.click();

  const dialog = page.getByRole('dialog', { name: 'Two timelines' });
  await expect(dialog).toBeVisible({ timeout: 120_000 });
  // Whichever stopped earlier has lived on until this day.
  await expect(dialog.getByText(`The same land in ${stopped.toLowerCase()},`)).toBeVisible();
  await expect(dialog.getByRole('columnheader')).toHaveText(['Original', '0.5° warmer']);
  await expect(dialog.getByRole('row', { name: /^People \d+ \d+$/ })).toBeVisible();

  // The same pictures, more or less of the first.
  const slider = dialog.getByRole('slider', { name: 'How much of Original is shown' });
  await expect(slider).toHaveValue('50');
  await slider.press('Home');
  await expect(slider).toHaveValue('0');
  const land = await dialog.getByRole('img', { name: /^Original/ }).getAttribute('src');
  expect(land).toMatch(/^data:image\/jpeg/);
  await dialog.getByRole('button', { name: 'Realms' }).click();
  await expect(dialog.getByRole('img', { name: /^Original/ })).not.toHaveAttribute(
    'src',
    land ?? '',
  );

  // The timeline that was being watched is still there, on the same day.
  await page.keyboard.press('Escape');
  await expect(year(page)).toHaveText(stopped);
  await expect(page.getByRole('button', { name: 'Watch 0.5° warmer' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(problems).toEqual([]);
});

test('a link leads to the same day of the same history', async ({ page, context }) => {
  test.slow();
  const problems = await open(page, '/#seed=genesis&land=0.3');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(from(3));
  await pause(page);
  await page.getByRole('button', { name: 'Shape the world' }).click();
  await page.getByRole('button', { name: 'Meteor' }).click();
  await map(page).click({ position: { x: 640, y: 300 } });
  await page.getByRole('button', { name: 'Close tools' }).click();
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(from(5));
  await pause(page);
  const stopped = (await year(page).textContent()) ?? '';
  await page.getByRole('radio', { name: 'Realms' }).click();

  await page.getByRole('button', { name: 'Share' }).click();
  const link = page.getByRole('dialog', { name: 'Share' }).getByLabel('Link to this day');
  const address = await link.inputValue();
  expect(address.length).toBeLessThan(300);

  // Somebody else opens it. The engine compares fingerprints on arrival.
  const visitor = await context.newPage();
  const theirs = await open(visitor, address.slice(address.indexOf('/#')));
  await expect(visitor.getByText('Everything is as it was, to the last digit.')).toBeVisible({
    timeout: 120_000,
  });
  await expect(year(visitor)).toHaveText(stopped);
  await expect(visitor.getByRole('radio', { name: 'Realms' })).toBeChecked();

  // A day without a fingerprint can be written by hand.
  await visitor.goto('/#seed=genesis&land=0.3&day=40');
  await expect(visitor.getByText('You are there.', { exact: true })).toBeVisible({
    timeout: 60_000,
  });

  // On the way to a day that is far off, one may stop anywhere.
  await visitor.goto('/#seed=genesis&land=0.3&day=70000');
  await expect(visitor.getByRole('progressbar', { name: 'Way to the day' })).toBeVisible({
    timeout: 60_000,
  });
  await visitor.getByRole('button', { name: 'Stop here' }).click();
  await expect(visitor.getByText('Latest day')).toBeVisible();
  expect([...problems, ...theirs]).toEqual([]);
});

test('a film can be made of a timeline', async ({ page }) => {
  // It shares the machine with a test that keeps every core busy. Below, a film
  // that gets stuck is noticed long before this.
  test.setTimeout(600_000);
  const problems = await open(page, '/#seed=genesis&land=0.3');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(from(2));
  await pause(page);
  const stopped = (await year(page).textContent()) ?? '';
  const film = page.waitForEvent('download', { timeout: 0 });
  await page.getByRole('button', { name: 'Make a film of this timeline' }).click();
  const progress = page.getByRole('progressbar', { name: 'Film' });
  await expect(progress).toBeVisible();
  // Over a hundred pictures take a while without a graphics card. That is fine
  // as long as there are always more of them.
  for (let before: string | null = null; await progress.isVisible(); ) {
    await expect
      .poll(async () => {
        const all = await progress.evaluateAll((bars) => bars.map((bar) => bar.ariaValueNow));
        return all[0] ?? 'done';
      })
      .not.toBe(before);
    before = await progress.evaluateAll((bars) => bars[0]?.ariaValueNow ?? 'done');
  }
  const file = await film;
  expect(file.suggestedFilename()).toBe('genesis-genesis.webm');
  const bytes = await readFile(await file.path());
  // It has to play, and to last as long as it says.
  const played = await page.evaluate(async (source) => {
    const video = document.createElement('video');
    video.src = `data:video/webm;base64,${source}`;
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new Error(video.error?.message));
    });
    video.currentTime = video.duration * 0.9;
    await new Promise((resolve) => {
      video.onseeked = resolve;
    });
    return { width: video.videoWidth, duration: video.duration };
  }, bytes.toString('base64'));
  expect(played.width).toBe(1280);
  expect(played.duration).toBeGreaterThan(1);
  await expect(year(page)).toHaveText(stopped);
  expect(problems).toEqual([]);
});

test('a book can be written about a timeline', async ({ page }) => {
  test.slow();
  const problems = await open(page, '/#seed=ember-coast');
  await page.getByRole('radio', { name: '1 year a second' }).click();
  await expect(year(page)).toHaveText(from(3));
  await pause(page);
  const stopped = (await year(page).textContent()) ?? '';
  await page.getByRole('button', { name: 'Write a book about this timeline' }).click();

  const dialog = page.getByRole('dialog', { name: 'Book' });
  await expect(dialog).toBeVisible({ timeout: 120_000 });
  const pages = dialog.frameLocator('iframe');
  await expect(pages.getByRole('heading', { name: 'A history of ember-coast' })).toBeVisible();
  await expect(
    pages.getByText(/^At the end of the first year, \d+ people were alive\./),
  ).toBeVisible();
  await expect(pages.getByRole('heading', { name: /^One of them: / })).toBeVisible();
  // The pictures are in the book itself, and they are pictures.
  const wide = await pages
    .locator('header img')
    .evaluate((image: HTMLImageElement) => image.naturalWidth);
  expect(wide).toBeGreaterThan(300);

  const file = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Save as a file' }).click();
  expect((await file).suggestedFilename()).toBe('genesis-ember-coast-history.html');
  expect(await readFile(await (await file).path(), 'utf8')).not.toMatch(/<script|src="http/);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(year(page)).toHaveText(stopped);
  // The book holds no scripts, as checked above. When Playwright records a
  // trace it puts one of its own into every frame, and this frame refuses it.
  const refused = /^Blocked script execution in 'about:srcdoc'/;
  expect(problems.filter((problem) => !refused.test(problem))).toEqual([]);
});

test('a family can be followed through its generations and seen on the map', async ({ page }) => {
  const problems = await open(page, '/#seed=ember-coast');
  await page.getByRole('button', { name: 'Meet someone' }).click();
  const person = page.getByRole('complementary', { name: 'Selected person' });
  await person.getByRole('button', { name: 'Family tree' }).click();
  const tree = page.getByRole('dialog', { name: 'Family tree' });
  const name = tree.getByRole('heading', { level: 3 });
  await expect(name).toBeVisible();

  // Down to a child, unless this is one, and up again.
  const parents = tree.getByRole('list', { name: 'Parents' });
  if (!(await parents.isVisible())) {
    await tree.getByRole('list', { name: 'Children' }).getByRole('button').first().click();
  }
  const parent = parents.getByRole('button').first();
  const parentName = (await parent.locator('strong').textContent()) ?? '';
  await parent.click();
  await expect(name).toHaveText(parentName);
  await expect(tree.getByText(/descended from them\. \d+ (is|are) alive/)).toBeVisible();

  await tree.getByRole('button', { name: 'Show descendants on the map' }).click();
  await expect(tree).toBeHidden();
  const banner = page.getByRole('region', { name: 'Family on the map' });
  await expect(banner).toContainText(`Descendants of ${parentName}.`);
  await banner.getByRole('button', { name: 'Tree' }).click();
  await expect(name).toHaveText(parentName);
  // The first Escape closes the tree, the second lets everybody look alike.
  await page.keyboard.press('Escape');
  await expect(tree).toBeHidden();
  await expect(banner).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(banner).toBeHidden();
  expect(problems).toEqual([]);
});

test('languages can be seen on the map and compared', async ({ page }) => {
  const problems = await open(page, '/#seed=ember-coast');
  // The first bands come from far apart, and each brings its own words.
  await page.getByRole('radio', { name: 'Languages' }).click();
  const legend = page.getByRole('region', { name: 'Languages spoken' });
  await expect(legend.getByRole('listitem').first()).toContainText('%');
  await legend.getByRole('button', { name: 'Compare' }).click();

  const table = page.getByRole('dialog', { name: 'Languages' });
  await expect(table.getByRole('columnheader', { name: 'water' })).toBeVisible();
  await expect(table.getByRole('img', { name: 'How the languages may be related' })).toBeVisible();
  await table.getByRole('rowheader').first().getByRole('button').click();
  await expect(table).toBeHidden();
  await expect(page.getByRole('radio', { name: 'Languages' })).toBeChecked();

  await page.getByRole('button', { name: 'Meet someone' }).click();
  const person = page.getByRole('complementary', { name: 'Selected person' });
  await expect(person.getByRole('heading', { name: 'Speech' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('a question can be put to many worlds, and one of them visited', async ({ page }) => {
  test.setTimeout(240_000);
  const problems = await open(page, '/#seed=ember-coast');
  await pause(page);
  await page.getByRole('button', { name: 'Experiments' }).click();
  const lab = page.getByRole('dialog', { name: 'Experiments' });
  await lab.getByRole('button', { name: 'Does a plague leave a mark?' }).click();
  await expect(lab.getByText(/a plague breaks out where most people live/)).toBeVisible();
  await lab.getByRole('button', { name: 'Run' }).click();
  await expect(lab.getByRole('progressbar', { name: 'Experiment' })).toBeVisible();

  // It goes on while nobody looks.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Experiments' })).toHaveText(/\d+%/);
  await page.getByRole('button', { name: 'Experiments' }).click();
  await expect(lab.getByRole('img', { name: /^People over 60 years/ })).toBeVisible({
    timeout: 200_000,
  });
  await lab.getByRole('button', { name: 'Stop' }).click();
  await expect(lab.getByText(/^Stopped after \d+ of 12 worlds/)).toBeVisible();

  await lab.getByRole('button', { name: 'Show table' }).click();
  await lab
    .getByRole('button', { name: /^Go to trial-\d+, Plague$/ })
    .first()
    .click();
  await expect(page.getByRole('banner').getByText(/^trial-\d+$/)).toBeVisible();
  await expect(year(page)).toHaveText('Year 61');
  expect(problems).toEqual([]);
});
