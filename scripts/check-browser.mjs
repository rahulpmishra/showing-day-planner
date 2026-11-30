// Checks in a real browser that unit tests can't reach: the save form, blocked site storage,
// and a tab that comes back after a while.
// Usage: BASE_URL=http://localhost:3000 node scripts/check-browser.mjs
// Needs Microsoft Edge or Chrome installed (set BROWSER=chrome for Chrome). Nothing is saved:
// the save form's POST to /api/showings is answered here with a 422 and never reaches the server.
import { chromium } from "playwright-core";

const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ADDRESS = "12 Example Street, Toronto";

let failed = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? `  (${detail})` : ""}`);
  if (!ok) failed++;
}

const browser = await chromium.launch({ channel: process.env.BROWSER ?? "msedge" });
// Every page refuses any request that could change data (anything but GET and HEAD), unless a check below
// answers it itself. So a save the script fails to intercept can never reach the real database.
async function newPage() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route("**/*", (route) => {
    const method = route.request().method();
    if (method === "GET" || method === "HEAD") return route.continue();
    return route.abort();
  });
  return page;
}

// Pretend the tab went to the background and came back 11 minutes later.
async function leaveAndComeBack(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.evaluate(() => {
    const realNow = Date.now;
    Date.now = () => realNow() + 11 * 60_000;
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(3000);
}

// --- 1. The save form: quick taps send one save, and a rejected save keeps what was typed.
{
  const page = await newPage();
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

  const save = page.getByRole("button", { name: "Save showing" });
  await save.click();
  await save.click({ force: true, timeout: 500 }).catch(() => {}); // force: tap it even if it's disabled
  await save.click({ force: true, timeout: 500 }).catch(() => {});

  await page.getByText("Enter your name.").waitFor({ timeout: 10_000 });
  check("three quick taps send one save", posts === 1, `${posts} POSTs`);
  const address = await page.getByLabel("Property address").inputValue();
  check("a rejected save keeps the typed address", address === ADDRESS, `address box holds "${address}"`);
  await page.close();
}

// --- 2. Site storage blocked (some privacy settings make localStorage throw).
{
  const page = await newPage();
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/`);
  const slots = await page.locator("button.slot").first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
  check("with site storage blocked the week still loads", slots && errors.length === 0, errors[0] ?? "no slots on the page");
  if (slots) {
    await page.getByRole("button", { name: "Mississauga" }).click();
    const picked = await page.getByRole("button", { name: "Mississauga", pressed: true }).count();
    check("with site storage blocked a city can still be picked", picked === 1 && errors.length === 0, errors[0] ?? "");
  }
  await page.close();
}

// --- 3. A tab that comes back after a while loads fresh data.
{
  const page = await newPage();
  let forecasts = 0;
  let lists = 0;
  page.on("request", (r) => {
    if (r.url().includes("/api/forecast")) forecasts++;
    if (r.url().includes("/api/showings") && r.method() === "GET") lists++;
  });
  await page.goto(`${base}/`);
  await page.locator("button.slot").first().waitFor({ timeout: 15_000 });
  await page.evaluate(() => {
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });
  await page.waitForTimeout(2000);
  check("a quick switch away and back does not reload", forecasts === 1, `${forecasts} forecast requests`);

  const before = forecasts;
  await leaveAndComeBack(page);
  check("Plan tab reloads the week when the tab comes back", forecasts === before + 1, `${forecasts - before} new requests`);

  await page.getByRole("tab", { name: "Showings" }).click();
  await page.waitForTimeout(2000);
  const listsBefore = lists;
  await leaveAndComeBack(page);
  check("Showings tab reloads the list when the tab comes back", lists === listsBefore + 1, `${lists - listsBefore} new requests`);
  await page.close();
}

// --- 4. The phone remembers the city and the agent name, and an open save form is never reloaded away.
{
  const page = await newPage();
  let forecasts = 0;
  page.on("request", (r) => {
    if (r.url().includes("/api/forecast")) forecasts++;
  });
  await page.route("**/api/showings", (route) => {
    if (route.request().method() !== "POST") return route.continue();
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ data: {} }) }); // a pretend save
  });
  await page.goto(`${base}/`);
  await page.getByRole("button", { name: "Mississauga" }).click();
  await page.locator("button.slot").first().click();
  await page.getByLabel("Property address").fill(ADDRESS);
  await page.getByLabel("Your name").fill("Remembered Agent");
  await page.getByRole("button", { name: "Save showing" }).click();
  await page.getByText("Showing saved").waitFor({ timeout: 10_000 });

  await page.reload();
  await page.getByRole("button", { name: "Mississauga", pressed: true }).waitFor({ timeout: 15_000 }).catch(() => {});
  const city = await page.getByRole("button", { name: "Mississauga", pressed: true }).count();
  check("the last city is remembered after a reload", city === 1);
  await page.locator("button.slot").first().click();
  const agent = await page.getByLabel("Your name").inputValue();
  check("the agent name is filled in from the last save", agent === "Remembered Agent", `name box holds "${agent}"`);

  await page.getByLabel("Property address").fill(ADDRESS);
  const before = forecasts;
  await leaveAndComeBack(page);
  const stillOpen = await page.getByLabel("Property address").inputValue();
  check("coming back to an open save form doesn't reload or lose it", forecasts === before && stillOpen === ADDRESS, `${forecasts - before} new requests, address "${stillOpen}"`);
  await page.close();
}

await browser.close();
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
process.exit(failed ? 1 : 0);
