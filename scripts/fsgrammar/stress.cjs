// Worst-case lines: long synthetic input aimed at each rule that looks ahead.
//   node stress.cjs <old.json> <new.json>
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
const N = 1500;
const lines = {
  'a<b unclosed, repeated': 'let x = ' + 'a<b '.repeat(N),
  'Foo<Bar, unclosed nesting': 'let x = ' + 'Foo<Bar, '.repeat(N),
  'x<( unclosed parens': 'let x = f<' + '(a '.repeat(N),
  'x<(a -> unclosed': 'let x = f<(' + 'a -> '.repeat(N),
  'x<[ unclosed brackets': 'let x = f<' + '[a '.repeat(N),
  'x<a - a - ... (minus runs)': 'let x = f<' + 'a - '.repeat(N),
  'x<a / a / ...': 'let x = f<' + 'a / '.repeat(N),
  'x<a | null | null': 'let x = f<a' + ' | null'.repeat(N),
  'capitalized words': 'let x = ' + 'Foo Bar '.repeat(N),
  'Capital followed by spaces then nothing': 'Foo' + ' '.repeat(N * 4) + 'x',
  'ident { repeated': 'let x = ' + 'foo { '.repeat(N),
  'ident + spaces + no brace': 'foo' + ' '.repeat(N * 4) + 'x',
  'ident { word word word (record check)': 'foo { ' + 'a.b.c '.repeat(N),
  'let f<... no close': 'let f<' + "'T, ".repeat(N),
  'let f + spaces': 'let f' + ' '.repeat(N * 4),
  'and Foo<... no close': 'and Foo<' + "'T, ".repeat(N),
  'and Foo + spaces': 'and Foo' + ' '.repeat(N * 4) + 'x',
  'let (|A|A|... unclosed': 'let (|' + 'A|'.repeat(N),
  'let ``unclosed backticks': 'let ``' + 'a b '.repeat(N),
  'colons': 'let x = ' + 'a : b '.repeat(N),
  'colon + spaces': 'x :' + ' '.repeat(N * 4) + '1',
  ':? chain': 'x ' + ':? Foo.Bar.Baz '.repeat(N),
  'dotted name run': 'x : ' + 'Foo.'.repeat(N * 2),
  'with get, repeated': 'member val X = 0 ' + 'with get, set '.repeat(N),
  'with + spaces': 'with' + ' '.repeat(N * 4) + 'x',
  '#if long condition': '#if ' + 'A && !B || '.repeat(N),
  '#nowarn long list': '#nowarn ' + 'FS0040 '.repeat(N),
  'new + spaces': 'new' + ' '.repeat(N * 4) + '1',
  'query ops line': 'query { for x in xs do ' + 'where (x > 1); select x; '.repeat(N / 3) + '}',
  'numbers': 'let x = ' + '1uy + 2.0f + 0xFFuL + '.repeat(N / 2) + '0',
  'underscores': 'let x = ' + '_ a_b _c '.repeat(N),
  'attribute list': '[<' + 'Foo; assembly: Bar; '.repeat(N / 2) + '>]',
  'module + modifiers': 'module ' + 'private rec '.repeat(N),
  'one long word': 'let x = ' + 'a'.repeat(N * 6) + '<b',
  'one long capital word': 'let x = ' + 'A'.repeat(N * 6) + '.b',
  'member + operator-like run': 'static member (' + '+-*/'.repeat(N),
  'realistic long line': ('let f (x: Map<string, int list>) = x |> Map.toSeq |> Seq.map (fun (k, v) -> Some k, List.length v) |> Seq.filter (fun (k, n) -> n<10 && k.IsSome); ').repeat(60),
};
(async () => {
  const [oldF, newF] = process.argv.slice(2);
  await onig.loadWASM(fs.readFileSync(path.join(NM, 'vscode-oniguruma/release/onig.wasm')).buffer);
  const [gOld, gNew] = [await load(oldF), await load(newF)];
  const time = (g, line) => {
    let min = Infinity;
    for (let k = 0; k < 3; k++) {
      const t0 = process.hrtime.bigint();
      g.tokenizeLine(line, vsctm.INITIAL, 0);
      min = Math.min(min, Number(process.hrtime.bigint() - t0) / 1e6);
    }
    return min;
  };
  time(gOld, 'let x = 1'); time(gNew, 'let x = 1');
  let worst = 0;
  for (const [name, line] of Object.entries(lines)) {
    const [o, n] = [time(gOld, line), time(gNew, line)];
    worst = Math.max(worst, n / Math.max(o, 0.5));
    console.log(`${n.toFixed(1).padStart(8)} ms  (was ${o.toFixed(1).padStart(7)})  x${(n / Math.max(o, 0.01)).toFixed(1).padStart(5)}  ${line.length} chars  ${name}`);
  }
  console.log(`worst ratio ${worst.toFixed(1)}`);
})();
