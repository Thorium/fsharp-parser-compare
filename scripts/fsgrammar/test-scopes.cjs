// Tokenize cases with vscode-textmate and check scopes.
//   node test-scopes.cjs <grammar.json> [--dump]
const fs = require('fs');
const path = require('path');
const NM = 'C:/git/fsharp-parser-compare/node_modules';
const vsctm = require(path.join(NM, 'vscode-textmate'));
const onig = require(path.join(NM, 'vscode-oniguruma'));

const FN = 'entity.name.function.fsharp', VAR = 'variable.fsharp', CASE = 'variable.other.enummember.fsharp';
const TYPE = 'entity.name.type.fsharp', KW = 'keyword', SYM = 'keyword.symbol.fsharp', DIR = 'keyword.control.directive.fsharp';
const PSYM = 'entity.name.variable.preprocessor.symbol.fsharp', LOGIC = 'keyword.operator.logical.fsharp';
const Q = 'keyword.other.query.fsharp', NS = 'entity.name.namespace.fsharp', STR = 'string.quoted', ATTR = 'support.function.attribute.fsharp';

// [source, [[token text, nth occurrence (0-based), scopes that must be present, scopes that must be absent]]]
const cases = [
  // function names
  ['let f x = x + 1', [['f', 0, [FN]], ['x', 0, ['variable.parameter']]]],
  ['let value = 42', [['value', 0, [VAR], [FN]]]],
  ['let x : int = 1', [['x', 0, [VAR], [FN]]]],
  ['let rec loop (n: int) acc =', [['loop', 0, [FN]], ['int', 0, [TYPE]]]],
  ['let inline private add a b = a + b', [['add', 0, [FN]], ['private', 0, ['storage.modifier']]]],
  ['let f() = ()', [['f', 0, [FN]]]],
  ['let id<\'T> (x: \'T) = x', [['id', 0, [FN]]]],
  ["let x' = 1", [["x'", 0, [VAR]]]],
  ['let ``my test: (a) -> b`` () =', [['``my test: (a) -> b``', 0, [FN]]]],
  ['let (|Even|Odd|) n = if n % 2 = 0 then Even else Odd', [['(|Even|Odd|)', 0, [FN]], ['Even', 0, [CASE]]]],
  ['let (|Int|_|) (s: string) =', [['(|Int|_|)', 0, [FN]]]],
  ['let (>>=) m f = bind f m', [['(>>=)', 0, [FN]]]],
  ['and g y = y', [['g', 0, [FN]]]],
  ['member this.Name = name', [['this', 0, [VAR]], ['Name', 0, [FN]]]],
  ['member _.Add(x: int) = x', [['Add', 0, [FN]], ['int', 0, [TYPE]]]],
  ['static member Create (x: int) = { X = x }', [['Create', 0, [FN]]]],
  ['override this.ToString() = "x"', [['ToString', 0, [FN]]]],
  ['member val Count = 0 with get, set', [['Count', 0, [FN]], ['get', 0, ['keyword.fsharp']], ['set', 0, ['keyword.fsharp']]]],
  ['member val Count = 0 with public get, private set', [['get', 0, ['keyword.fsharp']], ['private', 0, ['storage.modifier']], ['set', 0, ['keyword.fsharp']]]],
  ['member x.Root with get() = root and set(v) = root <- v', [['get', 0, ['keyword.fsharp']], ['set', 0, ['keyword.fsharp']]]],
  ['static member (+) (a: V, b: V) = a', [['(+)', 0, [FN]]]],
  ['abstract member Area : float', [['Area', 0, [FN], [SYM]]]],
  ['abstract Describe : unit -> string', [['Describe', 0, [FN], [SYM]]]],
  // identifiers with underscores are not split
  ['let codeR = code_instr2instr finstr code', [['code_instr2instr', 0, [], [SYM]]]],
  ['if __useResumableCode then', [['__useResumableCode', 0, [], [SYM]]]],
  ['match x with _ -> 0', [['_', 0, [SYM]]]],
  ['xs |> List.map _.Name', [['_.', 0, [SYM]]]],
  // union cases and patterns
  ['type Shape =', []],
  ['    | Circle of radius: float', [['Circle', 0, [CASE]], ['radius', 0, ['variable.parameter']], ['float', 0, [TYPE]]]],
  ['    | Square', [['Square', 0, [CASE]]]],
  ['type Style = Prompt | Out | Error', [['Style', 0, [TYPE]], ['Prompt', 0, [CASE]], ['Error', 0, [CASE]]]],
  ['type Color = | Red = 0 | Green = 1', [['Red', 0, [CASE]], ['Green', 0, [CASE]]]],
  ['| Some x -> x', [['Some', 0, [CASE]]]],
  ['| None -> failwith "no"', [['None', 0, [CASE]], ['failwith', 0, ['keyword.control']]]],
  ['| Circle(radius = r) :: rest -> r', [['Circle', 0, [CASE]]]],
  ['let p = Some (Ok 1)', [['Some', 0, [CASE]], ['Ok', 0, [CASE]]]],
  ['let r = { Name = "x"; Value = None }', [['Name', 0, [], [CASE]], ['None', 0, [CASE]]]],
  ['System.Console.WriteLine(x.Length)', [['System', 0, [], [CASE]], ['Console', 0, [], [CASE]], ['Length', 0, [], [CASE]]]],
  ['Foo(Name = "x")', [['Name', 0, [], [CASE]]]],
  ['[<Sealed>]', [['Sealed', 0, [ATTR], [CASE]]]],
  ['[<assembly: InternalsVisibleTo("Tests")>]', [['assembly', 0, ['keyword.fsharp']], ['InternalsVisibleTo', 0, [ATTR], [CASE]]]],
  ['[<Literal; CompiledName("X")>]', [['CompiledName', 0, [ATTR], [CASE]]]],
  ["let f<'T> (x: 'T) = x", [["'T", 0, [TYPE]]]],
  // types in expressions
  ['let o = x :> IDisposable', [['IDisposable', 0, [TYPE]]]],
  ['| :? ArgumentException as e -> ()', [['ArgumentException', 0, [TYPE]]]],
  ['let s = o :?> string', [['string', 0, [TYPE]]]],
  ['let sb = new StringBuilder(100)', [['StringBuilder', 0, [TYPE]]]],
  ['inherit Base(x)', [['Base', 0, [TYPE]]]],
  ['interface IDisposable with', [['IDisposable', 0, [TYPE]]]],
  ['exception MyError of string', [['MyError', 0, [TYPE]]]],
  ['let xs = ResizeArray<string>()', [['string', 0, [TYPE]]]],
  ['let d = Dictionary<string, int list>()', [['string', 0, [TYPE]], ['list', 0, [TYPE]]]],
  ['let t = typeof<Map<string, int>>', [['typeof', 0, ['support.function']], ['Map', 0, [TYPE]], ['int', 0, [TYPE]]]],
  ['let z = Unchecked.defaultof<_>', [['_', 0, []]]],
  ['let v = 9.81<m/s^2>', [['m', 0, [TYPE]], ['s', 0, [TYPE]]]],
  ['let n = List<string | null>()', [['string', 0, [TYPE]], ['null', 0, ['constant.other']]]],
  ['if a < b && c > d then ()', [['b', 0, [], [TYPE]]]],
  ['x <- y; a > b', [['y', 0, [], [TYPE]]]],
  ['let r = List.map f xs |> Seq.toList', [['List', 0, [NS]], ['Seq', 0, [NS]]]],
  ['nameof x', [['nameof', 0, ['support.function']]]],
  // typed patterns in expressions
  ['| (h: Ident) :: t -> h', [['Ident', 0, [TYPE], [CASE]], ['t', 0, [], [TYPE]]]],
  ['    (fsi: FsiConfig, opts: Options list) =', [['FsiConfig', 0, [TYPE]], ['Options', 0, [TYPE]]]],
  ["    (x: 'T) =", [["'T", 0, [TYPE]]]],
  ['x := 1', [['1', 0, ['constant.numeric'], [TYPE]]]],
  ['$"{t:HH:mm}"', [[':HH:mm', 0, ['constant.other.format-specifier']]]],
  // computation expressions
  ['let t = task { return 1 }', [['task', 0, ['keyword.fsharp']]]],
  ['let c = cancellableTask {', [['cancellableTask', 0, ['keyword.fsharp']]]],
  ['let x = f { X = 1 }', [['f', 0, [], ['keyword']]]],
  ['let x = f { r with X = 1 }', [['f', 0, [], ['keyword']]]],
  ['while! cond () do', [['while!', 0, ['keyword.control']]]],
  ['match! fetch () with', [['match!', 0, ['keyword.control']]]],
  ['do! Async.Sleep 10', [['do!', 0, ['keyword.control']]]],
  ['yield! xs', [['yield!', 0, ['keyword.control']]]],
  ['return! loop ()', [['return!', 0, ['keyword.control']]]],
  ['let! x = y', [['let!', 0, ['keyword.fsharp']], ['x', 0, [VAR]]]],
  ['use! r = res', [['use!', 0, ['keyword.fsharp']]]],
  ['and! b = q', [['and!', 0, ['keyword.fsharp']]]],
  // query
  ['query {\n    for c in db.Customers do\n    where (c.Age > 18)\n    sortBy c.Name\n    select c\n}', [
    ['query', 0, ['keyword.fsharp']], ['where', 0, [Q]], ['sortBy', 0, [Q]], ['select', 0, [Q]], ['Name', 0, [], [Q]],
  ]],
  ['query { for x in xs do select x }', [['select', 0, [Q]]]],
  ['query {\n    for c in customers do\n    join o in orders on (c.Id = o.CustomerId)\n    groupBy c.City into g\n    select (g.Key, g.Count())\n}', [
    ['join', 0, [Q]], ['on', 0, [Q]], ['groupBy', 0, [Q]], ['into', 0, [Q]], ['Count', 0, [], [Q]],
  ]],
  ['query {\n    for x in xs do\n    count\n}\nlet count = 1', [['count', 0, [Q]], ['count', 1, [VAR], [Q]]]],
  ['let where = 1\nselect x', [['select', 0, [], [Q]]]],
  ['query { for p in ps do select {| N = p.Name |} }\nlet after = 1', [['after', 0, [VAR]]]],
  // for/in/do in a query are query keywords, like C# LINQ's from/in; loops elsewhere stay control keywords
  ['query {\n    for c in customers do\n    join o in orders on (c.Id = o.CustomerId)\n    select c\n}', [
    ['for', 0, [Q], ['keyword.control']], ['in', 0, [Q]], ['do', 0, [Q]], ['in', 1, [Q]], ['select', 0, [Q]],
  ]],
  ['for x in xs do\n    printfn "%d" x', [['for', 0, ['keyword.control'], [Q]], ['in', 0, ['keyword.control'], [Q]], ['do', 0, ['keyword.control'], [Q]]]],
  ['query { for x in xs do select x }\nfor y in ys do ()', [['for', 0, [Q]], ['for', 1, ['keyword.control'], [Q]]]],
  // directives
  // #if / #elif conditions as in VS Code's C# grammar: symbols, logical operators, parentheses
  ['#if DEBUG && !NETCOREAPP', [['#if', 0, [DIR]], ['DEBUG', 0, [PSYM], [DIR]], ['&&', 0, [LOGIC]], ['!', 0, [LOGIC]], ['NETCOREAPP', 0, [PSYM]]]],
  ['#elif (NET6_0 || NET7_0) && !MONO\nlet after = 1', [['#elif', 0, [DIR]], ['(', 0, [SYM]], ['NET6_0', 0, [PSYM]], ['||', 0, [LOGIC]], ['MONO', 0, [PSYM]], ['after', 0, [VAR], [PSYM]]]],
  ['#if INTERACTIVE // comment', [['INTERACTIVE', 0, [PSYM]], ['// comment', 0, ['comment.line']]]],
  ['    #if DEBUG\n    let x = 1', [['#if', 0, [DIR]], ['DEBUG', 0, [PSYM]], ['let', 0, ['keyword']], ['x', 0, [VAR], [PSYM]]]],
  ['#endif', [['#endif', 0, [DIR]]]],
  ['#r "nuget: FSharp.Data"', [['#r', 0, [DIR]], ['nuget: FSharp.Data', 0, [STR]]]],
  ['#load "Script.fsx"', [['#load', 0, [DIR]]]],
  ['#I "lib"', [['#I', 0, [DIR]]]],
  ['#nowarn "40"', [['#nowarn', 0, [DIR]], ['40', 0, [STR]]]],
  ['#nowarn FS0040 3370', [['FS0040', 0, [], [CASE]]]],
  ['#time "on"', [['#time', 0, [DIR]]]],
  ['#!/usr/bin/env -S dotnet fsi', [['#!/usr/bin/env -S dotnet fsi', 0, ['comment.line.shebang']]]],
  ['let f (s: #seq<int>) = s', [['f', 0, [FN]]]],
  // modules
  ['module ``int → int`` =', [['``int → int``', 0, ['entity.name.section']]]],
  ['module [<AutoOpen>] Helpers =', [['module', 0, ['keyword.fsharp']], ['Helpers', 0, ['entity.name.section']]]],
  ['module internal rec Foo.Bar', [['internal rec', 0, ['storage.modifier']], ['Foo.Bar', 0, ['entity.name.section']]]],
  ['namespace global', [['namespace global', 0, ['keyword.fsharp']]]],
  // strings and comments keep their scope
  ['let s = "Some None"', [['Some None', 0, [STR], [CASE]]]],
  ['// Some None', [['// Some None', 0, ['comment']]]],
  ['let s = $"{Some 1} {x :> obj}"', [['Some', 0, [CASE]], ['obj', 0, [TYPE]]]],
  // number suffixes
  ['let a = [ 0y; 1uy; 2s; 3us; 4L; 5UL; 6n; 7un; 8u; 9I; 0x1Fuy ]', [['0y', 0, ['constant.numeric']], ['3us', 0, ['constant.numeric']], ['5UL', 0, ['constant.numeric']], ['7un', 0, ['constant.numeric']], ['9I', 0, ['constant.numeric']], ['0x1Fuy', 0, ['constant.numeric']]]],
  ['let b = 1.5f + 2.0m + 10M + 1e3', [['1.5f', 0, ['constant.numeric']], ['2.0m', 0, ['constant.numeric']], ['10M', 0, ['constant.numeric']], ['1e3', 0, ['constant.numeric']]]],
  ['let c = x1 + abc2L', [['abc2L', 0, [], ['constant.numeric']]]],
  ['abstract Name : string with get, set', [['get', 0, ['keyword.fsharp']], ['set', 0, ['keyword.fsharp']], ['Name', 0, ['entity.name.function']]]],
  // F# 9 nullable
  ['let f (x: string | null) = x', [['null', 0, [TYPE]]]],
  ["let g<'T when 'T : not null> (x: 'T) = x", [['g', 0, [FN]]]],
  // `and` in a type group declares a type; in a `let rec` group, a function or value
  ['type A = { X: int }\nand B(x: int) =\n    member _.X = x', [['B', 0, [TYPE], [FN]], ['int', 1, [TYPE]], ['X', 1, [FN]]]],
  ['and [<Struct>] D = { Y: int }', [['D', 0, [TYPE]], ['Struct', 0, [ATTR]]]],
  ["and private E<'T> internal (v: 'T) =", [['E', 0, [TYPE], [FN]], ['internal', 0, ['storage.modifier']]]],
  ['and C =\n    | P', [['C', 0, [TYPE]], ['P', 0, [CASE]]]],
  ['and Upper x y = x + y', [['Upper', 0, [FN]]]],
  ['and value = 3', [['value', 0, [VAR]]]],
  ['let rec inline f x = x', [['f', 0, [FN]], ['rec inline', 0, ['keyword.fsharp'], [FN]]]],
  // accessors with a bare parameter
  ['    member x.Value\n        with get () = count\n        and set v = count <- v', [['set', 0, ['keyword.fsharp']], ['v', 0, ['variable.parameter']], ['v', 1, [], ['binding.fsharp']]]],
  ['member x.P with set value = store <- value', [['set', 0, ['keyword.fsharp']], ['value', 0, ['variable.parameter']]]],
  ['match m with set when set.IsEmpty -> 0\nlet after = 1', [['set', 0, [], ['keyword.fsharp']], ['after', 0, [VAR]]]],
  ['let r2 = { r with get = 1 }', [['get', 0, [], ['keyword.fsharp']]]],
  // comparisons are not type arguments
  ['if a<b then c>d else e', [['then', 0, ['keyword.control'], [TYPE]], ['b', 0, [], [TYPE]]]],
  ['| _ when a<b -> c', [['->', 0, ['keyword.symbol.arrow']], ['b', 0, [], [TYPE]]]],
  ['let g = (fun i -> i<n), x>0\nlet after = 1', [['n', 0, [], [TYPE]], ['0', 0, ['constant.numeric']], ['after', 0, [VAR]]]],
  ['let k = a<b // c>d', [['// c>d', 0, ['comment.line']]]],
  ['let l = ResizeArray<unit -> unit>()', [['unit', 0, [TYPE]], ['unit', 1, [TYPE]]]],
  ['let d = Dictionary<string, List<byte[]>>()', [['string', 0, [TYPE]], ['byte', 0, [TYPE]]]],
  ['let p = Async<(int * (string * int)) option>.Return', [['int', 0, [TYPE]], ['option', 0, [TYPE]]]],
  ['let q = xs |> Seq.cast<Dto> |> box<Bin>', [['Dto', 0, [TYPE]], ['Bin', 0, [TYPE]]]],
  // :? :> := inside { } are operators, not a record field's type annotation
  ['task {\n    try return 1\n    with\n    | :? E as e -> return $"x {e.Message}"\n}\nlet after = 1',
    [[':?', 0, [SYM]], ['E', 0, [TYPE]], ['return', 1, ['keyword.control'], [TYPE]], ['x ', 0, [STR]], ['after', 0, [VAR], [STR]]]],
  ['async { return x :> obj }\nlet after = 1', [['return', 0, ['keyword.control'], [TYPE]], ['after', 0, [VAR]]]],
  ['{ A = let _ = order := !order + "1" in 1 }', [['1', 0, [STR]]]],
  ['let r = { Name: string; Value: int }', [['string', 0, [TYPE]], ['int', 0, [TYPE]]]],
  // a quote that ends an identifier (x') does not start a char literal
  ['let s = $"the method \'{method\'}\' and"\nlet after = 1', [['after', 0, [VAR], [STR]]]],
  ["let c = f x' 'a'", [["'a'", 0, [STR]]]],
  ["let d = (x', '}')", [["'}'", 0, [STR]]]],
];

(async () => {
  const file = process.argv[2];
  const dump = process.argv.includes('--dump');
  await onig.loadWASM(fs.readFileSync(path.join(NM, 'vscode-oniguruma/release/onig.wasm')).buffer);
  const raw = vsctm.parseRawGrammar(fs.readFileSync(file, 'utf8'), file);
  const reg = new vsctm.Registry({
    onigLib: Promise.resolve({ createOnigScanner: p => new onig.OnigScanner(p), createOnigString: s => new onig.OnigString(s) }),
    loadGrammar: async s => s === raw.scopeName ? raw : null,
  });
  const grammar = await reg.loadGrammar(raw.scopeName);
  let pass = 0, fail = 0;
  for (const [src, checks] of cases) {
    const toks = [];
    let rule = vsctm.INITIAL;
    for (const line of src.split('\n')) {
      const r = grammar.tokenizeLine(line, rule);
      rule = r.ruleStack;
      for (const t of r.tokens) toks.push({ text: line.slice(t.startIndex, t.endIndex), scopes: t.scopes });
    }
    if (dump) console.log(src + '\n' + toks.map(t => `  ${JSON.stringify(t.text)}  ${t.scopes.slice(1).join(' ')}`).join('\n'));
    for (const [text, nth, must = [], mustNot = []] of checks) {
      let hits = toks.filter(t => t.text.trim() === text);
      if (!hits.length) {
        // plain text runs merge into one token: look for the text as a whole word inside one
        const esc = text.replace(/[.*+?^${}()|[\]\\]/g, ch => '\\' + ch);
        const re = new RegExp('(^|[^\\w\'])' + esc + '($|[^\\w\'])');
        hits = toks.filter(t => re.test(t.text));
      }
      const t = hits[nth];
      const has = s => t && t.scopes.some(x => x.startsWith(s) || x === s);
      const ok = t && must.every(has) && !mustNot.some(has);
      if (ok) pass++;
      else {
        fail++;
        console.log(`FAIL ${JSON.stringify(src)} :: ${JSON.stringify(text)}#${nth} want [${must}] not [${mustNot}]`);
        console.log('     got ' + (t ? t.scopes.slice(1).join(' ') : 'no such token: ' + toks.map(x => JSON.stringify(x.text)).join(' ')));
      }
    }
  }
  console.log(`${pass} passed, ${fail} failed`);
  process.exitCode = fail ? 1 : 0;
})();
