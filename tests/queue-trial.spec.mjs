// 7 Dec: Orb's Trial tab shows the reels in the trial poster's order with their times, lets her watch and Hold, and says "Nothing due" when the plan is empty.
// Playwright against a local static server + a MOCKED Worker (no live Worker, fake token). Run: node tests/queue-trial.spec.mjs   (PLAYWRIGHT_DIR / CHROMIUM_PATH as in queue.spec.mjs)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = process.env.PAGE_FILE || path.join(root, 'dist/carousel-insta/index.html');
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.PLAYWRIGHT_DIR || '/Users/lizzie/colourpuzzle/node_modules', 'playwright'));
const TOKEN = 'test-token-not-real-0001';
const MP4 = Buffer.from('not-a-real-mp4');
const HOUR = 3600000;
const lon = (ms, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o }).format(new Date(ms));
const hm = ms => lon(ms, { hour: '2-digit', minute: '2-digit', hour12: false });
const day = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(ms));
// ranks ascend with the slots, as the poster writes them (rank 1 = the earliest slot, already due)
const reel = (id, o) => ({ id, kind: 'reel', account: 'drliz', dest: ['ig-trial'], title: 'R ' + id, caption: 'Reel caption ' + id + '.', media: { video: `/api/reels/${id}/video` }, qstate: 'ready', createdAt: '2026-12-07T07:00:00Z', ...o });
let now = Date.now(); let items = []; let calls = []; let videoStatus = 200;
const FIX = () => {
  now = Date.now();
  return [ // the Worker's order is NOT the posting order: rank decides
    reel('r-c', { trialRank: 4, trialSlot: new Date(now + 50 * HOUR).toISOString() }),
    reel('r-h', { qstate: 'held', hold: { by: 'lizzie', at: 'x' } }),
    reel('r-a', { decidable: true, trialRank: 2, trialSlot: new Date(now + 2 * HOUR).toISOString() }),
    reel('r-b', { trialRank: 3, trialSlot: new Date(now + 26 * HOUR).toISOString() }),
    reel('r-d', { trialRank: 1, trialSlot: new Date(now - HOUR).toISOString() }),
  ];
};
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const worker = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const j = (s, o) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let raw = ''; req.on('data', c => { raw += c; });
  req.on('end', () => {
    const body = raw ? JSON.parse(raw) : null;
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return j(401, { ok: false });
    if (u.pathname === '/api/concepts') return j(200, { ok: true, concepts: [] });
    if (u.pathname === '/api/series') return j(200, { ok: true, last: 6, next: 7, assigned: [] });
    if (u.pathname === '/api/album') return j(200, { ok: true, photos: [] });
    if (u.pathname === '/api/album-stats') return j(200, { ok: true, stats: null });
    if (u.pathname === '/api/reels') return j(200, { ok: true, reels: [] });
    calls.push({ method: req.method, path: u.pathname + u.search, body });
    if (u.pathname === '/api/queue') {
      const f = u.searchParams.get('filter') || 'needs_you';
      const list = f === 'trial' ? items.filter(i => i.dest.includes('ig-trial') && ['ready', 'scheduled', 'held', 'failed'].includes(i.qstate)) : [];
      return j(200, { ok: true, items: list, counts: { trial: list.length, needs_you: 0 } });
    }
    let m = /^\/api\/reels\/([\w-]+)\/video$/.exec(u.pathname);
    if (m) { if (videoStatus !== 200) { res.writeHead(videoStatus, cors); return res.end(); } res.writeHead(200, { ...cors, 'content-type': 'video/mp4' }); return res.end(MP4); }
    m = /^\/api\/queue\/([\w-]+)\/(hold|release)$/.exec(u.pathname);
    if (m && req.method === 'POST') {
      const it = items.find(i => i.id === m[1]); if (!it) return j(404, { ok: false });
      if (m[2] === 'hold') { it.qstate = 'held'; it.hold = { by: body.by, at: 'x' }; it.decidable = false; /* queue.js isDecidable: only a coordinator hold stays decidable */ } else { delete it.hold; it.qstate = 'ready'; it.decidable = true; }
      return j(200, { ok: true, item: it });
    }
    j(404, { ok: false });
  });
});
const pageHtml = fs.readFileSync(FILE);
const site = http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (p === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(pageHtml); }
  const f = path.join(root, 'dist/carousel-insta', p.slice(1));
  if (/^\/[\w.-]+\.js$/.test(p) && fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(f)); }
  res.writeHead(404); res.end('no');
});
await new Promise(r => worker.listen(0, '127.0.0.1', r));
await new Promise(r => site.listen(0, '127.0.0.1', r));
const W = `http://127.0.0.1:${worker.address().port}`, S = `http://127.0.0.1:${site.address().port}/`;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const results = [];
const check = async (name, fn) => { items = FIX(); calls = []; videoStatus = 200; try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' :: ' + e.message.split('\n')[0]]); } };
async function open(hash = '#queue-trial') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.href), r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await ctx.newPage();
  await page.addInitScript(([b, t]) => { localStorage.setItem('orb_worker_base', b); localStorage.setItem('orb_approve_token', t); localStorage.setItem('orb.queueFilter', 'feed'); }, [W, TOKEN]);
  await page.goto(S + hash); await page.waitForTimeout(500);
  return { page, ctx };
}
const ids = page => page.locator('.q-card').evaluateAll(els => els.map(e => e.dataset.id));
const status = (page, id) => page.locator(`.q-card[data-id="${id}"] .q-status`).textContent();

await check('#queue-trial opens the Trial tab; cards are in posting order (rank), unranked-held last, whatever order the Worker sent', async () => {
  const { page, ctx } = await open(); await page.waitForSelector('.q-card');
  assert.equal(await page.locator('#q-filter-label').textContent(), 'Trial');
  assert.deepEqual(await ids(page), ['r-d', 'r-a', 'r-b', 'r-c', 'r-h']);
  await ctx.close();
});
await check('each upcoming card says when it posts (today / tomorrow / a dated day, London time); a slot already passed says due now; held says it will not post', async () => {
  const { page, ctx } = await open(); await page.waitForSelector('.q-card');
  const label = (iso) => { const ms = Date.parse(iso); const d = day(ms); return 'Posts ' + (d === day(now) ? 'today' : d === day(now + 24 * HOUR) ? 'tomorrow' : lon(ms, { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + hm(ms); };
  const slot = id => items.find(i => i.id === id).trialSlot;
  assert.equal(await status(page, 'r-a'), label(slot('r-a')));
  assert.equal(await status(page, 'r-b'), label(slot('r-b')));
  assert.equal(await status(page, 'r-c'), label(slot('r-c')));
  assert.equal(await status(page, 'r-d'), 'Due now · posts on the next run');
  assert.equal(await status(page, 'r-h'), 'On hold · will not post');
  await ctx.close();
});
await check('Hold sends the existing hold call, the reels behind it move up into the earlier slots, and Let it go releases it', async () => {
  const { page, ctx } = await open(); await page.waitForSelector('.q-card');
  assert.deepEqual(await page.locator('.q-card[data-id="r-a"] .q-act').allTextContents(), ['Trial', 'Feed + trial', 'Needs edits', 'Trash', 'Hold'], 'a ready (decidable) trial reel also has Hold on the Trial tab');
  const bSlot = await status(page, 'r-b');
  await page.locator('.q-card[data-id="r-a"] [data-act="hold"]').click(); await page.waitForTimeout(400);
  const h = calls.find(c => /\/hold$/.test(c.path));
  assert.equal(h.path, '/api/queue/r-a/hold'); assert.equal(h.body.by, 'lizzie');
  assert.equal(await status(page, 'r-a'), 'On hold · will not post');
  assert.notEqual(await status(page, 'r-b'), bSlot, 'r-b moved up into the slot r-a gave up');
  assert.equal(await status(page, 'r-b'), await (async () => { const ms = Date.parse(items.find(i => i.id === 'r-a').trialSlot); const d = day(ms); return 'Posts ' + (d === day(now) ? 'today' : d === day(now + 24 * HOUR) ? 'tomorrow' : lon(ms, { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + hm(ms); })());
  assert.equal(await page.locator('.q-card[data-id="r-h"] [data-act="release"]').textContent(), 'Let it go');
  await page.locator('.q-card[data-id="r-a"] [data-act="release"]').click(); await page.waitForTimeout(400);
  assert.ok(calls.some(c => c.path === '/api/queue/r-a/release'));
  await ctx.close();
});
await check('G1 an empty plan says Nothing due and draws no placeholder card', async () => {
  items = [];
  const { page, ctx } = await open(); await page.waitForSelector('#q-empty:not([hidden])');
  assert.equal(await page.locator('#q-empty-text').textContent(), 'Nothing due.');
  assert.equal(await page.locator('.q-card').count(), 0);
  await ctx.close();
});
await check('the first card holds the video (muted autoplay, tap for sound); if it cannot be fetched the card says so plainly', async () => {
  let o = await open(); await o.page.waitForSelector('.q-card');
  assert.ok(await o.page.locator('.q-card[data-id="r-d"] video.q-v').count());
  await o.page.waitForFunction(() => document.querySelector('.q-card[data-id="r-d"] video.q-v').getAttribute('src'));
  assert.equal(await o.page.locator('.q-card[data-id="r-d"] video.q-v').evaluate(v => v.muted), true);
  await o.page.locator('.q-card[data-id="r-d"] video.q-v').click({ force: true });
  assert.equal(await o.page.locator('.q-card[data-id="r-d"] video.q-v').evaluate(v => v.muted), false);
  await o.ctx.close();
  videoStatus = 404;
  o = await open(); await o.page.waitForSelector('.q-card'); await o.page.waitForTimeout(600);
  assert.equal(await o.page.locator('.q-card[data-id="r-d"] .q-wait').textContent(), 'Could not get the video.');
  await o.ctx.close();
});
await check('other tabs are untouched: a feed item on hold still says "On hold · nothing posts"', async () => {
  const src = fs.readFileSync(FILE, 'utf8');
  assert.ok(src.includes("case 'held': return 'On hold · nothing posts';"));
});
await browser.close(); worker.close(); site.close();
for (const [s, n] of results) console.log(s, n);
console.log(`${results.filter(r => r[0] === 'PASS').length} passed, ${results.filter(r => r[0] === 'FAIL').length} failed`);
process.exit(results.some(r => r[0] === 'FAIL') ? 1 : 0);
