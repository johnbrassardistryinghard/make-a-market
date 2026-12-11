/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages serves the site from /make-a-market/.
  base: '/make-a-market/',
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // The simulation tests play thousands of seeded rounds; CI runners are slower.
    testTimeout: 60_000,
  },
});
