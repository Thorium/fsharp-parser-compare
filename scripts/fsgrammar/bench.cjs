// TextMate tokenizing time over a file list: best of N runs per grammar.
//   node bench.cjs <file-list.txt> <runs> <grammar.json>...
// A grammar argument "new.json:-union_cases,-cexprs" drops those includes/patterns (ablation).
const fs = require('fs');
const path = require('path');
const NM = 'C:/git/fsharp-parser-compare/node_modules';
const vsctm = require(path.join(NM, 'vscode-textmate'));
const onig = require(path.join(NM, 'vscode-oniguruma'));

function ablate(g, names) {
  const drop = new Set(names);
  const walk = o => {
    if (Array.isArray(o)) {
      for (let i = o.length - 1; i >= 0; i--) {
        const inc = o[i] && o[i].include;
        if (inc && drop.has(inc.slice(1))) o.splice(i, 1); else walk(o[i]);
      }
    } else if (o && typeof o === 'object') for (const k of Object.keys(o)) walk(o[k]);
  };
  walk(g);
  for (const n of drop) if (g.repository[n]) g.repository[n] = { patterns: [] };
  return g;
}

(async () => {
  const [listF, runsS, ...grammars] = process.argv.slice(2);
  await onig.loadWASM(fs.readFileSync(path.join(NM, 'vscode-oniguruma/release/onig.wasm')).buffer);
  const files = fs.readFileSync(listF, 'utf8').split('\n').map(s => s.trim()).filter(Boolean)
    .map(f => fs.readFileSync(f, 'utf8').replace(/\r/g, '').split('\n'));
  for (const spec of grammars) {
    const [file, abl] = spec.split(':');
    let g = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (abl) g = ablate(g, abl.split(',').map(s => s.replace(/^-/, '')));
    const reg = new vsctm.Registry({
      onigLib: Promise.resolve({ createOnigScanner: p => new onig.OnigScanner(p), createOnigString: s => new onig.OnigString(s) }),
      loadGrammar: async s => s === g.scopeName ? vsctm.parseRawGrammar(JSON.stringify(g), 'g.json') : null,
    });
    const grammar = await reg.loadGrammar(g.scopeName);
    const times = [];
    for (let run = 0; run < +runsS; run++) {
      const t0 = performance.now();
      for (const lines of files) {
        let rule = vsctm.INITIAL;
        for (const line of lines) rule = grammar.tokenizeLine(line, rule, 5000).ruleStack;
      }
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    console.log(`${spec.padEnd(50)} best ${(times[0] / 1000).toFixed(2)} s  median ${(times[times.length >> 1] / 1000).toFixed(2)} s`);
  }
})();
