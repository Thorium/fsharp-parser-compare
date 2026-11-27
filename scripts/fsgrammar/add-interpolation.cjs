// Insert interpolated-string rules at the front of repository.strings in
// grammars/fsharp.json. Re-running replaces them (matched by the marker comment).
const fs = require('fs');
const file = process.argv[2];
const raw = fs.readFileSync(file, 'utf8');
const g = JSON.parse(raw);

const MARK = 'interpolated';
const begin = { 1: { name: 'punctuation.definition.string.begin.fsharp' } };
const end = { 1: { name: 'punctuation.definition.string.end.fsharp' } };
const escape = { name: 'constant.character.string.escape.fsharp' };

/**
 * The code between the braces. A trailing `:format` (`{x:N2}`, `{t:HH:mm}`) is a .NET
 * format string; it must start right after a single colon and not with a space, `>` or
 * `?`, so `::`, a type annotation `(x: int)` and the casts `:>`, `:?>`, `:?` are not
 * taken for one, and it cannot contain parentheses.
 */
function interpolation(open, close) {
  return {
    name: 'meta.embedded.line.fsharp',
    begin: open,
    end: close,
    beginCaptures: { 0: { name: 'punctuation.section.embedded.begin.fsharp' } },
    endCaptures: { 0: { name: 'punctuation.section.embedded.end.fsharp' } },
    patterns: [
      { name: 'constant.other.format-specifier.fsharp', match: `(?<!:):(?![:\\s>?])[^{}"()]*(?=${close})` },
      { include: '#interpolated_braces' },
      { include: '$self' },
    ],
  };
}

const single = interpolation('\\{', '\\}');
const braceEscape = { ...escape, match: '\\{\\{|\\}\\}' };
// The existing rules, without ones a previous run inserted, so re-running is a no-op.
const existing = g.repository.strings.patterns.filter(p => !String(p.comment ?? '').startsWith(MARK));

// Backslash escapes of the plain "..." rule (ignore-eol, escapes, invalid escapes). In
// an invalid escape such as `\U...` the characters taken after the backslash stop at
// `{` and `"`: `$"{dir}\{file}"` is a backslash followed by an interpolation, and the
// string's closing quote must stay a closing quote.
const backslashEscapes = existing
  .find(p => p.name === 'string.quoted.double.fsharp').patterns
  .filter(p => !p.include)
  .map(p => p.name?.startsWith('invalid.')
    ? { ...p, match: p.match.replaceAll('[^\\s]', '[^\\s{"]') }
    : p);

const rules = [
  {
    comment: `${MARK}: $$$"""...""", code in {{{ }}}`,
    name: 'string.quoted.triple.fsharp',
    begin: '(\\$\\$\\$""")',
    end: '(""")',
    beginCaptures: begin, endCaptures: end,
    patterns: [interpolation('\\{\\{\\{(?!\\{)', '\\}\\}\\}'), { include: '#string_formatter' }],
  },
  {
    comment: `${MARK}: $$"""...""", code in {{ }}, single braces are literal`,
    name: 'string.quoted.triple.fsharp',
    begin: '(\\$\\$""")',
    end: '(""")',
    beginCaptures: begin, endCaptures: end,
    patterns: [interpolation('\\{\\{(?!\\{)', '\\}\\}'), { include: '#string_formatter' }],
  },
  {
    comment: `${MARK}: $"""..."""`,
    name: 'string.quoted.triple.fsharp',
    begin: '(\\$""")',
    end: '(""")',
    beginCaptures: begin, endCaptures: end,
    patterns: [braceEscape, single, { include: '#string_formatter' }],
  },
  {
    comment: `${MARK}: $@"..." and @$"..."`,
    name: 'string.quoted.literal.fsharp',
    begin: '(\\$@"|@\\$")',
    end: '(")(?!")',
    beginCaptures: begin, endCaptures: end,
    patterns: [{ ...escape, match: '"(")' }, braceEscape, single],
  },
  {
    comment: `${MARK}: $"..."`,
    name: 'string.quoted.double.fsharp',
    begin: '(\\$")',
    end: '(")',
    beginCaptures: begin, endCaptures: end,
    patterns: [braceEscape, single, ...backslashEscapes, { include: '#string_formatter' }],
  },
];

// Braces inside an interpolation, kept balanced so the interpolation's own closing
// brace is found. `$self` alone would hand `{` to record_declaration, which takes
// `{|` for a record and, after `}.X`, never ends: either way it eats that brace.
g.repository.interpolated_braces = {
  comment: `${MARK}: balanced braces inside an interpolation`,
  patterns: [
    { include: '#anonymous_record_declaration' },
    {
      begin: '(\\{)',
      end: '(\\})',
      beginCaptures: { 1: { name: 'keyword.symbol.fsharp' } },
      endCaptures: { 1: { name: 'keyword.symbol.fsharp' } },
      patterns: [{ include: '#interpolated_braces' }, { include: '$self' }],
    },
  ],
};

g.repository.strings.patterns = [...rules, ...existing];
fs.writeFileSync(file, JSON.stringify(g, null, 4));
console.log(`strings: ${rules.length} interpolated rules + ${existing.length} existing`);
