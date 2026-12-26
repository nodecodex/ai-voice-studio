import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

function resolveChromiumExecutable(): string | undefined {
  if (process.env.PW_EXECUTABLE_PATH && fs.existsSync(process.env.PW_EXECUTABLE_PATH)) {
    return process.env.PW_EXECUTABLE_PATH;
  }
  const cacheRoot =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === "win32"
      ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "ms-playwright")
      : path.join(os.homedir(), ".cache", "ms-playwright"));

  if (!fs.existsSync(cacheRoot)) return undefined;
  const candidates = fs
    .readdirSync(cacheRoot)
    .filter((entry) => entry.startsWith("chromium-"))
    .sort()
    .reverse();

  for (const dir of candidates) {
    const exe =
      process.platform === "win32"
        ? path.join(cacheRoot, dir, "chrome-win64", "chrome.exe")
        : process.platform === "darwin"
        ? path.join(cacheRoot, dir, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium")
        : path.join(cacheRoot, dir, "chrome-linux", "chrome");
    if (fs.existsSync(exe)) return exe;
  }
  return undefined;
}

const cachedExecutable = resolveChromiumExecutable();

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: cachedExecutable ? { executablePath: cachedExecutable } : undefined,
  },
  projects: [
    {
      name: "desktop",
      use: { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false },
    },
    {
      name: "laptop",
      use: { viewport: { width: 1280, height: 720 }, hasTouch: false, isMobile: false },
    },
    {
      name: "tablet",
      use: { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: false },
    },
    {
      name: "mobile",
      use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    },
  ],
});
