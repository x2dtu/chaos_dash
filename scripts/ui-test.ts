// Browser UI test against a running server, using the installed Google Chrome (no browser download).
// Plays a full match as the host against AI players and checks the screens along the way.
// Usage: npm start (in another terminal), then: npm run ui-test [-- url] [--headed]
// Screenshots go to ./ui-test-output/. Set CHROME_PATH to use a different Chrome/Chromium binary.
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright-core";
import { getTrack, layoutTrack } from "../src/game/tracks";

const args = process.argv.slice(2);
const url = args.find((a) => !a.startsWith("--")) ?? "http://127.0.0.1:3000";
const headed = args.includes("--headed");
const OUT = "ui-test-output";
mkdirSync(OUT, { recursive: true });

const results: [string, boolean, string?][] = [];
const check = (name: string, ok: boolean, detail?: string) => {
  results.push([name, ok, detail]);
  console.log(`  ${ok ? "✓" : "✗"} ${name}${detail && !ok ? ` (${detail})` : ""}`);
};
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}.png` });

/** Click whatever the human player is being asked to do. */
async function actIfAsked(page: Page) {
  const card = page.locator(".racer-card.clickable").first();
  if (await card.count()) return card.click({ timeout: 1500 }).catch(() => {});
  const opt = page.locator(".ask:not(.callout):not(.waiting) .ask-options button").first();
  if (await opt.count()) return opt.click({ timeout: 1500 }).catch(() => {});
  const cont = page.locator(".overlay-card button.primary:not([disabled])");
  if (await cont.count()) return cont.click({ timeout: 1500 }).catch(() => {});
}

async function main() {
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, headless: !headed } : { channel: "chrome", headless: !headed },
  );
  const errors: string[] = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  // ---------- home + lobby ----------
  await page.goto(url);
  await page.fill("input", "Tester");
  await page.click("text=Create a room");
  await page.waitForSelector("text=Add AI racer");
  const lobby = await page.locator(".lobby .card").boundingBox();
  const vw = page.viewportSize()!.width;
  check("lobby card is centered", !!lobby && Math.abs(lobby.x + lobby.width / 2 - vw / 2) < 4 && lobby.width < vw * 0.8);
  check("Tag Team mode is off by default", !(await page.locator("label.check", { hasText: "Tag Team" }).locator("input").isChecked()));
  check("Slow AI is on by default", await page.locator("label.check", { hasText: "Slow AI" }).locator("input").isChecked());
  for (let i = 0; i < 3; i++) await page.click("text=Add AI racer");
  await shot(page, "1-lobby");

  // ---------- draft ----------
  await page.click("text=Start the draft");
  await page.waitForSelector(".racer-card");
  check("draft shows 8 racer cards for 4 players", (await page.locator(".racer-card").count()) === 8);
  await shot(page, "2-draft");

  // Speed up the rest of the run, and check the toggle works mid-game.
  await page.click("button.pace");
  await page.waitForFunction(() => document.querySelector("button.pace")?.textContent?.includes("off"), null, { timeout: 5000 }).catch(() => {});
  check("host can turn Slow AI off mid-game", (await page.locator("button.pace").innerText()).includes("off"));

  // ---------- race ----------
  for (let i = 0; i < 300 && !(await page.locator(".board").count()); i++) {
    await actIfAsked(page);
    await page.waitForTimeout(150);
  }
  await page.waitForSelector(".board", { timeout: 60_000 });
  const intro = await page.waitForSelector(".intro-overlay", { timeout: 10_000 }).catch(() => null);
  check("a lineup intro plays at the start of the race", !!intro);
  if (intro) {
    await page.waitForTimeout(2500);
    await shot(page, "3a-intro");
    check("the intro shows one card per racer", (await page.locator(".intro-racer").count()) === 4);
    await page.waitForSelector(".intro-overlay", { state: "detached", timeout: 15_000 }).catch(() => {});
    check("the intro goes away on its own", (await page.locator(".intro-overlay").count()) === 0);
  }
  const track = getTrack("fern-gully");
  const layout = layoutTrack(track);
  check("board has every space plus the finish", (await page.locator(".board .cell").count()) === track.length + 1);

  // Arrows point along the direction of travel (opposite for backward arrows).
  const arrowCells = Object.entries(track.spaces).filter(([, f]) => "arrow" in f);
  let arrowsOk = true;
  for (const [sp, f] of arrowCells) {
    const i = Number(sp);
    const here = layout.cells[i];
    const next = layout.cells[i + 1] ?? layout.finish;
    let [dx, dy] = [next.x - here.x, next.y - here.y];
    if (Number(f.arrow) < 0) [dx, dy] = [-dx, -dy];
    const glyph = dx > 0 ? "➡" : dx < 0 ? "⬅" : dy > 0 ? "⬇" : "⬆";
    const icon = await page.locator(".board .cell").nth(i).locator(".cell-icon").innerText();
    if (!icon.startsWith(glyph)) arrowsOk = false;
  }
  check("arrows point along the direction of travel", arrowsOk);
  await shot(page, "3-race");

  // Play until we've seen a power callout; check its outline and the fixed-title scrolling box.
  let callout = false;
  for (let i = 0; i < 600 && !callout; i++) {
    if (await page.locator(".callout .ask-body").count()) {
      callout = true;
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => {
        const box = document.querySelector(".callout") as HTMLElement;
        const body = box.querySelector(".ask-body") as HTMLElement;
        const head = box.querySelector(".callout-head") as HTMLElement;
        const color = getComputedStyle(box).borderTopColor;
        (box.querySelector(".callout-rule") as HTMLElement).textContent = "long rule text ".repeat(60);
        const top = head.getBoundingClientRect().top;
        body.scrollTop = body.scrollHeight;
        return {
          color,
          scrolls: body.scrollTop > 0,
          titleFixed: head.getBoundingClientRect().top === top,
          hiddenBar: body.offsetWidth - body.clientWidth === 0,
          inside: box.getBoundingClientRect().bottom <= (box.closest(".center") ?? document.body).getBoundingClientRect().bottom + 1,
        };
      });
      await shot(page, "4-callout");
      check("callout outline uses a player color (not the default orange)", m.color !== "rgb(255, 138, 61)", m.color);
      check("long callout text scrolls under a fixed title, scrollbar hidden", m.scrolls && m.titleFixed && m.hiddenBar, JSON.stringify(m));
      check("callout stays inside the board", m.inside);
    } else {
      await actIfAsked(page);
      await page.waitForTimeout(120);
    }
  }
  check("a power callout appeared", callout);

  // ---------- to the end ----------
  let sawBreakdown = false;
  for (let i = 0; i < 4000 && !(await page.locator("text=Rematch").count()); i++) {
    if (!sawBreakdown && (await page.locator(".overlay-card .points-table").count())) {
      sawBreakdown = true;
      const rows = await page.locator(".overlay-card .points-table tbody tr").count();
      check("race results show a points breakdown row per player", rows === 4, `${rows} rows`);
      await shot(page, "4b-results");
    }
    await actIfAsked(page);
    await page.waitForTimeout(100);
  }
  check("a race results screen appeared", sawBreakdown);
  check("match reaches the final results with a Rematch button", (await page.locator("text=Rematch").count()) > 0);
  check("final results show a points breakdown for each race", (await page.locator(".done .points-table").count()) === 2);
  await shot(page, "5-done");

  // ---------- phone layout ----------
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  phone.on("pageerror", (e) => errors.push(String(e)));
  await phone.goto(url);
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check("home page fits a phone screen (no sideways scroll)", overflow <= 1, `${overflow}px`);
  await shot(phone, "6-phone-home");

  check("no browser console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
  await browser.close();

  const failed = results.filter(([, ok]) => !ok).length;
  console.log(`\n${results.length - failed}/${results.length} UI checks passed. Screenshots in ${OUT}/`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error("FAIL:", e);
  process.exit(1);
});
