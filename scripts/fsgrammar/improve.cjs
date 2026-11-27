// Edit grammars/fsharp.json in place: function names, union cases, query syntax,
// CE builders, directives, type positions in expressions, bang keywords.
//   node improve.cjs <in.json> <out.json>
const fs = require('fs');
const [inF, outF] = process.argv.slice(2);
const g = JSON.parse(fs.readFileSync(inF, 'utf8'));
const R = g.repository;
const r = String.raw;

// ---------------------------------------------------------------- pieces ---
const BT = r`\x60\x60(?:[^\x60]|\x60(?!\x60))+\x60\x60`.replace(/\\x60/g, '`'); // ``any name``
const ID = r`[_[:alpha:]][\w'\.]*`;
const OP = r`\(\s*(?:\|[^)]*\||[!%&*+\-./<=>?@^|~:]+)\s*\)`;               // (|A|B|), (>>=)
const OLD_BT = '``[_[:alpha:]]([_[:alpha:]0-9\\._`\\s]+|(?<=,)\\s)*';
const LIST = r`\[[^-=]*\]`;
const ACCESS = r`(private|internal|public)`;
// A `let` name is a function when parameters follow it.
const PARAMS = r`(?=\s*(?:<[^=]*?>)?\s*(?:\(|[_[:alpha:]\x60\[{?']))`.replace(/\\x60/g, '`');

// `and Foo(x) =`, `and [<Struct>] Foo =`, `and Foo<'T> internal (x) =`: a type in a `type ... and ...` group
const AND_TYPE = r`\s+(?:\[<.*?>\]\s*)?(?:(?:private|internal|public)\s+)?[A-Z][\w']*(?>\s*)(?:<[^=]*?>(?>\s*))?(?:(?:private|internal|public)(?>\s*))?(?:\(|=|$)`;
const AND = r`and(?!\s+(?:get|set)\b|` + AND_TYPE + r`)`;

const bindingEnd = r`\s*((with inline|with)\b|(=|\n+=|(?<=\=)))`;
const bindingEndCaptures = { 2: { name: 'keyword.fsharp' }, 3: { name: 'keyword.symbol.fsharp' } };

// ------------------------------------------------------------ definition ---
const def = R.definition.patterns;
const letRule = {
  name: 'binding.fsharp',
  comment: 'let/and binding: the name is a function when parameters follow it',
  begin: r`\b(let mutable|static let mutable|static let|let inline|let!|let|and inline|` + AND + r`)(\s+rec(?:\s+inline\b)?|mutable)?(\s+\[\<.*\>\])?\s*` + ACCESS + r`?\s+` +
    `(?:((?>${BT}|${ID}|${OP}))${PARAMS}|(${LIST}|${BT}|${ID}|${OP}))?`,
  end: bindingEnd,
  beginCaptures: {
    1: { name: 'keyword.fsharp' },
    2: { name: 'keyword.fsharp' },
    3: { name: 'support.function.attribute.fsharp' },
    4: { name: 'storage.modifier.fsharp' },
    5: { name: 'entity.name.function.fsharp' },
    6: { name: 'variable.fsharp' },
  },
  endCaptures: bindingEndCaptures,
  patterns: [{ include: '#common_binding_definition' }],
};
const memberRule = {
  name: 'binding.fsharp',
  comment: 'member: `member this.Name`, `static member Name`, `member val Name`',
  begin: r`\b(member val|member inline|static member inline|static member val|static member|default|member|override)(\s+\[\<.*\>\])?\s*` + ACCESS + r`?\s+` +
    `(?:(${ID.replace(r`\.`, '')})(\\.))?(${BT}|${ID.replace(r`\.`, '')}|${OP})?`,
  end: bindingEnd,
  beginCaptures: {
    1: { name: 'keyword.fsharp' },
    2: { name: 'support.function.attribute.fsharp' },
    3: { name: 'storage.modifier.fsharp' },
    4: { name: 'variable.fsharp' },
    5: { name: 'punctuation.accessor.fsharp' },
    6: { name: 'entity.name.function.fsharp' },
  },
  endCaptures: bindingEndCaptures,
  patterns: [{ include: '#common_binding_definition' }],
};
if (!def[0].begin.startsWith(r`\b(let mutable`)) throw new Error('definition[0] is not the let/member rule');
def.splice(0, 1, letRule, memberRule);
// use / use! / and!: not `and get` / `and set`
const useRule = def.find(p => p.begin && p.begin.startsWith(r`\b(use|use!|and|and!)`));
useRule.begin = useRule.begin.replace(r`\b(use|use!|and|and!)`, r`\b(use!|use|and!|` + AND + r`)`)
  .replace(OLD_BT, BT);
// with get() / and set(v): get/set are keywords
const getSet = def.find(p => p.begin && p.begin.startsWith('(?<=with|and)'));
getSet.beginCaptures[2] = { name: 'keyword.fsharp' };
getSet.begin = getSet.begin.replace(OLD_BT, BT);
// `and set v = ...`: an accessor with a bare parameter is a binding too
if (!getSet.begin.startsWith(r`(?<=with|and)\s*\b((get|set)\s*(?=\())(`)) throw new Error('get/set regex changed');
getSet.begin = r`(?<=with|and)\s*\b((get|set)\b\s*(?=\(|(?!(?:when|as)\b)[_[:alpha:]]))`;
delete getSet.beginCaptures[4];

// `and Foo(x) =` in a type group is a type declaration
const typeRule = R.records.patterns[0];
if (typeRule.begin !== r`\b(type)[\s]+(private|internal|public)?\s*`) throw new Error('type rule changed');
typeRule.begin += r`|\b(and)(?=` + AND_TYPE + r`)`;
typeRule.beginCaptures[3] = { name: 'keyword.fsharp' };
if (useRule.begin.includes(OLD_BT) || getSet.begin.includes(OLD_BT) || !useRule.begin.includes(BT)) throw new Error('OLD_BT not replaced');

// ----------------------------------------------------- abstract members ---
R.abstract_definition.beginCaptures[5] = { name: 'entity.name.function.fsharp' };
R.abstract_definition.beginCaptures[6] = { name: 'keyword.symbol.fsharp' };

// SRTP member constraint names
const srtpMember = R.strp_inlined_body.patterns.find(p => p.match && p.match.startsWith('(static member|member)'));
srtpMember.captures[2] = { name: 'entity.name.function.fsharp' };
// `(static member (>>=) : _ * _ -> _)`: an operator as the member name
const srtpName = "|``[[:alpha:]0-9' <>^._]+``)\\s*(:)";
if (!srtpMember.match.includes(srtpName)) throw new Error('SRTP member regex changed');
srtpMember.match = srtpMember.match.replace(srtpName, "|``[[:alpha:]0-9' <>^._]+``|\\(\\s*[!%&*+\\-./<=>?@^|~:]+\\s*\\))\\s*(:)");

// ------------------------------------------------------------- keywords ---
const kw = R.keywords.patterns;
const sym = kw.find(p => p.name === 'keyword.symbol.fsharp');
if (!sym.match.includes(r`|_|`)) throw new Error('symbol regex changed');
sym.match = sym.match.replace(r`|_|`, r`|(?<![\w'])_(?![\w'])|`);
const kwMain = kw.find(p => p.name === 'keyword.fsharp');
kwMain.match = kwMain.match.replace(r`|let!|`, '|').replace(r`|use\!|`, '|');
// Bang forms (`let!`, `while!`) and exception raising join the existing keyword
// regexes: the trailing `(?!')\b` never matched after `!`, so `yield!` lost its `!`.
const ctl = kw.find(p => p.name === 'keyword.control');
for (const p of [kwMain, ctl]) {
  if (!p.match.endsWith(r`)(?!')\b`)) throw new Error('keyword regex ending changed: ' + p.match);
  p.match = p.match.slice(0, -r`(?!')\b`.length) + r`(?![\w'])`;
}
kwMain.match = kwMain.match.replace(r`\b(`, r`\b(let!|use!|and!|`);
ctl.match = ctl.match
  .replace(r`\b(match|yield|yield!|`, r`\b(match!|match|yield!|yield|`)
  .replace(r`|return!|return|`, '|return!|return|')
  .replace(r`|while|do)`, r`|while!|while|do!|do|failwithf|failwith|reraise|raise)`);
if (!ctl.match.includes('while!') || !ctl.match.includes('match!|match')) throw new Error('control keywords not patched');

// ------------------------------------------------------- number suffixes ---
// 0uy 1s 2us 3L 4UL 5n 6un 7u 8I (bigint) 9M (decimal), 1.5f 2.0m
const cn = R.constants.patterns;
const flt = cn.find(p => p.name === 'constant.numeric.float.fsharp');
const int = cn.find(p => p.name === 'constant.numeric.integer.nativeint.fsharp');
if (!flt.match.endsWith('))') || !int.match.endsWith(')))')) throw new Error('number regex changed');
flt.match += r`[fFmM]?`;
int.match += r`(?:uy|y|us|s|un|n|ul|uL|UL|u|LF|lf|L|l|I|m|M)?`;

// ---------------------------------------------------- compiler directives ---
R.compiler_directives.patterns = [
  {
    comment: 'the condition of #if / #elif is part of the directive; #nowarn / #warnon take strings or bare warning numbers (FS0040)',
    match: r`((?:#if|#elif|#elseif)\b[^/\n]*)|(#else|#endif|#light)\b|(#nowarn|#warnon)\b((?:\s+(?![\x22/])[^\s\x22/]+)*)`,
    captures: {
      1: { name: 'keyword.control.directive.fsharp' },
      2: { name: 'keyword.control.directive.fsharp' },
      3: { name: 'keyword.control.directive.fsharp' },
      4: { name: 'constant.numeric.integer.nativeint.fsharp' },
    },
  },
  {
    comment: 'F# Interactive directives',
    name: 'keyword.control.directive.fsharp',
    match: r`^\s*(#r|#load|#I|#i|#time|#help|#quit|#q|#line|#indent|#interactive)\b`,
  },
  { name: 'comment.line.shebang.fsharp', match: r`^#!.*$` },
];
// `abstract P : int with get, set`: the accessors are keywords
R.abstract_definition.end = r`\s*(with)\b(?:\s+(get|set)\b(?:\s*(,)\s*(get|set)\b)?)?|=|$`;
R.abstract_definition.endCaptures = {
  1: { name: 'keyword.fsharp' }, 2: { name: 'keyword.fsharp' },
  3: { name: 'keyword.symbol.fsharp' }, 4: { name: 'keyword.fsharp' },
};

// --------------------------------------------------------------- modules ---
const mod = R.modules.patterns[0];
mod.begin = r`\b(namespace global)|\b(namespace|module)\s*(\[\<.*?\>\])?((?:\s*\b(?:public|internal|private|rec)\b)*)\s+(` + BT + r`|[[:alpha:]_][[:alpha:]0-9'_.]*)`;
mod.beginCaptures = {
  1: { name: 'keyword.fsharp' },
  2: { name: 'keyword.fsharp' },
  3: { name: 'support.function.attribute.fsharp' },
  4: { name: 'storage.modifier.fsharp' },
  5: { name: 'entity.name.section.fsharp' },
};

// ------------------------------------------------------------ attributes ---
R.attributes.patterns[0].patterns.unshift({
  comment: 'the attribute name and an optional target (`return:`, `assembly:`) keep the attribute scope',
  match: r`(?:\G|(?<=;))\s*(?:(assembly|module|return|field|property|param|type|method|event|constructor)\s*(:)\s*)?([[:alpha:]_][\w'.]*)`,
  captures: { 1: { name: 'keyword.fsharp' }, 2: { name: 'keyword.symbol.fsharp' } },
});

// ---------------------------------------------------- computation exprs ---
R.cexprs.patterns = [{
  comment: 'a computation-expression builder: an identifier right before `{`, unless a record follows (`f { X = 1 }`, `f { r with ... }`)',
  name: 'cexpr.fsharp',
  match: r`(?<![.\w'])([a-z_][\w']*)(?=\s*\{(?!\|)(?!\s*[\w'.]+\s*(?:=(?![=>])|with\b)))`,
  captures: { 1: { name: 'keyword.fsharp' } },
}];

const QUERY_OPS = [
  'where', 'select', 'sortBy', 'sortByDescending', 'thenBy', 'thenByDescending',
  'groupBy', 'groupValBy', 'join', 'groupJoin', 'leftOuterJoin',
  'count', 'distinct', 'exists', 'find', 'all', 'contains', 'nth',
  'head', 'last', 'headOrDefault', 'lastOrDefault', 'exactlyOne', 'exactlyOneOrDefault',
  'skip', 'skipWhile', 'take', 'takeWhile',
  'sumBy', 'minBy', 'maxBy', 'averageBy',
  'sortByNullable', 'sortByNullableDescending', 'thenByNullable', 'thenByNullableDescending',
  'sumByNullable', 'minByNullable', 'maxByNullable', 'averageByNullable',
].sort((a, b) => b.length - a.length);

R.query_expression = {
  comment: 'query { ... }: custom operations at the start of a statement are keywords',
  patterns: [{
    begin: r`\b(query)\s*(\{)`,
    beginCaptures: { 1: { name: 'keyword.fsharp' }, 2: { name: 'keyword.symbol.fsharp' } },
    end: r`\}`,
    endCaptures: { 0: { name: 'keyword.symbol.fsharp' } },
    patterns: [
      {
        name: 'keyword.other.query.fsharp',
        match: r`(?:^|(?<=\bdo)|(?<=;)|(?<=\{))\s*\b(` + QUERY_OPS.join('|') + r`)\b(?![\w'.])`,
      },
      { name: 'keyword.other.query.fsharp', match: r`(?<![.\w'])\b(on|into)\b(?![\w'.])` },
      { include: '#interpolated_braces' },
      { include: '$self' },
    ],
  }],
};

// ------------------------------------------------- type names in exprs ---
const TYPE_NAME = r`(?:` + BT + r`|[[:alpha:]_][\w']*(?:\.[[:alpha:]_][\w']*)*)`;
// <...> right after an identifier or number, with no space: type arguments or a unit of measure
const TARG = r`[^<>=|&;\x22{}()\[\]]`;
R.type_arguments = {
  comment: 'List<int>(), typeof<Foo>, 1.0<m/s>: no space before `<`',
  patterns: [{
    // Arguments start with a name, hold no expression keyword, `->` never closes them, and
    // parentheses and brackets are balanced: `a<b then c>d`, `when a<b -> c` and
    // `(fun i -> i<n), x>0` are comparisons.
    begin: r`(?<=[\w'])(<)(?=(?=[[:alpha:]_'^#(])(?:` + [
      r`[^<>=|&;\x22{}\-\w()\[\]/]`,
      r`(?!(?:then|else|do|in|with|when|if|to|and|or)\b)(?>\w+)`,
      r`->|-(?!>)|/(?!/)`,
      r`\|\s*null\b`,
      r`<(?:` + TARG + r`|\[,*\])*>`,
      r`\((?:` + TARG + r`|->|\(` + TARG + r`*\))*\)`,
      r`\[` + TARG + r`*\]`,
    ].join('|') + r`)*>)`,
    end: r`(>)`,
    beginCaptures: { 1: { name: 'keyword.symbol.fsharp' } },
    endCaptures: { 1: { name: 'keyword.symbol.fsharp' } },
    patterns: [
      { include: '#type_arguments' },
      { match: r`(('|\^)[\w']+)`, captures: { 1: { name: 'entity.name.type.fsharp' } } },
      { match: r`(\|)\s*(null)\b`, captures: { 1: { name: 'keyword.symbol.fsharp' }, 2: { name: 'constant.other.fsharp' } } },
      { name: 'keyword.fsharp', match: r`\b(struct|not|null)\b` },
      { match: '(' + TYPE_NAME + ')', captures: { 1: { name: 'entity.name.type.fsharp' } } },
      { include: '#keywords' },
    ],
  }],
};

R.expression_types = {
  patterns: [
    {
      comment: 'x :> T, x :?> T, :? T',
      match: r`(:\?>|:\?|:>)\s*(` + TYPE_NAME + ')',
      captures: { 1: { name: 'keyword.symbol.fsharp' }, 2: { name: 'entity.name.type.fsharp' } },
    },
    {
      comment: 'a type annotation in a pattern or parameter list: (h: Ident), fsi: FsiConfig,',
      match: r`(?<!:)(:)(?![:>?=])\s*('?` + TYPE_NAME + ')',
      captures: { 1: { name: 'keyword.symbol.fsharp' }, 2: { name: 'entity.name.type.fsharp' } },
    },
    {
      comment: 'new T(...), inherit T(...), interface T with, exception E of ...',
      match: r`\b(new|inherit|interface|exception)\s+(?!(?:inherit|with|end|abstract|member|interface)\b)(` + TYPE_NAME + ')',
      captures: { 1: { name: 'keyword.fsharp' }, 2: { name: 'entity.name.type.fsharp' } },
    },
  ],
};

R.builtins = {
  patterns: [
    {
      comment: 'FSharp.Core and BCL modules used qualified',
      match: r`\b(Array|Async|Directory|File|List|Lazy|Map|Option|Path|Result|Seq|Set|String|Task|ValueOption)(?=\.[\w\x60])`.replace(/\\x60/g, '`'),
      captures: { 1: { name: 'entity.name.namespace.fsharp' } },
    },
    {
      name: 'support.function.fsharp',
      match: r`\b(typeof|typedefof|sizeof|nameof)(?![\w'])`,
    },
    {
      comment: 'member val P = 0 with get, set / with public get, private set',
      match: r`\b(with)\s+(?:(private|internal|public)\s+)?(get|set)\b(?:\s*(,)\s*(?:(private|internal|public)\s+)?(get|set)\b)?(?=\s*(?:$|//|\(\*|[)}\],]))`,
      captures: {
        1: { name: 'keyword.control.fsharp' }, 2: { name: 'storage.modifier.fsharp' }, 3: { name: 'keyword.fsharp' },
        4: { name: 'keyword.symbol.fsharp' }, 5: { name: 'storage.modifier.fsharp' }, 6: { name: 'keyword.fsharp' },
      },
    },
  ],
};

R.union_cases = {
  comment: 'Union cases and other capitalized names used unqualified: `| Circle of float`, `Some x`, `| A = 1`',
  patterns: [
    {
      match: r`(\|)\s*([A-Z][\w']*)\s*(?==(?![=>]))`,
      captures: { 1: { name: 'keyword.symbol.fsharp' }, 2: { name: 'variable.other.enummember.fsharp' } },
    },
    {
      match: r`(?<![.'^#\w\x60])([A-Z][\w']*)(?![\w'.<]|\s*=(?![=>])|\s*:(?![:?>]))`.replace(/\\x60/g, '`'),
      captures: { 1: { name: 'variable.other.enummember.fsharp' } },
    },
  ],
};

R.expressions = {
  comment: 'expression-level rules shared by the top level, parentheses and records',
  patterns: [
    { include: '#query_expression' },
    { include: '#expression_types' },
    { include: '#builtins' },
    { include: '#type_arguments' },
    { include: '#union_cases' },
  ],
};

// before #keywords (`:?` ties with the symbol rule) in each list that holds expressions
function insertBeforeKeywords(list) {
  const i = list.findIndex(p => p.include === '#keywords');
  if (i < 0) throw new Error('no #keywords');
  list.splice(i, 0, { include: '#expressions' });
}
insertBeforeKeywords(g.patterns);
insertBeforeKeywords(R.strp_inlined_body.patterns);
insertBeforeKeywords(R.record_declaration.patterns[0].patterns);
// parentheses and records: also builders
for (const list of [R.strp_inlined_body.patterns]) {
  if (!list.some(p => p.include === '#cexprs')) list.push({ include: '#cexprs' });
}

let out = JSON.stringify(g, null, 4);
fs.writeFileSync(outF, out);
console.log('wrote', outF, out.length);
