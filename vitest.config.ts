import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // react() is typed against Vite's own nested copy of `vite` (npm can hoist
  // two copies), which trips up structural type-checking here even though it
  // works fine at runtime.
  plugins: [react() as any],
  define: { __APP_VERSAO__: JSON.stringify('teste'), __APP_BUILD__: JSON.stringify('01/01/2026') },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'server/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
