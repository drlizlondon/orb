import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
const PAGE=new URL('../dist/factory/index.html',import.meta.url);
const html=()=>readFileSync(PAGE,'utf8');
// Load the page script in a sandbox with no browser: __FACTORY_TEST__ stops it starting itself.
function load(){
 const src=/<script>([\s\S]*?)<\/script>/.exec(html())[1];
 const ctx={__FACTORY_TEST__:true,console,URL};
 vm.createContext(ctx);vm.runInContext(src,ctx);
 return ctx;
}
// Made-up fixture counts, plainly not real.
const NOW=Date.parse('2026-01-01T12:00:00.000Z');
const block=(over={})=>({v:1,readAt:'2026-01-01T11:00:00.000Z',
 top:{line:'FIXTURE top line',sub:'FIXTURE top sub'},
 forYou:[{text:'FIXTURE linked ask',link:'https://drlizlondon.github.io/orb/carousel-insta/#queue-trial'},{text:'FIXTURE plain ask',link:null}],
 lanes:[{key:'a',title:'FIXTURE lane A',note:'FIXTURE note',rows:[
  {key:'r1',label:'FIXTURE label one',count:9,line:'FIXTURE line one',stuck:false,owner:'muse',link:null},
  {key:'r2',label:'FIXTURE label two',count:null,line:'FIXTURE line two',stuck:true,owner:'you',link:'https://drlizlondon.github.io/orb/carousel-insta/#queue-trial'},
  {key:'r3',label:'FIXTURE label three',count:0,line:'FIXTURE line three',stuck:false,owner:'system',link:'https://www.instagram.com/p/FIXTURE/'}]}],...over});
const walk=(n,f)=>{f(n);(n.children||[]).forEach(c=>walk(c,f));};
const all=(tree)=>{const out=[];tree.forEach(n=>walk(n,x=>out.push(x)));return out;};
const texts=(tree)=>all(tree).map(n=>n.text).filter(Boolean);

test('page exists and is self-contained',()=>{
 assert.ok(existsSync(PAGE),'dist/factory/index.html exists');
 assert.ok(existsSync(new URL('../dist/factory/icon.svg',import.meta.url)),'icon.svg exists');
});
test('T2 every row label and line appears',()=>{
 const c=load();const t=texts(c.buildTree(block(),NOW));
 for(const s of ['FIXTURE top line','FIXTURE top sub','FIXTURE lane A','FIXTURE note','FIXTURE label one','FIXTURE line one','FIXTURE label two','FIXTURE line two','FIXTURE label three','FIXTURE line three','FIXTURE linked ask','FIXTURE plain ask'])
  assert.ok(t.includes(s),s);
 assert.ok(t.includes('9')&&t.includes('0'),'counts drawn');
 assert.ok(t.includes('—'),'null count is a dash');
});
test('T2 linked row renders an anchor with that href; unlinked renders none',()=>{
 const c=load();const tree=c.buildTree(block(),NOW);
 const anchors=all(tree).filter(n=>n.tag==='a');
 assert.deepEqual(anchors.map(a=>a.href),['https://drlizlondon.github.io/orb/carousel-insta/#queue-trial','https://drlizlondon.github.io/orb/carousel-insta/#queue-trial','https://www.instagram.com/p/FIXTURE/']);
 const row=(label)=>{let f;tree.forEach(n=>walk(n,x=>{if((x.cls||'').split(' ').includes('st')&&texts([x]).includes(label))f=x;}));return f;};
 assert.equal(row('FIXTURE label one').tag,'div');
 assert.equal(row('FIXTURE label two').tag,'a');
 assert.equal(row('FIXTURE label two').href,'https://drlizlondon.github.io/orb/carousel-insta/#queue-trial');
 assert.ok(!all([row('FIXTURE label one')]).some(n=>n.tag==='a'));
 assert.ok(texts([row('FIXTURE label two')]).includes('Open'));
 assert.ok(/stuck/.test(row('FIXTURE label two').cls));
 // other-site links open in a new tab, ours in the same tab
 const a=anchors;assert.ok(!a[0].newTab&&a[2].newTab);
});
test('T2 a non-https link is never drawn as an anchor',()=>{
 const c=load();const b=block();b.lanes[0].rows[0].link='javascript:alert(1)';
 assert.ok(!all(c.buildTree(b,NOW)).some(n=>n.href&&/^javascript/.test(n.href)));
});
test('T2 record text with markup stays text and creates no element',()=>{
 const c=load();const evil='<img src=x onerror=1>';const b=block();b.lanes[0].rows[0].line=evil;b.top.line=evil;
 const tree=c.buildTree(b,NOW);
 assert.ok(texts(tree).includes(evil));
 assert.ok(!all(tree).some(n=>n.tag==='img'));
 const made=[];const set=[];
 const doc={createElement:t=>{made.push(t);const e={children:[],setAttribute:(k,v)=>set.push(k),appendChild(x){this.children.push(x);},set textContent(v){set.push('text');this._t=v;},get textContent(){return this._t;}};return e;},createTextNode:t=>({t})};
 c.toDom(doc,tree[0]);tree.forEach(n=>c.toDom(doc,n));
 assert.ok(!made.includes('img'));
 assert.ok(!/innerHTML/.test(html().replace(/\/\/.*$/gm,'')),'page never uses innerHTML');
});
test('T3 old-numbers line: 7 hours old shows, 1 hour old does not',()=>{
 const c=load();
 const old=texts(c.buildTree(block({readAt:'2026-01-01T05:00:00.000Z'}),NOW));
 assert.ok(old.some(s=>/^These numbers are old \(read 1 Jan, 05:00\)\.$/.test(s)),old.join('|'));
 const fresh=texts(c.buildTree(block({readAt:'2026-01-01T11:00:00.000Z'}),NOW));
 assert.ok(!fresh.some(s=>/old/.test(s)));
 assert.ok(fresh.includes('Read 1 Jan, 11:00.'));
});
test('G1 factory null draws only "No numbers yet."; empty forYou draws the empty line',()=>{
 const c=load();
 const none=c.buildTree(null,NOW);
 assert.deepEqual(texts(none).filter(s=>s!=='Factory'),['No numbers yet.']);
 const empty=texts(c.buildTree(block({forYou:[]}),NOW));
 assert.ok(empty.includes('Nothing is waiting for you.'));
});
test('T5 no root-absolute links, no third-party host',()=>{
 const h=html();
 assert.ok(!/(?:href|src)="\/(?!\/)/.test(h));
 const hosts=[...h.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map(m=>m[1]);
 for(const x of hosts)assert.ok(['drliz-draft-approval.drlizlondon.workers.dev','drlizlondon.github.io','www.w3.org'].includes(x)||/instagram\.com/.test(x),'host '+x);
 assert.ok(!/fonts\.(googleapis|gstatic)/.test(h));
});
