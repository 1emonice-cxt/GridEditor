import { defineConfig, devices } from '@playwright/test';

const externalBase = process.env.PW_BASE_URL;
const localBase = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: externalBase ?? localBase,
    headless: true,
    viewport: { width: 1600, height: 1000 },
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'edge',
      use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: { width: 1600, height: 1000 } },
    },
  ],
  // 设置 PW_BASE_URL 时复用已启动的服务器（例如 vite preview 生产构建），不再启动开发服务器
  webServer: externalBase
    ? undefined
    : {
        command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
        url: localBase,
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
