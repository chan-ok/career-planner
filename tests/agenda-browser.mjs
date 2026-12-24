import assert from "node:assert/strict";

// Call on the application calendar with at least one public holiday in view.
export async function checkAgendaWidths(page) {
  const initial = page.viewportSize();
  const date = page.locator(".calendar-layout .day:has(em.holiday)").first();
  await date.waitFor();
  const name = date.locator("em.holiday").first();
  const marker = date.locator(".day-holiday");
  const selected = page.locator(".calendar-layout .day[aria-pressed=true]");
  const current = await selected.getAttribute("aria-label");
  try {
    for (const width of [650, 655, 660, 661]) {
      await page.setViewportSize({ width, height: initial.height });
      const compact = width <= 660;
      assert.equal(
        await name.isVisible(),
        !compact,
        "holiday name at " + width,
      );
      assert.equal(
        await marker.isVisible(),
        compact,
        "holiday dot at " + width,
      );
      if (compact) {
        const box = await marker.boundingBox();
        assert.equal(box.width, 5);
        assert.equal(box.height, 5);
        assert.equal(
          await page.locator(".calendar-layout .day em:visible").count(),
          0,
        );
      } else {
        const box = await name.boundingBox();
        assert.ok(box.width > 5 && box.height > 5);
        assert.notEqual(
          await name.evaluate((el) => getComputedStyle(el).color),
          "rgba(0, 0, 0, 0)",
        );
      }
      assert.equal(await selected.getAttribute("aria-label"), current);
      assert.ok(
        (await date.getAttribute("aria-description")).includes(
          await name.textContent(),
        ),
      );
      assert.ok(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
      if (width === 655) {
        await page.screenshot({
          path: ".wrangler/holiday-655.png",
          fullPage: true,
        });
      }
    }
  } finally {
    await page.setViewportSize(initial);
  }
}
