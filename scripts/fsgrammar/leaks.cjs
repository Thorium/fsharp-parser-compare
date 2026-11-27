// Scope leaks: lines where the new grammar's rule stack is deeper than the old one's,
// for many lines in a row (a begin/end that does not close).
//   node leaks.cjs <old.json> <new.json> <file-list.txt>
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
const depths = (g, lines) => {
  let rule = vsctm.INITIAL;
  return lines.map(line => { rule = g.tokenizeLine(line, rule, 5000).ruleStack; return { d: rule.depth, top: rule.getRule ? '' : '' }; });
};

(async () => {
  const [oldF, newF, listF] = process.argv.slice(2);
  await onig.loadWASM(fs.readFileSync(path.join(NM, 'vscode-oniguruma/release/onig.wasm')).buffer);
  const [gOld, gNew] = [await load(oldF), await load(newF)];
  const files = fs.readFileSync(listF, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
  let leakFiles = 0, fixFiles = 0, endShallower = 0;
  const ends = [];
  const report = [];
  for (const f of files) {
    const lines = fs.readFileSync(f, 'utf8').replace(/\r/g, '').split('\n');
    const a = depths(gOld, lines), b = depths(gNew, lines);
    let run = 0, start = -1, worst = 0, worstAt = -1, better = 0;
    for (let i = 0; i < lines.length; i++) {
      if (b[i].d > a[i].d) { if (!run) start = i; run++; if (run > worst) { worst = run; worstAt = start; } }
      else run = 0;
      if (b[i].d < a[i].d) better++;
    }
    if (worst >= 5) { leakFiles++; report.push(`${worst} lines from ${f.replace(/^.*examples\//, '')}:${worstAt + 1}: ${lines[worstAt].trim().slice(0, 110)}`); }
    if (better >= 5) fixFiles++;
    // a scope still open on the last line never closed
    const [ea, eb] = [a[a.length - 1].d, b[b.length - 1].d];
    if (eb > ea) ends.push(`${f.replace(/^.*examples\//, '')} (${ea} -> ${eb})`);
    if (eb < ea) endShallower++;
  }
  report.sort((x, y) => parseInt(y) - parseInt(x));
  console.log(`${files.length} files; ${leakFiles} with a deeper stack for 5+ lines in a row; ${fixFiles} with 5+ lines shallower`);
  console.log(report.slice(0, 30).join('\n'));
  console.log(`${ends.length} files end with a deeper stack than before, ${endShallower} with a shallower one`);
  console.log(ends.slice(0, 30).join('\n'));
})();
