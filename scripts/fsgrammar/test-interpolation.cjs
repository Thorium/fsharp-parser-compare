// Tokenize cases with vscode-textmate and check scopes.
//   node test-interpolation.cjs <grammar.json> [--dump]
const fs = require('fs');
const path = require('path');
const NM = 'C:/git/fsharp-parser-compare/node_modules';
const vsctm = require(path.join(NM, 'vscode-textmate'));
const onig = require(path.join(NM, 'vscode-oniguruma'));

const STR = 'string.quoted', EMB = 'meta.embedded.line.fsharp';
const OPEN = 'punctuation.section.embedded.begin.fsharp', CLOSE = 'punctuation.section.embedded.end.fsharp';
const ESC = 'constant.character.string.escape.fsharp', FMT = 'constant.other.format-specifier.fsharp';

// [source, [[token text, nth occurrence (0-based), scopes that must be present, scopes that must be absent]]]
const cases = [
  ['let s = $"Hello, {name}!"', [
    ['$"', 0, ['punctuation.definition.string.begin.fsharp', STR]],
    ['Hello, ', 0, [STR], [EMB]],
    ['{', 0, [OPEN, EMB]],
    ['name', 0, [EMB]],
    ['}', 0, [CLOSE]],
    ['!', 0, [STR], [EMB]],
  ]],
  // doubled braces are literal braces: string colour, as in VS Code's C# grammar
  ['$"{{literal}} {x}"', [['{{', 0, [STR], [ESC, EMB]], ['}}', 0, [STR], [ESC, EMB]], ['x', 0, [EMB]]]],
  ['$@"{{a}} {x}"', [['{{', 0, [STR], [ESC, EMB]], ['x', 0, [EMB]]]],
  ['$"""{{a}} {x}"""', [['{{', 0, [STR], [ESC, EMB]], ['x', 0, [EMB]]]],
  ['$"{x:N2} and {d:yyyyMMdd}"', [[':N2', 0, [FMT]], [':yyyyMMdd', 0, [FMT]]]],
  ['$"{(fun (x:int) -> x) 3}"', [[')', 0, [EMB], [FMT]], ['int', 0, [EMB], [FMT]]]],
  ['$"{x :: xs}"', [[' xs', 0, [EMB], [FMT]]]],
  ['$"{x :> obj} {o :?> string} end"', [[':>', 0, [EMB], [FMT]], [' end', 0, [STR], [EMB]]]],
  ['$"""{ match o with :? int -> 1 | _ -> 0 }"""', [[':?', 0, [EMB], [FMT]], ['int', 0, [EMB], [FMT]]]],
  ['$"{t:HH:mm} {x,-10:N2}"', [[':HH:mm', 0, [FMT]], [':N2', 0, [FMT]]]],
  ['$"{folder}\\{file}.txt"', [['file', 0, [EMB], ['invalid.illegal']], ['.txt', 0, [STR], [EMB]]]],
  // \ before a hole is an unknown escape like \q (red), on the backslash only: the { still opens the hole
  ['$"{folder}\\{file}.txt"', [['\\', 0, ['invalid.illegal'], [EMB]], ['{', 1, [OPEN], ['invalid.illegal']]]],
  ['$"a\\{{b}}"', [['\\', 0, ['invalid.illegal']]]],
  ['$@"C:\\{dir}"', [['C:\\', 0, [STR], ['invalid.illegal']]]],
  ['$"""a\\{name}"""', [['a\\', 0, [STR], ['invalid.illegal']]]],
  ['$"C:\\Users\\{name}\\Documents"', [['name', 0, [EMB]], ['"', 0, ['punctuation.definition.string.end.fsharp']]]],
  ['let p = $"C:\\Users"\nlet after = 1', [['1', 0, ['constant.numeric'], [STR]]]],
  ['$"%d{count} items"', [['count', 0, [EMB]], [' items', 0, [STR], [EMB]]]],
  ['$"tab\\t{x}\\q"', [['\\t', 0, [ESC]], ['\\q', 0, ['invalid.illegal']]]],
  ['$@"C:\\{dir}\\file ""q"""', [['dir', 0, [EMB]], ['""', 0, [ESC]], ['"', 0, ['punctuation.definition.string.end.fsharp']]]],
  ['@$"{x}\\n"', [['x', 0, [EMB]], ['\\n', 0, [STR], [ESC]]]],
  ['$"""He said "hi" to {name}"""', [['name', 0, [EMB]], ['"""', 0, ['punctuation.definition.string.end.fsharp']]]],
  ['$$"""{"json": {{value}}}"""', [
    ['{"json": ', 0, [STR], [EMB]],
    ['{{', 0, [OPEN]],
    ['value', 0, [EMB]],
    ['}}', 0, [CLOSE]],
    ['}', 0, [STR], [EMB]],
  ]],
  ['$$$"""{{ {{{v}}} }}"""', [['{{ ', 0, [STR], [EMB]], ['{{{', 0, [OPEN]], ['v', 0, [EMB]], ['}}}', 0, [CLOSE]], [' }}', 0, [STR], [EMB]]]],
  ['$"""{ "a" + "b" } done"""', [['a', 0, [STR, EMB]], [' done', 0, [STR], [EMB]]]],
  ['let a = $"{x}" + 1', [['+', 0, ['keyword.symbol'], [STR]], ['1', 0, ['constant.numeric'], [STR]]]],
  ['let p = "a{b}c"', [['a{b}c', 0, [STR], [EMB, ESC]]]],
  ['$"{ {| A = 1 |}.A } end"', [[' end', 0, [STR], [EMB]], ['"', 0, ['punctuation.definition.string.end.fsharp']]]],
  ['$"{ {X = 1}.X } end"', [[' end', 0, [STR], [EMB]]]],
  ['$"{ [ for i in 1..3 -> i ] } end"', [[' end', 0, [STR], [EMB]]]],
  ['$"{ match x with Some v -> v | None -> 0 } end"', [[' end', 0, [STR], [EMB]]]],
  ['let m = $"""line {one}\nand {two}\n"""\nlet after = 2', [['two', 0, [EMB]], ['2', 0, ['constant.numeric'], [STR]]]],
];

(async () => {
  const file = process.argv[2];
  await onig.loadWASM(fs.readFileSync(path.join(NM, 'vscode-oniguruma/release/onig.wasm')).buffer);
  const raw = vsctm.parseRawGrammar(fs.readFileSync(file, 'utf8'), file);
  const reg = new vsctm.Registry({
    onigLib: Promise.resolve({ createOnigScanner: p => new onig.OnigScanner(p), createOnigString: s => new onig.OnigString(s) }),
    loadGrammar: async s => s === raw.scopeName ? raw : null,
  });
  const g = await reg.loadGrammar(raw.scopeName);
  const tokenize = src => {
    let rule = vsctm.INITIAL; const out = [];
    for (const line of src.split('\n')) {
      const r = g.tokenizeLine(line, rule); rule = r.ruleStack;
      for (const t of r.tokens) out.push({ text: line.slice(t.startIndex, t.endIndex), scopes: t.scopes.slice(1) });
    }
    return out.filter(t => t.text);
  };
  let failed = 0;
  for (const [src, checks] of cases) {
    const toks = tokenize(src);
    if (process.argv.includes('--dump')) console.log(src + '\n' + toks.map(t => `  ${JSON.stringify(t.text)} ${t.scopes.join(' > ')}`).join('\n'));
    for (const [text, nth, want = [], not = []] of checks) {
      const t = toks.filter(x => x.text === text)[nth];
      const has = s => t?.scopes.some(x => x.startsWith(s));
      const problems = !t ? ['no such token']
        : [...want.filter(s => !has(s)).map(s => `missing ${s}`), ...not.filter(has).map(s => `has ${s}`)];
      if (problems.length) {
        failed++;
        console.log(`FAIL ${JSON.stringify(src)} token ${JSON.stringify(text)}#${nth}: ${problems.join(', ')}` +
          (t ? `\n     scopes: ${t.scopes.join(' > ')}` : `\n     tokens: ${toks.map(x => JSON.stringify(x.text)).join(' ')}`));
      }
    }
  }
  const total = cases.reduce((n, c) => n + c[1].length, 0);
  console.log(`${total - failed}/${total} checks pass`);
  process.exit(failed ? 1 : 0);
})();
