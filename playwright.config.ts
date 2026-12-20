import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://127.0.0.1:3217'

export default defineConfig({
  testDir: './scripts/landing',
  outputDir: './out/landing-tests',
  use: { baseURL, reducedMotion: 'reduce' },
  webServer: {
    command: 'node bin/chess-engine.mjs --hostname 127.0.0.1 --port 3217',
    url: baseURL,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['iPhone 13'] } },
  ],
})
