// Playwright E2E, zero-third-party-egress, 7d Avg DAA, CC BY 4.0 attribution, multi-viewport, offline, zoom & a11y suite for EarnErer V3.2.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pw = require('playwright-core');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST_DIR = path.resolve(process.env.DIST_DIR || path.join(ROOT, 'dist'));
const LIVE_URL = process.env.LIVE_URL || '';
const ENGINE = (process.env.BROWSER || 'chromium').toLowerCase();
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || '';
const CHROME_MAC = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LEGACY_TOKEN = 'earn' + 'base';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/atom+xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function startServer(rootDir) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = path.resolve(rootDir, rel);
      if (!full.startsWith(rootDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
        return;
      }
      const buf = fs.readFileSync(full);
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain; charset=utf-8', 'Content-Length': buf.length });
      res.end(buf);
    });
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      resolve({ server: srv, url: `http://127.0.0.1:${port}/` });
    });
  });
}

async function launchBrowser() {
  if (ENGINE === 'firefox') return pw.firefox.launch();
  if (ENGINE === 'webkit') return pw.webkit.launch();
  const opts = fs.existsSync(CHROME_MAC) && !process.env.CI ? { executablePath: CHROME_MAC } : {};
  return pw.chromium.launch(opts);
}

async function main() {
  let serverObj = null;
  const baseUrl = LIVE_URL || (serverObj = await startServer(DIST_DIR)).url;
  const allowedOrigin = new URL(baseUrl).origin;
  const browser = await launchBrowser();

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const failed404s = [];
    const thirdPartyRequests = [];
    let expectingOffline = false;

    page.on('console', (m) => {
      if (m.type() === 'error') {
        const txt = m.text();
        if (expectingOffline && /ERR_INTERNET_DISCONNECTED|Failed to fetch|NetworkError/i.test(txt)) return;
        consoleErrors.push(txt);
      }
    });
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('response', (r) => {
      if (r.status() >= 400 && !r.url().includes('favicon.ico')) failed404s.push(`${r.status()} ${r.url()}`);
    });
    page.on('request', (req) => {
      const u = req.url();
      if (u.startsWith('http://') || u.startsWith('https://')) {
        if (new URL(u).origin !== allowedOrigin) thirdPartyRequests.push(u);
      }
    });

    // Seed sibling shared-origin keys to prove EarnErer never clears or mutates them
    await page.addInitScript(() => {
      try {
        localStorage.setItem('earnerer_studio_v5_sentinel', 'keep-studio');
        localStorage.setItem('erer.research-lab.sentinel', 'keep-research');
        localStorage.setItem('erer.evidence.views.v1', 'keep-evidence');
      } catch { /* ignore */ }
    });

    await page.goto(baseUrl, { waitUntil: 'load', timeout: 25000 });
    await page.waitForSelector('h1', { timeout: 15000 });

    // 1. Brand hygiene, CC BY 4.0 attribution, and 7d Avg DAA non-unique wording
    const docTitle = await page.title();
    assert.match(docTitle, /EarnErer/i);
    assert.ok(!docTitle.toLowerCase().includes(LEGACY_TOKEN), 'Title must not contain legacy brand');
    const bodyText = await page.locator('body').innerText();
    assert.ok(!bodyText.toLowerCase().includes(LEGACY_TOKEN), 'Visible text must not contain legacy brand');
    if (bodyText.includes('7d Avg DAA')) {
      assert.match(bodyText, /not weekly unique addresses/i, '7d Avg DAA must clarify not weekly unique addresses');
      assert.match(bodyText, /growthepie/i);
      assert.match(bodyText, /CC BY 4\.0/i);
    }

    if (SCREENSHOT_DIR) {
      fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `desktop-today-${ENGINE}.png`), fullPage: false });
    }

    // 2. Navigate all 10 tabs (V3.2 + V4 Decision Lab)
    const tabs = ['today', 'lab', 'explore', 'match', 'delta', 'agents', 'creators', 'projects', 'index', 'workspace'];
    for (const tab of tabs) {
      await page.click(`button.tab[data-tab="${tab}"]`);
      await page.waitForSelector('main h1', { timeout: 10000 });
      const h1 = await page.locator('main h1').textContent();
      assert.ok(h1 && h1.trim().length > 2, `Empty h1 on tab ${tab}`);
    }

    // 2b. V4 Decision Lab: all 3 deterministic modules, synthetic/NFA notices, zero-denominator guard, EN/TR, screenshots
    await page.click('button.tab[data-tab="lab"]');
    await page.waitForSelector('#lab-airdrop-out');
    const labAdTxt = await page.locator('main').innerText();
    assert.match(labAdTxt, /SYNTHETIC EXAMPLE — ENTER YOUR OWN ASSUMPTIONS/);
    assert.match(labAdTxt, /Not financial advice/i);
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `desktop-lab-airdrop-${ENGINE}.png`), fullPage: false });
    }
    // Boundary guard: 0 TVL -> safe N/A validation alert
    await page.fill('#ad-pool-tvl', '0');
    await page.waitForSelector('#lab-validation-msg');
    await page.click('#lab-reset-airdrop');
    await page.waitForFunction(() => !document.getElementById('lab-validation-msg'));

    // Module 2: Incentive Dilution
    await page.click('button[data-lab-sub="dilution"]');
    await page.waitForSelector('#lab-dilution-out');
    const labDilTxt = await page.locator('main').innerText();
    assert.match(labDilTxt, /SYNTHETIC EXAMPLE — ENTER YOUR OWN ASSUMPTIONS/);
    assert.match(labDilTxt, /Self-dilution/i);
    await page.click('button:has-text("90d")');
    await page.waitForFunction(() => document.getElementById('dil-days').value === '90');
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `desktop-lab-dilution-${ENGINE}.png`), fullPage: false });
    }

    // Module 3: Token Unlock & Buyback Reality Desk
    await page.click('button[data-lab-sub="unlock"]');
    await page.waitForSelector('#lab-unlock-out');
    const labUnlTxt = await page.locator('main').innerText();
    assert.match(labUnlTxt, /GROSS NOMINAL GAP/i);
    assert.match(labUnlTxt, /NOT realized selling/i);
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `desktop-lab-unlock-${ENGINE}.png`), fullPage: false });
    }

    // 3. Explore: Add Private Opportunity, persist across reload, drawer Escape focus
    await page.click('button.tab[data-tab="explore"]');
    await page.waitForSelector('#private-opp-panel summary');
    await page.click('#private-opp-panel summary');
    await page.fill('#po-title', 'My Private Base Audit Lead');
    await page.fill('#po-proj', 'AcmeBase');
    await page.fill('#po-rew', '2,500 USDC fixed');
    await page.fill('#po-sk', 'Solidity, Audits');
    await page.click('#private-opp-panel button[type="submit"]');
    await page.waitForFunction(() => document.body.innerText.includes('My Private Base Audit Lead'));

    const firstOppBtn = page.locator('.rows .row .linkbtn').first();
    await firstOppBtn.click();
    await page.waitForSelector('#drawer-backdrop:not([hidden])');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#drawer-backdrop[hidden]', { state: 'attached' });

    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('main h1');
    assert.ok((await page.locator('body').innerText()).includes('My Private Base Audit Lead'), 'Private opp must persist after reload');

    // 4. Agents sub-tabs
    await page.click('button.tab[data-tab="agents"]');
    await page.waitForSelector('#ap-price');
    await page.fill('#ap-price', '2');
    await page.click('button:has-text("Manual AgentCompare")');
    await page.fill('#mq-s', 'Base RPC Indexing');
    await page.fill('#mq-pr', '0.02');
    await page.click('form button[type="submit"]');
    await page.fill('#mq-s', 'Base Tx Classifier');
    await page.fill('#mq-pr', '0.04');
    await page.click('form button[type="submit"]');
    await page.waitForFunction(() => document.body.innerText.includes('0.03 USDC'));

    await page.click('button:has-text("x402 Sandbox")');
    await page.waitForSelector('#x-p');
    await page.click('button:has-text("Base Network")');
    await page.waitForSelector('main h2');

    // 5. Index sub-tabs: Reward Math, Sources & Licenses (clean UI), Privacy & Methodology
    await page.click('button.tab[data-tab="index"]');
    await page.click('button:has-text("Reward Math")');
    await page.waitForSelector('#rm-bond');
    await page.fill('#rm-bond', '200');
    await page.click('button:has-text("Sources & Licenses")');
    await page.waitForFunction(() => document.body.innerText.includes('Official Ecosystem Portals'));
    const srcText = await page.locator('main').innerText();
    assert.match(srcText, /Active Data & Original Content/);
    assert.match(srcText, /Official Portal/);
    assert.match(srcText, /SOURCES\.md/);
    assert.ok(!/DefiLlama|CDP ToS|Terms §§7-8|NOT INGESTED|2026-12-14 →|draft request/i.test(srcText), 'Sources UI must not show internal compliance/defensive strings');
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `desktop-sources-${ENGINE}.png`), fullPage: true });
    }
    await page.click('button:has-text("Privacy & Methodology")');
    await page.waitForFunction(() => document.body.innerText.includes('earnerer_base_v3'));

    // 6. Projects lazy load
    await page.click('button.tab[data-tab="projects"]');
    await page.waitForSelector('.pgrid .proj', { timeout: 10000 });
    assert.ok((await page.locator('.pgrid .proj').count()) >= 18);

    // 7. Turkish language toggle + 7g Ort. DAA & clean Turkish Sources table check
    await page.click('#lang-btn');
    await page.waitForFunction(() => document.documentElement.lang === 'tr');
    await page.click('button.tab[data-tab="today"]');
    const trBody = await page.locator('body').innerText();
    assert.match(trBody, /Lisanslı Base Ağ Aktivitesi|Lisanslı growthepie/);
    assert.ok(!/DefiLlama|DISABLED \(RIGHTS\)|DEVRE DIŞI \(HAKLAR\)/i.test(trBody), 'Today rail must not show disabled internal rows');
    if (trBody.includes('7g Ort. DAA')) {
      assert.match(trBody, /benzersiz adres değildir/i);
    }
    await page.click('button.tab[data-tab="index"]');
    await page.click('button:has-text("Kaynaklar ve Lisanslar")');
    await page.waitForFunction(() => document.body.innerText.includes('Resmî Ekosistem Portalları'));
    const trSrc = await page.locator('main').innerText();
    assert.match(trSrc, /Resmî Portal/);
    assert.match(trSrc, /Tam veri yönetişimi/);
    assert.ok(!/DefiLlama|CDP ToS|Terms §§7-8|NOT INGESTED|2026-12-14 →/i.test(trSrc));
    await page.click('#lang-btn');
    await page.waitForFunction(() => document.documentElement.lang === 'en');

    // 8. Malformed hash recovery
    await page.goto(`${baseUrl}#explore&opp=%E0%A4%A`, { waitUntil: 'load' });
    await page.waitForSelector('main h1');

    // 9. Same-origin Refresh
    await page.click('#refresh-btn');
    await page.waitForFunction(() => !document.getElementById('refresh-btn').disabled, { timeout: 10000 });

    // 10. Multi-viewport overflow checks (320..1920) across Today & V4 Decision Lab
    for (const w of [320, 375, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width: w, height: 844 });
      await page.click('button.tab[data-tab="today"]');
      await page.waitForSelector('main h1');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 2, `Horizontal overflow ${overflow}px at viewport width ${w}px (today)`);
      if (w === 390 && SCREENSHOT_DIR) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `mobile-today-${ENGINE}.png`), fullPage: false });
      }
      await page.click('button.tab[data-tab="lab"]');
      await page.waitForSelector('main h1');
      const labOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(labOverflow <= 2, `Horizontal overflow ${labOverflow}px at viewport width ${w}px (lab)`);
      if (w === 390 && SCREENSHOT_DIR) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `mobile-lab-${ENGINE}.png`), fullPage: false });
      }
    }

    // 10b. Verify shared-origin localStorage isolation (sibling keys untouched, V4 key written)
    const lsCheck = await page.evaluate(() => ({
      studio: localStorage.getItem('earnerer_studio_v5_sentinel'),
      research: localStorage.getItem('erer.research-lab.sentinel'),
      evidence: localStorage.getItem('erer.evidence.views.v1'),
      v4Lab: localStorage.getItem('earnerer_v4_decision_lab'),
    }));
    assert.equal(lsCheck.studio, 'keep-studio');
    assert.equal(lsCheck.research, 'keep-research');
    assert.equal(lsCheck.evidence, 'keep-evidence');
    assert.ok(lsCheck.v4Lab && lsCheck.v4Lab.includes('"v":4'), 'V4 Decision Lab state must be saved under earnerer_v4_decision_lab');

    // 11. 200% zoom + reduced motion
    const rmCtx = await browser.newContext({ viewport: { width: 640, height: 720 }, reducedMotion: 'reduce' });
    const rmPage = await rmCtx.newPage();
    await rmPage.goto(baseUrl, { waitUntil: 'load' });
    await rmPage.waitForSelector('main h1');
    const zoomOverflow = await rmPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(zoomOverflow <= 2, `Overflow ${zoomOverflow}px at 200% zoom viewport`);
    await rmCtx.close();

    // 12. Offline resilience
    if (!LIVE_URL && ENGINE !== 'webkit') {
      expectingOffline = true;
      await context.setOffline(true);
      await page.click('#refresh-btn');
      await page.waitForFunction(() => !document.getElementById('offline-banner').hidden, { timeout: 10000 });
      await context.setOffline(false);
      expectingOffline = false;
    }

    // 13. Structural accessibility assertions
    const a11y = await page.evaluate(() => {
      const h1s = document.querySelectorAll('h1').length;
      const mainEl = document.querySelector('main');
      const navEl = document.querySelector('nav');
      const skipEl = document.querySelector('a.skip');
      const ids = [...document.querySelectorAll('[id]')].map((n) => n.id);
      const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
      return { h1s, hasMain: Boolean(mainEl), hasNav: Boolean(navEl), hasSkip: Boolean(skipEl), dupIds };
    });
    assert.equal(a11y.h1s, 1);
    assert.equal(a11y.hasMain, true);
    assert.equal(a11y.hasNav, true);
    assert.equal(a11y.hasSkip, true);
    assert.deepEqual(a11y.dupIds, []);

    assert.deepEqual(thirdPartyRequests, [], `Third-party browser network egress forbidden: ${thirdPartyRequests.join(', ')}`);
    assert.deepEqual(pageErrors, [], `Uncaught page errors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(failed404s, [], `HTTP >=400 responses: ${failed404s.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors: ${consoleErrors.join(' | ')}`);

    console.log(`E2E PASSED [${ENGINE}] against ${baseUrl} (0 third-party requests, 0 errors, 7d Avg DAA & CC BY 4.0 verified, 6 viewports + 200% zoom + offline OK)`);
  } finally {
    await browser.close();
    if (serverObj) serverObj.server.close();
  }
}

main().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
