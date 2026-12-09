import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["html", { open: "never" }], ["list"]] : "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "bun run dev",
    cwd: "../..",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      API_PORT: process.env.API_PORT ?? "8787",
      DATABASE_URL: process.env.DATABASE_URL ?? "mysql://root:root@localhost:3306/maranatha",
      ADMIN_PASSWORD: process.env.ADMIN_PASSWORD ?? "admin123",
      ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET ?? "ganti-dengan-string-acak-panjang",
      SHIPPING_FLAT_FEE: process.env.SHIPPING_FLAT_FEE ?? "15000",
      BANK_NAME: process.env.BANK_NAME ?? "BCA",
      BANK_ACCOUNT_NUMBER: process.env.BANK_ACCOUNT_NUMBER ?? "1234567890",
      BANK_ACCOUNT_HOLDER: process.env.BANK_ACCOUNT_HOLDER ?? "PT Maranatha",
      S3_BUCKET: process.env.S3_BUCKET ?? "maranatha",
      S3_REGION: process.env.S3_REGION ?? "us-east-1",
      S3_ENDPOINT: process.env.S3_ENDPOINT ?? "http://localhost:9000",
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID ?? "minioadmin",
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY ?? "minioadmin",
      S3_PUBLIC_BASE_URL: process.env.S3_PUBLIC_BASE_URL ?? "http://localhost:9000/maranatha",
      API_INTERNAL_URL: process.env.API_INTERNAL_URL ?? "http://localhost:8787",
    },
  },
});
