import { test, expect, type Locator, type Page } from "@playwright/test";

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

const expectSoundOnPress = async (page: Page, link: Locator) => {
  await recordVoices(page);
  await page.goto("/articles", { waitUntil: "networkidle" });
  expect(await voices(page)).toBe(0);

  await link.hover();
  await page.mouse.down();

  await expect.poll(() => voices(page)).toBeGreaterThan(0);
  await expect(page).toHaveURL(/\/articles\/?$/);
};

// A click cue is cut off when the link unloads the page, so it must sound on
// the way down, before the navigation starts.
test("nav links sound on press, before the page unloads", async ({ page }) => {
  await expectSoundOnPress(
    page,
    page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "About" }),
  );
});

test("the logo link sounds on press, before the page unloads", async ({
  page,
}) => {
  await expectSoundOnPress(
    page,
    page.getByRole("link", { name: "Andrew Gilliland - Home" }),
  );
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("the menu button sounds when it opens and closes the menu", async ({
    page,
  }) => {
    await recordVoices(page);
    await page.goto("/articles", { waitUntil: "networkidle" });
    const toggle = page.getByRole("button", { name: "Toggle menu" });

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const afterOpening = await voices(page);
    expect(afterOpening).toBeGreaterThan(0);

    // Foley ignores a repeat of the same cue within 60ms.
    await page.waitForTimeout(100);
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(await voices(page)).toBeGreaterThan(afterOpening);
  });

  test("menu links sound on press", async ({ page }) => {
    await recordVoices(page);
    await page.goto("/articles", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Toggle menu" }).click();
    const link = page.locator("#mobile-menu").getByRole("link", {
      name: "About",
    });
    // hover() waits for the slide-down transition to settle.
    await link.hover();
    const beforePress = await voices(page);
    await page.mouse.down();
    await expect.poll(() => voices(page)).toBeGreaterThan(beforePress);
  });
});

test("typing in the article search sounds", async ({ page }) => {
  await recordVoices(page);
  await page.goto("/articles", { waitUntil: "networkidle" });
  await page.getByRole("searchbox", { name: "Search articles" }).press("a");
  await expect.poll(() => voices(page)).toBeGreaterThan(0);
});
