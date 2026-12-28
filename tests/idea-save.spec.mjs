// SOC-150: "Save my idea" goes to the Ideas page's store, says "saved" only when the server said OK, and a rewrite that
// was never made is not shown as being built. Stubbed Worker and local files only. Run: node tests/idea-save.spec.mjs
// (PLAYWRIGHT_DIR and CHROMIUM_PATH as for tests/ideas.spec.mjs). DIST_DIR=<dir> runs against another copy of dist;
// SHOT_DIR=<dir> writes the two pictures.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const dist = process.env.DIST_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(process.env.PLAYWRIGHT_DIR || '/Users/lizzie/colourpuzzle/node_modules', 'playwright'));
const TOKEN = 'test-token-not-real-0003'; // fake, test only
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, OPTIONS' };
const slides = [{ title: 'Test stuck rewrite', sub: '' }, { title: 'Test slide two', sub: '' }];
let ideas, posts, refuse;
const worker = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const u = new URL(req.url, 'http://x');
  const send = (code, o) => { res.writeHead(code, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.headers.authorization !== 'Bearer ' + TOKEN) return send(401, { ok: false });
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => {
    if (req.method === 'POST') posts.push({ path: u.pathname, body });
    if (u.pathname === '/api/ideas' && req.method === 'GET') return send(200, { ok: true, ideas });
    if (u.pathname === '/api/ideas' && req.method === 'POST') {
      if (refuse === 409) return send(409, { ok: false, error: 'duplicate' });
      if (refuse) return send(400, { ok: false, error: 'text is required' });
      const { text } = JSON.parse(body);
      const idea = { id: 'b000000001', date: '2026-11-23', title: text.split('\n')[0], text, angle: '', formats: '', status: 'new', origin: 'orb', pending: true, rev: 1, created_at: '2026-11-23T10:00:00Z' };
      ideas.push(idea);
      return send(201, { ok: true, idea });
    }
    if (u.pathname === '/api/concepts') return send(200, { ok: true, concepts: u.searchParams.get('status') === 'queued' ? [{ id: 'c-rw', concept: 'Test', status: 'queued', deck: { slides }, rewrite: { note: 'test', previousDeck: { slides } } }] : [] });
    if (u.pathname === '/api/queue') return send(200, { ok: true, counts: {}, items: [{ id: 'd-1', kind: 'carousel', account: 'drliz', dest: ['ig-feed'], title: 'Test stuck rewrite', caption: 'Test.', qstate: 'building', version: 'aaaaaaaa', media: { slides: [] }, deck: { conceptId: 'c-rw', editable: false, slides: [] } }] });
    send(200, { ok: true });
  });
});
const site = http.createServer((req, res) => {
  let p = new URL(req.url, 'http://x').pathname;
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(dist, p);
  if (!f.startsWith(dist) || !fs.existsSync(f)) { res.writeHead(404); return res.end('no'); }
  res.writeHead(200, { 'content-type': path.extname(f) === '.js' ? 'text/javascript' : 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(f));
});
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const W = 'http://127.0.0.1:' + await listen(worker), S = 'http://127.0.0.1:' + await listen(site);
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
let failed = 0;
async function t(name, fn) {
  ideas = []; posts = []; refuse = false;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.route(u => u.hostname !== '127.0.0.1', r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await ctx.addInitScript(([b, k]) => { localStorage.setItem('orb_worker_base', b); localStorage.setItem('orb_approve_token', k); }, [W, TOKEN]);
  const page = await ctx.newPage(); page.setDefaultTimeout(6000);
  try { await page.goto(S + '/carousel-insta/'); await fn(page); console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ' :: ' + e.message.replace(/\n/g, ' | ').slice(0, 300)); }
  await ctx.close();
}
const save = async (page, words) => {
  await page.click('#new-idea-btn'); await page.fill('#concept-text', words); await page.click('#concept-send');
  await page.waitForFunction(() => document.getElementById('idea-msg').textContent !== '');
};
const shot = async (page, n) => { if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, n) }); };

await t('a refused save keeps her words, says Not saved and never says saved', async page => {
  refuse = true;
  await save(page, 'Test idea words');
  await shot(page, 'orb-idea-refused.png');
  assert.equal(await page.textContent('#idea-msg'), 'Not saved. Try again.');
  assert.equal(await page.inputValue('#concept-text'), 'Test idea words');
  assert.doesNotMatch(await page.textContent('#idea-sheet'), /\bSaved\b/);
  assert.equal(ideas.length, 0);
});

await t('an idea already saved says so, and does not say Not saved', async page => {
  refuse = 409;
  await save(page, 'Test idea words');
  assert.equal(await page.textContent('#idea-msg'), 'Already on your Ideas page.');
  assert.equal(await page.inputValue('#concept-text'), '');
});

await t('a good save says so, empties the box, and the idea is on the Ideas page', async page => {
  await save(page, 'Test idea words');
  await shot(page, 'orb-idea-saved.png');
  assert.equal(await page.textContent('#idea-msg'), 'Saved to your Ideas page.');
  assert.equal(await page.inputValue('#concept-text'), '');
  assert.deepEqual(posts.map(p => p.path), ['/api/ideas']);
  assert.deepEqual(JSON.parse(posts[0].body), { text: 'Test idea words.\n\nAudience: Ambitious women.' });
  await page.click('#idea-msg a');
  await page.waitForURL(/\/ideas\/$/);
  await page.getByText('Test idea words').first().waitFor();
});

await t('a rewrite that was never made is not shown as being built in the queue', async page => {
  await page.locator('.rewriting-item').waitFor();
  await page.goto(S + '/carousel-insta/#queue'); await page.reload();
  await page.locator('.q-status').first().waitFor();
  assert.equal(await page.locator('.q-status').first().textContent(), 'Rewrite not made');
  assert.doesNotMatch(await page.textContent('#screen-queue'), /being built/i);
});

await browser.close(); worker.close(); site.close();
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
