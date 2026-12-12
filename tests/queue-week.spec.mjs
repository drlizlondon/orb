// SOC-110: Orb's Week view (#queue-week): what is going out, by day, with Hold.
// Playwright against a local static server + a MOCKED Worker (fake token; the live Worker is never called). The mock serves the real week saved from the live Worker on 8 Dec
// (tests/fixtures/week-live-2026-12-08.json), re-dated so its first day is tomorrow. Run: node tests/queue-week.spec.mjs   (PLAYWRIGHT_DIR / CHROMIUM_PATH / PAGE_FILE as in queue-trial.spec.mjs)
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
const DAY = 86400000, MIN = 60000;
const lon = (ms, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...o }).format(new Date(ms));
const hm = ms => lon(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayKey = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(ms));
const FIXTURE = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/week-live-2026-12-08.json'), 'utf8'));

// re-date the saved week by whole days so its earliest dated row falls tomorrow (London); undated rows stay undated
function rebase() {
  const dated = FIXTURE.rows.filter(r => r.at).map(r => Date.parse(r.at)); const first = Math.min(...dated);
  const t = Date.parse(dayKey(Date.now() + DAY) + 'T12:00:00Z'), f = Date.parse(dayKey(first) + 'T12:00:00Z');
  const shift = Math.round((t - f) / DAY) * DAY;
  return FIXTURE.rows.map(r => ({ ...JSON.parse(JSON.stringify(r)), at: r.at ? new Date(Date.parse(r.at) + shift).toISOString() : null }));
}
let rows = [], asOfAgo = 2 * MIN, weekStatus = 200, weekDelay = 0; let calls = []; let queueItems = [], allItems = [], reviewItems = [];
const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAkAAAAQCAIAAABLKsIUAAAAE0lEQVR4nGOI8i7GhRhG5Qa9HADLt52B8Eh7owAAAABJRU5ErkJggg==', 'base64'); // 9x16 portrait PNG (76 bytes)
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const worker = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (req.method === 'GET' && (/^\/img\/[\w.-]+\/\d+\.png$/.test(u.pathname) || u.pathname === '/thumb/reel.png')) {
    res.writeHead(200, { ...cors, 'content-type': 'image/png', 'content-length': String(TINY_PNG.length) });
    return res.end(TINY_PNG);
  }
  const j = (s, o) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let raw = ''; req.on('data', c => { raw += c; });
  req.on('end', async () => {
    const body = raw ? JSON.parse(raw) : null;
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return j(401, { ok: false });
    if (u.pathname === '/api/concepts') return j(200, { ok: true, concepts: [] });
    if (u.pathname === '/api/series') return j(200, { ok: true, last: 6, next: 7, assigned: [] });
    if (u.pathname === '/api/album') return j(200, { ok: true, photos: [] });
    if (u.pathname === '/api/album-stats') return j(200, { ok: true, stats: null });
    if (u.pathname === '/api/reels') return j(200, { ok: true, reels: [] });
    calls.push({ method: req.method, path: u.pathname + u.search, body });
    if (u.pathname === '/api/queue/week' && req.method === 'GET') {
      if (weekDelay) await new Promise(r => setTimeout(r, weekDelay));
      if (weekStatus !== 200) return j(weekStatus, { ok: false, error: 'mock failure' });
      const asOf = new Date(Date.now() - asOfAgo).toISOString();
      return j(200, { ok: true, asOf, receivedAt: asOf, rows, holds: {} });
    }
    let m = /^\/api\/queue\/week\/([\w.-]+)\/(hold|release)$/.exec(u.pathname);
    if (m && req.method === 'POST') {
      const row = rows.find(r => r.rowId === m[1]); if (!row) return j(404, { ok: false });
      if (!body || body.by !== 'lizzie' || !body.why) return j(400, { ok: false, error: 'by and why' });
      row.hold = { by: body.by, at: new Date().toISOString() }; // the Mac has not stopped it yet: state stays going until the next push
      return j(200, { ok: true, rowId: row.rowId, hold: row.hold });
    }
    let dm = /^\/api\/queue\/([\w.-]+)\/decide$/.exec(u.pathname);
    if (dm && req.method === 'POST') {
      const it = reviewItems.find(x => x.id === dm[1]); if (!it) return j(404, { ok: false });
      if (!body || !['trial', 'feed', 'edit', 'trash'].includes(body.choice)) return j(400, { ok: false, error: 'bad choice' });
      it.qstate = body.choice === 'edit' ? 'needs_edits' : 'ready';
      return j(200, { ok: true, item: it });
    }
    if (u.pathname === '/api/queue') {
      const f = u.searchParams.get('filter') || 'needs_you';
      const list = f === 'trial' ? queueItems : f === 'all' ? allItems : f === 'to_decide' ? reviewItems : [];
      return j(200, { ok: true, items: list, counts: { trial: queueItems.length, needs_you: reviewItems.length } });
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
const check = async (name, fn) => { rows = rebase(); asOfAgo = 2 * MIN; weekStatus = 200; weekDelay = 0; calls = []; queueItems = []; allItems = []; reviewItems = []; if (process.env.VERBOSE) console.log('...', name.slice(0, 60)); try { await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out after 25s')), 25000))]); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' :: ' + e.message.split('\n').slice(0, 6).join(' | ')]); } };
async function open(hash = '#queue-week', viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.href), r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await ctx.newPage();
  await page.addInitScript(([b, t]) => { localStorage.setItem('orb_worker_base', b); localStorage.setItem('orb_approve_token', t); }, [W, TOKEN]);
  await page.goto(S + hash); await page.waitForSelector('#q-week section', { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(300);
  return { page, ctx };
}
const goingRows = () => rows.filter(r => r.at && ['going', 'waiting', 'stopping'].includes(r.state));
const tileText = (page, rowId) => page.locator(`.qw-tile[data-row="${rowId}"]`).innerText();

await check('opens on the Week view; seven day sections; tiles in time order; counts computed from the rows; no sideways page scroll', async () => {
  const { page, ctx } = await open();
  assert.equal(await page.locator('#q-filter-label').textContent(), 'Week');
  assert.equal(await page.locator('#q-week section[data-day]').count(), 7);
  const today = dayKey(Date.now());
  const keys = await page.locator('#q-week section[data-day]').evaluateAll(els => els.map(e => e.dataset.day));
  assert.equal(keys[0], today); assert.equal(new Set(keys).size, 7);
  for (const k of keys) {
    const want = goingRows().filter(r => dayKey(Date.parse(r.at)) === k).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map(r => r.rowId);
    const got = await page.locator(`#q-week section[data-day="${k}"] .qw-tile`).evaluateAll(els => els.map(e => e.dataset.row));
    assert.deepEqual(got.slice().sort(), want.slice().sort(), 'tiles for ' + k);
    const times = await page.locator(`#q-week section[data-day="${k}"] .qw-tile .t`).allTextContents();
    assert.deepEqual(times.map(t => t.replace('~', '')), times.map(t => t.replace('~', '')).slice().sort(), 'time order ' + k);
    assert.equal(await page.locator(`#q-week section[data-day="${k}"] h2 small`).textContent(), want.length + ' going out');
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth && document.getElementById('q-week').scrollWidth <= document.getElementById('q-week').clientWidth), true, 'no sideways page scroll');
  assert.equal(await page.locator('.qw-strip').first().evaluate(e => getComputedStyle(e).flexDirection), 'column', 'posts stack, no sideways strip');
  await ctx.close();
});
await check('filter chips: one per real destination (account + channel) in the rows, plus All; All is pressed first', async () => {
  const { page, ctx } = await open();
  const L = r => ({ drliz: 'Dr Liz', rsa: 'RainbowShapeArt' })[r.account] + ' ' + ({ instagram: 'Instagram', threads: 'Threads' })[r.channel];
  const want = ['All', ...new Set(rows.map(L))];
  assert.deepEqual(await page.locator('.qw-chip').allTextContents(), want);
  assert.equal(await page.locator('.qw-chip[aria-pressed="true"]').count(), 1);
  assert.equal(await page.locator('.qw-chip').first().getAttribute('aria-pressed'), 'true');
  await page.locator('.qw-chip', { hasText: 'Dr Liz Threads' }).click();
  assert.equal(await page.locator('.qw-tile').count(), goingRows().filter(r => r.account === 'drliz' && r.channel === 'threads').length);
  await ctx.close();
});
await check('G6 two chips can never be pressed at once; the RSA chip shows RSA rows (the 9 Dec "0 going out" bug)', async () => {
  const rsa0 = rows.find(r => r.account === 'rsa' && r.state === 'going');
  rows.push({ ...rsa0, rowId: 'x.drig', id: 'x-drig', account: 'drliz', channel: 'instagram', kind: 'reel', state: 'going', stop: 'none' }); // a Dr Liz Instagram row that is going, so an account-blind filter shows it under the RSA chip
  const { page, ctx } = await open();
  const labels = await page.locator('.qw-chip').allTextContents();
  for (const l of labels) {
    await page.locator('.qw-chip', { hasText: new RegExp('^' + l + '$') }).click();
    assert.equal(await page.locator('.qw-chip[aria-pressed="true"]').count(), 1, 'one pressed after ' + l);
    assert.equal(await page.locator('.qw-chip[aria-pressed="true"]').textContent(), l);
  }
  // Threads then RSA: both taps, still one chip, RSA rows shown
  await page.locator('.qw-chip', { hasText: 'Dr Liz Threads' }).click(); await page.locator('.qw-chip', { hasText: 'RainbowShapeArt Instagram' }).click();
  assert.equal(await page.locator('.qw-chip[aria-pressed="true"]').count(), 1);
  const want = goingRows().filter(r => r.account === 'rsa');
  assert.ok(want.length > 0);
  const got = await page.locator('.qw-tile').evaluateAll(els => els.map(e => e.dataset.row));
  assert.deepEqual(got.slice().sort(), want.map(r => r.rowId).sort());
  assert.ok(!(await page.locator('#q-week').innerText()).includes('Dr Liz Threads going'), 'no leftover');
  await ctx.close();
});
await check('week navigation: next and previous week move seven days, labels read Next week / Last week / This week, 44px targets', async () => {
  const { page, ctx } = await open();
  assert.equal(await page.locator('.qw-nav .lbl').evaluate(e => e.firstChild.textContent), 'This week');
  const box = await page.locator('[data-nav="next"]').boundingBox(); assert.ok(box.width >= 44 && box.height >= 44, JSON.stringify(box));
  const first = () => page.locator('#q-week section[data-day]').first().getAttribute('data-day');
  const d0 = await first();
  await page.locator('[data-nav="next"]').click();
  assert.equal(await page.locator('.qw-nav .lbl').evaluate(e => e.firstChild.textContent), 'Next week');
  assert.equal(await first(), dayKey(Date.parse(d0 + 'T12:00:00Z') + 7 * DAY));
  await page.locator('[data-nav="next"]').click();
  assert.ok(/ to /.test(await page.locator('.qw-nav .lbl').textContent()), 'a date range beyond next week');
  await page.locator('[data-nav="prev"]').click(); await page.locator('[data-nav="prev"]').click(); await page.locator('[data-nav="prev"]').click();
  assert.equal(await page.locator('.qw-nav .lbl').evaluate(e => e.firstChild.textContent), 'Last week');
  assert.equal(await first(), dayKey(Date.parse(d0 + 'T12:00:00Z') - 7 * DAY));
  await page.locator('[data-nav="next"]').click();
  assert.equal(await page.locator('.qw-nav .lbl').evaluate(e => e.firstChild.textContent), 'This week');
  assert.equal(await first(), d0);
  await ctx.close();
});
await check('at 390px no day container, strip or tile overflows sideways, and every tile is inside the viewport', async () => {
  const { page, ctx } = await open();
  const bad = await page.evaluate(() => {
    const out = []; const W = window.innerWidth;
    document.querySelectorAll('#q-week section, .qw-strip, .qw-tile, .qw-chips, .qw-ng').forEach(e => { if (e.scrollWidth > e.clientWidth + 1) out.push('scroll ' + e.className + e.tagName); const r = e.getBoundingClientRect(); if (r.right > W + 1 || r.left < -1) out.push('outside ' + e.className + e.tagName); });
    return out;
  });
  assert.deepEqual(bad, []);
  assert.ok(await page.locator('.qw-tile').count() > 0);
  await ctx.close();
});
await check('Not going: one section at the end, grouped On hold / Needs a fix / Waiting for Muse, each row has its text and its why, counts computed from rows', async () => {
  const { page, ctx } = await open();
  const off = rows.filter(r => r.state === 'held' || r.state === 'needs-fix');
  const grp = r => r.state === 'needs-fix' ? 'Needs a fix' : /^no twin/.test(r.why) ? 'Waiting for Muse' : 'On hold';
  for (const g of ['On hold', 'Needs a fix', 'Waiting for Muse']) {
    const n = off.filter(r => grp(r) === g).length;
    assert.equal(await page.locator(`#qw-notgoing h3[data-group="${g}"]`).count(), n ? 1 : 0, g);
    if (n) assert.ok((await page.locator(`#qw-notgoing h3[data-group="${g}"]`).textContent()).includes('(' + n + ')'), g + ' count');
  }
  assert.equal(await page.locator('#qw-notgoing li').count(), off.length);
  const nf = off.find(r => r.state === 'needs-fix');
  const li = await page.locator(`#qw-notgoing li[data-row="${nf.rowId}"]`).innerText();
  assert.ok(li.includes(nf.line.slice(0, 20)) && /Needs a fix since \d+\/\d+: safe zones/.test(li), li);
  assert.equal(await page.locator('#qw-notgoing button').count(), 0, 'no Play button: the week data carries no video link');
  await ctx.close();
});
await check('each tile says where it lands in going-out.mjs words; projected times carry "~", booked ones do not', async () => {
  const { page, ctx } = await open();
  const reel = rows.find(r => r.account === 'rsa' && r.state === 'going'); const th = rows.find(r => r.channel === 'threads' && r.state === 'going'); const plan = rows.find(r => r.state === 'waiting');
  let t = await tileText(page, reel.rowId); assert.ok(t.includes('Reel') && t.includes(reel.line.slice(0, 20)), t); assert.ok(t.includes(hm(Date.parse(reel.at))) && !t.includes('~'), t);
  t = await tileText(page, th.rowId); assert.ok(t.includes('Threads') && t.includes(th.line.slice(0, 20)), t);
  t = await tileText(page, plan.rowId); assert.ok(t.includes('~' + hm(Date.parse(plan.at))), t);
  assert.ok(t.includes('Not booked yet') || t.includes('Waiting'));
  assert.ok((await page.locator('.qw-tile .ln').allTextContents()).every(s => s.length <= 140));
  // the trial / story / carousel words, with a synthetic row each
  rows.push({ ...reel, rowId: 'x.trial', id: 'x-trial', kind: 'trial-reel', account: 'drliz', state: 'going', atKind: 'projected', stop: 'none', at: new Date(Date.now() + 3 * 3600000).toISOString() });
  await page.evaluate(() => { document.querySelector('.qw-chip').click(); }); await ctx.close();
  const o = await open(); t = await tileText(o.page, 'x.trial'); assert.ok(t.includes('Trial reel') && t.includes('~'), t);
  await o.ctx.close();
});
await check('held and needs-fix rows are listed with the reason in plain words, with no posting time', async () => {
  // the saved week has no dated held row (its held and needs-fix rows carry no time), so one booked row is held here, as the Mac reports a coordinator hold
  const held = rows.find(r => r.stop === 'buffer-delete' && r.state === 'going' && r.account === 'rsa'); Object.assign(held, { state: 'held', why: 'on hold (coordinator)', stop: 'none' });
  const { page, ctx } = await open();
  const li = page.locator(`#qw-notgoing li[data-row="${held.rowId}"]`);
  assert.equal(await li.count(), 1);
  assert.ok(!(await li.innerText()).includes(hm(Date.parse(held.at))), 'no posting time on a held row');
  assert.equal(await page.locator(`.qw-tile[data-row="${held.rowId}"]`).count(), 0, 'a held row is not a tile');
  assert.ok(/Needs a fix since 5\/12: safe zones/.test(await page.locator('#qw-notgoing').evaluate(e => e.textContent)));
  await ctx.close();
});
await check('a Buffer row opens a sheet (caption line, time, "Buffer posts this", Hold); Hold sends the week hold and the tile says Stopping, never Stopped', async () => {
  const { page, ctx } = await open();
  const row = rows.find(r => r.stop === 'buffer-delete' && r.state === 'going' && r.account === 'rsa');
  await page.locator(`.qw-tile[data-row="${row.rowId}"]`).click();
  assert.equal(await page.locator('#qw-sheet').isVisible(), true);
  assert.equal(await page.locator('#qw-line').textContent(), row.text || row.line, 'the sheet shows the whole post, not the 60-character tile line'); // 10 Dec: "Not the full quote"
  assert.ok((await page.locator('#qw-time').textContent()).endsWith(hm(Date.parse(row.at))));
  assert.ok((await page.locator('#qw-how').textContent()).includes('Buffer posts this.'));
  assert.equal(await page.locator('#qw-hold').textContent(), 'Hold');
  weekDelay = 1500; // the week itself is slow to report back: until it says held, the sheet must read Stopping
  await page.locator('#qw-hold').click(); await page.waitForTimeout(500);
  const h = calls.find(c => /\/hold$/.test(c.path));
  assert.equal(h.method, 'POST'); assert.equal(h.path, '/api/queue/week/' + row.rowId + '/hold'); assert.equal(h.body.by, 'lizzie');
  assert.equal(await page.locator('#qw-hold').textContent(), 'Stopping');
  assert.ok((await page.locator('#qw-how').textContent()).includes('Stopping waits for the Buffer stop step.'));
  await page.locator('#qw-close').click();
  const t = await tileText(page, row.rowId); assert.ok(t.includes('Stopping') && !t.includes('Stopped'), t);
  await ctx.close();
});
await check('G6: a row with text over 60 characters shows the whole text in the sheet; a row without text shows its line', async () => {
  const long = 'Rest should never be the reward at the end. Time to rest has to be part of my journey'; // fixture sentence, over 60 chars
  assert.ok(long.length > 60);
  const bufs = rows.filter(r => r.stop === 'buffer-delete' && r.state === 'going' && r.at);
  assert.ok(bufs.length >= 2, 'fixture has two going Buffer rows');
  const [withText, withoutText] = bufs; withText.text = long; delete withoutText.text;
  const { page, ctx } = await open();
  await page.locator(`.qw-tile[data-row="${withText.rowId}"]`).click();
  assert.equal(await page.locator('#qw-line').textContent(), long);
  await page.locator('#qw-close').click();
  await page.locator(`.qw-tile[data-row="${withoutText.rowId}"]`).click();
  assert.equal(await page.locator('#qw-line').textContent(), withoutText.line);
  await ctx.close();
});
await check('Stopping stays until the week says held; then the row says Stopped and has no posting time', async () => {
  const row = rows.find(r => r.stop === 'buffer-delete' && r.state === 'going');
  row.state = 'stopping'; row.hold = { by: 'lizzie', at: new Date().toISOString() };
  let o = await open(); let t = await tileText(o.page, row.rowId);
  assert.ok(t.includes('Stopping') && !/Stopped/.test(t), 'state stopping must not read Stopped: ' + t);
  await o.ctx.close();
  row.state = 'held';
  o = await open();
  assert.equal(await o.page.locator(`.qw-tile[data-row="${row.rowId}"]`).count(), 0, 'a held row has no tile (so no posting time)');
  const li = o.page.locator('#qw-notgoing li').filter({ hasText: row.line.slice(0, 20) });
  assert.ok(await li.count() >= 1); assert.ok(!(await li.first().innerText()).includes(hm(Date.parse(row.at))));
  await o.ctx.close();
});
await check('a queue row (stop orb-hold) opens the existing queue card, not the sheet', async () => {
  const at = new Date(Date.now() + 5 * 3600000).toISOString();
  rows.push({ id: 'r-a', rowId: 'drliz.instagram.r-a', account: 'drliz', channel: 'instagram', kind: 'trial-reel', at, atKind: 'projected', route: 'ig-api', state: 'going', why: '', line: 'A queue reel', stop: 'orb-hold', queueId: 'r-a', thumb: null });
  queueItems = [{ id: 'r-b', kind: 'reel', account: 'drliz', dest: ['ig-trial'], title: 'B', caption: 'Other', media: { video: '/api/reels/r-b/video' }, qstate: 'ready', trialRank: 1, trialSlot: at }, { id: 'r-a', kind: 'reel', account: 'drliz', dest: ['ig-trial'], title: 'A', caption: 'Queue card caption', media: { video: '/api/reels/r-a/video' }, qstate: 'ready', trialRank: 2, trialSlot: at }];
  const { page, ctx } = await open();
  await page.locator('.qw-tile[data-row="drliz.instagram.r-a"]').click(); await page.waitForSelector('.q-card');
  assert.equal(await page.locator('#qw-sheet').isVisible(), false);
  assert.equal(await page.locator('#q-week').isVisible(), false);
  assert.equal(await page.locator('#q-filter-label').textContent(), 'Trial');
  assert.ok(await page.locator('.q-card[data-id="r-a"]').count());
  await ctx.close();
});
await check('SOC-110c: a blocked reel with a queueId is a 44px button that opens its queue card; a row without one is text, not a button', async () => {
  const mk = (id, state, why, queueId) => ({ id, rowId: 'drliz.instagram.' + id, account: 'drliz', channel: 'instagram', kind: 'trial-reel', at: null, atKind: 'projected', route: 'ig-api', state, why, line: 'Words of ' + id, stop: 'none', queueId, thumb: null });
  rows.push(mk('nf-a', 'needs-fix', 'needs-fix since 2026-12-01 (safe zones): text too low', 'nf-a-twin'), mk('nf-none', 'needs-fix', 'needs-fix since 2026-12-01 (safe zones): text too low', null), mk('hd-a', 'held', 'on hold (lizzie)', 'hd-a-twin'));
  const card = (id, caption) => ({ id, kind: 'reel', account: 'drliz', dest: ['ig-trial'], title: id, caption, media: { video: '/api/reels/' + id + '/video' }, qstate: 'held', trialRank: 1, trialSlot: null });
  queueItems = [card('nf-a-twin', 'needs fix caption')];
  allItems = [card('hd-a-twin', 'held caption')]; // a held reel sits in no list the card tries first: only 'all' has it
  const { page, ctx } = await open();
  assert.equal(await page.locator('#qw-notgoing li[data-row="drliz.instagram.nf-none"] button').count(), 0, 'no queueId: not a button');
  const btn = page.locator('#qw-notgoing li[data-row="drliz.instagram.nf-a"] button');
  assert.equal(await btn.count(), 1);
  assert.ok((await btn.boundingBox()).height >= 44, 'tap target is at least 44px');
  assert.ok((await btn.innerText()).includes('Words of nf-a'), 'the row keeps its words and reason');
  await btn.click(); await page.waitForSelector('.q-card[data-id="nf-a-twin"]');
  assert.equal(await page.locator('#q-week').isVisible(), false);
  await ctx.close();
  const o = await open();
  await o.page.locator('#qw-notgoing li[data-row="drliz.instagram.hd-a"] button').click(); await o.page.waitForSelector('.q-card[data-id="hd-a-twin"]');
  assert.equal(await o.page.locator('#q-filter-label').textContent(), 'All');
  await o.ctx.close();
});
await check('asOf older than 20 minutes shows "Last update from your Mac: HH:MM"; a fresh week shows no banner', async () => {
  let o = await open(); assert.equal(await o.page.locator('.qw-banner').count(), 0); await o.ctx.close();
  asOfAgo = 40 * MIN; const stamp = hm(Date.now() - asOfAgo);
  o = await open();
  assert.equal(await o.page.locator('.qw-banner').first().textContent(), 'Last update from your Mac: ' + stamp);
  await o.ctx.close();
});
await check('a day with no rows says "Nothing going out"', async () => {
  rows = rows.filter(r => !r.at || dayKey(Date.parse(r.at)) !== dayKey(Date.now() + 2 * DAY));
  const { page, ctx } = await open();
  assert.equal(await page.locator(`#q-week section[data-day="${dayKey(Date.now() + 2 * DAY)}"] .qw-none`).textContent(), 'Nothing going out');
  await ctx.close();
});
await check('a failed load says "Could not load the week. Missing data, not an empty list." and draws no empty days', async () => {
  weekStatus = 500;
  const { page, ctx } = await open(); await page.waitForSelector('.qw-banner');
  assert.equal(await page.locator('.qw-banner').textContent(), 'Could not load the week. Missing data, not an empty list.');
  assert.equal(await page.locator('#q-week section').count(), 0);
  await ctx.close();
});
await check('offline: the last loaded week stays with its time, and Hold is disabled saying "You are offline"', async () => {
  const { page, ctx } = await open();
  const row = rows.find(r => r.stop === 'buffer-delete' && r.state === 'going');
  await ctx.setOffline(true);
  await page.locator(`.qw-tile[data-row="${row.rowId}"]`).click();
  assert.equal(await page.locator('#qw-hold').textContent(), 'You are offline'); assert.equal(await page.locator('#qw-hold').isDisabled(), true);
  assert.equal(calls.filter(c => /hold$/.test(c.path)).length, 0);
  await ctx.close();
});
await check('a failed refresh shows the last loaded week with the time it was loaded', async () => {
  const o = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await o.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.href), r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const p2 = await o.newPage();
  await p2.addInitScript(([b, t]) => { localStorage.setItem('orb_worker_base', b); localStorage.setItem('orb_approve_token', t); }, [W, TOKEN]);
  await p2.goto(S + '#queue-week'); await p2.waitForSelector('.qw-tile');
  weekStatus = 500; const p3 = await o.newPage(); await p3.goto(S + '#queue-week'); await p3.waitForSelector('.qw-tile');
  assert.ok((await p3.locator('.qw-banner').first().textContent()).startsWith('Could not refresh. Showing the week as last loaded at '), await p3.locator('.qw-banner').first().textContent());
  await o.close();
});
await check('G1 an empty week draws seven "Nothing going out" days and no tile', async () => {
  rows = [];
  const { page, ctx } = await open();
  assert.equal(await page.locator('.qw-none').count(), 7); assert.equal(await page.locator('.qw-tile').count(), 0); assert.equal(await page.locator('#qw-notgoing').count(), 0); assert.equal(await page.locator('.qw-chip').count(), 1);
  await ctx.close();
});
await check('other queue tabs still open: Trial tab is reachable from the Week menu', async () => {
  const { page, ctx } = await open();
  await page.locator('#q-filter-btn').click(); await page.locator('.q-chip[data-filter="trial"]').click(); await page.waitForTimeout(300);
  assert.equal(await page.locator('#q-week').isVisible(), false);
  await ctx.close();
});
await check('SOC-110d A4 & G6: desktop 1440px renders 7 day columns side by side with zero sideways scroll, including an empty week', async () => {
  const { page, ctx } = await open('#queue-week', { width: 1440, height: 900 });
  const boxes = await page.locator('#q-week section[data-day]').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { top: r.top, left: r.left, right: r.right, width: r.width }; }));
  assert.equal(boxes.length, 7);
  for (let i = 1; i < boxes.length; i++) {
    assert.ok(Math.abs(boxes[i].top - boxes[0].top) <= 2, 'day columns aligned on one row: ' + JSON.stringify(boxes));
    assert.ok(boxes[i].left > boxes[i - 1].right - 1, 'day columns sit side by side');
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.getElementById('q-week').scrollWidth <= document.getElementById('q-week').clientWidth), true, 'no horizontal scroll at 1440px');
  await ctx.close();
  rows = [];
  const o = await open('#queue-week', { width: 1440, height: 900 });
  assert.equal(await o.page.locator('#q-week section[data-day]').count(), 7);
  assert.equal(await o.page.locator('#q-week .qw-none').count(), 7);
  const emptyBoxes = await o.page.locator('#q-week section[data-day]').evaluateAll(els => els.map(e => e.getBoundingClientRect().top));
  assert.ok(emptyBoxes.every(t => Math.abs(t - emptyBoxes[0]) <= 2), 'empty week keeps 7 side-by-side columns');
  await o.ctx.close();
});
await check('SOC-110d A3: top bar never overlaps Week view content while scrolling on mobile or desktop', async () => {
  for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const { page, ctx } = await open('#queue-week', vp);
    for (const y of [0, 180, 500]) {
      const ok = await page.evaluate((scrollY) => {
        const week = document.getElementById('q-week');
        const top = document.getElementById('q-top');
        week.scrollTop = scrollY;
        const wr = week.getBoundingClientRect(), tr = top.getBoundingClientRect();
        return wr.top >= tr.bottom - 1 && getComputedStyle(week).overflowY === 'auto';
      }, y);
      assert.equal(ok, true, `header must sit above #q-week scroll container at ${vp.width}px scroll ${y}`);
    }
    await ctx.close();
  }
});
await check('SOC-110d A2: Week view uses neutral dark surface and WCAG AA >= 4.5:1 text contrast', async () => {
  const { page, ctx } = await open('#queue-week', { width: 1440, height: 900 });
  const report = await page.evaluate(() => {
    const parse = (c) => {
      const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(c || '');
      return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null;
    };
    const lum = ([r, g, b]) => {
      const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
    const bgOf = (el) => {
      for (let n = el; n; n = n.parentElement) {
        const p = parse(getComputedStyle(n).backgroundColor);
        if (p && p[3] >= 0.95) return p;
      }
      return [18, 19, 24, 1];
    };
    const sels = ['#q-week section h2', '#q-week section h2 small', '.qw-tile .t', '.qw-tile .b', '.qw-tile .pl', '.qw-tile .ln', '.qw-chip[aria-pressed="true"]', '.qw-chip[aria-pressed="false"]', '.qw-noprev', '.qw-none'];
    const pairs = sels.map(sel => {
      const el = document.querySelector(sel); if (!el) return null;
      const fg = parse(getComputedStyle(el).color), bg = bgOf(el);
      return { sel, ratio: Math.round(ratio(fg, bg) * 100) / 100 };
    }).filter(Boolean);
    const screenBg = parse(getComputedStyle(document.getElementById('screen-queue')).backgroundColor);
    const sat = Math.max(screenBg[0], screenBg[1], screenBg[2]) - Math.min(screenBg[0], screenBg[1], screenBg[2]);
    return { pairs, screenBg, sat };
  });
  assert.ok(report.pairs.length >= 8, 'measured contrast pairs');
  for (const p of report.pairs) assert.ok(p.ratio >= 4.5, `${p.sel} contrast ${p.ratio} < 4.5`);
  assert.ok(report.sat <= 20, 'page background is near-neutral dark, not saturated purple: ' + JSON.stringify(report.screenBg));
  await ctx.close();
});
await check('SOC-110d Amendment 1 B1: Threads tiles are words-only and shorter than Instagram tiles on mobile and desktop', async () => {
  for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const { page, ctx } = await open('#queue-week', vp);
    const m = await page.evaluate(() => {
      const th = [...document.querySelectorAll('.qw-tile.qw-threads')];
      const ig = [...document.querySelectorAll('.qw-tile.qw-insta')];
      return {
        thCount: th.length, igCount: ig.length,
        thMedia: th.reduce((s, e) => s + e.querySelectorAll('.qw-media').length, 0),
        igMedia: ig.every(e => e.querySelectorAll('.qw-media').length === 1),
        thMaxH: Math.max(...th.map(e => e.getBoundingClientRect().height)),
        igMinH: Math.min(...ig.map(e => e.getBoundingClientRect().height))
      };
    });
    assert.ok(m.thCount > 0 && m.igCount > 0, JSON.stringify(m));
    assert.equal(m.thMedia, 0, 'Threads tiles must be words-only');
    assert.equal(m.igMedia, true, 'Instagram tiles must carry a portrait media box');
    assert.ok(m.thMaxH < m.igMinH, `Threads (${m.thMaxH}px) must be shorter than Instagram (${m.igMinH}px) at ${vp.width}px`);
    await ctx.close();
  }
});
await check('SOC-110d Amendment 1 B2 & B3: Instagram shows real lazy-loaded media frame when available and "No preview" when absent', async () => {
  const at = new Date(Date.now() + 2 * 3600000).toISOString();
  rows.push(
    { id: 'ig-thumb', rowId: 'drliz.instagram.ig-thumb', account: 'drliz', channel: 'instagram', kind: 'reel', at, atKind: 'booked', route: 'buffer', state: 'going', why: '', line: 'Reel with real thumb', stop: 'buffer-delete', queueId: null, thumb: W + '/thumb/reel.png' },
    { id: 'ig-car', rowId: 'drliz.instagram.ig-car', account: 'drliz', channel: 'instagram', kind: 'carousel', at, atKind: 'projected', route: 'ig-api', state: 'going', why: '', line: 'Carousel with queue media', stop: 'orb-hold', queueId: 'car-1', thumb: null },
    { id: 'ig-none', rowId: 'drliz.instagram.ig-none', account: 'drliz', channel: 'instagram', kind: 'reel', at, atKind: 'booked', route: 'buffer', state: 'going', why: '', line: 'Reel without thumb', stop: 'buffer-delete', queueId: null, thumb: null }
  );
  assert.ok(TINY_PNG.length <= 40 * 1024, 'thumbnail under 40 KB');
  const { page, ctx } = await open('#queue-week', { width: 1440, height: 900 });
  await page.waitForFunction(() => {
    const a = document.querySelector('.qw-tile[data-row="drliz.instagram.ig-thumb"] img.qw-img');
    const b = document.querySelector('.qw-tile[data-row="drliz.instagram.ig-car"] img.qw-img');
    return a && a.complete && a.naturalWidth > 0 && b && b.complete && b.naturalWidth > 0;
  }, null, { timeout: 5000 });
  const info = await page.evaluate(() => {
    const readImg = (id) => {
      const tile = document.querySelector(`.qw-tile[data-row="${id}"]`);
      const img = tile.querySelector('img.qw-img');
      const box = tile.querySelector('.qw-media').getBoundingClientRect();
      return { loading: img.getAttribute('loading'), naturalWidth: img.naturalWidth, portrait: box.height > box.width };
    };
    const noneTile = document.querySelector('.qw-tile[data-row="drliz.instagram.ig-none"]');
    return {
      thumb: readImg('drliz.instagram.ig-thumb'),
      car: readImg('drliz.instagram.ig-car'),
      noneText: noneTile.querySelector('.qw-noprev')?.textContent,
      noneImgs: noneTile.querySelectorAll('img').length
    };
  });
  assert.equal(info.thumb.loading, 'lazy'); assert.ok(info.thumb.naturalWidth > 0 && info.thumb.portrait);
  assert.equal(info.car.loading, 'lazy'); assert.ok(info.car.naturalWidth > 0 && info.car.portrait);
  assert.equal(info.noneText, 'No preview'); assert.equal(info.noneImgs, 0);
  await ctx.close();
});
await check('channel-agnostic Authorloom grid: TikTok reel with relative Worker /thumb/ renders portrait media and packs 2-up on desktop', async () => {
  const day = dayKey(Date.now() + 2 * DAY);
  const at1 = day + 'T10:00:00.000Z', at2 = day + 'T11:00:00.000Z';
  rows = [
    { id: 'tt-1', rowId: 'drliz.tiktok.tt-1', account: 'drliz', channel: 'tiktok', kind: 'reel', at: at1, atKind: 'planned', route: 'tiktok-api', state: 'going', why: '', line: 'TikTok video one', stop: 'none', queueId: null, thumb: '/thumb/reel.png' },
    { id: 'ig-2', rowId: 'drliz.instagram.ig-2', account: 'drliz', channel: 'instagram', kind: 'reel', at: at2, atKind: 'booked', route: 'ig-api', state: 'going', why: '', line: 'Insta video two', stop: 'none', queueId: null, thumb: W + '/thumb/reel.png' },
    { id: 'th-3', rowId: 'drliz.threads.th-3', account: 'drliz', channel: 'threads', kind: 'text', at: day + 'T12:00:00.000Z', atKind: 'booked', route: 'threads-api', state: 'going', why: '', line: 'Threads words only', stop: 'none', queueId: null, thumb: null }
  ];
  const { page, ctx } = await open('#queue-week', { width: 1440, height: 900 });
  await page.waitForFunction(() => {
    const a = document.querySelector('.qw-tile[data-row="drliz.tiktok.tt-1"] img.qw-img');
    return a && a.complete && a.naturalWidth > 0;
  }, null, { timeout: 5000 });
  const geom = await page.evaluate(() => {
    const r1 = document.querySelector('.qw-tile[data-row="drliz.tiktok.tt-1"]').getBoundingClientRect();
    const r2 = document.querySelector('.qw-tile[data-row="drliz.instagram.ig-2"]').getBoundingClientRect();
    const r3 = document.querySelector('.qw-tile[data-row="drliz.threads.th-3"]').getBoundingClientRect();
    return { r1, r2, r3, ttVisual: document.querySelector('.qw-tile[data-row="drliz.tiktok.tt-1"]').classList.contains('qw-visual') };
  });
  assert.equal(geom.ttVisual, true, 'TikTok reel renders as a visual media tile');
  assert.ok(Math.abs(geom.r1.top - geom.r2.top) <= 2 && geom.r2.left > geom.r1.right - 1, 'two visual tiles pack 2-up side by side on desktop');
  assert.ok(geom.r3.width > geom.r1.width * 1.5, 'text-only Threads tile spans full day column width');
  await ctx.close();
});
await check('Unified Review Modal from Week For review tray: Approve posts /decide and flips card to Approved in place', async () => {
  reviewItems = [
    { id: 'rev-car', kind: 'carousel', account: 'drliz', title: 'Systems carousel', caption: 'Full caption for the systems carousel post.', slides: [{ n: 1 }, { n: 2 }], media: { images: ['/img/rev-car/1.png', '/img/rev-car/2.png'] }, qstate: 'needs_you', decidable: true },
    { id: 'rev-reel', kind: 'reel', account: 'drliz', title: 'Trial reel', caption: 'Quiet reel caption', thumb: W + '/thumb/reel.png', qstate: 'needs_you', decidable: true, feedBlocked: 'trial-only' },
  ];
  const { page, ctx } = await open('#queue-week', { width: 1440, height: 900 });
  assert.equal(await page.locator('#qw-review-tray .qw-rcard').count(), 2);
  await page.locator('.qw-rcard[data-review-id="rev-car"]').click();
  assert.equal(await page.locator('#qwr-modal').isVisible(), true);
  assert.equal(await page.locator('#qwr-handle').textContent(), '@drlizlondon');
  assert.equal(await page.locator('#qwr-cap').textContent(), 'Full caption for the systems carousel post.');
  assert.equal(await page.locator('#qwr-slides-nav button').count(), 2);
  await page.locator('[data-qwr-act="approve"]').click();
  await page.waitForTimeout(250);
  const d = calls.find(c => c.path === '/api/queue/rev-car/decide');
  assert.ok(d && d.method === 'POST' && d.body.choice === 'feed' && d.body.by === 'lizzie (Orb)', JSON.stringify(d));
  assert.equal(await page.locator('#qwr-pill').textContent(), 'Approved');
  assert.equal(await page.locator('.qw-rcard[data-review-id="rev-car"]').getAttribute('data-rstate'), 'approved');
  await ctx.close();
});
await check('3-column Instagram Grid view (desktop Table + Grid & mobile 3-col Grid) + Request changes modal with G1 blank-note guard', async () => {
  reviewItems = [
    { id: 'rev-1', kind: 'carousel', account: 'drliz', title: 'Post 1', caption: 'Caption one', slides: [{ n: 1 }], media: { images: ['/img/rev-1/1.png'] }, qstate: 'needs_you', decidable: true },
    { id: 'rev-2', kind: 'reel', account: 'drliz', title: 'Post 2', caption: 'Caption two', thumb: W + '/thumb/reel.png', qstate: 'needs_you', decidable: true },
    { id: 'rev-3', kind: 'image', account: 'drliz', title: 'Post 3', caption: 'Caption three', media: { images: ['/img/rev-3/1.png'] }, qstate: 'needs_you', decidable: true },
  ];
  const { page, ctx } = await open('#queue-week', { width: 1440, height: 900 });
  await page.locator('[data-view="grid"]').click();
  assert.equal(await page.locator('#qw-ig-grid .qwg-table').isVisible(), true);
  const cells = await page.locator('.qwg-grid .qwg-cell').evaluateAll(els => els.slice(0, 3).map(e => e.getBoundingClientRect()));
  assert.equal(cells.length, 3);
  assert.ok(Math.abs(cells[0].top - cells[1].top) <= 2 && Math.abs(cells[1].top - cells[2].top) <= 2 && cells[2].left > cells[1].right - 1, '3-column Instagram grid on one row');
  // Open post 2, test G1 blank note guard, then send real feedback
  await page.locator('.qwg-cell[data-entry-id="rev-2"]').click();
  await page.locator('[data-qwr-act="request"]').click();
  assert.equal(await page.locator('#qwr-change-box').isVisible(), true);
  await page.locator('#qwr-change-send').click();
  assert.equal(calls.filter(c => /\/decide$/.test(c.path)).length, 0, 'G1: blank note must send nothing');
  assert.match(await page.locator('#qwr-msg').textContent(), /Write what should change/);
  await page.locator('#qwr-change-note').fill('Add the clinic hours on slide 2');
  await page.locator('#qwr-change-send').click();
  await page.waitForTimeout(250);
  const d = calls.find(c => c.path === '/api/queue/rev-2/decide');
  assert.ok(d && d.body.choice === 'edit' && d.body.note === 'Add the clinic hours on slide 2' && d.body.by === 'lizzie (Orb)', JSON.stringify(d));
  assert.equal(await page.locator('.qwg-cell[data-entry-id="rev-2"]').getAttribute('data-rstate'), 'edits');
  assert.equal(await page.locator('.qwg-table tr[data-entry-id="rev-2"]').getAttribute('data-rstate'), 'edits');
  await ctx.close();
  // Mobile 390px: 3-column grid with zero horizontal overflow
  const m = await open('#queue-week', { width: 390, height: 844 });
  await m.page.locator('[data-view="grid"]').click();
  assert.equal(await m.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.getElementById('q-week').scrollWidth <= document.getElementById('q-week').clientWidth), true, 'no sideways scroll on 390px Grid view');
  assert.equal(await m.page.locator('.qwg-cell').count() >= 3, true);
  await m.ctx.close();
});
await check('Light mode default + Dark mode toggle persists in localStorage and passes WCAG AA >= 4.5:1 contrast in both themes', async () => {
  const { page, ctx } = await open('#queue-week', { width: 1440, height: 900 });
  assert.equal(await page.evaluate(() => document.body.classList.contains('q-week-light')), true, 'defaults to Light mode');
  await page.locator('[data-theme-toggle="1"]').click();
  assert.equal(await page.evaluate(() => !document.body.classList.contains('q-week-light') && localStorage.getItem('orb.weekTheme') === 'dark'), true, 'switches to Dark mode and persists');
  const report = await page.evaluate(() => {
    const parse = (c) => { const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(c || ''); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null; };
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const ratio = (a, b) => { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };
    const bgOf = (el) => { for (let n = el; n; n = n.parentElement) { const p = parse(getComputedStyle(n).backgroundColor); if (p && p[3] >= 0.95) return p; } return [18, 19, 24, 1]; };
    const sels = ['#q-week section h2', '#q-week section h2 small', '.qw-tile .t', '.qw-tile .b', '.qw-tile .pl', '.qw-tile .ln', '.qw-chip[aria-pressed="true"]', '.qw-chip[aria-pressed="false"]', '.qw-noprev', '.qw-none'];
    return sels.map(sel => { const el = document.querySelector(sel); if (!el) return null; return { sel, ratio: Math.round(ratio(parse(getComputedStyle(el).color), bgOf(el)) * 100) / 100 }; }).filter(Boolean);
  });
  assert.ok(report.length >= 8);
  for (const p of report) assert.ok(p.ratio >= 4.5, `Dark mode ${p.sel} contrast ${p.ratio} < 4.5`);
  await page.locator('[data-theme-toggle="1"]').click();
  assert.equal(await page.evaluate(() => document.body.classList.contains('q-week-light') && localStorage.getItem('orb.weekTheme') === 'light'), true, 'switches back to Light mode');
  await ctx.close();
});
await browser.close(); worker.close(); site.close();
for (const [s, n] of results) console.log(s, n);
console.log(`${results.filter(r => r[0] === 'PASS').length} passed, ${results.filter(r => r[0] === 'FAIL').length} failed`);
process.exit(results.some(r => r[0] === 'FAIL') ? 1 : 0);
