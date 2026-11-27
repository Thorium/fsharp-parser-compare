# ionide-fsgrammar checks

Scripts for editing and checking `ionide-fsgrammar/grammars/fsharp.json` (TextMate). They load
`vscode-textmate` and `vscode-oniguruma` from this repo's `node_modules`. The corpus is
tree-sitter-fsharp's `examples/` submodules; a file list holds one absolute path per line.

| Script | Run | What it does |
| --- | --- | --- |
| `improve.cjs` | `node improve.cjs <in.json> <out.json>` | applies the 2026-11-27 round (function names, union cases, query, CE builders, directives, types in expressions, `and` types, bang keywords, number suffixes) to a grammar; fails loudly if a rule it patches has changed |
| `add-interpolation.cjs` | `node add-interpolation.cjs <grammar.json>` | inserts the interpolated-string rules |
| `test-scopes.cjs` | `node test-scopes.cjs <grammar.json> [--dump]` | scope assertions for `improve.cjs` |
| `test-interpolation.cjs` | `node test-interpolation.cjs <grammar.json>` | scope assertions for interpolated strings |
| `agree.mjs` | `node agree.mjs <grammar.json> <files.txt> [--cell ts\|tm] [--examples N]` | per-character colour class against tree-sitter (ionide-main wasm + highlights.scm), with the same class mapping as `worker.js` |
| `bench.cjs` | `node bench.cjs <files.txt> <runs> <grammar.json>[:-rule,...]...` | tokenizing time, best of N; `:-rule` drops a repository rule. Grammar paths must be relative (a drive letter's `:` reads as the rule separator) |
| `regex-cost.cjs` | `node regex-cost.cjs <grammar.json> <files.txt> [N]` | time of each regex on its own |
| `leaks.cjs` | `node leaks.cjs <old.json> <new.json> <files.txt>` | files where the new rule stack stays deeper for 5+ lines, or is deeper on the last line (a scope that does not close) |
| `guard.cjs` | `node guard.cjs <old.json> <new.json> <files.txt>` | lines where comment or string boundaries moved, and lines over 1 ms that got 3x slower (best of 7) |
| `stress.cjs` | `node stress.cjs <old.json> <new.json>` | long synthetic lines aimed at each lookahead, old against new |

`fsharp-before.json` is the grammar `improve.cjs` was written against (master + interpolated strings).
Edits to `fsharp.json` must keep `JSON.stringify(o, null, 4)`, LF, no trailing newline.
