/* End-to-end check of the static Explorer in a real browser.
 *
 *   node tests/e2e/explorer.js            # needs Playwright (npm i -D playwright) and a Chromium
 *   SHOTS=/some/dir node tests/e2e/explorer.js   # also saves screenshots
 *
 * Not part of `make check`: CI runs the Python tests, which need no browser.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');

const SITE = process.env.SITE_URL || 'file://' + path.resolve(__dirname, '..', '..', 'site', 'index.html');
const DATA = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', 'data', 'resources.json'), 'utf8'));
const METHODS = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', 'data', 'methods.json'), 'utf8'));
const SHOTS = process.env.SHOTS;
// the labels the page shows come from data.js: read them the same way the page does
const sandbox = { window: {} };
require('vm').runInNewContext(fs.readFileSync(path.resolve(__dirname, '..', '..', 'site', 'data.js'), 'utf8'), sandbox);
const LABELS = sandbox.window.TM_DATA.labels;
const hayOf = (r) => words([r.id, r.title, r.authors, r.summary, r.limit, r.venue, r.doi, r.isbn, r.year,
  r.topics.map((t) => LABELS.topics[t] + ' ' + t).join(' '), LABELS.types[r.type], r.type, r.origin].join(' '));

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  -> ' + detail));
  if (!ok) failures++;
}
const words = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  let dialogs = 0;
  page.on('dialog', async (d) => { dialogs++; await d.dismiss(); });

  // 1. loads
  await page.goto(SITE);
  await page.waitForSelector('.card');
  check('title', (await page.title()).includes('Explorer'), await page.title());
  const stats = await page.$$eval('#stats dd', (els) => els.map((e) => e.textContent));
  check('stats show resources and methods', stats[0] === String(DATA.length) && stats[1] === String(METHODS.length), stats.join());
  check('first page has 40 cards', (await page.$$('.card')).length === 40);
  check('count text', (await page.textContent('#count')).startsWith(DATA.length + ' recursos'), await page.textContent('#count'));
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '1-acervo.png') });

  // 2. word-prefix search: "apt" must not match "adaptar"
  await page.fill('#q', 'apt');
  await page.waitForTimeout(250);
  const expectedApt = DATA.filter((r) => new RegExp('(^| )apt').test(' ' + hayOf(r))).length;
  const aptCount = await page.$$eval('.card', (c) => c.length);
  check('search "apt" returns only word-prefix matches', aptCount === Math.min(40, expectedApt) && expectedApt > 0 && expectedApt < 60, aptCount + ' vs ' + expectedApt);
  const hits = await page.$$eval('.card mark', (m) => m.length);
  check('search highlights matches', hits > 0, String(hits));
  await page.fill('#q', 'apt provenance');
  await page.waitForTimeout(250);
  const t1 = await page.$$eval('.card h3', (h3) => h3.map((e) => e.textContent));
  check('multi-term search finds HOLMES', t1.some((t) => /HOLMES/.test(t)), t1.join(' | '));
  check('hash keeps the query', (await page.evaluate(() => location.hash)).includes('q=apt+provenance'), await page.evaluate(() => location.hash));
  await page.fill('#q', 'zzzzqqqq');
  await page.waitForTimeout(250);
  check('empty state', (await page.$$('.empty')).length === 1);
  await page.fill('#q', '');
  await page.waitForTimeout(250);

  // 3. facets
  await page.check('.facet:has(legend:text("Grau da fonte")) input[value="A"]');
  const gradeA = DATA.filter((r) => r.grade === 'A').length;
  const grades = await page.$$eval('.card', (c) => c.map((e) => e.dataset.grade));
  check('grade A filter', grades.every((g) => g === 'A') && (await page.textContent('#count')).startsWith(gradeA + ' recursos'), (await page.textContent('#count')));
  await page.check('.facet:has(legend:text("Tema")) input[value="psychology"]');
  const psy = DATA.filter((r) => r.grade === 'A' && r.topics.includes('psychology')).length;
  check('grade A + psychology (AND across facets)', (await page.textContent('#count')).startsWith(psy + ' recurso'), await page.textContent('#count'));
  const cntA = await page.textContent('.facet:has(legend:text("Grau da fonte")) label:has(input[value="B"]) .n');
  const expB = DATA.filter((r) => r.grade === 'B' && r.topics.includes('psychology')).length;
  check('facet counts ignore their own facet', cntA === String(expB), cntA + ' vs ' + expB);
  const pills = await page.$$('.pill');
  check('active filter pills', pills.length === 2, String(pills.length));
  await pills[0].click();
  check('removing a pill widens results', (await page.$$('.pill')).length === 1);
  await page.click('#clear');
  check('clear resets', (await page.textContent('#count')).startsWith(DATA.length + ' recursos'));

  // 4. toggles
  await page.check('#t-featured');
  const feat = DATA.filter((r) => r.featured).length;
  check('featured toggle', (await page.textContent('#count')).startsWith(feat + ' recurso'), await page.textContent('#count'));
  await page.uncheck('#t-featured');
  await page.check('#t-checked');
  const chk = DATA.filter((r) => r.checked).length;
  check('verified toggle', (await page.textContent('#count')).startsWith(chk + ' recurso'), await page.textContent('#count'));
  await page.uncheck('#t-checked');

  // 5. sort + pagination
  await page.selectOption('#sort', 'year');
  const years = await page.$$eval('.card .by', (els) => els.slice(0, 10).map((e) => (e.textContent.match(/\b(19|20)\d\d\b/) || [0])[0]));
  check('sort by year puts newest first', Number(years[0]) >= Number(years[years.length - 1]) && Number(years[0]) >= 2024, years.join());
  await page.selectOption('#sort', 'title');
  const titles = await page.$$eval('.card h3', (e) => e.slice(0, 15).map((x) => x.textContent));
  const sortedTitles = titles.slice().sort((a, b) => a.localeCompare(b, 'pt'));
  check('sort by title', JSON.stringify(titles) === JSON.stringify(sortedTitles), titles.slice(0, 3).join(' | '));
  await page.click('#more');
  check('"Mostrar mais" adds a page', (await page.$$('.card')).length === 80);
  await page.selectOption('#sort', 'relevance');

  // 6. URL state survives a reload
  await page.check('.facet:has(legend:text("Tipo")) input[value="tool"]');
  await page.fill('#q', 'sigma');
  await page.waitForTimeout(250);
  const before = await page.textContent('#count');
  const hash = await page.evaluate(() => location.hash);
  await page.reload();
  await page.waitForSelector('.card');
  check('state restored from the URL', (await page.textContent('#count')) === before && (await page.inputValue('#q')) === 'sigma' && (await page.isChecked('.facet:has(legend:text("Tipo")) input[value="tool"]')), hash);
  await page.goto(SITE + '#tab=acervo');
  await page.waitForSelector('.card');

  // 7. permalink by id
  await page.goto(SITE + '#tab=acervo&id=holmes');
  await page.waitForSelector('.card');
  check('id permalink shows one record', (await page.$$('.card')).length === 1 && (await page.textContent('.card h3')).includes('HOLMES'));
  await page.goto(SITE + '#tab=acervo');
  await page.waitForSelector('.card');

  // 8. CSV
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#csv')]);
  const csvPath = path.join(os.tmpdir(), 'tm-e2e.csv');
  await download.saveAs(csvPath);
  const lines = fs.readFileSync(csvPath, 'utf8').trim().split(/\r\n/);
  check('CSV has header and one row per result', lines.length === DATA.length + 1 && lines[0].includes('title'), String(lines.length));

  // 9. external links are safe
  const bad = await page.$$eval('.card h3 a', (as) => as.filter((a) => !a.href.startsWith('https://') || !/noopener/.test(a.rel) || a.target !== '_blank').length);
  check('card links are https, noopener, new tab', bad === 0, String(bad));

  // 10. methods tab
  await page.click('.tabs a[data-tab="metodos"]');
  await page.waitForSelector('.method');
  check('methods render', (await page.$$('.method')).length === METHODS.length, String((await page.$$('.method')).length));
  await page.fill('#mq', 'stride');
  await page.waitForTimeout(250);
  const mnames = await page.$$eval('.method h3', (e) => e.map((x) => x.textContent));
  check('method search', mnames.some((n) => n === 'STRIDE'), mnames.join());
  await page.fill('#mq', '');
  await page.selectOption('#mstatus', 'legacy');
  const legacy = METHODS.filter((m) => m.status === 'legacy').length;
  check('method status filter', (await page.$$('.method')).length === legacy, String((await page.$$('.method')).length));
  await page.selectOption('#mstatus', '');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, '2-metodos.png') });
  await page.fill('#mq', 'stride');
  await page.waitForTimeout(250);
  await page.click('.method .src');
  await page.waitForSelector('.card');
  check('method source opens the record', (await page.$$('.card')).length === 1 && (await page.evaluate(() => location.hash)).includes('id='), await page.evaluate(() => location.hash));

  // 11. about tab
  await page.click('.tabs a[data-tab="graus"]');
  check('about lists A to E', (await page.$$('.grade-row')).length === 5);

  // 12. hostile input stays inert
  await page.goto(SITE + '#tab=acervo&q=' + encodeURIComponent('<img src=x onerror=alert(1)>'));
  await page.waitForSelector('#count');
  check('markup in the query is inert', dialogs === 0 && (await page.$$('#list img')).length === 0);

  // 13. keyboard shortcut
  await page.goto(SITE + '#tab=acervo');
  await page.waitForSelector('.card');
  await page.keyboard.press('/');
  check('"/" focuses the search box', await page.evaluate(() => document.activeElement && document.activeElement.id === 'q'));

  // 14. mobile
  const mobile = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const mp = await mobile.newPage();
  mp.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message));
  await mp.goto(SITE);
  await mp.waitForSelector('.card');
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('no horizontal overflow at 390px', overflow <= 1, String(overflow));
  check('filters hidden until toggled', !(await mp.isVisible('#filters')));
  await mp.click('#toggle-filters');
  check('filters toggle opens', await mp.isVisible('#filters'));
  if (SHOTS) await mp.screenshot({ path: path.join(SHOTS, '3-mobile.png') });
  await mobile.close();

  // 15. dark scheme
  const dark = await browser.newContext({ viewport: { width: 1200, height: 800 }, colorScheme: 'dark' });
  const dp = await dark.newPage();
  dp.on('pageerror', (e) => errors.push('dark pageerror: ' + e.message));
  await dp.goto(SITE);
  await dp.waitForSelector('.card');
  const bg = await dp.evaluate(() => getComputedStyle(document.body).backgroundColor);
  check('dark scheme applies', bg === 'rgb(23, 21, 15)', bg);
  if (SHOTS) await dp.screenshot({ path: path.join(SHOTS, '4-dark.png') });
  await dark.close();

  check('no console or page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(failures ? `\n${failures} falha(s)` : '\nok');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
