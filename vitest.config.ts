import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const root = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // tsconfig maps `@/*` to the repo root, so components live at `@/components`; app code
      // imports them that way, and route tests import app code.
      { find: '@/components', replacement: root('./components') },
      { find: '@', replacement: root('./src') },
    ],
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
