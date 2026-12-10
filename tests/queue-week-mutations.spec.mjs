// SOC-110 "a check that cannot fail proves nothing": breaks a copy of dist/carousel-insta/index.html and demands tests/queue-week.spec.mjs goes red each time
// (PAGE_FILE points the suite at the broken copy). Run: node tests/queue-week-mutations.spec.mjs   (same env as queue-week.spec.mjs)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = fs.readFileSync(path.join(here, '../dist/carousel-insta/index.html'), 'utf8');
const rep = (a, b) => s => { if (!s.includes(a)) throw new Error('mutation target not found: ' + a.slice(0, 50)); return s.replace(a, b); };
const MUT = [
  ['a held row still shows a posting time (it stays a tile)', rep("  if (r.state === 'held') return 'held';\n  if (r.state === 'needs-fix') return 'fix';", "  if (r.state === 'needs-fix') return 'fix';")],
  ['asOf 40 minutes old shows no banner', rep("else if (!qwFresh()) host.appendChild", "else if (false) host.appendChild")],
  ['a row in state stopping reads Stopped', rep("if (r.state === 'stopping' || (r.hold && r.state !== 'held')) return 'Stopping';", "if (r.state === 'stopping' || (r.hold && r.state !== 'held')) return 'Stopped';")],
  ['Hold on a Buffer row shows Stopped straight after the tap (before the week says held)', rep("r.hold = res.data.hold || { by: 'lizzie' };", "r.hold = res.data.hold || { by: 'lizzie' }; r.state = 'held';")],
  ['Hold is enabled while offline', rep("btn.disabled = qw.busy || offline ||".replace('qw.', 'wk.'), "btn.disabled = wk.busy ||")],
  ['a failed load draws an empty list instead of the missing-data sentence', rep("else { wk.rows = null; wk.asOf = null; wk.failed = true;", "else { wk.rows = []; wk.asOf = new Date().toISOString(); wk.failed = false;")],
  ['a day with no rows is left blank', rep("else sec.appendChild(qwEl('p', 'qw-none', 'Nothing going out'));", "else { }")],
  ['projected times lose their ~', rep("(r.atKind === 'booked' ? '' : '~') + qwHm(r.at)));", "qwHm(r.at)));")],
  ['the hold is sent as the coordinator', rep("{ by: 'lizzie', why: 'Held from Orb' }", "{ by: 'coordinator', why: 'Held from Orb' }")],
  ['the #queue-week address is ignored', rep("if (location.hash === '#queue-week') { applyConnection(); openQueue('week'); }", "")],
  ['two chips can be pressed at once (a chip toggles instead of selecting)', rep("b.addEventListener('click', () => { wk.dest = key; qWeekRender(); });", "b.addEventListener('click', () => { wk.dest = key; b.setAttribute('aria-pressed', 'true'); });")],
  ['the destination filter ignores the account (RSA chip shows Dr Liz rows)', rep("!wk.dest || qwDestKey(r) === wk.dest", "!wk.dest || r.channel === wk.dest.split('/')[1]")],
  ['next week does not move the days', rep("const ms = base + (wk.offset * 7 + i) * 86400000", "const ms = base + i * 86400000")],
  ['the Next button goes back a week', rep("nb('\\u203a', 'Next week', 1)", "nb('\\u203a', 'Next week', -1)")],
  ['days go back to a sideways scroller', rep("  .qw-strip { display: flex; flex-direction: column;", "  .qw-strip { display: flex; overflow-x: auto; width: 900px;")],
  ['the Not going section drops the why', rep("const w = qwWhy(r); if (w) { box.appendChild(document.createElement('br')); box.appendChild(document.createTextNode(w)); }\n  return li;", "return li;")],
  ['a needs-fix row is grouped as On hold', rep("r.state === 'needs-fix' ? 'Needs a fix' : /^no twin", "false ? 'Needs a fix' : /^no twin")],
  ['not-going rows are not tappable', rep("const box = r.queueId ? qwEl('button', 'qw-ng-open', '') : li;\n  if (r.queueId) {", "const box = li;\n  if (false) {")],
  ['a held reel that only the All list holds is never found', rep(", 'all']) { // 'all' last", "]) { // 'all' last")],
  ['the sheet cuts the post to the 60-character tile line', rep("String(r.text || r.line || '')", "String(r.line || '').slice(0, 60)")],
  ['a queue row opens the sheet instead of the card', rep("if (r.stop === 'orb-hold' && r.queueId) return qwOpenCard(r);", "")]
];
let bad = 0;
for (const [name, fn] of MUT) {
  if (process.env.MUT_ONLY && !name.includes(process.env.MUT_ONLY)) continue; // run a subset: MUT_ONLY='chip' node tests/queue-week-mutations.spec.mjs
  let mutated; try { mutated = fn(SRC); } catch (e) { console.log('BROKEN MUTATION', name, e.message); bad++; continue; }
  const f = path.join(os.tmpdir(), 'orb-week-mut-' + process.pid + '.html'); fs.writeFileSync(f, mutated);
  const r = spawnSync('node', [path.join(here, 'queue-week.spec.mjs')], { env: { ...process.env, PAGE_FILE: f }, encoding: 'utf8', timeout: 300000 });
  fs.unlinkSync(f);
  const red = r.status !== 0;
  console.log(red ? 'KILLED  ' : 'SURVIVED', name); if (!red) bad++;
}
console.log(bad ? bad + ' mutation(s) not caught' : 'all ' + MUT.length + ' mutations caught');
process.exit(bad ? 1 : 0);
