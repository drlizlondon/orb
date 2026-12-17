// SOC-70.5 acceptance: the Orb #queue screen. Playwright against a local static server + a MOCKED Worker (no live Worker, no real token).
// Run: node tests/queue.spec.mjs   (PLAYWRIGHT_DIR / CHROMIUM_PATH / PAGE_FILE as in ready-filter.spec.mjs)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const FILE = process.env.PAGE_FILE || path.join(root, 'dist/carousel-insta/index.html');
const require = createRequire(import.meta.url);
const pwDir = process.env.PLAYWRIGHT_DIR || '/Users/lizzie/colourpuzzle/node_modules';
const { chromium } = require(path.join(pwDir, 'playwright'));
const TOKEN = 'test-token-not-real-0001'; // fake, test only
const FRAMES = '/Users/lizzie/NightMode/distribution/drliz/mockups/soc-70-v2/frames';
const SHOTS = '/Users/lizzie/NightMode/assets/previews';

// fixtures: a tiny png, and (when ffmpeg is there) a real short mp4 so the screenshot shows a playing frame
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const frame = n => { const f = path.join(FRAMES, n); return fs.existsSync(f) ? fs.readFileSync(f) : null; };
let MP4 = Buffer.from('not-a-real-mp4');
{
  const src = path.join(FRAMES, 'pmw2.jpg'), out = path.join(os.tmpdir(), 'soc70-5-test.mp4');
  if (fs.existsSync(src)) {
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-i', src, '-t', '2', '-vf', 'scale=360:640:force_original_aspect_ratio=increase,crop=360:640,format=yuv420p', '-c:v', 'libx264', out]);
    if (r.status === 0) MP4 = fs.readFileSync(out);
  }
}

const slides = id => [1, 2, 3].map(n => `/img/${id}/${n}.png`);
const base = (id, o) => ({ id, kind: 'carousel', account: 'drliz', dest: ['ig-feed'], title: 'T ' + id, caption: 'Caption for ' + id + '.', media: { slides: slides(id) }, qstate: 'ready', approveOnPass: false, createdAt: '2026-11-29T07:00:00Z', ...o });
const reel = (id, o) => ({ id, kind: 'reel', account: 'drliz', dest: ['ig-trial'], title: 'R ' + id, caption: 'Reel caption ' + id + '.', media: { video: `/api/reels/${id}/video` }, qstate: 'ready', createdAt: '2026-11-29T07:00:00Z', ...o });
const FIX = () => [
  base('d-f1', { series: 'Earn more, work less' }),
  base('d-f2'),
  base('d-h1', { qstate: 'held', hold: { by: 'lizzie', at: '2026-11-29T08:00:00Z' } }),
  base('d-s1', { dest: ['ig-story'] }),
  base('d-p1', { qstate: 'posted', posts: { 'ig-feed': { route: 'ig-api', permalink: 'https://www.instagram.com/p/FIXTURE/', at: '2026-11-28T19:00:00Z' } } }),
  ...['r-1', 'r-2', 'r-3', 'r-4'].map(i => reel(i))
];
let items = FIX(); let calls = []; let editMode = null; let queueStatus = 200;
const inF = (i, f) => {
  const st = i.qstate, d = i.dest;
  if (f === 'to_decide') return i.decidable === true && !i.decision;
  if (f === 'needs_you') return ((st === 'ready' || st === 'failed') && d.includes('ig-feed')) || (st === 'held' && i.hold && i.hold.by === 'lizzie');
  if (f === 'trial') return d.includes('ig-trial') && ['ready', 'scheduled', 'held', 'failed'].includes(st);
  const sh = ['ready', 'approved', 'scheduled', 'held', 'failed'].includes(st);
  if (f === 'feed') return d.includes('ig-feed') && sh;
  if (f === 'story') return d.includes('ig-story') && sh;
  if (f === 'tiktok') return d.includes('tiktok') && sh;
  if (f === 'posted') return st === 'posted';
  return false;
};
let extraCounts = {}; // 17 Dec: lets a check send the Worker's for_you count
const countsOf = () => ({ ...Object.fromEntries(['needs_you', 'trial', 'feed', 'story', 'tiktok', 'posted'].map(f => [f, items.filter(i => inF(i, f)).length])), ...extraCounts });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const worker = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const j = (s, o) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let raw = ''; req.on('data', c => { raw += c; });
  req.on('end', () => {
    let body = null; try { body = raw ? JSON.parse(raw) : null; } catch (e) { body = null; }
    if (/^\/img\//.test(u.pathname)) { const n = +u.pathname.split('/').pop().split('.')[0]; const fr = frame(`s${n}.jpg`); res.writeHead(200, { ...cors, 'content-type': fr ? 'image/jpeg' : 'image/png' }); return res.end(fr || PNG); }
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return j(401, { ok: false });
    if (u.pathname === '/api/concepts') return j(200, { ok: true, concepts: [] });
    if (u.pathname === '/api/series') return j(200, { ok: true, last: 6, next: 7, assigned: [] });
    if (u.pathname === '/api/album') return j(200, { ok: true, photos: [] });
    if (u.pathname === '/api/album-stats') return j(200, { ok: true, stats: null });
    if (u.pathname === '/api/reels') return j(200, { ok: true, reels: [] });
    calls.push({ method: req.method, path: u.pathname + u.search, body });
    if (u.pathname === '/api/queue') {
      if (queueStatus !== 200) return j(queueStatus, { ok: false });
      const f = u.searchParams.get('filter') || 'needs_you';
      return j(200, { ok: true, items: items.filter(i => inF(i, f)), counts: countsOf() });
    }
    let m = /^\/api\/reels\/([\w-]+)\/video$/.exec(u.pathname);
    if (m) { res.writeHead(200, { ...cors, 'content-type': 'video/mp4' }); return res.end(MP4); }
    m = /^\/api\/queue\/([\w-]+)\/(approve|edit|hold|release|post-next)$/.exec(u.pathname);
    if (m && req.method === 'POST') {
      const it = items.find(i => i.id === m[1]); if (!it) return j(404, { ok: false });
      if (m[2] === 'approve') { it.qstate = 'approved'; it.approvedBy = body.by; }
      if (m[2] === 'hold') { it.qstate = 'held'; it.hold = { by: body.by, at: 'x' }; }
      if (m[2] === 'release') { delete it.hold; it.qstate = 'ready'; }
      if (m[2] === 'post-next') it.priority = -1;
      if (m[2] === 'edit') {
        if (editMode === '422') return j(422, { ok: false, error: 'copy gate failed', reasons: ['Fixture reason one', 'Fixture reason two'] });
        if (body.caption !== undefined) { it.caption = body.caption; it.qstate = 'muse_review'; it.edits = [{ by: 'lizzie' }]; }
        if (body.note !== undefined) { it.rework = { note: body.note }; it.qstate = 'building'; }
        if (body.approveOnPass !== undefined) it.approveOnPass = body.approveOnPass;
      }
      return j(200, { ok: true, item: it });
    }
    j(404, { ok: false });
  });
});
let pageHtml = fs.readFileSync(FILE);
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
const check = async (name, fn) => { items = FIX(); calls = []; editMode = null; queueStatus = 200; try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' :: ' + e.message.split('\n')[0]]); } };
async function open({ remembered = 'needs_you', hash = '#queue', scale = 1, token = TOKEN } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale });
  await ctx.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.href), r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await ctx.newPage();
  await page.addInitScript(([b, t, rem]) => {
    localStorage.setItem('orb_worker_base', b); if (t) localStorage.setItem('orb_approve_token', t);
    if (rem != null && !sessionStorage.getItem('seeded')) { localStorage.setItem('orb.queueFilter', rem); sessionStorage.setItem('seeded', '1'); }
    window.__made = []; window.__revoked = [];
    const mk = URL.createObjectURL.bind(URL), rv = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = o => { const u = mk(o); window.__made.push(u); return u; };
    URL.revokeObjectURL = u => { window.__revoked.push(u); return rv(u); };
  }, [W, token, remembered]);
  await page.goto(S + hash);
  await page.waitForTimeout(500);
  return { page, ctx };
}
const chips = page => page.locator('#q-menu .q-chip[data-filter]').allTextContents();
const pick = async (page, f) => { await page.click('#q-filter-btn'); await page.click(`#q-menu .q-chip[data-filter="${f}"]`); };
const act = (page, id, a) => page.locator(`.q-card[data-id="${id}"] [data-act="${a}"]`);
const waitCards = page => page.waitForSelector('.q-card', { timeout: 8000 });

await check('Q5 chips in spec order with counts from the Worker; Story and TikTok hidden at 0, shown when they hold items; Posted has no count', async () => {
  const { page, ctx } = await open(); await waitCards(page);
  assert.deepEqual(await chips(page), ['Needs you (3)', 'Trial (4)', 'Week', 'Feed (3)', 'Story (1)', 'Posted']);
  items = items.filter(i => i.id !== 'd-s1');
  await page.reload(); await waitCards(page);
  assert.deepEqual(await chips(page), ['Needs you (3)', 'Trial (4)', 'Week', 'Feed (3)', 'Posted']);
  assert.equal(await page.locator('.q-chip[aria-pressed="true"]').textContent(), 'Needs you (3)');
  await ctx.close();
});
await check('G7 every count on screen equals the Worker reply (change the data, the numbers follow)', async () => {
  items = items.filter(i => !i.id.startsWith('r-') || i.id === 'r-1');
  const { page, ctx } = await open(); await waitCards(page);
  assert.ok((await chips(page)).includes('Trial (1)'));
  assert.equal((await page.textContent('#queue-btn')), 'Queue (3)');
  await ctx.close();
});
await check('Q1 home has Queue (n) with n = needs_you; tapping it opens #queue; #queue opens directly', async () => {
  const { page, ctx } = await open({ hash: '' });
  await page.waitForFunction(() => /Queue \(3\)/.test(document.getElementById('queue-btn').textContent));
  await page.click('#queue-btn'); await waitCards(page);
  assert.equal(await page.isVisible('#screen-queue'), true);
  assert.equal(await page.evaluate(() => location.hash), '#queue');
  await ctx.close();
});
await check('Q1b home Queue (n) uses the Worker for_you count (To decide + Needs you) when sent, so 10 undecided trial reels never show as Queue (0)', async () => {
  extraCounts = { for_you: 10 };
  try {
    const { page, ctx } = await open({ hash: '' });
    await page.waitForFunction(() => /Queue \(10\)/.test(document.getElementById('queue-btn').textContent));
    await ctx.close();
  } finally { extraCounts = {}; }
});
await check('Q2 vertical scroll-snap mandatory on the card list; one card fills the viewport; carousel slides are a horizontal snap strip with dots that follow', async () => {
  const { page, ctx } = await open(); await waitCards(page);
  const css = await page.evaluate(() => { const c = document.getElementById('q-cards'), s = document.querySelector('.q-strip'); return { y: getComputedStyle(c).scrollSnapType, x: getComputedStyle(s).scrollSnapType, ch: c.clientHeight, cardH: document.querySelector('.q-card').getBoundingClientRect().height, vw: innerWidth, stripW: s.getBoundingClientRect().width, stripH: s.getBoundingClientRect().height }; });
  assert.match(css.y, /y.*mandatory/); assert.match(css.x, /x.*mandatory/);
  assert.ok(Math.abs(css.ch - 28 - css.cardH) < 2, 'card fills the viewport less the 28px peek of the next card');
  assert.ok(Math.abs(css.stripW - css.vw) < 2 && Math.abs(css.stripH - css.vw * 1.25) < 2, 'the carousel is full width at 4:5 (v2), not letterboxed');
  assert.equal(await page.locator('.q-card').first().locator('.q-dots i').count(), 3);
  await page.evaluate(() => { const s = document.querySelector('.q-strip'); s.scrollLeft = s.clientWidth * 2; });
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.q-card').first().locator('.q-dots i.on').count(), 1);
  assert.equal(await page.locator('.q-card').first().locator('.q-dots i').nth(2).getAttribute('class'), 'on');
  await ctx.close();
});
await check('Q4 status line, series and caption from the item; buttons for feed ready are Hold, Edit, Approve (v2 order, Approve is the big one)', async () => {
  const { page, ctx } = await open(); await waitCards(page);
  const c = page.locator('.q-card').first();
  assert.equal(await c.locator('.q-status').textContent(), 'Muse passed · waiting for you');
  assert.equal(await c.locator('.q-series').textContent(), 'Earn more, work less');
  assert.equal(await c.locator('.q-caption').textContent(), 'Caption for d-f1.');
  assert.deepEqual(await c.locator('.q-actions button').allTextContents(), ['Hold', 'Edit', 'Approve']);
  await ctx.close();
});
const approveHiddenOn = async () => {
  const { page, ctx } = await open({ remembered: 'trial' }); await waitCards(page);
  const trialApprove = await page.locator('[data-act="approve"]').count();
  const trialBtns = await page.locator('.q-card').first().locator('.q-actions button').allTextContents();
  await pick(page, 'story'); await page.waitForTimeout(400);
  const storyApprove = await page.locator('[data-act="approve"]').count();
  const storyStatus = await page.locator('.q-card').first().locator('.q-status').textContent();
  await ctx.close();
  return { trialApprove, trialBtns, storyApprove, storyStatus };
};
await check('G6 Approve hidden on trial items and on a dest with no publisher; trial shows Hold, Edit, Post next; story says No auto-poster yet for Story', async () => {
  const r = await approveHiddenOn();
  assert.equal(r.trialApprove, 0); assert.deepEqual(r.trialBtns, ['Hold', 'Edit', 'Post next']);
  assert.equal(r.storyApprove, 0); assert.equal(r.storyStatus, 'No auto-poster yet for Story');
});
await check('G6 MUTANT: with the guard removed the same test goes red (a check that cannot fail proves nothing)', async () => {
  const src = fs.readFileSync(FILE, 'utf8'); const mut = src.replace('/*G6*/ !trial && !noPub && /*G6*/', '');
  assert.notEqual(mut, src, 'mutation applied');
  const keep = pageHtml; pageHtml = Buffer.from(mut);
  try { const r = await approveHiddenOn(); assert.ok(r.trialApprove > 0 || r.storyApprove > 0, 'mutant shows Approve on trial or no-publisher'); } finally { pageHtml = keep; }
});
await check('Approve sends {by: "lizzie (Orb)"}, the card changes in place to Approved · Claude picks the time, and stays put', async () => {
  const { page, ctx } = await open(); await waitCards(page);
  await act(page, 'd-f1', 'approve').click(); await page.waitForTimeout(400);
  const call = calls.find(x => x.path === '/api/queue/d-f1/approve');
  assert.ok(call && call.method === 'POST'); assert.deepEqual(call.body, { by: 'lizzie (Orb)' });
  assert.equal(await page.locator('.q-card[data-id="d-f1"] .q-status').textContent(), 'Approved · Claude picks the time');
  assert.equal(await page.isVisible('#q-toast'), true); assert.equal(await page.textContent('#q-toast-t'), 'Approved'); assert.equal(await page.textContent('#q-toast-s'), 'Claude picks the time');
  assert.equal(await page.locator('.q-card[data-id="d-f1"]').count(), 1, 'not removed under her thumb');
  assert.deepEqual(await page.locator('.q-card[data-id="d-f1"] .q-actions button').allTextContents(), ['Hold', 'Edit']);
  await ctx.close();
});
await check('Hold, Release (Let it go) and Post next call their routes with by: lizzie', async () => {
  const { page, ctx } = await open(); await waitCards(page);
  await act(page, 'd-f2', 'hold').click(); await page.waitForTimeout(300);
  assert.deepEqual(calls.find(x => x.path === '/api/queue/d-f2/hold').body, { by: 'lizzie' });
  assert.equal(await page.locator('.q-card[data-id="d-f2"] .q-status').textContent(), 'On hold · nothing posts');
  await act(page, 'd-f2', 'release').click(); await page.waitForTimeout(300);
  assert.deepEqual(calls.find(x => x.path === '/api/queue/d-f2/release').body, { by: 'lizzie' });
  assert.equal(await page.locator('.q-card[data-id="d-h1"] [data-act="release"]').textContent(), 'Let it go');
  await pick(page, 'trial'); await page.waitForTimeout(400);
  await act(page, 'r-1', 'post-next').click(); await page.waitForTimeout(300);
  assert.deepEqual(calls.find(x => x.path === '/api/queue/r-1/post-next').body, { by: 'lizzie' });
  await ctx.close();
});
await check('Q6 Edit sends /edit with the caption and approveOnPass (ticked by default for feed); Save is off until something changes; a note goes as its own call', async () => {
  const { page, ctx } = await open(); await waitCards(page);
  await act(page, 'd-f1', 'edit').click();
  assert.equal(await page.inputValue('#q-caption'), 'Caption for d-f1.');
  assert.equal(await page.isChecked('#q-aop'), true);
  assert.equal(await page.isDisabled('#q-save'), true);
  await page.fill('#q-caption', 'A new caption.'); await page.fill('#q-note', 'Make the cover brighter.');
  assert.equal(await page.isDisabled('#q-save'), false);
  await page.click('#q-save'); await page.waitForTimeout(500);
  const eds = calls.filter(x => x.path === '/api/queue/d-f1/edit');
  assert.deepEqual(eds[0].body, { caption: 'A new caption.', approveOnPass: true });
  assert.deepEqual(eds[1].body, { note: 'Make the cover brighter.' });
  assert.equal(await page.isVisible('#q-sheet'), false);
  assert.equal(await page.textContent('#q-toast-t'), 'Saved'); assert.equal(await page.textContent('#q-toast-s'), 'Muse checks it again before it can post.');
  assert.equal(await page.locator('.q-card[data-id="d-f1"]').count(), 1);
  await ctx.close();
});
await check('Q6 approveOnPass untick is sent as false; a trial item has no Approve-once-Muse-passes row', async () => {
  const { page, ctx } = await open(); await waitCards(page);
  await act(page, 'd-f1', 'edit').click(); await page.uncheck('#q-aop'); await page.fill('#q-caption', 'Changed.'); await page.click('#q-save'); await page.waitForTimeout(400);
  assert.equal(calls.find(x => x.path === '/api/queue/d-f1/edit').body.approveOnPass, false);
  await pick(page, 'trial'); await page.waitForTimeout(400);
  await act(page, 'r-1', 'edit').click();
  assert.equal(await page.isVisible('#q-aop-row'), false);
  await ctx.close();
});
await check('Q6 a 422 keeps her text, shows the reasons and leaves the sheet open', async () => {
  const { page, ctx } = await open(); await waitCards(page);
  editMode = '422';
  await act(page, 'd-f1', 'edit').click(); await page.fill('#q-caption', 'Her words stay.'); await page.click('#q-save'); await page.waitForTimeout(400);
  assert.equal(await page.isVisible('#q-sheet'), true);
  assert.equal(await page.inputValue('#q-caption'), 'Her words stay.');
  assert.deepEqual(await page.locator('#q-sheet-msg li').allTextContents(), ['Fixture reason one', 'Fixture reason two']);
  assert.equal(await page.isDisabled('#q-save'), false);
  await ctx.close();
});
await check('G1 an item with an empty caption opens an empty caption field (no stock text)', async () => {
  items.find(i => i.id === 'd-f2').caption = '';
  const { page, ctx } = await open(); await waitCards(page);
  assert.equal(await page.locator('.q-card[data-id="d-f2"] .q-caption').textContent(), '');
  await act(page, 'd-f2', 'edit').click();
  assert.equal(await page.inputValue('#q-caption'), ''); assert.equal(await page.inputValue('#q-note'), '');
  await ctx.close();
});
await check('Q3 a reel video loads by authorised fetch to a blob for the current card and the next only; blobs are revoked when cards move 2 or more away; tap toggles sound', async () => {
  const { page, ctx } = await open({ remembered: 'trial' }); await waitCards(page); await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__made.length), 2, 'current + next');
  assert.equal(calls.filter(x => /\/video$/.test(x.path)).length, 2);
  const first = await page.evaluate(() => window.__made.slice());
  assert.ok((await page.locator('video.q-v').first().getAttribute('src')).startsWith('blob:'));
  assert.equal(await page.locator('video.q-v').first().evaluate(v => v.muted && v.loop), true);
  await page.locator('video.q-v').first().click();
  assert.equal(await page.locator('video.q-v').first().evaluate(v => v.muted), false);
  await page.evaluate(() => { const c = document.getElementById('q-cards'); c.scrollTop = document.querySelector('.q-card').offsetHeight * 3; });
  await page.waitForTimeout(700);
  const rev = await page.evaluate(() => window.__revoked.slice());
  first.forEach(u => assert.ok(rev.includes(u), 'old blob revoked'));
  assert.equal(await page.locator('.q-card').nth(0).locator('video.q-v').getAttribute('src'), null);
  assert.ok((await page.locator('.q-card').nth(3).locator('video.q-v').getAttribute('src') || '').startsWith('blob:'));
  await ctx.close();
});
await check('Q9 errors use the readyFailText wording: 401 says the access code is wrong; no token says to add it under Settings; 404 names the Worker address', async () => {
  const a = await open({ token: 'wrong-token' });
  await a.page.waitForTimeout(500);
  assert.match(await a.page.textContent('#q-msg'), /access code on this phone is wrong or old/);
  await a.ctx.close();
  const b = await open({ token: '' });
  assert.match(await b.page.textContent('#q-msg'), /no access code saved/);
  await b.ctx.close();
  queueStatus = 404; const c = await open(); await c.page.waitForTimeout(500);
  assert.match(await c.page.textContent('#q-msg'), /Worker address on this phone is wrong/);
  await c.ctx.close();
});
await check('Q10 empty Needs you says Nothing needs you with the computed trial count and offers See trials, which opens Trial', async () => {
  items = items.filter(i => !i.dest.includes('ig-feed'));
  const { page, ctx } = await open(); await page.waitForSelector('#q-empty:not([hidden])');
  assert.equal(await page.textContent('#q-empty-text'), 'Nothing needs you. 4 trial reels go out on their own.');
  await page.click('#q-empty-go'); await waitCards(page);
  assert.equal(await page.locator('.q-chip[aria-pressed="true"]').textContent(), 'Trial (4)');
  await ctx.close();
});
await check('Q5 the last filter is remembered; a remembered filter that no longer exists falls back to the default (To decide); Posted shows View on Instagram and no buttons', async () => {
  let s = await open(); await waitCards(s.page);
  await pick(s.page, 'posted'); await s.page.waitForTimeout(300);
  assert.equal(await s.page.evaluate(() => localStorage.getItem('orb.queueFilter')), 'posted');
  assert.equal(await s.page.locator('.q-link').textContent(), 'View on Instagram');
  assert.equal(await s.page.locator('.q-link').getAttribute('href'), 'https://www.instagram.com/p/FIXTURE/');
  assert.equal(await s.page.locator('.q-card .q-actions button').count(), 0);
  await s.ctx.close();
  s = await open({ remembered: 'nonsense' }); await s.page.waitForFunction(() => document.getElementById('q-filter-label').textContent === 'To decide');
  assert.equal(await s.page.locator('#q-filter-label').textContent(), 'To decide');
  await s.ctx.close();
});
await check('SOC-80 the queue opens on To decide when nothing is saved, and asks the Worker for filter=to_decide', async () => {
  const s = await open({ remembered: null }); await s.page.waitForFunction(() => document.getElementById('q-filter-label').textContent === 'To decide');
  assert.equal(await s.page.locator('#q-filter-label').textContent(), 'To decide');
  await s.page.waitForTimeout(300);
  assert.ok(calls.some(c => c.path === '/api/queue?filter=to_decide'), 'first list call is to_decide');
  assert.ok(!calls.some(c => c.path === '/api/queue?filter=needs_you' && calls.indexOf(c) < calls.findIndex(x => x.path === '/api/queue?filter=to_decide')), 'no needs_you list before it');
  await s.ctx.close();
});
await check('4 Dec: the Telegram link #queue-decide opens To decide even when she last used Trial; the old #queue keeps her remembered filter', async () => {
  const s = await open({ remembered: 'trial', hash: '#queue-decide' }); await s.page.waitForFunction(() => document.getElementById('q-filter-label').textContent === 'To decide');
  await s.page.waitForTimeout(300);
  assert.ok(!calls.some(c => c.path === '/api/queue?filter=trial'), 'the remembered Trial list was never asked for');
  assert.ok(calls.some(c => c.path === '/api/queue?filter=to_decide'));
  await s.ctx.close();
  const o = await open({ remembered: 'trial', hash: '#queue' }); await o.page.waitForFunction(() => /Trial/.test(document.getElementById('q-filter-label').textContent));
  await o.ctx.close();
});
await check('4 Dec: an item re-made after she decided says so on its pill instead of looking new', async () => {
  items = [reel('d-r1', { qstate: 'muse_review', redecide: { choice: 'trial', at: '2026-12-03T07:12:49Z' }, decidable: true })];
  const s = await open({ remembered: null }); await waitCards(s.page);
  assert.match(await s.page.locator('#q-pill').textContent(), /remade after your trial, choose again/);
  await s.ctx.close();
});
await check('screenshots at 390x844 @2x: the five states', async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const shot = (page, n) => page.screenshot({ path: path.join(SHOTS, `soc70-5-queue-${n}-390.png`) });
  const s = await open({ scale: 2 }); await waitCards(s.page); await s.page.waitForTimeout(600);
  await shot(s.page, 1);
  await pick(s.page, 'trial'); await s.page.waitForTimeout(1200); await shot(s.page, 2);
  await pick(s.page, 'needs_you'); await s.page.waitForTimeout(500);
  await act(s.page, 'd-f1', 'approve').click(); await s.page.waitForTimeout(500); await shot(s.page, 3);
  await act(s.page, 'd-f2', 'edit').click(); await s.page.waitForTimeout(300); await shot(s.page, 4);
  await s.page.fill('#q-note', 'Make the cover brighter.'); await s.page.evaluate(() => { const e = document.getElementById('q-sheet-in'); e.scrollTop = e.scrollHeight; }); await s.page.waitForTimeout(200); await shot(s.page, 5);
  await s.ctx.close();
});
await browser.close(); worker.close(); site.close();
for (const [s, n] of results) console.log(s, n);
console.log(`${results.filter(r => r[0] === 'PASS').length} passed, ${results.filter(r => r[0] === 'FAIL').length} failed`);
process.exit(results.some(r => r[0] === 'FAIL') ? 1 : 0);
