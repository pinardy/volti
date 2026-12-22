import { defineConfig } from 'vitest/config';

// Logic that needs no browser. What a browser has to show is in tests/e2e.
export default defineConfig({ test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' } });
