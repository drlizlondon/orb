// SOC-80.3 acceptance: Trial / Feed / Needs edits / Trash on the Orb #queue screen. Playwright against a local static server + a MOCKED Worker (no live Worker, no real token).
// Run: node tests/queue-decide.spec.mjs   (PLAYWRIGHT_DIR / CHROMIUM_PATH / PAGE_FILE as in queue.spec.mjs)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const FILE = process.env.PAGE_FILE || path.join(root, 'dist/carousel-insta/index.html');
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.PLAYWRIGHT_DIR || '/Users/lizzie/colourpuzzle/node_modules', 'playwright'));
const TOKEN = 'test-token-not-real-0001'; // fake, test only
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const car = (id, o) => ({ id, kind: 'carousel', account: 'drliz', dest: ['ig-feed'], title: 'T ' + id, caption: 'Caption for ' + id + '.', media: { slides: [1, 2].map(n => `/img/${id}/${n}.png`) }, qstate: 'ready', decidable: true, feedBlocked: null, createdAt: '2026-11-30T07:00:00Z', ...o });
const reel = (id, o) => ({ id, kind: 'reel', account: 'drliz', dest: ['ig-trial'], title: 'R ' + id, caption: 'Reel caption ' + id + '.', media: { video: `/api/reels/${id}/video` }, qstate: 'muse_review', decidable: true, feedBlocked: null, createdAt: '2026-11-30T07:00:00Z', ...o });
const FIX = () => [
  reel('r-1'), reel('r-2'), reel('r-bet', { caption: 'Muse is a hater', feedBlocked: 'bet content ("hater") is trial-only, never the feed (ruling 2026-11-30)' }),
  car('d-1'), car('d-done', { decidable: false, qstate: 'posted' })
];
let items = FIX(); let calls = [];
const toDecide = i => i.decidable && !i.decision;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const worker = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const j = (s, o) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let raw = ''; req.on('data', c => { raw += c; });
  req.on('end', () => {
    let body = null; try { body = raw ? JSON.parse(raw) : null; } catch (e) { body = null; }
    if (/^\/img\//.test(u.pathname)) { res.writeHead(200, { ...cors, 'content-type': 'image/png' }); return res.end(PNG); }
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return j(401, { ok: false });
    if (['/api/concepts'].includes(u.pathname)) return j(200, { ok: true, concepts: [] });
    if (u.pathname === '/api/series') return j(200, { ok: true, last: 6, next: 7, assigned: [] });
    if (u.pathname === '/api/album') return j(200, { ok: true, photos: [] });
    if (u.pathname === '/api/album-stats') return j(200, { ok: true, stats: null });
    if (u.pathname === '/api/reels') return j(200, { ok: true, reels: [] });
    if (/^\/api\/reels\/[\w-]+\/video$/.test(u.pathname)) { res.writeHead(200, { ...cors, 'content-type': 'video/mp4' }); return res.end(Buffer.from('x')); }
    calls.push({ method: req.method, path: u.pathname + u.search, body });
    if (u.pathname === '/api/queue') {
      const f = u.searchParams.get('filter') || 'needs_you';
      const list = f === 'to_decide' ? items.filter(toDecide) : f === 'all' ? items : [];
      return j(200, { ok: true, items: list, counts: { to_decide: items.filter(toDecide).length, needs_you: 0, trial: 0, feed: 0, story: 0, tiktok: 0, posted: 0 } });
    }
    const m = /^\/api\/queue\/([\w-]+)\/(decide|edit)$/.exec(u.pathname);
    if (m && req.method === 'POST') {
      const it = items.find(i => i.id === m[1]); if (!it) return j(404, { ok: false });
      if (m[2] === 'edit') { if (body.caption !== undefined) { it.caption = body.caption; it.qstate = 'muse_review'; } return j(200, { ok: true, item: it }); }
      if (body.choice === 'feed' && it.feedBlocked) return j(409, { ok: false, error: 'bet-content' });
      if (body.choice === 'trash') { it.qstate = 'dropped'; it.decidable = false; }
      else if (body.choice === 'edit') { it.qstate = 'building'; it.decidable = false; it.rework = { note: body.note }; }
      else { it.decision = { choice: body.choice, by: body.by }; it.dest = body.choice === 'trial' ? ['ig-trial'] : it.kind === 'reel' ? ['ig-feed', 'ig-trial'] : ['ig-feed']; }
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
const check = async (name, fn) => { items = FIX(); calls = []; try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' :: ' + e.message.split('\n')[0]]); } };
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.href), r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await ctx.newPage();
  await page.addInitScript(([b, t]) => { localStorage.setItem('orb_worker_base', b); localStorage.setItem('orb_approve_token', t); localStorage.setItem('orb.queueFilter', 'to_decide'); }, [W, TOKEN]);
  await page.goto(S + '#queue');
  await page.waitForSelector('.q-card', { timeout: 8000 });
  return { page, ctx };
}
const btn = (page, id, a) => page.locator(`.q-card[data-id="${id}"] [data-act="${a}"]`);
const decides = () => calls.filter(c => /\/decide$/.test(c.path));

await check('four buttons render in order on a reel: Trial, Feed + trial, Needs edits, Trash; a carousel says Feed', async () => {
  const { page, ctx } = await open();
  assert.deepEqual(await page.locator('.q-card[data-id="r-1"] .q-actions button').allTextContents(), ['Trial', 'Feed + trial', 'Needs edits', 'Trash']);
  assert.deepEqual(await page.locator('.q-card[data-id="d-1"] .q-actions button').allTextContents(), ['Trial', 'Feed', 'Needs edits', 'Trash']);
  assert.equal(await page.locator('.q-card[data-id="d-done"] .q-actions.row').count(), 0, 'a posted item is not decidable');
  assert.equal(await page.locator('.q-card[data-id="r-1"] .q-actions').evaluate(e => getComputedStyle(e).flexDirection), 'row');
  await ctx.close();
});
await check('the current dest is outlined as the suggestion', async () => {
  const { page, ctx } = await open();
  assert.match(await btn(page, 'r-1', 'trial').getAttribute('class'), /\bpre\b/);
  assert.match(await btn(page, 'd-1', 'feed').getAttribute('class'), /\bpre\b/);
  assert.doesNotMatch(await btn(page, 'r-1', 'feed').getAttribute('class'), /\bpre\b/);
  await ctx.close();
});
await check('Trial, Feed and Trash each call /decide with the right body and by "lizzie (Orb)", and show the toast', async () => {
  const { page, ctx } = await open();
  await btn(page, 'r-1', 'trial').click(); await page.waitForFunction(() => document.getElementById('q-toast-t').textContent === 'Posts as a trial reel today');
  await btn(page, 'r-2', 'feed').click(); await page.waitForFunction(() => document.getElementById('q-toast-t').textContent === 'Trial today, feed after Muse checks it');
  await btn(page, 'd-1', 'feed').click(); await page.waitForFunction(() => document.getElementById('q-toast-t').textContent === 'Feed after Muse checks it');
  await btn(page, 'r-bet', 'trash').click(); await page.waitForFunction(() => document.getElementById('q-toast-t').textContent === 'Trashed');
  assert.deepEqual(decides().map(c => [c.path, c.body]), [
    ['/api/queue/r-1/decide', { choice: 'trial', by: 'lizzie (Orb)' }],
    ['/api/queue/r-2/decide', { choice: 'feed', by: 'lizzie (Orb)' }],
    ['/api/queue/d-1/decide', { choice: 'feed', by: 'lizzie (Orb)' }],
    ['/api/queue/r-bet/decide', { choice: 'trash', by: 'lizzie (Orb)' }]]);
  await ctx.close();
});
await check('Needs edits opens the edit sheet; a note calls decide edit and shows "Sent back for edits"; a caption alone uses /edit and stays', async () => {
  const { page, ctx } = await open();
  await btn(page, 'r-1', 'needs').click();
  await page.fill('#q-caption', 'A better caption for the reel.'); await page.click('#q-save');
  await page.waitForTimeout(400);
  assert.equal(decides().length, 0, 'caption only: no decide call');
  assert.ok(calls.some(c => c.path === '/api/queue/r-1/edit'));
  assert.equal(await page.isVisible('.q-card[data-id="r-1"] [data-act="trial"]'), true, 'the card stays decidable');
  await btn(page, 'r-2', 'needs').click();
  await page.fill('#q-note', 'Cut the first line'); await page.click('#q-save');
  await page.waitForFunction(() => document.getElementById('q-toast-t').textContent === 'Sent back for edits');
  assert.deepEqual(decides().map(c => c.body), [{ choice: 'edit', by: 'lizzie (Orb)', note: 'Cut the first line' }]);
  await ctx.close();
});
await check('Feed is disabled with the reason when feedBlocked is set; Trial still works; a tap sends nothing', async () => {
  const { page, ctx } = await open();
  assert.equal(await btn(page, 'r-bet', 'feed').isDisabled(), true);
  assert.equal(await page.locator('.q-card[data-id="r-bet"] .q-why').textContent(), 'Trial only: bet content');
  assert.equal(await btn(page, 'r-bet', 'trial').isDisabled(), false);
  await btn(page, 'r-bet', 'feed').click({ force: true }).catch(() => {});
  assert.equal(decides().length, 0);
  await ctx.close();
});
await check('the To decide (n) chip is first and its count comes from the Worker reply', async () => {
  const { page, ctx } = await open();
  await page.click('#q-filter-btn');
  const chips = await page.locator('#q-menu .q-chip[data-filter]').allTextContents();
  assert.equal(chips[0], 'To decide (4)');
  await ctx.close();
});
await browser.close(); worker.close(); site.close();
for (const [s, n] of results) console.log(s, n);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`queue-decide.spec: ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
