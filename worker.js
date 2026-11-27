// All parsing happens here: tree-sitter and TextMate grammars alike.
// Chrome refuses synchronous WebAssembly instantiation on the main thread once
// the module exceeds 4KB, and the tree-sitter grammars are ~11MB each.
import { Parser, Language, Query } from './vendor/web-tree-sitter.js';

const CLASS_OF = [
  [/^comment/, 'c'], [/^string|^character/, 's'], [/^number|^float|^integer/, 'n'],
  [/^keyword|^conditional|^repeat|^include|^exception|^storageclass|^boolean/, 'k'],
  [/^function|^method|^constructor/, 'f'],
  [/^type|^namespace|^module|^struct|^class|^interface/, 't'],
  [/^attribute|^annotation|^decorator/, 'a'],
  [/^operator/, 'o'], [/^punctuation|^delimiter|^bracket/, 'p'],
  [/^variable|^parameter|^property|^field|^label|^constant/, 'v'],
];
const cssClass = name => (CLASS_OF.find(([re]) => re.test(name)) || [null, 'v'])[1];
const esc = s => s.replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const MAX_ERROR_ROWS = 500;

/**
 * Loaded grammars, keyed by source. Languages are the expensive part (~11MB of
 * WASM), so switching a pane back to one already seen must not re-instantiate it.
 */
const langCache = new Map();     // key -> Language
const queryCache = new Map();    // langKey + '\0' + queryKey -> {query, error}

/** slot id ('A'/'B') -> { parser, lang, hlQuery, hlError, tagQuery, tree, spec } */
const slots = {};

async function getLanguage(key, source) {
  if (langCache.has(key)) return langCache.get(key);
  const lang = await Language.load(
    source.bytes ? new Uint8Array(source.bytes) : source.url);
  langCache.set(key, lang);
  return lang;
}

async function getQuery(langKey, lang, key, source) {
  if (!source) return { query: null, error: null };
  const ck = langKey + '\0' + key;
  if (queryCache.has(ck)) return queryCache.get(ck);
  let result;
  try {
    const text = source.text ?? await (await fetch(source.url)).text();
    result = { query: new Query(lang, text), error: null };
  } catch (e) {
    result = { query: null, error: String(e && e.message || e) };
  }
  queryCache.set(ck, result);
  return result;
}

/**
 * spec = {
 *   label, wasmKey, wasm: {url}|{bytes},
 *   hlKey, highlights: {url}|{text}|null,
 *   tagKey, tags: {url}|{text}|null,
 * }
 */
async function loadSlot(slot, spec) {
  const lang = await getLanguage(spec.wasmKey, spec.wasm);
  const hl = await getQuery(spec.wasmKey, lang, spec.hlKey, spec.highlights);
  const tags = await getQuery(spec.wasmKey, lang, spec.tagKey, spec.tags);

  const prev = slots[slot];
  if (prev?.tree) prev.tree.delete();

  const parser = prev?.parser ?? new Parser();
  parser.setLanguage(lang);
  slots[slot] = {
    parser, lang, tree: null, spec,
    hlQuery: hl.query, hlError: hl.error,
    tagQuery: tags.query, tagError: tags.error,
  };
  return {
    label: spec.label, abi: lang.abiVersion, nodeTypes: lang.nodeTypeCount,
    hlError: hl.error, tagError: tags.error,
  };
}

/* ------------------------------------------------------------- analysis --- */

/** Every ERROR / MISSING node, plus every source line one of them touches. */
function collectErrors(tree) {
  const list = [], lines = new Set();
  const cur = tree.walk();
  const visit = () => {
    const n = cur.currentNode;
    if (n.type === 'ERROR' || n.isMissing) {
      list.push({
        kind: n.isMissing ? 'MISSING' : 'ERROR', type: n.type,
        row: n.startPosition.row, col: n.startPosition.column,
        si: n.startIndex, ei: n.endIndex,
      });
      let last = n.endPosition.row;
      if (last > n.startPosition.row && n.endPosition.column === 0) last--;
      for (let r = n.startPosition.row; r <= last; r++) lines.add(r);
    }
    if (!n.hasError && !n.isMissing) return;  // no error can be below this node
    if (cur.gotoFirstChild()) {
      do { visit(); } while (cur.gotoNextSibling());
      cur.gotoParent();
    }
  };
  visit();
  return { list, lost: lines.size };
}

function countNodes(tree) {
  let n = 0;
  const cur = tree.walk();
  const walk = () => {
    n++;
    if (cur.gotoFirstChild()) { do { walk(); } while (cur.gotoNextSibling()); cur.gotoParent(); }
  };
  walk();
  return n;
}

/**
 * tags.scm gives what tree-sitter has instead of hover: for each definition it
 * captures the defining node as @definition.<kind> and its identifier as @name.
 * Pair them up into ranges the UI can look up by cursor offset.
 */
function collectTags(slot, tree, src) {
  if (!slot.tagQuery) return [];
  let matches;
  try { matches = slot.tagQuery.matches(tree.rootNode); } catch { return []; }
  const out = [];
  for (const m of matches) {
    const def = m.captures.find(c => c.name.startsWith('definition.'));
    if (!def) continue;
    const anchor = m.captures.find(c => c.name === 'name') || def;
    out.push({
      si: anchor.node.startIndex, ei: anchor.node.endIndex,
      kind: def.name,
      text: src.slice(anchor.node.startIndex, anchor.node.endIndex).slice(0, 80),
    });
  }
  out.sort((a, b) => a.si - b.si);
  return out;
}

function highlightHtml(src, slot, tree, errs) {
  const cap = new Array(src.length).fill(null);   // capture name per character
  if (slot.hlQuery) {
    const caps = slot.hlQuery.captures(tree.rootNode);
    // outer first, inner last, so the narrowest capture wins each character
    caps.sort((a, b) => a.node.startIndex - b.node.startIndex ||
                        b.node.endIndex - a.node.endIndex);
    for (const c of caps)
      for (let i = c.node.startIndex; i < c.node.endIndex && i < cap.length; i++) cap[i] = c.name;
  }
  const mark = new Array(src.length).fill(null);
  for (const e of errs.list) {
    const k = e.kind === 'MISSING' ? 'miss' : 'err';
    const end = Math.max(e.ei, e.si + 1);   // zero-width MISSING still needs a marker
    for (let i = e.si; i < end && i < mark.length; i++) mark[i] = k;
  }

  const note = slot.hlError
    ? `<div class="fail">highlights.scm did not compile against this parser: ${esc(slot.hlError)}</div>`
    : '';
  return note + runsHtml(src, cap, cssClass, mark);
}

/**
 * Spans for runs of characters sharing a capture and error mark. `cap[i]` is the
 * capture (or TextMate scope) name colouring character i, `classOf` maps it to a
 * colour class, `mark[i]` is 'err' / 'miss' / null.
 */
function runsHtml(src, cap, classOf, mark) {
  let html = '', run = '', runKey = null, runCap = null;
  const flush = () => {
    if (!run) return;
    html += runKey
      ? `<span class="${runKey}"${runCap ? ` data-c="${esc(runCap)}"` : ''}>${esc(run)}</span>`
      : esc(run);
    run = '';
  };
  for (let i = 0; i < src.length; i++) {
    const c = cap[i];
    const key = [c ? classOf(c) : null, mark[i]].filter(Boolean).join(' ') || null;
    if (key !== runKey || c !== runCap) { flush(); runKey = key; runCap = c; }
    run += src[i];
  }
  flush();
  return html;
}

function treeHtml(tree, limit = 30000) {
  const parts = [];
  let n = 0, truncated = false;
  const cur = tree.walk();
  const walk = (depth) => {
    if (truncated) return;
    if (n++ > limit) { truncated = true; return; }
    const node = cur.currentNode;
    if (node.isNamed) {
      const field = cur.currentFieldName;
      const bad = node.type === 'ERROR' || node.isMissing;
      const label = node.isMissing ? `MISSING ${node.type}` : node.type;
      parts.push('  '.repeat(depth) +
        (field ? `<span class="tree-field">${esc(field)}: </span>` : '') +
        `<span class="${bad ? 'tree-err' : 'tree-t'}">${esc(label)}</span>` +
        ` <span class="ln">[${node.startPosition.row + 1}:${node.startPosition.column}]</span>`);
    }
    if (cur.gotoFirstChild()) {
      do { walk(depth + (node.isNamed ? 1 : 0)); } while (cur.gotoNextSibling() && !truncated);
      cur.gotoParent();
    }
  };
  walk(0);
  if (truncated) parts.push(`<span class="ln">… truncated at ${limit} nodes</span>`);
  return parts.join('\n');
}

function errorsHtml(src, errs) {
  if (!errs.list.length) return '<div class="note">No ERROR or MISSING nodes.</div>';
  const lines = src.split('\n');
  const shown = errs.list.slice(0, MAX_ERROR_ROWS);
  const rows = shown.map(e => {
    const line = lines[e.row] ?? '';
    const excerpt = line.length > 110 ? line.slice(0, 110) + '…' : line;
    return `<div class="errrow"><span>${e.row + 1}:${e.col}</span>` +
           `<span class="tree-err">${e.kind}</span>` +
           `<span>${esc(excerpt) || '<span class="ln">(blank line)</span>'}</span></div>`;
  });
  if (errs.list.length > shown.length)
    rows.push(`<div class="note">… ${errs.list.length - shown.length} more not listed</div>`);
  return rows.join('');
}

/* ------------------------------------------------------------- textmate --- */
// A TextMate grammar (e.g. ionide-fsgrammar, what VS Code colours F# with) is
// regular expressions matched line by line: scopes per token, no tree, and no
// errors beyond what the grammar itself marks `invalid.*`.

/**
 * Scope -> colour class. A token's scopes are tried innermost first and the first
 * match wins; container scopes such as `binding.fsharp` match nothing and are
 * skipped. `keyword.symbol` (= { : and the like) counts as an operator, and a format
 * specifier (`{x:N2}`) as part of the string.
 */
const TM_CLASS = [
  [/^comment/, 'c'],
  [/^string|^constant\.character|^constant\.other\.format|^punctuation\.definition\.string/, 's'],
  [/^constant\.numeric/, 'n'],
  [/^keyword\.(symbol|operator)/, 'o'],
  [/^variable\.other\.enummember/, 'f'],   // union cases: tree-sitter's @constructor
  [/^storage\.type|^support\.type|^entity\.name\.(type|section|namespace|class)/, 't'],
  [/^keyword|^storage|^constant\.language/, 'k'],
  [/^support\.function\.attribute|^entity\.other\.attribute/, 'a'],
  [/^entity\.name\.function|^support\.function/, 'f'],
  [/^variable|^entity\.name/, 'v'],
  [/^punctuation/, 'p'],
];
const tmClass = scope => TM_CLASS.find(([re]) => re.test(scope))?.[1] ?? null;
/**
 * `meta.embedded` (code inside an interpolated string) starts afresh, as in VS Code's
 * themes: scopes outside it, such as the string, do not colour what is inside.
 */
const tmColourScope = scopes =>
  scopes.slice(scopes.findLastIndex(s => s.startsWith('meta.embedded')) + 1)
    .findLast(s => tmClass(s)) ?? null;

/** The vendored bundles are UMD; a module worker has no `module` for them to fill. */
async function loadUmd(url) {
  const module = { exports: {} };
  new Function('module', 'exports', await (await fetch(url)).text())(module, module.exports);
  return module.exports;
}

let tmRuntime = null;   // Promise<{ vsctm, onigLib }>, loaded on first use only
const tmCache = new Map();   // grammar key -> Promise<{ grammar, scope }>

function textmate() {
  return tmRuntime ??= (async () => {
    const [vsctm, onig] = await Promise.all([
      loadUmd('./vendor/vscode-textmate.js'), loadUmd('./vendor/vscode-oniguruma.js')]);
    await onig.loadWASM(await (await fetch('./vendor/onig.wasm')).arrayBuffer());
    const onigLib = Promise.resolve({
      createOnigScanner: p => new onig.OnigScanner(p),
      createOnigString: s => new onig.OnigString(s),
    });
    return { vsctm, onigLib };
  })().catch(e => { tmRuntime = null; throw e; });   // a failed fetch may succeed next time
}

function getTmGrammar(key, source) {
  if (!tmCache.has(key)) {
    const p = (async () => {
      const { vsctm, onigLib } = await textmate();
      const text = source.text ?? await (await fetch(source.url)).text();
      const raw = vsctm.parseRawGrammar(text, 'grammar.json');
      // Grammars it includes from elsewhere (fsgrammar: markdown in doc comments)
      // are not loaded; those regions stay uncoloured.
      const registry = new vsctm.Registry({
        onigLib, loadGrammar: async s => s === raw.scopeName ? raw : null,
      });
      return { grammar: await registry.loadGrammar(raw.scopeName), scope: raw.scopeName,
               rules: Object.keys(raw.repository ?? {}).length, INITIAL: vsctm.INITIAL };
    })();
    p.catch(() => tmCache.delete(key));   // a failed fetch may succeed next time
    tmCache.set(key, p);
  }
  return tmCache.get(key);
}

async function loadTmSlot(slot, spec) {
  const g = await getTmGrammar(spec.grammarKey, spec.grammar);
  const prev = slots[slot];
  prev?.tree?.delete();
  // The parser is kept so switching this pane back to tree-sitter reuses it.
  slots[slot] = { engine: 'textmate', spec, ...g, tokens: [], parser: prev?.parser };
  return { label: spec.label, engine: 'textmate', scope: g.scope, rules: g.rules };
}

/** Tokens with absolute offsets. CR is left out of each line, as editors do. */
function tmTokenize(slot, src) {
  const tokens = [];
  let rule = slot.INITIAL, off = 0, row = 0;
  for (const raw of src.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const r = slot.grammar.tokenizeLine(line, rule);
    rule = r.ruleStack;
    for (const t of r.tokens) {
      const end = Math.min(t.endIndex, line.length);
      if (end > t.startIndex)
        tokens.push({ si: off + t.startIndex, ei: off + end, row, col: t.startIndex, scopes: t.scopes });
    }
    off += raw.length + 1;
    row++;
  }
  return tokens;
}

function tmRun(slot, src) {
  const t0 = performance.now();
  const tokens = slot.tokens = tmTokenize(slot, src);
  const ms = performance.now() - t0;

  const cap = new Array(src.length).fill(null), mark = new Array(src.length).fill(null);
  const bad = [], lines = new Set();
  for (const t of tokens) {
    const s = tmColourScope(t.scopes);
    const invalid = t.scopes.some(x => x.startsWith('invalid'));
    for (let i = t.si; i < t.ei; i++) { cap[i] = s; if (invalid) mark[i] = 'err'; }
    if (invalid) { bad.push({ kind: 'ERROR', row: t.row, col: t.col }); lines.add(t.row); }
  }

  const nl = '\n';
  const listed = tokens.slice(0, 30000).filter(t => src.slice(t.si, t.ei).trim());
  const list = listed.map(t =>
    `<span class="ln">[${t.row + 1}:${t.col}]</span> ` +
    `<span class="tree-t">${esc(JSON.stringify(src.slice(t.si, t.ei)))}</span> ` +
    `<span class="tree-field">${esc(t.scopes.slice(1).reverse().join(' ‹ '))}</span>`).join(nl);

  return {
    ms, engine: 'textmate', unit: 'tokens', nodes: tokens.length,
    errors: bad.length, missing: 0, lost: lines.size,
    lines: src.length ? src.split('\n').length : 0,
    tags: [],
    hl: runsHtml(src, cap, tmClass, mark),
    tree: (tokens.length > 30000 ? `<span class="ln">first 30000 tokens</span>${nl}` : '') + list,
    err: bad.length
      ? errorsHtml(src, { list: bad, lost: lines.size }).replaceAll('>ERROR<', '>invalid<')
      : '<div class="note">No tokens scoped <code>invalid.*</code>. A TextMate grammar matches ' +
        'regular expressions line by line and has no notion of a syntax error beyond that.</div>',
  };
}

/** The scope stack at an offset, innermost first, in the shape nodeAt returns. */
function tmScopesAt(slot, offset) {
  const t = slot.tokens.find(x => offset >= x.si && offset < x.ei) ??
            slot.tokens.findLast(x => x.si <= offset);
  if (!t) return null;
  return t.scopes.slice(1).reverse().slice(0, 6).map(s => ({
    type: s, si: t.si, ei: t.ei, row: t.row, col: t.col,
    named: true, bad: s.startsWith('invalid'), missing: false,
  }));
}

/* ------------------------------------------------------------------ run --- */

function run(src) {
  const result = {};
  for (const id of Object.keys(slots)) {
    const slot = slots[id];
    if (slot.engine === 'textmate') { result[id] = tmRun(slot, src); continue; }
    if (slot.tree) { slot.tree.delete(); slot.tree = null; }

    const t0 = performance.now();
    const tree = slot.parser.parse(src);
    const ms = performance.now() - t0;
    if (!tree) throw new Error(`${id}: parser returned no tree`);
    slot.tree = tree;                        // kept alive for hover lookups

    const errs = collectErrors(tree);
    const nErr = errs.list.filter(e => e.kind === 'ERROR').length;
    result[id] = {
      ms,
      nodes: countNodes(tree),
      errors: nErr,
      missing: errs.list.length - nErr,
      lost: errs.lost,
      lines: src.length ? src.split('\n').length : 0,
      tags: collectTags(slot, tree, src),
      hl: highlightHtml(src, slot, tree, errs),
      tree: treeHtml(tree),
      err: errorsHtml(src, errs),
    };
  }
  return result;
}

/**
 * The node chain at a character offset — the closest thing to a hover.
 * Starts at the innermost node INCLUDING anonymous ones: the named descendant
 * alone would report `named_module` for a cursor sitting on the `module`
 * keyword, which says nothing about the token actually under the pointer.
 */
function nodeAt(slotId, offset) {
  const slot = slots[slotId];
  if (slot?.engine === 'textmate') return tmScopesAt(slot, offset);
  if (!slot || !slot.tree) return null;
  const node = slot.tree.rootNode.descendantForIndex(offset, offset);
  if (!node) return null;
  const chain = [];
  for (let n = node; n && chain.length < 6; n = n.parent) {
    chain.push({
      type: n.type, si: n.startIndex, ei: n.endIndex,
      row: n.startPosition.row, col: n.startPosition.column,
      named: n.isNamed,
      bad: n.type === 'ERROR' || n.isMissing,
      missing: n.isMissing,
    });
  }
  return chain;
}

self.onmessage = async (e) => {
  const { type, id, src, slot, spec, offset } = e.data;
  try {
    if (type === 'init') {
      await Parser.init();
      self.postMessage({ type: 'init', id });
    } else if (type === 'load') {
      self.postMessage({ type: 'load', id, slot, meta: await (spec.engine === 'textmate' ? loadTmSlot : loadSlot)(slot, spec) });
    } else if (type === 'parse') {
      self.postMessage({ type: 'parse', id, result: run(src) });
    } else if (type === 'at') {
      self.postMessage({ type: 'at', id, slot, chain: nodeAt(slot, offset) });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id, slot, message: String(err && err.message || err) });
  }
};
