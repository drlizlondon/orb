// SOC-89 acceptance (Words page): Playwright at 390 px against a local static server and a stubbed Worker.
// The live Worker is never called. Run: node tests/words.spec.mjs
// (Playwright is not an Orb dependency; set PLAYWRIGHT_DIR to a node_modules that has it, and CHROMIUM_PATH if the default browser is missing.)
// WORDS_SHOT=/path/words-390.png also saves the 390 px picture of the Waiting tab.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, '..', 'dist');
const require = createRequire(import.meta.url);
const pwDir = process.env.PLAYWRIGHT_DIR || '/Users/lizzie/colourpuzzle/node_modules';
const { chromium } = require(path.join(pwDir, 'playwright'));
const TOKEN = 'test-token-not-real-0089'; // fake, test only

// Same recipe as scripts/social/reel-copy.mjs wordsHash, so the fixture hashes look like the Mac's.
const wordsHash = (lines, caption) => crypto.createHash('sha256').update(JSON.stringify({ lines, caption })).digest('hex').slice(0, 16);
const trial = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'words-trial-vibe.json'), 'utf8')); // a verbatim copy of the real batch
const mk = (x, extra = {}) => ({ key: x.key, onVideo: x.onVideo, caption: x.caption, status: x.status, wordsHash: wordsHash(x.onVideo, x.caption), rev: 0, ...extra });
const FIXTURE = () => [
  { batch: trial.batch, items: trial.items.map((x) => mk(x)) },
  { batch: 'test-states', items: [
    mk({ key: 'P', onVideo: ['test line 1'], caption: 'test caption P', status: 'draft' }, { pending: { action: 'approve', hash: 'x', at: '2026-12-03T10:00:00Z', rev: 1 }, rev: 1 }),
    mk({ key: 'E', onVideo: ['test old line'], caption: 'test old caption', status: 'draft' }, { pending: { action: 'edit', onVideo: ['test new line'], caption: 'test new caption', at: '2026-12-03T10:00:00Z', rev: 1 }, rev: 1 }),
    mk({ key: 'R', onVideo: ['test line R'], caption: 'test caption R', status: 'draft' }, { error: 'The words changed after you looked, so nothing was approved. Look again, then approve.' }),
    mk({ key: 'D', onVideo: ['test line D'], caption: 'test caption D', status: 'approved' }),
    mk({ key: 'S', onVideo: ['test s1', 'test s2', 'test s3', 'test s4', 'test s5', 'test s6'], caption: 'test caption S', status: 'draft' }),
  ] },
];
let batches, ops;
const stub = http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const send = (code, obj) => { res.writeHead(code, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.headers.authorization !== 'Bearer ' + TOKEN) return send(401, { ok: false, error: 'access token required' });
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.method === 'GET' && req.url === '/api/words') return send(200, { ok: true, batches });
    if (req.method === 'POST' && req.url === '/api/words/op') {
      const b = JSON.parse(body); ops.push(b);
      const item = batches.find((x) => x.batch === b.batch).items.find((i) => i.key === b.key);
      item.rev += 1; delete item.error;
      item.pending = { action: b.action, ...(b.action === 'edit' ? { onVideo: b.onVideo, caption: b.caption } : { hash: b.hash }), at: 'now', rev: item.rev };
      return send(200, { ok: true, item });
    }
    send(404, { ok: false, error: 'not found' });
  });
});
const statics = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(dist, p);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { res.writeHead(404); return res.end('no'); }
  const ext = path.extname(f);
  res.writeHead(200, { 'content-type': ext === '.svg' ? 'image/svg+xml' : ext === '.js' ? 'text/javascript' : 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(f));
});
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const stubPort = await listen(stub), pagePort = await listen(statics);
const BASE = `http://127.0.0.1:${stubPort}`;

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
let failed = 0;
async function t(name, fn, { token = TOKEN, noBase = false } = {}) {
  batches = FIXTURE(); ops = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.addInitScript(([b, k, nb]) => { try { if (!nb) { localStorage.setItem('orb_worker_base', b); if (k) localStorage.setItem('orb_approve_token', k); } } catch (e) {} }, [BASE, token, noBase]);
  const page = await ctx.newPage();
  const hosts = new Set();
  page.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http')) hosts.add(u.host); });
  page.on('pageerror', (e) => { throw e; });
  await page.goto(`http://127.0.0.1:${pagePort}/words/`);
  await page.waitForTimeout(250);
  try { await fn(page, hosts); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n  ')); }
  await ctx.close();
}
const ids = (page) => page.$$eval('#list .card', (els) => els.map((e) => e.dataset.id));
const card = (b, k) => `#list .card[data-id="${b}|${k}"]`;
const TB = trial.batch;

await t('the Waiting tab lists the trial-vibe batch verbatim: lines one per row, caption with its line breaks; only the Worker is called', async (page, hosts) => {
  const got = await ids(page);
  for (const x of trial.items) assert.ok(got.includes(`${TB}|${x.key}`), x.key);
  const a = trial.items[0];
  assert.deepEqual(await page.$$eval(card(TB, 'A') + ' .lines .row', (e) => e.map((x) => x.textContent)), a.onVideo);
  assert.equal(await page.$eval(card(TB, 'A') + ' .review', (e) => e.textContent), a.caption);
  const txt = await page.$eval(card(TB, 'A'), (e) => e.innerText);
  for (const s of ['On the video', 'Caption', 'Waiting for you', 'Approve', 'Edit']) assert.ok(txt.includes(s), s);
  assert.deepEqual([...hosts].sort(), [`127.0.0.1:${stubPort}`, `127.0.0.1:${pagePort}`].sort());
  assert.deepEqual(await page.$$eval('.tab', (e) => e.map((x) => x.textContent)), ['Waiting 7', 'Approved 1']);
});

await t('states are said in words, and the Mac error shows', async (page) => {
  const state = (k) => page.$eval(card('test-states', k) + ' .chip.status', (e) => e.textContent);
  assert.equal(await state('P'), 'Approved, waiting for the Mac');
  assert.equal(await state('E'), 'Edited, waiting for the Mac');
  assert.equal(await state('R'), 'Waiting for you');
  assert.ok((await page.$eval(card('test-states', 'R'), (e) => e.innerText)).includes('nothing was approved'));
  assert.deepEqual(await page.$$eval(card('test-states', 'E') + ' .lines .row', (e) => e.map((x) => x.textContent)), ['test new line'], 'a waiting edit shows the words she sent');
  assert.equal(await page.$(card('test-states', 'P') + ' button'), null, 'no buttons while a change waits for the Mac');
  await page.click('#tab-approved');
  assert.deepEqual(await ids(page), ['test-states|D']);
  assert.equal(await page.$eval(card('test-states', 'D') + ' .chip.status', (e) => e.textContent), 'Approved');
});

await t('Approve posts the right body (batch, key, action, the hash shown) and the card says it is waiting for the Mac', async (page) => {
  await page.click(card(TB, 'B') + ' button:has-text("Approve")');
  await page.waitForTimeout(200);
  assert.deepEqual(ops, [{ batch: TB, key: 'B', action: 'approve', hash: wordsHash(trial.items[1].onVideo, trial.items[1].caption) }]);
  assert.equal(await page.$eval(card(TB, 'B') + ' .chip.status', (e) => e.textContent), 'Approved, waiting for the Mac');
  assert.equal(await page.$(card(TB, 'B') + ' button'), null);
});

await t('Edit posts the right body: one textarea per line, add and remove a line, caption; nothing is sent until Save', async (page) => {
  await page.click(card(TB, 'C') + ' button:has-text("Edit")');
  assert.equal((await page.$$(card(TB, 'C') + ' textarea.line')).length, 3);
  assert.deepEqual(ops, []);
  await page.fill(card(TB, 'C') + ' textarea[aria-label="Line 1"]', 'test edited line 1');
  await page.click(card(TB, 'C') + ' button:has-text("Remove") >> nth=2');
  await page.click(card(TB, 'C') + ' button:has-text("Add line")');
  await page.fill(card(TB, 'C') + ' textarea[aria-label="Line 3"]', 'test added line');
  await page.fill(card(TB, 'C') + ' textarea[aria-label="Caption"]', 'test edited caption\n\nsecond paragraph');
  await page.click(card(TB, 'C') + ' button:has-text("Save")');
  await page.waitForTimeout(200);
  assert.deepEqual(ops, [{ batch: TB, key: 'C', action: 'edit', onVideo: ['test edited line 1', trial.items[2].onVideo[1], 'test added line'], caption: 'test edited caption\n\nsecond paragraph' }]);
  assert.equal(await page.$eval(card(TB, 'C') + ' .chip.status', (e) => e.textContent), 'Edited, waiting for the Mac');
});

await t('edit limits on the phone: 6 lines is the most, a blank line or caption is refused and nothing is sent', async (page) => {
  await page.click(card('test-states', 'S') + ' button:has-text("Edit")');
  assert.equal(await page.$(card('test-states', 'S') + ' button:has-text("Add line")'), null, 'no Add line at 6 lines');
  await page.fill(card('test-states', 'S') + ' textarea[aria-label="Line 2"]', '   ');
  await page.click(card('test-states', 'S') + ' button:has-text("Save")');
  assert.ok((await page.textContent('#say')).includes('Every line needs words'));
  await page.fill(card('test-states', 'S') + ' textarea[aria-label="Line 2"]', 'test s2');
  await page.fill(card('test-states', 'S') + ' textarea[aria-label="Caption"]', '');
  await page.click(card('test-states', 'S') + ' button:has-text("Save")');
  assert.ok((await page.textContent('#say')).includes('caption cannot be empty'));
  assert.deepEqual(ops, []);
  await page.click(card('test-states', 'S') + ' button:has-text("Cancel")');
  assert.equal(await page.$(card('test-states', 'S') + ' textarea'), null);
});

await t('no access code saved: the paste box shows and nothing is fetched from the Worker', async (page, hosts) => {
  assert.equal(await page.$eval('#conn', (e) => !e.hidden), true);
  assert.ok((await page.textContent('#set-state')).includes('Not connected'));
  assert.deepEqual([...hosts], [`127.0.0.1:${pagePort}`]);
  assert.deepEqual(await ids(page), []);
}, { token: '', noBase: true });

await t('a wrong access code says so and puts no reels on screen', async (page) => {
  assert.ok((await page.textContent('#say')).includes('wrong or old'));
  assert.deepEqual(await ids(page), []);
}, { token: 'wrong' });

await t('the page does not scroll sideways at 390 px (and the picture is saved when WORDS_SHOT is set)', async (page) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'no horizontal scroll');
  if (process.env.WORDS_SHOT) {
    // the trial-vibe batch only: hide the test-states cards so the picture shows the real fixture
    await page.addStyleTag({ content: '.card[data-id^="test-states"] { display: none; }' });
    await page.screenshot({ path: process.env.WORDS_SHOT, fullPage: true });
  }
});

await browser.close();
stub.close(); statics.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
