import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import ts from "typescript";

const calendarModule = { exports: {} };
const calendarSource = await readFile("app/market-calendar-data.ts", "utf8");
const calendarCode = ts.transpileModule(calendarSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
new Function("module", "exports", calendarCode)(calendarModule, calendarModule.exports);
const calendarEvents = calendarModule.exports.marketCalendarEvents;

const out = resolve("out");
const artifacts = resolve("artifacts/browser-qa");
await mkdir(artifacts, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml" };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (!pathname.startsWith("/market-note/")) { response.writeHead(404).end(); return; }
    let file = resolve(out, pathname.slice("/market-note/".length) || "index.html");
    if (file !== out && !file.startsWith(out + sep)) { response.writeHead(403).end(); return; }
    if ((await stat(file)).isDirectory()) file += "/index.html";
    response.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" }).end(await readFile(file));
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}/market-note/`;
let browser;
const report = { checked: [], interactions: [], accessibility: [], errors: [] };
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ locale: "ja-JP", timezoneId: "Asia/Tokyo", reducedMotion: "reduce", deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-10-07T11:00:00Z") });
  page.on("pageerror", error => report.errors.push(error.message));

  // Verify automatic GA4 measurement without sending CI traffic to Google.
  let gaScriptRequests = 0;
  await context.route("https://www.googletagmanager.com/**", route => {
    gaScriptRequests++;
    return route.fulfill({ contentType: "application/javascript", body: "/* GA test stub */" });
  });
  await context.route("https://*.google-analytics.com/**", route => route.abort());
  // Serve an offline copy under the real site's URL so the production host check is exercised.
  const productionSite = "https://market-note-jp.github.io/market-note/";
  const productionRoutes = "https://market-note-jp.github.io/**";
  await page.route(productionRoutes, async route => {
    const url = new URL(route.request().url());
    const response = await context.request.get(new URL(url.pathname + url.search, base).href);
    return route.fulfill({ response });
  });
  await page.goto(productionSite, { waitUntil: "networkidle" });
  assert.equal(gaScriptRequests, 0, "Automated checks of the public site do not load GA4");
  // Simulate an ordinary browser only on the local fixture and its intercepted production URL.
  await page.addInitScript(() => {
    if (location.hostname === "127.0.0.1" || location.hostname === "market-note-jp.github.io") {
      Object.defineProperty(navigator, "webdriver", { value: false });
    }
  });
  await page.goto(base, { waitUntil: "networkidle" });
  assert.equal(gaScriptRequests, 0, "Opening a local export does not load the production tag");
  const tagRequest = page.waitForRequest("https://www.googletagmanager.com/gtag/js?id=G-RJVPKWLF4Y");
  await page.goto(productionSite, { waitUntil: "networkidle" });
  await tagRequest;
  assert.equal(gaScriptRequests, 1, "GA4 loads automatically");
  assert.equal(await page.locator("#market-note-ga4").count(), 1);
  assert.equal(await page.locator(".analytics-settings button, .analytics-notice").count(), 0, "No consent or opt-out UI");
  assert.equal(await page.locator(".analytics-settings a").count(), 2, "Privacy disclosures remain");
  assert.equal(await page.evaluate(() => (window.dataLayer || []).every(entry => Object.prototype.toString.call(entry) === "[object Arguments]")), true, "Preserve Google tag command format");
  const commands = await page.evaluate(() => Array.from(window.dataLayer || []).map(entry => Array.from(entry)));
  assert.equal(commands.filter(entry => entry[0] === "config").length, 1, "Only one GA configuration per page");
  assert.equal(commands.some(entry => entry[0] === "event" && entry[1] === "page_view"), false, "No manual page view duplicates automatic tracking");
  const config = commands.find(entry => entry[0] === "config");
  assert.equal(config[1], "G-RJVPKWLF4Y");
  assert.equal(config[2].allow_google_signals, false);
  assert.equal(config[2].allow_ad_personalization_signals, false);
  const defaults = commands.filter(entry => entry[0] === "consent" && entry[1] === "default").map(entry => entry[2]);
  assert.deepEqual(defaults[0], { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  assert.deepEqual(defaults[1], { analytics_storage: "granted", region: ["JP"] });
  await page.evaluate(() => localStorage.setItem("market-note.analytics-consent.v1", "denied"));
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => window["ga-disable-G-RJVPKWLF4Y"] === true);
  assert.equal(await page.locator("#market-note-ga4").count(), 0, "Respect previously stored rejection");
  assert.equal(gaScriptRequests, 1, "No additional analytics request after rejection");
  await page.unroute(productionRoutes);
  report.interactions.push("GA4 on human production visits, no preview or automated views, consent defaults and prior opt-out (stubbed)");

  const routes = { dec13kumiai: "articles/company-kumiai-chemical-results-2026-12-13/", dec12kura: "articles/company-kura-sushi-results-2026-12-12/", dec11general: "articles/company-general-packer-2026-12-11/", dec10broadcom: "articles/company-broadcom-results-2026-12-10/", dec9tenpos: "articles/company-tenpos-holdings-2026-12-09/", dec8inbound: "articles/theme-japan-inbound-travel-receipts-2026-12-08/", dec7hagihara: "articles/company-hagihara-industries-2026-12-07/", dec5hamamatsu: "articles/company-hamamatsu-photonics-2026-12-05/", dec4kroger: "articles/company-kroger-results-2026-12-04/", dec1theme: "articles/theme-japan-profit-capex-breadth-2026-12-01/", nov30_0: "articles/company-micron-machinery-2026-11-30/", nov30_1: "articles/theme-whitefiber-nc1-financing-2026-11-30/", nov29_0: "articles/company-union-tool-2026-11-29/", nov29_1: "articles/theme-us-business-applications-planned-wages-2026-11-29/", nov28_0: "articles/company-watts-water-2026-11-28/", nov28_1: "articles/theme-data-center-abs-cmbs-2026-11-28/", nov27company: "articles/company-ngtg-2026-11-27/", nov27theme: "articles/theme-mufg-gsib-dsib-2026-11-27/", nov26company: "articles/company-japan-elevator-service-2026-11-26/", nov26theme: "articles/theme-boe-private-credit-liquidity-2026-11-26/", nov25company: "articles/company-lion-2026-11-25/", nov25theme: "articles/theme-dell-ai-server-customer-financing-2026-11-25/", nov24company: "articles/company-sbfoods-2026-11-24/", nov24theme: "articles/theme-crowdstrike-zscaler-stock-deal-2026-11-24/", nov23_0: "articles/company-nichirei-innovasian-2026-11-23/", nov23_1: "articles/theme-nippon-steel-refinancing-cost-2026-11-23/", nov22_0: "articles/company-halma-results-2026-11-22/", nov22_1: "articles/theme-us-fha-delinquency-stock-flow-2026-11-22/", nov21company: "articles/company-nissin-foods-2026-11-21/", nov21theme: "articles/theme-japan-crude-import-volume-cost-2026-11-21/", nov20company: "articles/company-calbee-2026-11-20/", nov20theme: "articles/theme-ic-export-destinations-2026-11-20/", nov19company: "articles/company-itochu-2026-11-19/", nov19theme: "articles/theme-fed-hold-borrowing-cost-2026-11-19/", nov18company: "articles/company-idex-2026-11-18/", nov18theme: "articles/theme-nvidia-receivables-cash-2026-11-18/", nov17_company: "articles/company-moodys-2026-11-17/", nov17_theme: "articles/theme-japan-gdp-inventory-final-demand-2026-11-17/", nov16_company: "articles/company-roper-technologies-2026-11-16/", nov16_theme: "articles/theme-anthropic-contracts-cash-timing-2026-11-16/", nov15_0: "articles/theme-electricity-growth-ai-demand-2026-11-15/", nov15_1: "articles/company-sherwin-williams-2026-11-15/", nov14_itw: "articles/company-itw-2026-11-14/", nov14_bridgestone: "articles/company-bridgestone-2026-11-14/", nov14_ai_debt: "articles/theme-ai-debt-bank-risk-2026-11-14/", nov13_0: "articles/theme-cisco-ai-cash-conversion-2026-11-13/", nov13_1: "articles/company-genuine-parts-2026-11-13/", nov13_2: "articles/company-donaldson-2026-11-13/", nov12_0: "articles/company-brown-brown-2026-11-12/", nov12_1: "articles/company-monotaro-2026-11-12/", nov12_2: "articles/theme-uk-arrears-bank-consumption-2026-11-12/", nov11_wd40: "articles/company-wd40-2026-11-11/", nov11_nordson: "articles/company-nordson-2026-11-11/", nov11_cash: "articles/theme-coreweave-backlog-funding-2026-11-11/", nov10_aos: "articles/company-aosmith-2026-11-10/", nov10_mkc: "articles/company-mccormick-2026-11-10/", nov10_cpi: "articles/theme-cpi-missing-base-2026-11-10/", nov8_0: "articles/company-secom-2026-11-08/", nov8_1: "articles/company-oreilly-2026-11-08/", nov8_2: "articles/company-intertek-2026-11-08/", nov8_3: "articles/theme-japan-real-wages-consumption-2026-11-08/", nov8_4: "articles/theme-treasury-buybacks-not-qe-2026-11-08/", nov06_0: "articles/company-keyence-2026-11-06/", nov06_1: "articles/company-ametek-2026-11-06/", nov06_2: "articles/company-kone-2026-11-06/", nov06_3: "articles/theme-us-productivity-ai-margins-2026-11-06/", nov06_4: "articles/theme-boe-energy-margins-2026-11-06/", nov05_0: "articles/company-nintendo-2026-11-05/", nov05_1: "articles/company-autozone-2026-11-05/", nov05_2: "articles/company-atlas-copco-2026-11-05/", nov05_3: "articles/theme-ism-services-demand-deliveries-2026-11-05/", nov05_4: "articles/theme-arm-silicon-gross-margin-2026-11-05/", nov04_0: "articles/company-agc-2026-11-04/", nov04_1: "articles/company-parker-hannifin-2026-11-04/", nov04_2: "articles/company-diploma-2026-11-04/", nov04_3: "articles/theme-amd-profit-working-capital-2026-11-04/", nov04_4: "articles/theme-rba-inflation-housing-2026-11-04/", nov03_0: "articles/company-graco-2026-11-03/", nov03_1: "articles/company-azbil-2026-11-03/", nov03_2: "articles/company-relx-2026-11-03/", nov03_3: "articles/theme-marvell-lumentum-shareholder-value-2026-11-03/", nov03_4: "articles/theme-sloos-private-equity-credit-2026-11-03/", nov02_0: "articles/company-tsugami-2026-11-02/", nov02_1: "articles/company-dorman-2026-11-02/", nov02_2: "articles/company-mettler-toledo-2026-11-02/", nov02_3: "articles/theme-tax-refund-retail-profit-2026-11-02/", nov02_4: "articles/theme-opec-targets-actual-supply-2026-11-02/", nov01_0: "articles/company-nakanishi-2026-11-01/", nov01_1: "articles/company-verisk-2026-11-01/", nov01_2: "articles/company-loreal-2026-11-01/", nov01_3: "articles/theme-uk-mortgage-reset-arrears-2026-11-01/", nov01_4: "articles/theme-power-acquisition-supply-2026-11-01/", oct31_0: "articles/company-shimano-2026-10-31/", oct31_1: "articles/company-copart-2026-10-31/", oct31_2: "articles/company-halma-2026-10-31/", oct31_3: "articles/theme-us-health-premiums-wages-2026-10-31/", oct31_4: "articles/theme-battery-supply-owner-returns-2026-10-31/", oct30_0: "articles/company-makita-2026-10-30/", oct30_1: "articles/company-republic-services-2026-10-30/", oct30_2: "articles/company-gea-2026-10-30/", oct30_3: "articles/theme-amazon-investment-self-funding-2026-10-30/", oct30_4: "articles/theme-boj-etf-sales-price-impact-2026-10-30/", oct29_0: "articles/company-toto-2026-10-29/", oct29_1: "articles/company-otis-2026-10-29/", oct29_2: "articles/company-experian-2026-10-29/", oct29_3: "articles/theme-alphabet-cloud-cash-2026-10-29/", oct29_4: "articles/theme-fed-hold-dissent-2026-10-29/", oct28_0: "articles/company-hoshizaki-2026-10-28/", oct28_1: "articles/company-ecolab-2026-10-28/", oct28_2: "articles/company-wolters-kluwer-2026-10-28/", oct28_3: "articles/theme-nitto-buyback-eps-2026-10-28/", oct28_4: "articles/theme-corning-contracts-cash-2026-10-28/", oct27_0: "articles/company-nitori-2026-10-27/", oct27_1: "articles/company-waters-2026-10-27/", oct27_2: "articles/company-assa-abloy-2026-10-27/", oct27_3: "articles/theme-meta-funding-cash-timing-2026-10-27/", oct27_4: "articles/theme-japan-corporate-rate-timing-2026-10-27/", oct25_0: "articles/company-disco-2026-10-25/", oct25_1: "articles/company-sonova-2026-10-25/", oct25_2: "articles/company-jack-henry-2026-10-25/", oct25_3: "articles/theme-gold-etf-flows-price-2026-10-25/", oct25_4: "articles/theme-us-deficit-bond-yields-2026-10-25/", oct24_0: "articles/company-obic-2026-10-24/", oct24_1: "articles/company-riken-keiki-2026-10-24/", oct24_2: "articles/company-church-dwight-2026-10-24/", oct24_3: "articles/theme-solidigm-ipo-investment-2026-10-24/", oct24_4: "articles/theme-cpi-energy-2026-10-24/", oct23_1: "articles/company-bunzl-2026-10-23/", oct23_2: "articles/company-nifco-2026-10-23/", oct23_3: "articles/company-rinnai-2026-10-23/", oct23_4: "articles/theme-bloom-revenue-cash-2026-10-23/", oct23_5: "articles/theme-meta-class-c-dilution-2026-10-23/", oct22_1: "articles/company-kikkoman-2026-10-22/", oct22_2: "articles/company-kurita-2026-10-22/", oct22_3: "articles/company-cintas-2026-10-22/", oct22_4: "articles/theme-export-value-profit-2026-10-22/", oct22_5: "articles/theme-inbound-spending-profit-2026-10-22/", oct21_1: "articles/company-nitto-2026-10-21/", oct21_2: "articles/company-smc-2026-10-21/", oct21_3: "articles/company-rollins-2026-10-21/", oct21_4: "articles/theme-profit-margin-growth-2026-10-21/", oct21_5: "articles/theme-tariff-recovery-earnings-2026-10-21/",  aug4: "articles/daily-2026-08-04/", sep5: "articles/daily-2026-09-05/", sep21: "articles/daily-2026-09-21/", sep24: "articles/daily-2026-09-24/", home: "", daily: "articles/daily-2026-10-07/", weekly: "articles/weekly-2026-09-28/", company: "articles/kioxia-per-2026-09-23/", calendar: "calendar/" };
  const retiredAiri = await context.request.get(base + "airi/");
  assert.equal(retiredAiri.status(), 404, "Retired AIRI must not be served");
  report.interactions.push("Retired AIRI URL returns 404");
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const [label, route] of Object.entries(routes)) {
      const isKura = label === "dec12kura";
      const isKumiai = label === "dec13kumiai";
      const response = await page.goto(base + route, { waitUntil: isKura || isKumiai ? "domcontentloaded" : "networkidle" });
      assert.equal(response?.status(), 200, `Active route must be served: ${route}`);
      if (isKumiai) {
        await page.getByRole("heading", { name: /クミアイ化学：売上25％減でも/, level: 1 }).waitFor({ state: "visible" });
        await page.getByRole("cell", { name: "−7,220", exact: true }).waitFor({ state: "visible" });
        await page.getByRole("link", { name: /2027年10月期の会社計画/ }).waitFor({ state: "visible" });
      }
      if (isKura) {
        await page.getByRole("heading", { name: /くら寿司：営業CFは増えたのに/, level: 1 }).waitFor({ state: "visible" });
        await page.getByRole("cell", { name: "−1,851", exact: true }).waitFor({ state: "visible" });
        await page.getByRole("link", { name: /連結キャッシュ・フロー計算書/ }).waitFor({ state: "visible" });
      }
      assert.equal(await page.locator('a[href*="/airi"]').count(), 0, `Retired AIRI link: ${route}`);
      const overflowing = await page.evaluate(() => Array.from(document.querySelectorAll("body *")).filter(element => {
        if (element.closest(".table-wrap") || element.tagName === "SCRIPT") return false;
        const bounds = element.getBoundingClientRect();
        return bounds.width > 0 && (bounds.right > innerWidth + 1 || bounds.left < -1) && getComputedStyle(element).position !== "fixed";
      }).map(element => ({ tag: element.tagName, class: element.className })).slice(0, 10));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      report.checked.push({ width, route, overflow, overflowing });
      await page.screenshot({ path: `${artifacts}/${label}-${width}.png`, fullPage: width === 1440 || width === 390 });
      if ([390, 1440].includes(width)) await page.screenshot({ path: `${artifacts}/${label}-${width}-viewport.png` });
      if (width <= 520) {
        const undersized = await page.locator('.brand,.menu-toggle,.tabs button,.period-filter select,.page-button,.calendar-day:enabled,.calendar-segmented button').evaluateAll(elements => elements.filter(element => { const r = element.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5); }).map(element => ({ tag: element.tagName, class: element.className })));
        assert.deepEqual(undersized, [], `Primary mobile targets smaller than 44px: ${route}`);
      }
      assert.equal(overflow, false, `Horizontal page overflow at ${width}: ${route}`);
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      const violations = axe.violations.map(v => ({ id: v.id, impact: v.impact, description: v.description, nodes: v.nodes.map(n => ({ target: n.target, summary: n.failureSummary })) }));
      report.accessibility.push({ width, route, violations });
    }
  }
  async function openPlannerFrom(menu) {
    const link = menu.getByRole("link", { name: "マイカレンダー", exact: true });
    assert.equal(await link.getAttribute("href"), "/market-note/calendar/my/");
    await link.click();
    await page.waitForURL(base + "calendar/my/");
    await page.getByRole("heading", { name: "マイカレンダー", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "残高管理", exact: true }).isVisible(), true);
  }

  await page.goto(base + "#articles", { waitUntil: "networkidle" });
  const desktopMenu = page.getByRole("navigation", { name: "メインナビゲーション", exact: true });
  for (const width of [1081, 1280, 1536, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const market = await desktopMenu.getByRole("link", { name: "市場カレンダー", exact: true }).boundingBox();
    const planner = await desktopMenu.getByRole("link", { name: "マイカレンダー", exact: true }).boundingBox();
    assert.ok(market && planner && market.y === planner.y && market.x + market.width <= planner.x &&
      planner.x + planner.width <= width, `Calendar links must fit on one row at ${width}px`);
  }
  await openPlannerFrom(desktopMenu);
  report.interactions.push("Desktop menu opens the standalone personal calendar from #articles");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base, { waitUntil: "networkidle" });
  const toggle = page.getByRole("button", { name: "メニューを開く", exact: true });
  await toggle.click();
  assert.equal(await page.locator("#mobile-menu").isVisible(), true);
  assert.equal(await page.locator('#mobile-menu a[href*="/airi"]').count(), 0);
  await page.screenshot({ path: `${artifacts}/mobile-menu-390.png` });
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#mobile-menu").isHidden(), true);
  assert.equal(await toggle.evaluate(element => element === document.activeElement), true);
  await toggle.click();
  await page.getByRole("navigation", { name: "モバイルナビゲーション" }).getByRole("link", { name: /市場カレンダー/ }).click();
  assert.equal(await page.locator(".month-heading h2").textContent(), "2026年10月");
  assert.equal(await page.evaluate(() => document.body.style.overflow), "");
  await toggle.click();
  await openPlannerFrom(page.locator("#mobile-menu"));
  report.interactions.push("Mobile menu opens the standalone personal calendar from a nested page");
  await page.goBack({ waitUntil: "networkidle" });
  await page.goto(base, { waitUntil: "networkidle" });
  assert.equal(await page.locator(".upcoming-list time").evaluateAll(elements => elements.every(e => e.getAttribute("datetime") >= "2026-10-07")), true);
  await page.locator(".tabs button").filter({ hasText: "企業" }).click();
  assert.equal(await page.locator(".article-row").count(), 101);
  assert.equal(await page.locator(".article-row:visible").count(), 10);
  await page.getByRole("button", { name: "次のページ", exact: true }).click();
  assert.equal(await page.locator(".article-row").count(), 101);
  assert.equal(await page.locator(".article-row:visible").count(), 10);
  await page.locator(".tabs button").filter({ hasText: "すべて" }).click();
  await page.getByRole("button", { name: "次のページ", exact: true }).click();
  assert.match(await page.locator(".pagination-summary").textContent(), /11–20/);
  await page.locator(".period-filter select").first().selectOption("2026");
  await page.locator(".period-filter select").last().selectOption("10");
  assert.equal(await page.locator(".article-row time").evaluateAll(elements => elements.every(e => e.textContent.startsWith("2026-10"))), true);
  await page.goto(base + routes.daily, { waitUntil: "networkidle" });
  await page.getByRole("navigation", { name: "記事の目次" }).getByRole("link", { name: /市場スナップショット/ }).click();
  assert.equal(new URL(page.url()).hash, "#section-1");
  assert.equal(await page.locator(".report-body").evaluate(element => getComputedStyle(element).fontSize), "17px");
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), "auto");
  await page.goto(base + routes.company, { waitUntil: "networkidle" });
  const tableRegion = page.locator(".table-scroll").first();
  assert.equal(await tableRegion.getAttribute("tabindex"), "0");
  assert.equal(await tableRegion.getAttribute("role"), "region");
  await tableRegion.focus();
  await tableRegion.press("ArrowRight");
  await page.waitForFunction(() => (document.activeElement?.scrollLeft ?? 0) > 0, null, { timeout: 2000 });
  assert.ok(await tableRegion.evaluate(element => element.scrollLeft) > 0, "Wide report tables must scroll with keyboard arrows");
  report.interactions.push("Legacy report table focus and keyboard horizontal scrolling");
  await page.clock.setFixedTime(new Date("2026-12-01T10:00:00Z"));
  await page.goto(base, { waitUntil: "networkidle" });
  const decemberUpcoming = calendarEvents.filter(e => e.date >= "2026-12-01").sort((a, b) => (a.date + " " + a.time).localeCompare(b.date + " " + b.time)).slice(0, 4);
  assert.ok(decemberUpcoming.length > 0, "December additions must be present");
  assert.deepEqual(await page.locator(".upcoming-list h4").allTextContents(), decemberUpcoming.map(e => e.title));
  await page.goto(base + routes.calendar, { waitUntil: "networkidle" });
  assert.equal(await page.locator(".month-heading h2").textContent(), "2026年12月");
  for (const month of ["2026-10", "2026-11", "2026-12", "2027-01"]) {
    await page.getByRole("button", { name: month.slice(0, 4) + "年" + Number(month.slice(5)) + "月", exact: true }).click();
    const expected = calendarEvents.filter(e => e.date.startsWith(month)).sort((a, b) => (a.date + " " + a.time).localeCompare(b.date + " " + b.time, "ja"));
    assert.deepEqual(await page.locator(".event-row h3").allTextContents(), expected.map(e => e.title));
    assert.deepEqual(await page.locator(".event-row .source-link").evaluateAll(elements => elements.map(e => e.getAttribute("href"))), expected.map(e => e.sourceUrl));
    assert.deepEqual(await page.locator(".event-row .event-date > span").allTextContents(), expected.map(e => ["日", "月", "火", "水", "木", "金", "土"][new Date(e.date + "T00:00:00Z").getUTCDay()]));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, month + " mobile overflow");
    await page.screenshot({ path: artifacts + "/calendar-updated-" + month + "-390.png", fullPage: true });
  }
  await page.getByRole("button", { name: "2026年11月", exact: true }).click();
  await page.getByLabel(/^分類/).selectOption("短縮取引");
  assert.equal(await page.locator(".event-row").count(), 1);
  assert.match(await page.locator(".event-row").textContent(), /日本時間11月28日03:00/);
  const afterLast = new Date(calendarEvents.map(e => e.date).sort().at(-1) + "T12:00:00+09:00");
  afterLast.setUTCDate(afterLast.getUTCDate() + 1);
  await page.clock.setFixedTime(afterLast);
  await page.goto(base, { waitUntil: "networkidle" });
  assert.match(await page.locator(".schedule-empty").textContent(), /登録済みの今後の予定はありません/);
  report.interactions.push("Mobile menu open, Escape, focus restoration, navigation and body unlock", "Archive kind/year/month filters and pagination", "October and December upcoming dates, all updated calendar rows, weekdays, source links, short trading and empty state after the last event", "Article TOC, 17px body text and reduced-motion setting");
  assert.deepEqual(report.errors, [], "Browser runtime errors");
  const serious = report.accessibility.flatMap(check => check.violations.filter(v => ["serious", "critical"].includes(v.impact)).map(v => ({ ...v, width: check.width, route: check.route })));
  assert.deepEqual(serious, [], "Serious accessibility violations; inspect the JSON artifact");
  console.log(`Browser QA passed ${report.checked.length} responsive pages and interaction checks.`);
} catch (error) {
  report.failure = String(error.stack || error);
  console.error(report.failure);
  process.exitCode = 1;
} finally {
  await writeFile(`${artifacts}/qa-results.json`, JSON.stringify(report, null, 2));
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
