import { test, expect, type Page } from "@playwright/test";

const recordVoices = (page: Page) =>
  page.addInitScript(() => {
    const counter = window as unknown as { __voices: number };
    counter.__voices = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      counter.__voices += 1;
      return start.apply(this, args);
    };
  });

const voices = (page: Page) =>
  page.evaluate(() => (window as unknown as { __voices: number }).__voices);

// A click cue is cut off when the link unloads the page, so it must sound on
// the way down, before the navigation starts.
test("nav links sound on press, before the page unloads", async ({ page }) => {
  await recordVoices(page);
  await page.goto("/articles", { waitUntil: "networkidle" });
  expect(await voices(page)).toBe(0);

  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "About" })
    .hover();
  await page.mouse.down();

  await expect.poll(() => voices(page)).toBeGreaterThan(0);
  await expect(page).toHaveURL(/\/articles\/?$/);
});

test("typing in the article search sounds", async ({ page }) => {
  await recordVoices(page);
  await page.goto("/articles", { waitUntil: "networkidle" });
  await page.getByRole("searchbox", { name: "Search articles" }).press("a");
  await expect.poll(() => voices(page)).toBeGreaterThan(0);
});
