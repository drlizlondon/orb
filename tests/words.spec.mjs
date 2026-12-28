// SOC-89 amendment 1 acceptance (Words sheet): Playwright at 390 px against a local static server and a stubbed Worker.
// The live Worker is never called. Run: node tests/words.spec.mjs
// (Playwright is not an Orb dependency; set PLAYWRIGHT_DIR to a node_modules that has it, and CHROMIUM_PATH if the default browser is missing.)
// WORDS_SHOT=/path/sheet-390.png saves the 390 px picture of the top of the sheet (real batch data only, one row ticked).
// WORDS_SHEET=/path/WORDS-SHEET-2026-12-03.md also checks Copy all against the chat sheet file byte for byte.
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
const trial = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'words-trial-vibe.json'), 'utf8')); // verbatim copies of the real batch files
const hooks = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'words-hooks.json'), 'utf8'));
// SOC-151: Build Notes 02 (verbatim from the real batch) and a made-up-free Earn More placeholder (test words only), with a real hooks batch after them.
const BN = ["My colouring app's newest pictures were beautiful. They were also too hard.", "I build it with AI, and the new designs came out better than I'd hoped. But there were a lot of tiny pieces.", 'So we made easier ones. Same styles, big pieces, about 30 to colour. The fine detail appears as you fill each one in.', "Better isn't always more. Sometimes it's 30 pieces and a cup of tea."];
const BN_CAP = 'I kept the hard ones for anyone who likes a challenge.\n\nWhat have you made harder than it needs to be?';
const SERIES = () => [{ batch: hooks.batch, items: hooks.items.slice(0, 2).map((x) => mk(x)) },
  { batch: 'earn-more', items: [mk({ key: '01', onVideo: ['test earn line 1', 'test earn line 2', 'test earn line 3'], caption: 'test earn question?', status: 'approved' }, { reel: 'parked', reelNote: 'test reason' }), mk({ key: '02', onVideo: ['test earn line a', 'test earn line b', 'test earn line c'], caption: 'test earn question two?' })] },
  { batch: 'build-notes', items: [mk({ key: '02', onVideo: BN, caption: BN_CAP })] }];
const mk = (x, extra = {}) => ({ key: x.key, onVideo: x.onVideo, caption: x.caption, status: x.status || 'draft', wordsHash: 'a1b2c3d4e5f60718', rev: 0, ...extra });
const REAL = () => [{ batch: hooks.batch, items: hooks.items.map((x) => mk(x)) }, { batch: trial.batch, items: trial.items.map((x) => mk(x)) }]; // hooks listed first on purpose: the page puts trial-vibe on top
const TWO = () => [{ batch: 'test-two', items: [
  mk({ key: 'a', onVideo: ['test line 1', 'test line 2'], caption: 'test caption\n\nsecond paragraph' }),
  mk({ key: 'b', onVideo: ['test line 3'], caption: '' }),
] }];
const sheetOf = (batches) => batches.flatMap((b) => b.items).map((x) => `On the video:\n${x.onVideo.join('\n')}\n\nCaption:\n${x.caption}`).join('\n\n\n');
let batches, ops;
const stub = http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const send = (code, obj) => { res.writeHead(code, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.headers.authorization !== 'Bearer ' + TOKEN) return send(401, { ok: false, error: 'access token required' });
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.method === 'GET' && req.url === '/api/words') return send(200, { ok: true, batches: batches.map((b) => ({ ...b, items: b.items.filter((i) => i.status !== 'dropped') })) });
    if (req.method === 'POST' && req.url === '/api/words/op') {
      const b = JSON.parse(body); ops.push(b);
      const doc = batches.find((x) => x.batch === b.batch);
      const item = doc.items.find((i) => i.key === b.key);
      if (b.action === 'dup') { // mirrors the Worker: first free <key>-n, directly below the source, draft, from set
        let n = 2; while (doc.items.some((i) => i.key === `${b.key}-${n}`)) n++;
        const copy = { key: `${b.key}-${n}`, onVideo: b.onVideo || item.onVideo, caption: b.caption !== undefined ? b.caption : item.caption, status: 'draft', from: b.key, rev: 1 };
        copy.pending = { action: 'dup', from: b.key, onVideo: copy.onVideo, caption: copy.caption, at: 'now', rev: 1 };
        doc.items.splice(doc.items.indexOf(item) + 1, 0, copy);
        return send(200, { ok: true, item: copy });
      }
      item.rev += 1; delete item.error;
      if (b.action === 'drop') item.status = 'dropped';
      item.pending = { action: b.action, ...(b.action === 'edit' ? { onVideo: b.onVideo, caption: b.caption } : b.action === 'approve' ? { hash: b.hash } : {}), ...(b.note ? { note: b.note } : {}), at: 'now', rev: item.rev };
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
async function t(name, fn, { token = TOKEN, noBase = false, data = REAL } = {}) {
  batches = data(); ops = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(([b, k, nb]) => { try { if (!nb) { localStorage.setItem('orb_worker_base', b); if (k) localStorage.setItem('orb_approve_token', k); } } catch (e) {} }, [BASE, token, noBase]);
  const page = await ctx.newPage();
  const hosts = new Set();
  page.on('request', (r) => { const u = new URL(r.url()); if (u.protocol.startsWith('http')) hosts.add(u.host); });
  page.on('pageerror', (e) => { throw e; });
  await page.goto(`http://127.0.0.1:${pagePort}/words/`);
  await page.waitForTimeout(300);
  try { await fn(page, hosts); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e.stack || e).toString().split('\n').slice(0, 25).join('\n  ')); }
  await ctx.close();
}
const ids = (page) => page.$$eval('#list .row', (els) => els.filter((e) => !e.hidden).map((e) => e.dataset.id));
const row = (b, k) => `#list .row[data-id="${b}|${k}"]`;
const clip = (page) => page.evaluate(() => navigator.clipboard.readText());
const TB = trial.batch, HB = hooks.batch;

await t('68 rows load from the real batch files (trial-vibe first, then hooks in key order); only the Worker is called; no Approve button', async (page, hosts) => {
  const got = await ids(page);
  assert.equal(got.length, 68);
  assert.deepEqual(got, [...trial.items.map((x) => `${TB}|${x.key}`), ...hooks.items.map((x) => `${HB}|${x.key}`)]);
  assert.equal(await page.textContent('#count'), '68 reels');
  assert.equal((await page.$$('button:has-text("Approve")')).length, 0);
  assert.deepEqual([...hosts].sort(), [`127.0.0.1:${stubPort}`, `127.0.0.1:${pagePort}`].sort());
  const a = trial.items[0];
  assert.equal(await page.inputValue(row(TB, 'A') + ' textarea[aria-label="On the video"]'), a.onVideo.join('\n'));
  assert.equal(await page.inputValue(row(TB, 'A') + ' textarea[aria-label="Caption"]'), a.caption);
  assert.equal(await page.inputValue(row(HB, 'h01') + ' textarea[aria-label="Caption"]'), hooks.items[0].caption);
});

await t('Copy all puts the whole sheet on the clipboard in the chat format (68 reels), and shows Copied', async (page) => {
  await page.click('#copy-all');
  const want = sheetOf([{ items: trial.items }, { items: hooks.items }]);
  assert.equal(await clip(page), want);
  assert.equal(await page.$eval('#copied', (e) => !e.hidden), true);
  assert.equal((want.match(/^On the video:$/gm) || []).length, 68);
  if (process.env.WORDS_SHEET) assert.equal(want + '\n', fs.readFileSync(process.env.WORDS_SHEET, 'utf8'), 'equals the chat sheet file');
  await page.waitForTimeout(2200);
  assert.equal(await page.$eval('#copied', (e) => e.hidden), true, 'Copied goes after 2 s');
});

await t('a 2-row fixture: edit a line, then Copy all equals the exact expected string (unsaved edit included)', async (page) => {
  await page.fill(row('test-two', 'a') + ' textarea[aria-label="On the video"]', 'test edited\ntest line 2');
  await page.click('#copy-all'); // clicking the button blurs the box too; either way the text is what is in the boxes
  assert.equal(await clip(page), 'On the video:\ntest edited\ntest line 2\n\nCaption:\ntest caption\n\nsecond paragraph\n\n\nOn the video:\ntest line 3\n\nCaption:\n');
}, { data: TWO });

await t('an edit saves on blur as one edit op with the right body, and the row says Saved, waiting for the Mac', async (page) => {
  const ol = row('test-two', 'a') + ' textarea[aria-label="On the video"]';
  await page.fill(ol, 'test edited\ntest line 2');
  assert.deepEqual(ops, [], 'nothing sent while typing');
  await page.click('body', { position: { x: 5, y: 600 } }); // blur
  await page.waitForTimeout(250);
  assert.deepEqual(ops, [{ batch: 'test-two', key: 'a', action: 'edit', onVideo: ['test edited', 'test line 2'], caption: 'test caption\n\nsecond paragraph' }]);
  assert.equal(await page.$eval(row('test-two', 'a') + ' .state', (e) => e.textContent), 'Saved, waiting for the Mac');
  assert.equal(await page.$eval(row('test-two', 'b') + ' .state', (e) => e.textContent), '');
}, { data: TWO });

await t('an edit saves by itself 1.5 s after the last keystroke, once; an empty caption is allowed', async (page) => {
  const cap = row('test-two', 'a') + ' textarea[aria-label="Caption"]';
  await page.click(cap);
  await page.fill(cap, '');
  await page.waitForTimeout(900);
  assert.deepEqual(ops, [], 'not yet');
  await page.waitForTimeout(1000);
  assert.deepEqual(ops, [{ batch: 'test-two', key: 'a', action: 'edit', onVideo: ['test line 1', 'test line 2'], caption: '' }]);
  await page.click('body', { position: { x: 5, y: 600 } });
  await page.waitForTimeout(200);
  assert.equal(ops.length, 1, 'blur after the save sends nothing more');
}, { data: TWO });

await t('21 lines or none: refused on the phone, nothing is sent; 15 lines save', async (page) => {
  const ol = row('test-two', 'a') + ' textarea[aria-label="On the video"]';
  await page.fill(ol, Array.from({ length: 21 }, (_, i) => `test l${i}`).join('\n'));
  await page.click('body', { position: { x: 5, y: 600 } });
  assert.ok((await page.$eval(row('test-two', 'a') + ' .state', (e) => e.textContent)).includes('At most 20 lines'));
  await page.fill(ol, '  \n ');
  await page.click('body', { position: { x: 5, y: 600 } });
  assert.ok((await page.$eval(row('test-two', 'a') + ' .state', (e) => e.textContent)).includes('at least one line'));
  assert.deepEqual(ops, []);
  await page.fill(ol, Array.from({ length: 15 }, (_, i) => `test l${i}`).join('\n'));
  await page.click('body', { position: { x: 5, y: 600 } });
  await page.waitForTimeout(250);
  assert.equal(ops[0].onVideo.length, 15);
}, { data: TWO });

await t('SOC-151: Build Notes then Earn More come first under their names, with "On the slides:" and post status lines; a hooks row is unchanged', async (page) => {
  const list = () => page.$$eval('#list > *', (els) => els.map((e) => (e.classList.contains('group') ? '# ' + e.textContent : e.dataset.id)));
  const want = ['# Build Notes', 'build-notes|02', '# Earn More, Work Less', 'earn-more|02', `${HB}|h01`, `${HB}|h02`];
  assert.deepEqual(await list(), want);
  const label = (id) => page.$eval(`.row[data-id="${id}"] label.k`, (e) => e.textContent);
  assert.equal(await label('build-notes|02'), 'On the slides:');
  assert.equal(await label('earn-more|02'), 'On the slides:');
  assert.equal(await label(`${HB}|h01`), 'On the video:');
  assert.equal(await page.$eval('#used-list .row[data-id="earn-more|01"] .state', (e) => e.textContent), 'Could not make your post: test reason.');
  if (process.env.SERIES_SHOT) await page.screenshot({ path: process.env.SERIES_SHOT, fullPage: true });
  // a refresh keeps the order, one heading each, and does not take the cursor out of the box she is in
  await page.click('.row[data-id="earn-more|02"] textarea');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(250);
  assert.deepEqual(await list(), want);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'ol-earn-more|02');
  await page.click(row('build-notes', '02') + ' button.send'); await page.waitForTimeout(300);
  assert.deepEqual(ops, [{ batch: 'build-notes', key: '02', action: 'approve', hash: 'a1b2c3d4e5f60718' }]);
  assert.deepEqual(await list(), want.slice(2), 'no heading over an empty group');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
}, { data: SERIES });

await t('SOC-151: an approved series row the Mac holds says Making your post', async (page) => {
  await page.click('#used-sum');
  assert.equal(await page.$eval('#used-list .row[data-id="build-notes|02"] .state', (e) => e.textContent), 'Making your post');
}, { data: () => [{ batch: 'build-notes', items: [mk({ key: '02', onVideo: BN, caption: BN_CAP, status: 'approved' })] }] });

const SEND = (b, k) => row(b, k) + ' button.send';
const HASH = (lines, caption) => crypto.createHash('sha256').update(JSON.stringify({ lines, caption })).digest('hex').slice(0, 16);

await t('Send: one Send button per row (no tick boxes, no Approve/Make button), 44 px tall, labelled with the row id; no Used section while nothing is sent', async (page) => {
  assert.equal((await page.$$('#list .row button.send')).length, 68);
  assert.equal((await page.$$('#list .row input[type=checkbox]')).length, 0);
  assert.equal((await page.$$('button:has-text("Approve"), button:has-text("Make")')).length, 0);
  assert.equal(await page.getAttribute(SEND(HB, 'h01'), 'aria-label'), `Send ${HB}|h01`);
  assert.equal(await page.textContent(SEND(HB, 'h01')), 'Send →');
  assert.ok((await (await page.$(SEND(HB, 'h01'))).boundingBox()).height >= 44);
  assert.equal(await page.$eval('#used', (e) => e.hidden), true);
});

await t('Send (a) + G6: pressing Send posts exactly one approve op (the same body the tick sent), and the row moves to a collapsed Used (1) section saying Saved, waiting for the Mac', async (page) => {
  await page.click(SEND('hooks-test', 'h01'));
  await page.waitForTimeout(300);
  assert.deepEqual(ops, [{ batch: 'hooks-test', key: 'h01', action: 'approve', hash: 'a1b2c3d4e5f60718' }]);
  assert.deepEqual(await ids(page), ['hooks-test|h02'], 'off the main list');
  assert.equal(await page.textContent('#count'), '1 reel');
  assert.equal(await page.textContent('#used-sum'), 'Used (1)');
  assert.equal(await page.$eval('#used', (e) => e.open), false, 'collapsed by default');
  await page.click('#used-sum');
  const u = '#used-list .row[data-id="hooks-test|h01"]';
  assert.equal(await page.$eval(u + ' .state', (e) => e.textContent), 'Saved, waiting for the Mac');
  assert.equal(await page.$eval(u + ' textarea[aria-label="Caption"]', (e) => e.readOnly), true);
  assert.equal(await page.isVisible(u + ' button.send'), false);
  assert.equal(await page.isVisible(u + ' button.undo'), true);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // a refresh keeps it in Used
  await page.waitForTimeout(200);
  assert.equal(await page.textContent('#used-sum'), 'Used (1)');
  assert.equal(ops.length, 1);
  await page.click('#copy-all');
  assert.equal(await clip(page), 'On the video:\ntest hook line 2\n\nCaption:\ntest caption 2', 'Copy all leaves Used rows out');
}, { data: () => [{ batch: 'hooks-test', items: [mk({ key: 'h01', onVideo: ['test hook line'], caption: 'test caption' }), mk({ key: 'h02', onVideo: ['test hook line 2'], caption: 'test caption 2' })] }] });

await t('Send (b) must stay silent: editing a row without pressing Send keeps it in the main list, shows no Used section and sends no approve', async (page) => {
  await page.fill(row('test-two', 'a') + ' textarea[aria-label="On the video"]', 'test edited\ntest line 2');
  await page.click('h1'); await page.waitForTimeout(400);
  assert.deepEqual(ops.map((o) => o.action), ['edit']);
  assert.deepEqual(await ids(page), ['test-two|a', 'test-two|b']);
  assert.equal(await page.$eval('#used', (e) => e.hidden), true);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(200);
  assert.deepEqual(ops.map((o) => o.action), ['edit']);
  assert.deepEqual(await ids(page), ['test-two|a', 'test-two|b']);
}, { data: TWO });

await t('Send (c): unsaved edits are saved first (one edit op with the words in the boxes), then the approve carries the hash of those words once the Mac has them; the order is edit, approve', async (page) => {
  await page.fill(row('test-two', 'a') + ' textarea[aria-label="On the video"]', 'test edited\ntest line 2');
  await page.click(SEND('test-two', 'a')); // no blur, no wait: Send itself saves the edit
  await page.waitForTimeout(300);
  assert.deepEqual(ops, [{ batch: 'test-two', key: 'a', action: 'edit', onVideo: ['test edited', 'test line 2'], caption: 'test caption\n\nsecond paragraph' }]);
  assert.deepEqual(await ids(page), ['test-two|a', 'test-two|b'], 'still in the list until the Mac has the edit');
  assert.ok((await page.$eval(row('test-two', 'a') + ' .state', (e) => e.textContent)).includes('Will send'));
  // the Mac applies the edit: the next refresh carries the new words and hash
  const it = batches[0].items[0]; it.onVideo = ['test edited', 'test line 2']; it.wordsHash = HASH(it.onVideo, it.caption); it.pending = undefined;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await page.waitForTimeout(400);
  assert.deepEqual(ops.map((o) => o.action), ['edit', 'approve']);
  assert.deepEqual(ops[1], { batch: 'test-two', key: 'a', action: 'approve', hash: HASH(['test edited', 'test line 2'], 'test caption\n\nsecond paragraph') });
  assert.deepEqual(await ids(page), ['test-two|b']);
  assert.equal(await page.textContent('#used-sum'), 'Used (1)');
}, { data: TWO });

await t('Send: a row with an empty caption sends nothing, opens the caption box and says to add one', async (page) => {
  await page.click(SEND('test-two', 'b'));
  await page.waitForTimeout(200);
  assert.deepEqual(ops, []);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Caption');
  assert.equal(await page.$eval(row('test-two', 'b') + ' .state', (e) => e.textContent), 'Add a caption, then press Send.');
  assert.deepEqual(await ids(page), ['test-two|a', 'test-two|b']);
}, { data: TWO });

await t('Undo: while the send is only waiting for the Mac, Undo sends the existing edit op (same words, note "untick") and the row comes back to the list', async (page) => {
  await page.click(SEND('test-two', 'a')); await page.waitForTimeout(300);
  assert.deepEqual(await ids(page), ['test-two|b']);
  await page.click('#used-sum');
  await page.click('#used-list button.undo'); await page.waitForTimeout(300);
  assert.deepEqual(ops.map((o) => o.action), ['approve', 'edit']);
  assert.deepEqual(ops[1], { batch: 'test-two', key: 'a', action: 'edit', onVideo: ['test line 1', 'test line 2'], caption: 'test caption\n\nsecond paragraph', note: 'untick' });
  assert.deepEqual(await ids(page), ['test-two|a', 'test-two|b']);
  assert.equal(await page.$eval('#used', (e) => e.hidden), true);
}, { data: TWO });

await t('Used: an approved row loads straight into Used (no Send, read-only, no Undo once applied) with the reel states; a draft stays in the list', async (page) => {
  assert.deepEqual(await ids(page), ['test-st|d']);
  assert.equal(await page.textContent('#used-sum'), 'Used (3)');
  await page.click('#used-sum');
  const st = (k) => page.$eval('#used-list .row[data-id="test-st|' + k + '"] .state', (e) => e.textContent);
  assert.equal(await st('a'), 'Making your reel');
  assert.equal(await st('b'), 'In Orb queue');
  assert.equal(await st('c'), 'Could not make the reel: posting check failed.');
  assert.equal((await page.$$('#used-list button.undo:not([hidden])')).length, 0);
  assert.equal(await page.$eval(row('test-st', 'd') + ' .state', (e) => e.textContent), '');
  assert.deepEqual(ops, []);
}, { data: () => [{ batch: 'test-st', items: [
  mk({ key: 'a', onVideo: ['l'], caption: 'c', status: 'approved' }),
  mk({ key: 'b', onVideo: ['l'], caption: 'c', status: 'approved' }, { reel: 'queued' }),
  mk({ key: 'c', onVideo: ['l'], caption: 'c', status: 'approved' }, { reel: 'parked', reelNote: 'posting check failed' }),
  mk({ key: 'd', onVideo: ['l'], caption: 'c' })] }] });

await t('Send G1: a blank on-video box sends nothing (no approve) and says the video needs a line', async (page) => {
  await page.fill(row('test-two', 'a') + ' textarea[aria-label="On the video"]', '');
  await page.click(SEND('test-two', 'a')); await page.waitForTimeout(300);
  assert.deepEqual(ops, []);
  assert.equal(await page.$eval(row('test-two', 'a') + ' .state', (e) => e.textContent), 'The video needs at least one line.');
}, { data: TWO });

await t('SOC-94: Delete on a row asks first; saying no sends nothing; saying yes sends one drop op, hides it at once and a refresh does not bring it back; Copy all leaves it out', async (page) => {
  let asked = '';
  page.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
  await page.click(row(HB, 'h03') + ' button.del'); await page.waitForTimeout(200);
  assert.equal(asked, 'Delete this row?'); assert.deepEqual(ops, []); assert.equal((await ids(page)).length, 68);
  page.once('dialog', (d) => d.accept());
  await page.click(row(HB, 'h03') + ' button.del'); await page.waitForTimeout(300);
  assert.deepEqual(ops, [{ batch: HB, key: 'h03', action: 'drop' }]);
  const got = await ids(page);
  assert.equal(got.length, 67); assert.ok(!got.includes(`${HB}|h03`));
  assert.equal(await page.textContent('#count'), '67 reels');
  await page.click('#copy-all');
  assert.equal((await clip(page)).match(/^On the video:$/gm).length, 67);
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
  assert.equal((await ids(page)).length, 67);
});

await t('Amendment 2: Duplicate inserts the row directly below with identical text, posts exactly one dup op, and Copy all then shows the block twice in order', async (page) => {
  const a = row('test-two', 'a');
  await page.click(a + ' button.dup');
  await page.waitForTimeout(250);
  assert.deepEqual(ops, [{ batch: 'test-two', key: 'a', action: 'dup', onVideo: ['test line 1', 'test line 2'], caption: 'test caption\n\nsecond paragraph' }]);
  assert.deepEqual(await ids(page), ['test-two|a', 'test-two|a-2', 'test-two|b']);
  const c = row('test-two', 'a-2');
  assert.equal(await page.inputValue(c + ' textarea[aria-label="On the video"]'), 'test line 1\ntest line 2');
  assert.equal(await page.inputValue(c + ' textarea[aria-label="Caption"]'), 'test caption\n\nsecond paragraph');
  assert.equal(await page.$eval(c + ' .copyof', (e) => e.textContent), 'Copy of test line 1 test line 2');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label') + '|' + document.activeElement.id), 'On the video|ol-test-two|a-2', 'focus jumps to the copy\'s first box');
  assert.equal(await page.textContent('#count'), '3 reels');
  assert.equal(await page.$eval(a + ' .copyof', (e) => e, ).catch(() => 'none'), 'none', 'the original has no Copy of label');
  await page.click('#copy-all');
  const blk = 'On the video:\ntest line 1\ntest line 2\n\nCaption:\ntest caption\n\nsecond paragraph';
  assert.equal(await clip(page), [blk, blk, 'On the video:\ntest line 3\n\nCaption:\n'].join('\n\n\n'));
  assert.equal(ops.length, 1, 'still exactly one op');
  // rewriting the copy saves it as a plain edit on the copy and the grey label goes; the original is untouched
  await page.fill(c + ' textarea[aria-label="On the video"]', 'test take two\ntest line 2');
  await page.click('body', { position: { x: 5, y: 700 } });
  await page.waitForTimeout(250);
  assert.deepEqual(ops[1], { batch: 'test-two', key: 'a-2', action: 'edit', onVideo: ['test take two', 'test line 2'], caption: 'test caption\n\nsecond paragraph' });
  assert.equal(await page.$eval(c + ' .copyof', (e) => e).catch(() => 'none'), 'none');
  assert.equal(await page.inputValue(a + ' textarea[aria-label="On the video"]'), 'test line 1\ntest line 2');
  // a refresh from the Worker keeps the copy directly below its source (the Worker holds it with its pending dup)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.deepEqual(await ids(page), ['test-two|a', 'test-two|a-2', 'test-two|b']);
}, { data: TWO });

await t('Amendment 2: a second Duplicate of the same row makes a-3 directly below it; Delete on a copy sends a drop for the copy only', async (page) => {
  await page.click(row('test-two', 'a') + ' button.dup'); await page.waitForTimeout(200);
  await page.click(row('test-two', 'a') + ' button.dup'); await page.waitForTimeout(200);
  assert.deepEqual(await ids(page), ['test-two|a', 'test-two|a-3', 'test-two|a-2', 'test-two|b']);
  assert.deepEqual(ops.map((o) => o.action), ['dup', 'dup']);
  page.once('dialog', (d) => d.accept());
  await page.click(row('test-two', 'a-3') + ' button.del'); await page.waitForTimeout(300);
  assert.deepEqual(ops[2], { batch: 'test-two', key: 'a-3', action: 'drop' });
  assert.deepEqual(await ids(page), ['test-two|a', 'test-two|a-2', 'test-two|b']);
}, { data: TWO });

await t('no access code saved: the paste box shows and nothing is fetched from the Worker', async (page, hosts) => {
  assert.equal(await page.$eval('#conn', (e) => !e.hidden), true);
  assert.ok((await page.textContent('#set-state')).includes('Not connected'));
  assert.deepEqual([...hosts], [`127.0.0.1:${pagePort}`]);
  assert.deepEqual(await ids(page), []);
}, { token: '', noBase: true });

await t('a wrong access code says so and puts no rows on screen', async (page) => {
  assert.ok((await page.textContent('#say')).includes('wrong or old'));
  assert.deepEqual(await ids(page), []);
}, { token: 'wrong' });

await t('the sheet does not scroll sideways at 390 px; plain look (off-white page, 17 px system font, no cards); the picture is saved when WORDS_SHOT is set', async (page) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'no horizontal scroll');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(255, 253, 248)');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).fontSize), '17px');
  if (process.env.WORDS_SHOT) {
    await page.click(SEND(TB, 'C')); await page.waitForTimeout(300); // one row sent (the stub holds the approve), so Used shows
    await page.setViewportSize({ width: 390, height: 1500 }); // a tall phone-width window, so the sticky bar sits at the top as it does when scrolled
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: process.env.WORDS_SHOT });
  }
});

if (process.env.DUP_SHOT) { // picture first: a row and its copy (real words from the batch files, the copy made by tapping Duplicate)
  batches = REAL(); ops = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.addInitScript(([b, k]) => { localStorage.setItem('orb_worker_base', b); localStorage.setItem('orb_approve_token', k); }, [BASE, TOKEN]);
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${pagePort}/words/`); await page.waitForTimeout(300);
  await page.click(row(HB, 'h01') + ' button.dup'); await page.waitForTimeout(300);
  await page.evaluate(() => { document.activeElement.blur(); window.scrollTo(0, 0); });
  await page.evaluate((id) => document.querySelector('#list .row[data-id="' + id + '"]').scrollIntoView({ block: 'start' }), `${HB}|h01`);
  await page.evaluate(() => window.scrollBy(0, -70));
  await page.screenshot({ path: process.env.DUP_SHOT });
  await ctx.close();
}
await browser.close();
stub.close(); statics.close();
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
