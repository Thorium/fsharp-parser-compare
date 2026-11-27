// Regression guard for a grammar edit: comments and strings must stay comments and strings,
// and no line may tokenize much slower than before.
//   node guard.cjs <old.json> <new.json> <file-list.txt>
const fs = require('fs');
const path = require('path');
const NM = 'C:/git/fsharp-parser-compare/node_modules';
const vsctm = require(path.join(NM, 'vscode-textmate'));
const onig = require(path.join(NM, 'vscode-oniguruma'));

async function load(file) {
  const raw = vsctm.parseRawGrammar(fs.readFileSync(file, 'utf8'), file);
  const reg = new vsctm.Registry({
    onigLib: Promise.resolve({ createOnigScanner: p => new onig.OnigScanner(p), createOnigString: s => new onig.OnigString(s) }),
    loadGrammar: async s => s === raw.scopeName ? raw : null,
  });
  return reg.loadGrammar(raw.scopeName);
}
// 'c' comment, 's' string, 'e' code embedded in an interpolated string, '.' anything else
const kind = scopes => {
  let k = '.';
  for (const s of scopes) {
    if (s.startsWith('comment')) k = 'c';
    else if (s.startsWith('string')) k = 's';
    else if (s.startsWith('meta.embedded')) k = 'e';
  }
  return k;
};
function run(g, lines) {
  let rule = vsctm.INITIAL;
  const kinds = [], ms = [];
  for (const line of lines) {
    const t0 = process.hrtime.bigint();
    const r = g.tokenizeLine(line, rule, 5000);
    ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
    rule = r.ruleStack;
    let s = '';
    for (const t of r.tokens) s += kind(t.scopes).repeat(Math.min(t.endIndex, line.length) - t.startIndex);
    kinds.push(s);
  }
  return { kinds, ms };
}
// best of 7 timings of line i, tokenized from the state the lines before it leave
function best(g, lines, i) {
  let rule = vsctm.INITIAL;
  for (let k = 0; k < i; k++) rule = g.tokenizeLine(lines[k], rule, 5000).ruleStack;
  let min = Infinity;
  for (let k = 0; k < 7; k++) {
    const t0 = process.hrtime.bigint();
    g.tokenizeLine(lines[i], rule, 5000);
    min = Math.min(min, Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return min;
}

(async () => {
  const [oldF, newF, listF] = process.argv.slice(2);
  await onig.loadWASM(fs.readFileSync(path.join(NM, 'vscode-oniguruma/release/onig.wasm')).buffer);
  const [gOld, gNew] = [await load(oldF), await load(newF)];
  const files = fs.readFileSync(listF, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
  let changedLines = 0, changedFiles = 0;
  const examples = [], slow = [];
  for (const f of files) {
    const lines = fs.readFileSync(f, 'utf8').replace(/\r/g, '').split('\n');
    const a = run(gOld, lines), b = run(gNew, lines);
    const name = f.replace(/^.*examples\//, '');
    let hit = false;
    for (let i = 0; i < lines.length; i++) {
      if (a.kinds[i] !== b.kinds[i]) {
        changedLines++;
        if (!hit) { hit = true; changedFiles++; examples.push(`${name}:${i + 1}: ${lines[i].trim().slice(0, 120)}\n    old ${a.kinds[i].slice(0, 120)}\n    new ${b.kinds[i].slice(0, 120)}`); }
      }
      if (b.ms[i] > 3 && b.ms[i] > 4 * a.ms[i]) {
        // one timing is mostly GC and JIT noise: repeat the line from its real state
        const [n, o] = [best(gNew, lines, i), best(gOld, lines, i)];
        if (n > 1 && n > 3 * o) slow.push([n, o, `${name}:${i + 1} (${lines[i].length} chars)`]);
      }
    }
  }
  console.log(`${files.length} files; comment/string boundaries changed on ${changedLines} lines in ${changedFiles} files`);
  console.log(examples.slice(0, 60).join('\n'));
  slow.sort((x, y) => y[0] - x[0]);
  console.log(`${slow.length} lines over 1 ms and 3x slower than before (best of 7)`);
  for (const [n, o, where] of slow.slice(0, 20)) console.log(`  ${n.toFixed(1)} ms (was ${o.toFixed(1)}) ${where}`);
})();
