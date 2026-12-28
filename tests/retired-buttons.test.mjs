// SOC-150, ruling 28 Dec 2026 ("Leave them off"): the jobs behind Draft now, Rewrite and Make reel are retired, so no
// page may offer them again, including the other controls that queued the same jobs (reel Try again / Edit words).
// DIST_DIR=<dir> runs the same checks against another copy of dist (to show them failing on the old page).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = process.env.DIST_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const files = fs.readdirSync(dist, { recursive: true }).map(String)
  .filter(f => /\.(html|js)$/.test(f) && !f.startsWith('vendor'));

const banned = {
  'Draft now': [/Draft now/i, /draft-now/, /\/api\/run-now/, /Check back in about 10 minutes/, /Asked your Mac to draft/],
  'Rewrite': [/>\s*Rewrite\s*</, /rewrite-(btn|box|send|note|scores|msg)/, /\/rewrite['"`]/, /['">]Rewriting/],
  'Make reel': [/Make reel/i, /reel-make/, /reel-script/, /api\(\s*'\/api\/reels'\s*,\s*'POST'/, /\/retry['"`]/,
    /nr-edit-words/, /Your Mac makes it/],
};

for (const [name, patterns] of Object.entries(banned)) {
  test(`no page offers ${name}`, () => {
    assert.ok(files.length > 0, 'dist has pages to check');
    const hits = [];
    for (const f of files) {
      const text = fs.readFileSync(path.join(dist, f), 'utf8');
      for (const p of patterns) if (p.test(text)) hits.push(`${f}: ${p}`);
    }
    assert.deepEqual(hits, []);
  });
}

test('the idea panel saves to the Ideas store and promises no drafting run', () => {
  const page = fs.readFileSync(path.join(dist, 'carousel-insta/index.html'), 'utf8');
  for (const p of [/api\(\s*'\/api\/concepts'\s*,\s*'POST'/, /\b(7am|1pm|7pm)\b/i, /being written/i]) assert.doesNotMatch(page, p);
});

// The newsletter page has its own "Waiting for your Mac." for a different job, so this one is scoped to the creator page.
test('a queued reel or rewrite is never shown as in progress', () => {
  const page = fs.readFileSync(path.join(dist, 'carousel-insta/index.html'), 'utf8');
  for (const p of [/Waiting for your Mac/, /Being made/, /usually a few minutes/]) assert.doesNotMatch(page, p);
});
