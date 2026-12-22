import { defineConfig } from 'vitest/config'

// Logic and server-rendered component tests run without a browser or live database.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
