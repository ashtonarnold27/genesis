import { expect, type Page } from '@playwright/test';

export async function open(page: Page, address: string) {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  await page.goto(address);
  await expect(page.getByRole('region', { name: 'Map layers' })).toBeVisible();
  return problems;
}

export const map = (page: Page) => page.getByRole('application');
export const year = (page: Page) =>
  page.getByRole('region', { name: 'Time' }).getByText(/^Year \d+$/);

// A slow machine may not see every year go by, so tests wait for "at least".
export const from = (first: number) => new RegExp(`^Year ([${first}-9]|\\d{2,})$`);

/** Stops time. Days already under way still arrive after the click. */
export async function pause(page: Page) {
  const time = page.getByRole('region', { name: 'Time', exact: true });
  await page.getByRole('button', { name: 'Pause' }).click();
  let before: string | null;
  do {
    before = await time.textContent();
    await page.waitForTimeout(500);
  } while ((await time.textContent()) !== before);
}
