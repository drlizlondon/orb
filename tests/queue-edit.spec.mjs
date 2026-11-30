// Queue edit acceptance: the Edit post screen edits slides and look, re-draws the pictures with the editor's own renderer and sends words + pictures together.
// (Header of the SOC-70.5 spec this is modelled on:) the Orb #queue screen. Playwright against a local static server + a MOCKED Worker (no live Worker, no real token).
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

const TITLES = ['Mondays begin with coffee', 'Tuesday calendar blocks protect focus', 'Wednesday walks replace sitting', 'Friday review closes loops'];
const SUBS = ['Quiet hour before messages arrive', 'Meetings wait until lunchtime', 'Fresh air, no phone, back sharper', 'Thirty minutes, one page, done'];
const dk = (n = 4) => ({ editable: true, conceptId: 'c-test', look: 'photo', slides: Array.from({ length: n }, (_, i) => ({ kicker: i ? 'Idea' : '', num: i ? String(i) : '', title: TITLES[i], sub: SUBS[i], swipe: i === 0 ? 'Swipe' : '', photo: i === 0 ? 'ph1' : '' })) });
const car = (id, o = {}) => ({ id, kind: 'carousel', account: 'drliz', dest: ['ig-feed'], title: 'T ' + id, caption: 'Caption for ' + id + '.', media: { slides: [1, 2, 3, 4].map(n => `/img/${id}/${n}.png`) }, qstate: 'ready', approveOnPass: false, version: 'aaaa1111', createdAt: '2026-11-30T07:00:00Z', deck: dk(4), ...o });
const reel = (id, o = {}) => ({ id, kind: 'reel', account: 'drliz', dest: ['ig-trial'], title: 'R ' + id, caption: 'Reel caption ' + id + '.', media: { video: `/api/reels/${id}/video` }, qstate: 'ready', createdAt: '2026-11-30T07:00:00Z', ...o });
const FIX = () => [car('d-e1'), car('d-e2', { deck: { ...dk(4), editable: false }, caption: 'Finished pictures post.' }), reel('r-1')];
let items = FIX(); let calls = []; let slidesMode = null;
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const worker = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const j = (s, o) => { res.writeHead(s, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let raw = ''; req.on('data', c => { raw += c; });
  req.on('end', () => {
    let body = null; try { body = raw ? JSON.parse(raw) : null; } catch (e) { body = null; }
    if (/^\/img\//.test(u.pathname)) { res.writeHead(200, { ...cors, 'content-type': 'image/png' }); return res.end(PNG); }
    if (/^\/img-album\//.test(u.pathname)) { const fr = frame('s1.jpg'); res.writeHead(200, { ...cors, 'content-type': fr ? 'image/jpeg' : 'image/png' }); return res.end(fr || PNG); }
    if (req.headers.authorization !== 'Bearer ' + TOKEN) return j(401, { ok: false });
    if (u.pathname === '/api/concepts') return j(200, { ok: true, concepts: [] });
    if (u.pathname === '/api/series') return j(200, { ok: true, last: 6, next: 7, assigned: [] });
    if (u.pathname === '/api/album') return j(200, { ok: true, photos: [] });
    if (u.pathname === '/api/album-stats') return j(200, { ok: true, stats: null });
    if (u.pathname === '/api/reels') return j(200, { ok: true, reels: [] });
    calls.push({ method: req.method, path: u.pathname + u.search, body });
    if (u.pathname === '/api/queue') return j(200, { ok: true, items, counts: { needs_you: items.length, to_decide: items.length } });
    const m = /^\/api\/queue\/([\w-]+)\/(edit|slides)$/.exec(u.pathname);
    if (m && req.method === 'POST') {
      const it = items.find(i => i.id === m[1]); if (!it) return j(404, { ok: false });
      if (m[2] === 'edit') { if (body.caption !== undefined) { it.caption = body.caption; it.qstate = 'muse_review'; } return j(200, { ok: true, item: it }); }
      if (slidesMode === '422') return j(422, { ok: false, error: 'not postable', reasons: ['Fixture reason: slide 2 repeats slide 3'] });
      if (slidesMode === '500') return j(500, { ok: false, error: 'boom' });
      it.deck = { editable: true, conceptId: it.deck.conceptId, look: body.look, slides: body.deck.slides };
      it.media = { slides: body.slides.map(s => `/img/${it.id}/${s.n}.png`) }; it.version = 'bbbb2222'; it.qstate = 'muse_review'; it.decision = undefined;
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
const check = async (name, fn) => { items = FIX(); calls = []; slidesMode = null; try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' :: ' + e.message.split('\n')[0]]); } };
async function open({ scale = 1 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale });
  await ctx.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.href), r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  await page.addInitScript(([b, t]) => { localStorage.setItem('orb_worker_base', b); localStorage.setItem('orb_approve_token', t); localStorage.setItem('orb.queueFilter', 'needs_you'); }, [W, TOKEN]);
  await page.goto(S + '#queue');
  await page.waitForSelector('.q-card', { timeout: 8000 });
  await page.waitForTimeout(400);
  return { page, ctx };
}
const edit = async (page, id) => { await page.locator(`.q-card[data-id="${id}"] [data-act="edit"]`).click(); await page.waitForSelector('#q-sheet:not([hidden])'); };
const settle = page => page.waitForTimeout(1500); // the editor's drawing is async; wait for the thumbs to be drawn
const slidesCall = () => calls.filter(c => c.path.endsWith('/slides'));
const isPng = b64 => { const b = Buffer.from(b64, 'base64'); return b.length > 2000 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47; };

await check('no "Coming soon" anywhere on the Edit post screen; slides and the two existing looks show', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e1');
  assert.ok(!/coming soon/i.test(await page.locator('#q-sheet').innerText()));
  assert.equal(await page.locator('#q-thumbs .th').count(), 4);
  assert.deepEqual(await page.locator('#q-tiles .q-tile').allInnerTexts().then(a => a.map(t => t.replace('✓', '').trim())), ['Photo', 'Dark']);
  assert.equal(await page.locator('#q-tiles .q-tile[aria-pressed="true"]').getAttribute('data-look'), 'photo');
  assert.equal(await page.isDisabled('#q-save'), true);
  await ctx.close();
});
await check('caption-only save still goes through /edit and sends no /slides', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e1');
  await page.fill('#q-caption', 'A brand new caption.'); await page.click('#q-save'); await page.waitForTimeout(600);
  assert.deepEqual(calls.find(c => c.path.endsWith('/edit')).body, { caption: 'A brand new caption.', approveOnPass: true });
  assert.equal(slidesCall().length, 0);
  await ctx.close();
});
await check('slide text edit re-renders: the slide is sent as a real PNG and differs from the same save without the edit; the other slides are unchanged', async () => {
  let a, b;
  { const { page, ctx } = await open(); await edit(page, 'd-e1');
    await page.locator('#q-thumbs .th').nth(3).click(); await page.click('#q-s-del'); await settle(page);
    await page.click('#q-save'); await page.waitForTimeout(1500); a = slidesCall()[0].body; await ctx.close(); }
  items = FIX(); calls = [];
  { const { page, ctx } = await open(); await edit(page, 'd-e1');
    await page.locator('#q-thumbs .th').nth(1).click();
    assert.equal(await page.inputValue('#q-s-title'), TITLES[1]);
    await page.fill('#q-s-title', 'Thursday deep work beats busywork'); await page.fill('#q-s-sub', 'One task, phone away, door closed'); await settle(page);
    await page.locator('#q-thumbs .th').nth(3).click(); await page.click('#q-s-del'); await settle(page);
    await page.click('#q-save'); await page.waitForTimeout(1500); b = slidesCall()[0].body; await ctx.close(); }
  for (const body of [a, b]) { assert.equal(body.slides.length, 3); assert.equal(Object.keys(body.images).length, 3); assert.ok(Object.values(body.images).every(isPng)); assert.equal(body.deck.slides.length, 3); }
  assert.ok(b.slides[1].text.includes('Thursday deep work beats busywork'));
  assert.ok(b.deck.slides[1].title === 'Thursday deep work beats busywork' && b.deck.slides[1].sub === 'One task, phone away, door closed');
  assert.notEqual(a.images['2'], b.images['2'], 'slide 2 was drawn again from the new words');
  assert.equal(a.images['1'], b.images['1'], 'slide 1 is drawn the same (the drawing is deterministic)');
  assert.equal(a.images['3'], b.images['3']);
});
await check('delete slide: the post drops to 3 slides in words, pictures and deck; at 2 slides Delete is off and says why', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e1');
  await page.locator('#q-thumbs .th').nth(0).click(); await page.click('#q-s-del'); await settle(page);
  assert.equal(await page.locator('#q-thumbs .th').count(), 3);
  await page.click('#q-s-del'); await settle(page);
  assert.equal(await page.locator('#q-thumbs .th').count(), 2);
  assert.equal(await page.isDisabled('#q-s-del'), true);
  assert.match(await page.textContent('#q-s-del-hint'), /at least 2 slides/);
  await page.click('#q-s-del', { force: true }).catch(() => {}); await settle(page);
  assert.equal(await page.locator('#q-thumbs .th').count(), 2, 'never below 2');
  await page.click('#q-save'); await page.waitForTimeout(1500);
  const body = slidesCall()[0].body;
  assert.equal(body.slides.length, 2); assert.deepEqual(Object.keys(body.images).sort(), ['1', '2']); assert.deepEqual(body.slides.map(s => s.n), [1, 2]);
  assert.equal(await page.isVisible('#q-sheet'), false);
  assert.equal(await page.locator('.q-card[data-id="d-e1"] .q-strip img').count(), 2, 'the card now shows the 2 saved slides');
  await ctx.close();
});
await check('look picker offers only Photo and Dark; picking Dark sends look dark with different pictures; no new look exists', async () => {
  let photo, dark;
  { const { page, ctx } = await open(); await edit(page, 'd-e1'); await page.locator('#q-thumbs .th').nth(1).click(); await page.fill('#q-s-title', 'Thursday deep work beats busywork'); await settle(page); await page.click('#q-save'); await page.waitForTimeout(1500); photo = slidesCall()[0].body; await ctx.close(); }
  items = FIX(); calls = [];
  { const { page, ctx } = await open(); await edit(page, 'd-e1');
    assert.equal(await page.locator('#q-tiles .q-tile').count(), 2);
    await page.locator('#q-tiles .q-tile[data-look="dark"]').click(); await settle(page);
    assert.equal(await page.locator('#q-tiles .q-tile[aria-pressed="true"]').getAttribute('data-look'), 'dark');
    await page.locator('#q-thumbs .th').nth(1).click(); await page.fill('#q-s-title', 'Thursday deep work beats busywork'); await settle(page);
    await page.click('#q-save'); await page.waitForTimeout(1500); dark = slidesCall()[0].body; await ctx.close(); }
  assert.equal(photo.look, 'photo'); assert.equal(dark.look, 'dark');
  assert.notEqual(photo.images['1'], dark.images['1']);
  assert.ok(!/q-tile[^>]*data-look="(?!photo|dark)/.test(pageHtml.toString()), 'no third look in the page');
});
await check('a look change alone is a save: Save turns on, /slides goes with every slide re-drawn', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e1');
  await page.locator('#q-tiles .q-tile[data-look="dark"]').click(); await settle(page);
  assert.equal(await page.isDisabled('#q-save'), false);
  await page.click('#q-save'); await page.waitForTimeout(1500);
  const b = slidesCall()[0].body; assert.equal(b.look, 'dark'); assert.equal(b.slides.length, 4); assert.ok(Object.values(b.images).every(isPng));
  assert.equal(b.approveOnPass, true);
  await ctx.close();
});
await check('slides then caption: both are saved, in that order, from one Save', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e1');
  await page.locator('#q-thumbs .th').nth(1).click(); await page.fill('#q-s-title', 'Thursday deep work beats busywork'); await page.fill('#q-caption', 'New caption with slides.'); await settle(page);
  await page.click('#q-save'); await page.waitForTimeout(1500);
  assert.deepEqual(calls.filter(c => /\/(slides|edit)$/.test(c.path)).map(c => c.path.split('/').pop()), ['slides', 'edit']);
  await ctx.close();
});
await check('an empty first line disables Save; Cancel with changes asks first; nothing is sent', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e1');
  await page.locator('#q-thumbs .th').nth(1).click(); await page.fill('#q-s-title', '  ');
  assert.equal(await page.isDisabled('#q-save'), true);
  assert.match(await page.textContent('#q-sheet-msg'), /Every slide needs words/);
  let asked = false; page.removeAllListeners('dialog'); page.on('dialog', d => { asked = true; d.accept(); });
  await page.click('#q-cancel'); await page.waitForTimeout(300);
  assert.equal(asked, true); assert.equal(await page.isVisible('#q-sheet'), false); assert.equal(slidesCall().length, 0);
  await ctx.close();
});
await check('the editor\'s own state is put back when the sheet closes (the page-level look and slides are not left on this post)', async () => {
  const { page, ctx } = await open();
  const before = await page.evaluate(() => JSON.stringify([look, cards.length]));
  await edit(page, 'd-e1'); await page.locator('#q-tiles .q-tile[data-look="dark"]').click(); await settle(page);
  const during = await page.evaluate(() => JSON.stringify([look, cards.length]));
  await page.click('#q-cancel'); await page.waitForTimeout(300);
  assert.notEqual(during, before);
  assert.equal(await page.evaluate(() => JSON.stringify([look, cards.length])), before);
  await ctx.close();
});
await check('offline: Save says it needs a connection, sends nothing, keeps her edits', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e1');
  await page.locator('#q-thumbs .th').nth(1).click(); await page.fill('#q-s-title', 'Thursday deep work beats busywork'); await settle(page);
  await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await page.click('#q-save'); await page.waitForTimeout(400);
  assert.match(await page.textContent('#q-sheet-msg'), /offline.*connection/i);
  assert.equal(slidesCall().length, 0); assert.equal(await page.isVisible('#q-sheet'), true);
  assert.equal(await page.inputValue('#q-s-title'), 'Thursday deep work beats busywork');
  await ctx.close();
});
await check('a refused save (422) keeps the sheet and her edits and lists the reasons; a server error says nothing was saved', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e1');
  await page.locator('#q-thumbs .th').nth(1).click(); await page.fill('#q-s-title', 'Thursday deep work beats busywork'); await settle(page);
  slidesMode = '422'; await page.click('#q-save'); await page.waitForTimeout(1500);
  assert.match(await page.textContent('#q-sheet-msg'), /not postable/); assert.match(await page.textContent('#q-sheet-msg'), /Fixture reason/);
  assert.equal(await page.isVisible('#q-sheet'), true); assert.equal(await page.inputValue('#q-s-title'), 'Thursday deep work beats busywork');
  slidesMode = '500'; await page.click('#q-save'); await page.waitForTimeout(1500);
  assert.match(await page.textContent('#q-sheet-msg'), /Nothing was changed/); assert.equal(await page.isVisible('#q-sheet'), true);
  await ctx.close();
});
await check('a post that cannot be re-drawn (finished pictures) is caption-only: no look row, thumbs do not open an editor, and it says why', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e2');
  assert.match(await page.textContent('#q-slides-note'), /Only the caption/);
  assert.equal(await page.isVisible('#q-tiles'), false);
  await page.locator('#q-thumbs .th').first().click({ force: true }); assert.equal(await page.isVisible('#q-slide-ed'), false);
  await page.fill('#q-caption', 'Caption only.'); await page.click('#q-save'); await page.waitForTimeout(500);
  assert.equal(slidesCall().length, 0); assert.ok(!/coming soon/i.test(await page.locator('#q-sheet').innerText().catch(() => '')));
  await ctx.close();
});
await check('a reel: caption edit only, no slides section', async () => {
  const { page, ctx } = await open(); await page.locator('.q-card[data-id="r-1"]').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector('.q-card[data-id="r-1"] [data-act="edit"]').click()); await page.waitForSelector('#q-sheet:not([hidden])');
  assert.equal(await page.isVisible('#q-slides'), false); assert.equal(await page.inputValue('#q-caption'), 'Reel caption r-1.');
  await ctx.close();
});
await check('after a save the card shows the new version\'s pictures (cache-busted address)', async () => {
  const { page, ctx } = await open(); await edit(page, 'd-e1');
  await page.locator('#q-thumbs .th').nth(1).click(); await page.fill('#q-s-title', 'Thursday deep work beats busywork'); await settle(page);
  await page.click('#q-save'); await page.waitForTimeout(1500);
  assert.match(await page.locator('.q-card[data-id="d-e1"] .q-strip img').first().getAttribute('src'), /\/img\/d-e1\/1\.png\?v=bbbb2222$/);
  await ctx.close();
});
await check('daily-batch deck (dark, one photo, no face): Orb re-draws slides 1-3 pixel-identical to the batch renderer, and an edited slide differs only on that slide', async () => {
  const T = ['Most people open it once and close it again', 'A whole week goes by with nothing changed', 'The smallest handover beats the grand plan'];
  items = [car('d-b1', { media: { slides: [1, 2, 3].map(n => `/img/d-b1/${n}.png`) }, deck: { editable: true, conceptId: 'c-batch', look: 'dark', onePhoto: true, slides: T.map((t, i) => ({ kicker: '', num: '', title: t, sub: '', swipe: '', photo: i === 0 ? 'ph1' : '' })) } })];
  const { page, ctx } = await open(); await edit(page, 'd-b1');
  const T3 = 'The smallest handover beats every grand plan';
  await page.locator('#q-thumbs .th').nth(2).click(); await page.fill('#q-s-title', T3); await settle(page);
  await page.click('#q-save'); await page.waitForTimeout(1500);
  const body = slidesCall()[0].body;
  T[2] = T3; // slide 3 was edited; slides 1 and 2 are untouched
  const batch = await page.evaluate(async ([T, base]) => {
    const im = await new Promise(res => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = base + '/img-album/ph1'; });
    await document.fonts.ready; const out = [];
    for (let i = 0; i < T.length; i++) { const cv = document.createElement('canvas'); window.OneLook.renderSlide(cv, { handle: '@drlizlondon', title: T[i] }, i, T.length, im, { look: 'dark', onePhoto: true }); out.push(cv.toDataURL('image/png').split(',')[1]); }
    return out;
  }, [T, W]);
  assert.ok(batch.every(Boolean));
  for (let i = 0; i < 3; i++) assert.equal(body.images[String(i + 1)], batch[i], `slide ${i + 1} (${i === 2 ? 'edited words' : 'untouched'}) matches the batch renderer byte for byte`);
  assert.equal(body.look, 'dark');
  await ctx.close();
});
await check('screenshots at 390 wide: the edit screen, a slide being edited, the look picker', async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const shot = (page, n) => page.screenshot({ path: path.join(SHOTS, `queue-edit-${n}-390.png`) });
  const { page, ctx } = await open({ scale: 2 }); await edit(page, 'd-e1'); await page.waitForTimeout(600); await shot(page, '1-edit-screen');
  await page.locator('#q-thumbs .th').nth(1).click(); await page.fill('#q-s-title', 'Thursday deep work beats busywork'); await page.fill('#q-s-sub', 'One task, phone away, door closed'); await settle(page);
  await page.evaluate(() => { document.getElementById('q-sheet-in').scrollTop = 0; }); await shot(page, '2-slide-editing');
  await page.evaluate(() => { document.getElementById('q-tiles').scrollIntoView({ block: 'center' }); }); await page.locator('#q-tiles .q-tile[data-look="dark"]').click(); await settle(page); await shot(page, '3-look-picker');
  await ctx.close();
});
await browser.close(); worker.close(); site.close();
for (const [s, n] of results) console.log(s, n);
console.log(`${results.filter(r => r[0] === 'PASS').length} passed, ${results.filter(r => r[0] === 'FAIL').length} failed`);
process.exit(results.some(r => r[0] === 'FAIL') ? 1 : 0);
