import { defineConfig } from 'vitest/config';

/** Runs whole histories in the real engine, so it is not one of the unit tests. */
export default defineConfig({
  test: { include: ['apps/web/src/links.check.ts'], testTimeout: 180_000 },
});
