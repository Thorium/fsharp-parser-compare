// Colour-class agreement between a TextMate grammar and tree-sitter highlights.
//   node agree.mjs <grammar.json> <file-list.txt> [--examples N] [--dump cls]
// Per character (non-whitespace, outside tree-sitter ERROR nodes): ts class x tm class.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const NM = 'C:/git/fsharp-parser-compare/node_modules';
const vsctm = require(path.join(NM, 'vscode-textmate'));
const onig = require(path.join(NM, 'vscode-oniguruma'));
const { Parser, Language, Query } = await import('file:///' + NM + '/web-tree-sitter/web-tree-sitter.js');

const args = process.argv.slice(2);
const [grammarFile, listFile] = args;
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const NEX = +(opt('--examples') ?? 8);
const WASM = opt('--wasm') ?? 'C:/git/fsharp-parser-compare/grammars/ionide-main/parser.wasm';
const HL = opt('--hl') ?? 'C:/git/tree-sitter-fsharp/queries/highlights.scm';

const CLASS_OF = [
  [/^comment/, 'c'], [/^string|^character/, 's'], [/^number|^float|^integer/, 'n'],
  [/^keyword|^conditional|^repeat|^include|^exception|^storageclass|^boolean/, 'k'],
  [/^function|^method|^constructor/, 'f'],
  [/^type|^namespace|^module|^struct|^class|^interface/, 't'],
  [/^attribute|^annotation|^decorator/, 'a'],
  [/^operator/, 'o'], [/^punctuation|^delimiter|^bracket/, 'p'],
  [/^variable|^parameter|^property|^field|^label|^constant/, 'v'],
];
const tsClass = n => (CLASS_OF.find(([re]) => re.test(n)) || [null, 'v'])[1];
const TM_CLASS = [
  [/^comment/, 'c'],
  [/^string|^constant\.character|^constant\.other\.format|^punctuation\.definition\.string/, 's'],
  [/^constant\.numeric/, 'n'],
  [/^keyword\.(symbol|operator)/, 'o'],
  [/^variable\.other\.enummember/, 'f'],
  [/^storage\.type|^support\.type|^entity\.name\.(type|section|namespace|class)/, 't'],
  [/^keyword|^storage|^constant\.language/, 'k'],
  [/^support\.function\.attribute|^entity\.other\.attribute/, 'a'],
  [/^entity\.name\.function|^support\.function/, 'f'],
  [/^variable|^entity\.name/, 'v'],
  [/^punctuation/, 'p'],
];
const tmClass = s => TM_CLASS.find(([re]) => re.test(s))?.[1] ?? null;
const tmColourScope = scopes =>
  scopes.slice(scopes.findLastIndex(s => s.startsWith('meta.embedded')) + 1).findLast(s => tmClass(s)) ?? null;

await onig.loadWASM(fs.readFileSync(path.join(NM, 'vscode-oniguruma/release/onig.wasm')).buffer);
const raw = vsctm.parseRawGrammar(fs.readFileSync(grammarFile, 'utf8'), grammarFile);
const reg = new vsctm.Registry({
  onigLib: Promise.resolve({ createOnigScanner: p => new onig.OnigScanner(p), createOnigString: s => new onig.OnigString(s) }),
  loadGrammar: async s => s === raw.scopeName ? raw : null,
});
const grammar = await reg.loadGrammar(raw.scopeName);

await Parser.init();
const lang = await Language.load(fs.readFileSync(WASM));
const parser = new Parser(); parser.setLanguage(lang);
const query = new Query(lang, fs.readFileSync(HL, 'utf8'));

const files = fs.readFileSync(listFile, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
const M = {};   // ts -> tm -> count
const ex = {};  // ts|tm -> Map(key -> {n, sample})
let tmMs = 0, chars = 0, maxLineMs = 0, maxLineAt = '';
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8').replace(/\r/g, '');
  const tree = parser.parse(src);
  const tcap = new Array(src.length).fill(null);
  const caps = query.captures(tree.rootNode);
  caps.sort((a, b) => a.node.startIndex - b.node.startIndex || b.node.endIndex - a.node.endIndex);
  for (const c of caps) for (let i = c.node.startIndex; i < c.node.endIndex && i < src.length; i++) tcap[i] = c.name;
  const bad = new Uint8Array(src.length);
  const cur = tree.walk();
  const visit = () => {
    const n = cur.currentNode;
    if (n.type === 'ERROR' || n.isMissing) { for (let i = n.startIndex; i < Math.max(n.endIndex, n.startIndex + 1) && i < src.length; i++) bad[i] = 1; return; }
    if (!n.hasError) return;
    if (cur.gotoFirstChild()) { do visit(); while (cur.gotoNextSibling()); cur.gotoParent(); }
  };
  visit();
  // mark whole lines with errors as bad (tree-sitter recovery spills)
  tree.delete();

  const mcap = new Array(src.length).fill(null);
  let rule = vsctm.INITIAL, off = 0;
  const lines = src.split('\n');
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const t0 = performance.now();
    const r = grammar.tokenizeLine(line, rule, 5000);
    const dt = performance.now() - t0; tmMs += dt;
    if (dt > maxLineMs) { maxLineMs = dt; maxLineAt = `${f}:${li + 1}`; }
    rule = r.ruleStack;
    for (const t of r.tokens) {
      const s = tmColourScope(t.scopes);
      for (let i = t.startIndex; i < Math.min(t.endIndex, line.length); i++) mcap[off + i] = { s, scopes: t.scopes, st: t.startIndex, en: t.endIndex };
    }
    off += line.length + 1;
  }
  chars += src.length;
  // tally per token run (so examples count tokens, not chars)
  let i = 0;
  while (i < src.length) {
    if (/\s/.test(src[i]) || bad[i]) { i++; continue; }
    const tc = tcap[i] ? tsClass(tcap[i]) : '-';
    const mm = mcap[i]; const mc = mm?.s ? tmClass(mm.s) : '-';
    let j = i + 1;
    while (j < src.length && !/\s/.test(src[j]) && !bad[j] && tcap[j] === tcap[i] && mcap[j]?.s === mm?.s) j++;
    (M[tc] ??= {})[mc] = ((M[tc] ??= {})[mc] ?? 0) + (j - i);
    if (tc !== mc) {
      const k = tc + '|' + mc; const tok = src.slice(i, j);
      const key = `${tok.slice(0, 30)}  [ts:${tcap[i] ?? '-'} | tm:${mm?.s ?? '-'}]`;
      const m = (ex[k] ??= new Map());
      const e = m.get(key) ?? { n: 0, at: `${f.replace(/^.*examples\//, '')}:${src.slice(0, i).split('\n').length}`, line: src.split('\n')[src.slice(0, i).split('\n').length - 1].trim().slice(0, 100) };
      e.n++; m.set(key, e);
    }
    i = j;
  }
}
const cls = ['c', 's', 'n', 'k', 'f', 't', 'a', 'o', 'p', 'v', '-'];
console.log(`${files.length} files, ${(chars / 1e6).toFixed(2)} MB, TextMate ${(tmMs / 1000).toFixed(2)} s (${(chars / 1e3 / tmMs).toFixed(0)} KB/s... chars/ms=${(chars / tmMs).toFixed(0)}), slowest line ${maxLineMs.toFixed(1)} ms at ${maxLineAt}`);
console.log('ts\\tm ' + cls.map(c => c.padStart(8)).join(''));
let agree = 0, total = 0;
for (const a of cls) {
  if (!M[a]) continue;
  console.log(a.padEnd(6) + cls.map(b => String(M[a][b] ?? '').padStart(8)).join(''));
  for (const b of cls) { total += M[a][b] ?? 0; if (a === b) agree += M[a][b] ?? 0; }
}
console.log(`agreement ${(100 * agree / total).toFixed(2)}% of ${total} chars`);
const cells = Object.entries(ex).map(([k, m]) => [k, [...m.values()].reduce((s, e) => s + e.n, 0), m]).sort((a, b) => b[1] - a[1]);
const only = opt('--cell');
for (const [k, n, m] of cells.slice(0, only ? 999 : 14)) {
  if (only && k !== only) continue;
  console.log(`\n== ts ${k.split('|')[0]} / tm ${k.split('|')[1]}: ${n} tokens`);
  for (const [key, e] of [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, NEX))
    console.log(`  ${String(e.n).padStart(5)}  ${key}   e.g. ${e.at}: ${e.line}`);
}
