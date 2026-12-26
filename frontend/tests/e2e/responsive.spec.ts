import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const ROUTES = [
  { path: "/", slug: "dashboard", heading: "We Make Natural Hindi, Hinglish & English Speech." },
  { path: "/tts", slug: "tts", heading: "Text to Speech Studio" },
  { path: "/stt", slug: "stt", heading: "Voice to Text" },
  { path: "/voices", slug: "voices", heading: "Voice Library" },
  { path: "/dubbing", slug: "dubbing", heading: "Dubbing Workspace" },
  { path: "/projects", slug: "projects", heading: "My Projects" },
  { path: "/history", slug: "history", heading: "Audio History" },
  { path: "/settings", slug: "settings", heading: "Settings & Compatibility" },
];

const SCREENSHOT_ROOT = path.resolve(process.cwd(), "test-results", "responsive");

test.describe("UI Responsiveness & Layout Audit", () => {
  for (const route of ROUTES) {
    test(`renders cleanly without overflow on ${route.slug}`, async ({ page }, testInfo) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const failedRequests: string[] = [];

      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));
      page.on("response", (res) => {
        if (res.status() >= 400 && !res.url().includes("favicon")) {
          failedRequests.push(`${res.status()} ${res.url()}`);
        }
      });

      const response = await page.goto(route.path, { waitUntil: "networkidle" });
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { name: route.heading })).toBeVisible();

      // Wait briefly for React Query API data to settle
      await page.waitForTimeout(300);

      const viewport = page.viewportSize()!;
      const isCompact = viewport.width < 1024;

      // Verify persistent sidebar vs mobile header toggle
      const openNavBtn = page.getByRole("button", { name: "Open navigation" });
      const desktopSidebar = page.locator("aside").first();
      if (isCompact) {
        await expect(openNavBtn).toBeVisible();
        await expect(desktopSidebar).toBeHidden();
      } else {
        await expect(openNavBtn).toBeHidden();
        await expect(desktopSidebar).toBeVisible();
      }

      // Check true scrollWidth + per-element bounding box clipping (catches overflow masked by overflow-x: hidden)
      const layoutAudit = await page.evaluate(() => {
        const vw = window.innerWidth;
        const docOverflow = document.documentElement.scrollWidth - vw;
        const main = document.querySelector("main");
        const mainOverflow = main ? main.scrollWidth - main.clientWidth : 0;

        const clipped: string[] = [];
        const nodes = document.querySelectorAll(
          "main h1, main h2, main h3, main button, main a, main input, main select, main textarea, main dl, main .rounded-xl"
        );
        for (const el of nodes) {
          const style = window.getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
            continue;
          }
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.right > vw + 3 || rect.left < -3) {
            const label = (el.textContent || el.getAttribute("aria-label") || el.tagName)
              .trim()
              .replace(/\s+/g, " ")
              .slice(0, 48);
            clipped.push(
              `${el.tagName.toLowerCase()}("${label}") left=${Math.round(rect.left)} right=${Math.round(rect.right)} vw=${vw}`
            );
          }
        }
        return { vw, docOverflow, mainOverflow, clipped: clipped.slice(0, 12) };
      });

      // Capture full-page screenshot BEFORE assertions so visual review is always available
      const projectDir = path.join(SCREENSHOT_ROOT, testInfo.project.name);
      fs.mkdirSync(projectDir, { recursive: true });
      await page.screenshot({
        path: path.join(projectDir, `${route.slug}.png`),
        fullPage: true,
      });

      expect(consoleErrors, `Console errors on ${route.path}: ${consoleErrors.join(" | ")}`).toEqual([]);
      expect(pageErrors, `Page errors on ${route.path}: ${pageErrors.join(" | ")}`).toEqual([]);
      expect(failedRequests, `Failed HTTP requests on ${route.path}: ${failedRequests.join(" | ")}`).toEqual([]);
      expect(layoutAudit.docOverflow, `Document horizontal overflow on ${route.path} (${viewport.width}px)`).toBeLessThanOrEqual(1);
      expect(layoutAudit.mainOverflow, `Main container horizontal overflow on ${route.path} (${viewport.width}px)`).toBeLessThanOrEqual(2);
      expect(layoutAudit.clipped, `Elements clipped past viewport edge on ${route.path} (${viewport.width}px)`).toEqual([]);
    });
  }

  test("mobile and tablet navigation drawer opens and closes cleanly", async ({ page }, testInfo) => {
    const viewport = page.viewportSize()!;
    test.skip(viewport.width >= 1024, "Drawer is only used below lg (1024px) breakpoint.");

    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Open navigation" }).click();
    await expect(page.getByRole("button", { name: "Close navigation", exact: true })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Text to Speech" })
    ).toBeVisible();

    const projectDir = path.join(SCREENSHOT_ROOT, testInfo.project.name);
    fs.mkdirSync(projectDir, { recursive: true });
    await page.screenshot({ path: path.join(projectDir, "drawer_open.png") });

    await page.getByRole("button", { name: "Close navigation", exact: true }).click();
    await expect(page.getByRole("button", { name: "Close navigation", exact: true })).toBeHidden();
  });

  test("tts preview card renders cleanly across breakpoints", async ({ page }, testInfo) => {
    await page.goto("/tts", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Preview Text & Chunks" }).click();
    await expect(page.getByText(/Preprocessing & Chunk Preview/)).toBeVisible();

    const vw = page.viewportSize()!.width;
    const mainOverflow = await page.evaluate(() => {
      const main = document.querySelector("main");
      return main ? main.scrollWidth - main.clientWidth : 0;
    });
    expect(mainOverflow, `TTS preview overflow at ${vw}px`).toBeLessThanOrEqual(2);

    const projectDir = path.join(SCREENSHOT_ROOT, testInfo.project.name);
    fs.mkdirSync(projectDir, { recursive: true });
    await page.screenshot({
      path: path.join(projectDir, "tts_preview.png"),
      fullPage: true,
    });
  });
});
