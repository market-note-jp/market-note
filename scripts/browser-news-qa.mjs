import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { filterNews, publicationDay, sourceHealth } from '../lib/news-search.mjs';

const root = process.cwd();
const out = resolve(root, 'out');
const artifacts = resolve(root, 'artifacts/browser-qa/news');
await mkdir(artifacts, { recursive: true });
const json = async path => JSON.parse(await readFile(resolve(root, path), 'utf8'));
const feed = await json('data/news/feed.json');
const analysis = await json('data/news/analysis.json');
const registry = await json('data/news/sources.json');
const companies = await json('data/news/companies.json');
const articles = [...feed.articles, ...analysis];
const sources = registry.map(source => ({ ...source, status: source.kind === 'analysis' ? 'local' : 'uninitialized', lastSuccessAt: null, error: null, ...feed.sources.find(state => state.id === source.id) }));
const snapshotTime = Date.parse(feed.generatedAt);
assert.ok(Number.isFinite(snapshotTime), 'The snapshot must have its real generation time');
const currentTime = snapshotTime + 60 * 60 * 1000;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (!pathname.startsWith('/market-note/')) { response.writeHead(404).end(); return; }
    let file = resolve(out, pathname.slice('/market-note/'.length) || 'index.html');
    if (file !== out && !file.startsWith(`${out}${sep}`)) { response.writeHead(403).end(); return; }
    if ((await stat(file)).isDirectory()) file += '/index.html';
    response.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(await readFile(file));
  } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const base = `${origin}/market-note/`;
const report = { checked: [], interactions: [], accessibility: [], errors: [], blockedRemoteRequests: [], backendRequests: [] };
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ locale: 'ja-JP', timezoneId: 'Asia/Tokyo', reducedMotion: 'reduce', deviceScaleFactor: 1 });
  // QA never calls financial backends or any other remote website.
  await context.route('**/*', route => {
    const request = route.request();
    if (request.method() === 'POST' || request.url().includes('kanalyzer-analysis-api')) {
      report.backendRequests.push(request.url());
      return route.abort();
    }
    if (new URL(request.url()).origin !== origin) {
      report.blockedRemoteRequests.push(request.url());
      return route.abort();
    }
    return route.continue();
  });
  // Prevent analytics requests during news QA without introducing a user-facing UI.
  await context.addInitScript(() => {
    localStorage.setItem('market-note.analytics-consent.v1', 'denied');
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date(currentTime) });
  page.on('pageerror', error => report.errors.push(error.message));

  for (const width of [320, 390, 768, 1081, 1240, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of ['news/', 'companies/', 'companies/285A/']) {
      await page.goto(base + route, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      const overflowing = await page.evaluate(() => Array.from(document.querySelectorAll('body *')).filter(element => {
        const bounds = element.getBoundingClientRect();
        return bounds.width > 0 && (bounds.right > innerWidth + 1 || bounds.left < -1) && getComputedStyle(element).position !== 'fixed';
      }).map(element => ({ tag: element.tagName, class: element.className })).slice(0, 10));
      report.checked.push({ width, route, overflow, overflowing });
      assert.equal(overflow, false, `${route} horizontal overflow at ${width}px`);
      if ([390, 1440].includes(width)) {
        const label = route.replaceAll('/', '-');
        await page.screenshot({ path: `${artifacts}/${label}${width}.png`, fullPage: true });
        await page.screenshot({ path: `${artifacts}/${label}${width}-viewport.png` });
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        report.accessibility.push({ width, route, violations: axe.violations.map(violation => ({
          id: violation.id, impact: violation.impact,
          nodes: violation.nodes.map(node => ({ target: node.target, summary: node.failureSummary })),
        })) });
      }
    }
  }

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(base + 'news/', { waitUntil: 'networkidle' });
  assert.equal(await page.locator('.news-article-card').count(), Math.min(20, articles.length));
  // An ingestion failure is a legitimate state to publish, not a QA failure.
  async function assertSourceHealth(now) {
    const expected = sources.map(source => sourceHealth(source, now).state).sort();
    const actual = await page.locator('.news-health').evaluateAll(elements => elements.map(element => [...element.classList].find(name => name.startsWith('news-health-')).replace('news-health-', '')).sort());
    assert.deepEqual(actual, expected, 'Source health must reflect stored failures and current clock');
  }
  await assertSourceHealth(currentTime);
  const search = async query => {
    await page.locator('#news-query').fill(query);
    await page.getByRole('button', { name: '検索', exact: true }).click();
  };
  const reset = () => page.getByRole('button', { name: '条件をリセット', exact: true }).click();
  assert.equal(analysis.filter(a => a.url === "/articles/theme-japan-profit-capex-breadth-2026-12-01").length, 1, "December 1 corporate statistics analysis indexed exactly once");
  assert.equal(analysis.filter(a => a.url === "/articles/company-hagihara-industries-2026-12-07").length, 1, "Hagihara analysis indexed exactly once");
  assert.equal(analysis.filter(a => a.url === "/articles/company-hamamatsu-photonics-2026-12-05").length, 1, "Hamamatsu analysis indexed exactly once");
  assert.equal(analysis.filter(a => a.url === "/articles/company-kroger-results-2026-12-04").length, 1, "Kroger results analysis indexed exactly once");
  assert.equal(analysis.filter(a => a.url === "/articles/theme-japan-inbound-travel-receipts-2026-12-08").length, 1, "December 8 inbound travel analysis indexed exactly once");
  assert.equal(analysis.filter(a => a.url === "/articles/company-tenpos-holdings-2026-12-09").length, 1, "Tenpos results analysis indexed exactly once");
  assert.equal(analysis.filter(a => a.url === "/articles/company-broadcom-results-2026-12-10").length, 1, "Broadcom results analysis indexed exactly once");
  assert.equal(analysis.filter(a => a.url === "/articles/company-general-packer-2026-12-11").length, 1, "General Packer results indexed exactly once");
  assert.equal(analysis.filter(a => a.url === "/articles/company-kura-sushi-results-2026-12-12").length, 1, "Kura Sushi results indexed exactly once");
  const nov30Articles = analysis.filter(a => a.url.endsWith("-2026-11-30") && ["企業レポート", "論点解説"].includes(a.articleKind));
  assert.deepEqual(nov30Articles.map(a => a.url).sort(), ["/articles/company-micron-machinery-2026-11-30", "/articles/theme-whitefiber-nc1-financing-2026-11-30"], "November 30 research articles each indexed once");
  const nov29Articles = analysis.filter(a => a.url.endsWith('-2026-11-29') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.deepEqual(nov29Articles.map(a => a.url).sort(), ["/articles/company-union-tool-2026-11-29","/articles/theme-us-business-applications-planned-wages-2026-11-29"], 'November 29 research articles are each indexed once');
  const nov28Articles = analysis.filter(a => a.url.endsWith('-2026-11-28') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.deepEqual(nov28Articles.map(a => a.url).sort(), ["/articles/company-watts-water-2026-11-28", "/articles/theme-data-center-abs-cmbs-2026-11-28"], 'November 28 research articles are each indexed once');
  const nov27Articles = analysis.filter(a => a.url.endsWith('-2026-11-27') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.deepEqual(nov27Articles.map(a => a.url).sort(), ["/articles/company-ngtg-2026-11-27","/articles/theme-mufg-gsib-dsib-2026-11-27"], 'November 27 research articles are each indexed once');
  const nov26Articles = analysis.filter(a => a.url.endsWith('-2026-11-26') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.deepEqual(nov26Articles.map(a => a.url).sort(), [
    '/articles/company-japan-elevator-service-2026-11-26',
    '/articles/theme-boe-private-credit-liquidity-2026-11-26',
  ], 'Both November 26 research articles are indexed once');
  const nov25Articles = analysis.filter(a => a.url.endsWith('-2026-11-25') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.deepEqual(nov25Articles.map(a => a.url).sort(), [
    '/articles/company-lion-2026-11-25',
    '/articles/theme-dell-ai-server-customer-financing-2026-11-25',
  ], 'Both November 25 research articles are indexed once');
  const nov24Articles = analysis.filter(a => a.url.endsWith('-2026-11-24') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.deepEqual(nov24Articles.map(a => a.url).sort(), [
    '/articles/company-sbfoods-2026-11-24',
    '/articles/theme-crowdstrike-zscaler-stock-deal-2026-11-24',
  ], 'November 24 reports are indexed once');
  const nov23Articles = analysis.filter(a => a.url.endsWith('-2026-11-23') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.deepEqual(nov23Articles.map(a => a.url).sort(), [
    '/articles/company-nichirei-innovasian-2026-11-23',
    '/articles/theme-nippon-steel-refinancing-cost-2026-11-23',
  ], 'Both November 23 reports are indexed once');
  const nov22Articles = analysis.filter(a => a.url.endsWith('-2026-11-22') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.deepEqual(nov22Articles.map(a => a.url).sort(), [
    '/articles/company-halma-results-2026-11-22',
    '/articles/theme-us-fha-delinquency-stock-flow-2026-11-22',
  ], 'Both November 22 reports are indexed once');
  const nov17Articles = analysis.filter(a => a.url.endsWith('-2026-11-17') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.equal(nov17Articles.length, 2, 'November 17 company/theme batch indexed');
  const nov10Articles = analysis.filter(a => a.url.endsWith("-2026-11-10") && !a.url.includes("/daily-"));
  assert.equal(nov10Articles.length, 3, "November 10 company/theme batch indexed");
  const nov06Articles = analysis.filter(a => a.url.endsWith('-2026-11-06') && !a.url.includes('/daily-'));
  assert.equal(nov06Articles.length, 5, 'November 6 company/theme batch indexed');
  const nov05Articles = analysis.filter(a => a.url.endsWith('-2026-11-05') && !a.url.includes('/daily-'));
  assert.equal(nov05Articles.length, 5, 'November 5 company/theme batch indexed');
  const nov04Articles = analysis.filter(a => a.url.endsWith('-2026-11-04') && !a.url.includes('/daily-'));
  assert.equal(nov04Articles.length, 5, 'November 4 company/theme batch indexed');
  const nov03Articles = analysis.filter(a => a.url.endsWith('-2026-11-03') && !a.url.includes('/daily-'));
  assert.equal(nov03Articles.length, 5, 'November 3 company/theme batch indexed');
  const nov02Articles = analysis.filter(a => a.url.endsWith('-2026-11-02') && ['企業レポート', '論点解説'].includes(a.articleKind));
  assert.deepEqual(nov02Articles.map(a => a.url).sort(), [
    '/articles/company-dorman-2026-11-02',
    '/articles/company-mettler-toledo-2026-11-02',
    '/articles/company-tsugami-2026-11-02',
    '/articles/theme-opec-targets-actual-supply-2026-11-02',
    '/articles/theme-tax-refund-retail-profit-2026-11-02',
  ], 'Exactly the five November 2 company/theme articles are indexed');
  const nov02WeeklyArticles = analysis.filter(a => a.url === '/articles/weekly-2026-11-02');
  assert.deepEqual(nov02WeeklyArticles.map(a => a.articleKind), ['週次レポート'], 'November 2 weekly report is indexed separately and once');
  const nov01Articles = analysis.filter(a => a.url.endsWith('-2026-11-01') && !a.url.includes('/daily-'));
  assert.equal(nov01Articles.length, 5, 'November 1 company/theme batch indexed');
  const oct31Articles = analysis.filter(a => a.url.endsWith('-2026-10-31') && !a.url.includes('/daily-'));
  assert.equal(oct31Articles.length, 5, 'October 31 company/theme batch indexed');
  const oct30Articles = analysis.filter(a => a.url.endsWith('-2026-10-30') && !a.url.includes('/daily-'));
  assert.equal(oct30Articles.length, 5, 'October 30 company/theme batch indexed');
  const oct29Articles = analysis.filter(a => a.url.endsWith('-2026-10-29') && !a.url.includes('/daily-'));
  assert.equal(oct29Articles.length, 5, 'October 29 company/theme batch indexed');
  const oct28Articles = analysis.filter(a => a.url.endsWith('-2026-10-28') && !a.url.includes('/daily-'));
  assert.equal(oct28Articles.length, 5, 'October 28 company/theme batch indexed');
  const oct27Articles = analysis.filter(a => a.url.endsWith('-2026-10-27') && !a.url.includes('/daily-'));
  assert.equal(oct27Articles.length, 5, 'October 27 company/theme batch indexed');
  const oct25Articles = analysis.filter(a => a.url.endsWith('-2026-10-25'));
  assert.equal(oct25Articles.length, 5, 'October 25 company/theme batch indexed');
  for (const [query, slug] of [["設備とリースを引くと", "company-kura-sushi-results-2026-12-12"], ["上期計画から逆算", "company-general-packer-2026-12-11"], ["フリーCFは前四半期", "company-broadcom-results-2026-12-10"], ["下期に必要な営業利益", "company-tenpos-holdings-2026-12-09"], ["旅行受取は4.4％減", "theme-japan-inbound-travel-receipts-2026-12-08"], ...nov30Articles.map(a => [a.title, a.url.split("/").at(-1)]), ...nov29Articles.map(a => [a.title, a.url.split("/").at(-1)]), ...nov28Articles.map(a => [a.title, a.url.split("/").at(-1)]), ...nov27Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...nov24Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...nov23Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...nov22Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...nov17Articles.map(a => [a.title, a.url.split("/").at(-1)]), ...nov10Articles.map(a => [a.title, a.url.split("/").at(-1)]), ...nov06Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...nov05Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...nov04Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...nov03Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...[...nov02Articles, ...nov02WeeklyArticles].map(a => [a.title, a.url.split('/').at(-1)]), ...nov01Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...oct31Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...oct30Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...oct29Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...oct28Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...oct27Articles.map(a => [a.title, a.url.split('/').at(-1)]), ...oct25Articles.map(a => [a.title, a.url.split('/').at(-1)]), ["オービックは、なぜ営業利益率65%超を保てるのか。継続収入と「本業以外の利益」を分けて読む", "company-obic-2026-10-24"],["理研計器：安全を守る機器の成長は、海外サービスの利益に変わるか", "company-riken-keiki-2026-10-24"],["Church & Dwight――日用品の現金創出力を、買収の成功と同一視しない", "company-church-dwight-2026-10-24"],["SolidigmのIPO検討中止は、設備投資の撤回を意味するのか", "theme-solidigm-ipo-investment-2026-10-24"],["9月CPIの再加速は、エネルギーだけで説明できるのか", "theme-cpi-energy-2026-10-24"],["Bunzl：消耗品の卸売が生む現金と、買収・運営改善の実力を読む","company-bunzl-2026-10-23"],["ニフコの稼ぐ力は本物か：小型部品の強みと現金・還元の点検","company-nifco-2026-10-23"],["リンナイ：給湯器の高収益を、電化と海外投資の回収につなげられるか","company-rinnai-2026-10-23"],["Bloomの記録的売上は現金になったか。契約資産と前受金から読む成長の負担","theme-bloom-revenue-cash-2026-10-23"],["Metaの無議決権株は「即、希薄化」なのか。株式配当と将来の資金調達を分ける","theme-meta-class-c-dilution-2026-10-23"],['キッコーマン', 'company-kikkoman-2026-10-22'], ['栗田工業', 'company-kurita-2026-10-22'], ['Cintas', 'company-cintas-2026-10-22'], ['輸出額が16.7%', 'theme-export-value-profit-2026-10-22'], ['訪日客が減っても', 'theme-inbound-spending-profit-2026-10-22']]) {
    await reset();
    await search(query);
    assert.equal(await page.locator(`.news-article-card a[href="/market-note/articles/${slug}/"]`).count(), 1, `New article search: ${slug}`);
    report.interactions.push(`Verified new article search: ${slug}`);
  }
  await reset();
  await search('6954');
  assert.ok(await page.locator('.news-article-card').count() > 0);
  assert.equal(new URL(page.url()).searchParams.get('q'), '6954');
  assert.ok((await page.locator('.news-article-card').allTextContents()).every(text => text.includes('ファナック')));
  await search('285A');
  assert.ok(await page.locator('.news-article-card').count() > 0);
  assert.ok((await page.locator('.news-article-card').allTextContents()).every(text => text.includes('キオクシア')));
  await page.goBack();
  await page.waitForFunction(() => document.querySelector('#news-query').value === '6954');
  await page.goForward();
  await page.waitForFunction(() => document.querySelector('#news-query').value === '285A');
  await search('FANUC');
  assert.ok(await page.locator('.news-article-card').count() > 0);
  report.interactions.push('Company code/name/alias search and browser Back/Forward restore URL and query');

  await reset();
  await page.locator('#news-query').fill('Unsubmitted draft');
  await reset();
  assert.equal(await page.locator('#news-query').inputValue(), '', 'Reset also clears an unsubmitted draft');
  await page.getByLabel('発行元', { exact: true }).selectOption('frb-monetary');
  const expectedSourceCount = filterNews(articles, companies, { source: 'frb-monetary' }).length;
  assert.equal(await page.locator('.news-article-card').count(), Math.min(20, expectedSourceCount));
  assert.ok((await page.locator('.news-publisher').allTextContents()).every(text => text === 'FRB・金融政策'));
  await reset();
  await page.locator('.news-topic-row').getByRole('button', { name: '半導体', exact: true }).click();
  assert.ok(await page.locator('.news-article-card').count() > 0);
  assert.equal(new URL(page.url()).searchParams.get('topic'), '半導体');
  await reset();
  const knownDay = publicationDay(filterNews(articles)[0]);
  const nextDay = new Date(Date.parse(`${knownDay}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  await page.getByLabel('開始日', { exact: true }).fill(nextDay);
  await page.getByLabel('終了日', { exact: true }).fill(knownDay);
  assert.match(await page.locator('.news-date-error').textContent(), /開始日は終了日以前/);
  await page.getByLabel('開始日', { exact: true }).fill(knownDay);
  assert.ok(await page.locator('.news-card-bottom time').count() > 0);
  assert.ok((await page.locator('.news-card-bottom time').allTextContents()).every(text => text.includes(knownDay.replaceAll('-', '.'))));
  await reset();
  await page.getByLabel('情報の種類', { exact: true }).selectOption('media');
  assert.match(await page.locator('.news-empty').textContent(), /現在収録していません/);
  report.interactions.push('Reset, source/topic/date/type filters, invalid dates and explicit press-outlet coverage gap');

  await reset();
  await search('zzzz-no-results');
  assert.match(await page.locator('.news-empty').textContent(), /一致する結果がありません/);
  await page.getByRole('button', { name: 'すべての収録情報を見る', exact: true }).click();
  await page.getByRole('button', { name: '出来事で比較', exact: true }).click();
  assert.match(await page.locator('.news-empty').textContent(), /比較できる出来事はまだありません/);
  await page.getByRole('button', { name: '記事一覧を見る', exact: true }).click();
  report.interactions.push('No-result coverage caveat and honest empty event-comparison state');

  const staleTime = currentTime + 48 * 3600000;
  await page.clock.setFixedTime(new Date(staleTime));
  await page.reload({ waitUntil: 'networkidle' });
  await assertSourceHealth(staleTime);
  assert.ok(await page.locator('.news-health-stale, .news-health-error, .news-health-unknown').count() > 0);
  assert.match(await page.locator('.news-warning').first().textContent(), /取得状況に注意/);
  assert.equal(await page.locator('.news-article-card').count(), Math.min(20, articles.length));
  await page.locator('#news-sources').screenshot({ path: `${artifacts}/source-status-stale-1440.png` });
  report.interactions.push('Advancing browser clock by 48 hours flags delays/failures and preserves cached articles');

  await page.goto(base + 'companies/285A/', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'この企業のニュースを検索' }).click();
  await page.waitForFunction(() => document.querySelector('#news-query')?.value === '285A');
  assert.equal(new URL(page.url()).searchParams.get('q'), '285A');
  const bookmark = await context.newPage();
  bookmark.on('pageerror', error => report.errors.push(error.message));
  await bookmark.goto(base + 'company-analysis/?company=' + encodeURIComponent('キオクシア'), { waitUntil: 'networkidle' });
  await bookmark.waitForFunction(() => document.querySelector('#news-query')?.value === 'キオクシア');
  assert.equal(new URL(bookmark.url()).pathname, '/market-note/news/');
  await bookmark.close();
  assert.deepEqual(report.backendRequests, [], 'Legacy bookmarks must never start analysis');
  report.interactions.push('Company links and existing financial-analysis bookmarks lead to the matching news search');

  const expected = filterNews(articles, companies).slice(0, 3);
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const homePage = await context.newPage();
    homePage.on('pageerror', error => report.errors.push(error.message));
    await homePage.setViewportSize(viewport);
    await homePage.goto(base, { waitUntil: 'networkidle' });
    const rows = homePage.locator('.headline-list li');
    assert.deepEqual(await rows.locator('h3').allTextContents(), expected.map(article => article.title));
    assert.deepEqual(await rows.locator('a').evaluateAll(links => links.map(link => link.getAttribute('href'))),
      expected.map(article => article.url.startsWith('/') ? '/market-note' + article.url + '/' : article.url));
    assert.ok(await rows.last().evaluate(row => row.getBoundingClientRect().bottom <= innerHeight),
      'All three headlines fit the first screen at ' + viewport.width);
    const siteSearch = homePage.getByRole('searchbox', { name: 'サイト内検索', exact: true });
    await siteSearch.fill('6954');
    assert.ok(await homePage.getByRole('heading', { name: 'サイト内検索', exact: true }).isVisible());
    assert.ok(await homePage.getByText('収録した記事と公式発表が対象です。', { exact: true }).isVisible());
    await homePage.locator('.home-search button').click();
    await homePage.waitForFunction(() => document.querySelector('#news-query')?.value === '6954');
    assert.equal(await siteSearch.inputValue(), '6954');
    assert.ok(await homePage.getByText('サイト内の記事・公式発表を表示', { exact: true }).isVisible());
    assert.equal(new URL(homePage.url()).hash, '#news-results');
    const result = homePage.locator('.news-article-card h3 a[href*="/articles/"]').first();
    const title = await result.textContent();
    await result.click();
    await homePage.waitForURL('**/articles/**');
    assert.equal((await homePage.locator('h1').innerText()).trim(), title.trim());
    await homePage.close();
  }
  report.interactions.push('Desktop and mobile homepage search, three current headlines and direct article navigation');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + 'news/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'メニューを開く', exact: true }).click();
  assert.equal(await page.locator('#mobile-menu').isVisible(), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#mobile-menu').isHidden(), true);
  assert.equal(await page.getByRole('button', { name: 'メニューを開く', exact: true }).evaluate(element => element === document.activeElement), true);
  await page.getByRole('button', { name: 'メニューを開く', exact: true }).click();
  await page.getByRole('navigation', { name: 'モバイルナビゲーション', exact: true }).getByRole('link', { name: /ニュース探索/ }).click();
  assert.equal(await page.evaluate(() => document.body.style.overflow), '');
  report.interactions.push('Mobile discovery navigation, body-scroll restoration and Escape focus restoration');

  assert.deepEqual(report.errors, [], 'Browser runtime errors');
  assert.deepEqual(report.backendRequests, [], 'Financial backend or other POST calls');
  const serious = report.accessibility.flatMap(check => check.violations.filter(violation => ['serious', 'critical'].includes(violation.impact)).map(violation => ({ ...violation, width: check.width, route: check.route })));
  assert.deepEqual(serious, [], 'Serious accessibility violations; inspect the JSON artifact');
  console.log(`News browser QA passed ${report.checked.length} responsive pages and ${report.interactions.length} interaction groups.`);
} catch (error) {
  report.failure = String(error.stack || error);
  console.error(report.failure);
  process.exitCode = 1;
} finally {
  await writeFile(`${artifacts}/qa-results.json`, JSON.stringify(report, null, 2));
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
