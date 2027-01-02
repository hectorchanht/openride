#!/usr/bin/env node
'use strict';
// Which code can break without a test noticing? Makes one small change at a time in a temp copy, runs `node test.js`
// there and lists the changes that survived. The working tree is never edited.
//   node .planning/tools/mutate.js                 every part (several minutes)
//   node .planning/tools/mutate.js planner.js sw.js   only these parts
// Parts: app.js planner.js sw.js analytics (script in index.html) page (rest of index.html, line deletions only)
//        .github/workflows/deploy.yml (line deletions only)
// The SHELL_AT hash check is switched off in the copy: it fails on any changed byte and would hide every real gap.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..', '..'), WORKERS = 8;
const PARTS = ['app.js', 'planner.js', 'sw.js', 'analytics', 'page', '.github/workflows/deploy.yml'];
const want = process.argv.slice(2).length ? process.argv.slice(2) : PARTS;
const unknown = want.filter(p => !PARTS.includes(p));
if (unknown.length) { console.error('unknown part: ' + unknown.join(', ') + '; use ' + PARTS.join(' ')); process.exit(2); }
const OPS = [[/===/g, '!=='], [/!==/g, '==='], [/&&/g, '||'], [/\|\|/g, '&&'], [/ < /g, ' <= '], [/ > /g, ' >= '], [/>=/g, '>'], [/<=/g, '<'],
  [/\btrue\b/g, 'false'], [/\bfalse\b/g, 'true'], [/ \+ /g, ' - '], [/ - /g, ' + '], [/\breturn;/g, ';'], [/\bnull\b/g, 'undefined'],
  [/(?<![\w.'#-])\d+(\.\d+)?(?![\w'])/g, n => String(+n + 1)]];

const muts = [];
for (const part of want) {
  const file = part === 'analytics' || part === 'page' ? 'index.html' : part;
  const L = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n');
  const from = L.findIndex(l => l.includes('Dawn Game Analytics')), to = L.findIndex((l, i) => i > from && l.includes('</script>'));
  let comment = false;
  L.forEach((l, i) => {
    const t = l.trim(), inScript = i >= from && i < to;
    if (part === 'analytics' ? !inScript : part === 'page' && inScript) return;
    if (part !== 'page') {
      if (t.startsWith('/*')) comment = true;
      const skip = comment || t.startsWith('//') || t.startsWith('#');
      if (t.includes('*/')) comment = false;
      if (skip) return;
    }
    if (!t) return;
    muts.push({ part, file, i, line: '', what: 'DELETE' });
    if (part === 'page' || part.endsWith('.yml')) return;
    for (const [re, by] of OPS) for (const m of l.matchAll(re)) {
      const now = typeof by === 'string' ? by : by(m[0]);
      muts.push({ part, file, i, line: l.slice(0, m.index) + now + l.slice(m.index + m[0].length), what: m[0].trim() + ' → ' + now.trim() });
    }
  });
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'openride-mutate-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));
const run = dir => new Promise(done => {
  let out = '';
  const c = spawn(process.execPath, ['test.js'], { cwd: dir, env: { ...process.env, OPENRIDE_HANG_CHILD: 'skip' } }), timer = setTimeout(() => c.kill('SIGKILL'), 15000);
  c.stdout.on('data', d => { out += d; }); c.stderr.resume();
  c.on('close', code => { clearTimeout(timer); done(code + ' ' + ((/(\d+) known bugs/.exec(out) || [])[1] || 0)); });
});
function copy(n) {
  const dir = path.join(TMP, String(n));
  fs.cpSync(ROOT, dir, { recursive: true, filter: f => !['.git', '.claude', '.planning'].includes(path.relative(ROOT, f)) });
  const t = path.join(dir, 'test.js'), src = fs.readFileSync(t, 'utf8'), off = src.replace("const now = md5.digest('hex');", 'const now = SHELL_AT.md5;');
  if (off === src) throw new Error('SHELL_AT hash line not found in test.js: update copy() in mutate.js');
  fs.writeFileSync(t, off);
  return dir;
}
(async () => {
  const dirs = Array.from({ length: WORKERS }, (_, n) => copy(n)), clean = await run(dirs[0]), survived = [];
  if (!clean.startsWith('0 ')) throw new Error('node test.js is not green before any change');
  let next = 0;
  await Promise.all(dirs.map(async dir => {
    while (next < muts.length) {
      const m = muts[next++], p = path.join(dir, m.file), src = fs.readFileSync(p, 'utf8'), L = src.split('\n');
      m.was = L[m.i].trim(); L[m.i] = m.line;
      fs.writeFileSync(p, L.join('\n'));
      if (await run(dir) === clean) survived.push(m); // same exit code and same number of known bugs
      fs.writeFileSync(p, src);
    }
  }));
  survived.sort((a, b) => want.indexOf(a.part) - want.indexOf(b.part) || a.i - b.i);
  survived.forEach(m => console.log(m.file + ':' + (m.i + 1) + ' | ' + m.what + ' | ' + m.was.slice(0, 140)));
  want.forEach(p => console.log(p + ': ' + muts.filter(m => m.part === p).length + ' tried, ' + survived.filter(m => m.part === p).length + ' survived'));
})().catch(e => { console.error(e.message); process.exit(1); });
