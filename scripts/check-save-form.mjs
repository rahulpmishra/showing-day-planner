// Browser check of the save form: quick taps send one save, and a rejected save keeps what was typed.
// Usage: BASE_URL=http://localhost:3000 node scripts/check-save-form.mjs
// Needs Microsoft Edge or Chrome installed (set BROWSER=chrome for Chrome). Nothing is saved:
// the browser's POST to /api/showings is answered here with a 422 and never reaches the server.
import { chromium } from "playwright-core";

const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ADDRESS = "12 Example Street, Toronto";

let failed = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? `  (${detail})` : ""}`);
  if (!ok) failed++;
}

const browser = await chromium.launch({ channel: process.env.BROWSER ?? "msedge" });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

let posts = 0;
await page.route("**/api/showings", async (route) => {
  if (route.request().method() !== "POST") return route.continue();
  posts++;
  await new Promise((r) => setTimeout(r, 1000)); // a slow network, so the taps land while the save is in flight
  await route.fulfill({
    status: 422,
    contentType: "application/json",
    body: JSON.stringify({
      error: {
        code: "validation_failed",
        message: "Some fields need fixing.",
        details: [{ field: "agent_name", message: "Enter your name." }],
      },
    }),
  });
});

await page.goto(`${base}/`);
await page.locator("button.slot").first().click();
await page.getByLabel("Property address").fill(ADDRESS);
await page.getByLabel("Your name").fill("Check script");

// Three quick taps on Save.
const save = page.getByRole("button", { name: "Save showing" });
await save.click();
await save.click({ force: true, timeout: 500 }).catch(() => {}); // force: tap it even if it's disabled
await save.click({ force: true, timeout: 500 }).catch(() => {});

await page.getByText("Enter your name.").waitFor({ timeout: 10_000 });
check("three quick taps send one save", posts === 1, `${posts} POSTs`);
const address = await page.getByLabel("Property address").inputValue();
check("a rejected save keeps the typed address", address === ADDRESS, `address box holds "${address}"`);

await browser.close();
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
