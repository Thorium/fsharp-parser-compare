// Time every match/begin regex of a grammar on its own: all matches over every corpus line.
//   node regex-cost.cjs <grammar.json> <file-list.txt> [top N]
const fs = require('fs');
const path = require('path');
const NM = 'C:/git/fsharp-parser-compare/node_modules';
const onig = require(path.join(NM, 'vscode-oniguruma'));

(async () => {
  const [gf, listF, topS] = process.argv.slice(2);
  await onig.loadWASM(fs.readFileSync(path.join(NM, 'vscode-oniguruma/release/onig.wasm')).buffer);
  const g = JSON.parse(fs.readFileSync(gf, 'utf8'));
  const lines = fs.readFileSync(listF, 'utf8').split('\n').map(s => s.trim()).filter(Boolean)
    .flatMap(f => fs.readFileSync(f, 'utf8').replace(/\r/g, '').split('\n')).map(l => l + '\n');
  const strs = lines.map(l => new onig.OnigString(l));
  const regs = [];
  const walk = (o, where) => {
    if (Array.isArray(o)) o.forEach((x, i) => walk(x, where + '[' + i + ']'));
    else if (o && typeof o === 'object') {
      for (const k of ['match', 'begin']) if (typeof o[k] === 'string') regs.push({ where: where + '.' + k, re: o[k] });
      for (const k of Object.keys(o)) if (k === 'patterns' || k === 'repository' || /^\d+$/.test(k) === false && typeof o[k] === 'object') walk(o[k], where + '.' + k);
    }
  };
  walk(g.repository, 'repo'); walk(g.patterns, 'top');
  const seen = new Set();
  const res = [];
  for (const r of regs) {
    if (seen.has(r.re)) continue; seen.add(r.re);
    let sc;
    try { sc = new onig.OnigScanner([r.re]); } catch (e) { console.log('BAD', r.where, e.message); continue; }
    const t0 = performance.now();
    let n = 0;
    for (const s of strs) {
      let pos = 0;
      for (;;) {
        const m = sc.findNextMatchSync(s, pos);
        if (!m) break;
        n++;
        const end = m.captureIndices[0].end;
        pos = end > m.captureIndices[0].start ? end : m.captureIndices[0].start + 1;
        if (pos > s.content.length) break;
      }
    }
    res.push({ ms: performance.now() - t0, n, where: r.where, re: r.re });
  }
  res.sort((a, b) => b.ms - a.ms);
  for (const r of res.slice(0, +(topS ?? 25)))
    console.log(`${r.ms.toFixed(0).padStart(6)} ms ${String(r.n).padStart(7)}  ${r.where}  ${r.re.slice(0, 110)}`);
})();
