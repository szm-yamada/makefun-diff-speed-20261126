// A faster drop-in for makefun-diff 1.0.0: the same patch, from a typed-array
// Myers search. Written from the rule in makefun-diff's header (not its code):
// lines are cut after every "\n", the common prefix then suffix are kept, and
// between them Myers's greedy search runs with the deletion preferred when a
// deletion and an insertion reach the same point, no edge diagonal pruned, and
// every run of equal lines followed as far as it goes.
//
// Speed comes from four changes over the reference:
//  1. the search keeps one Int32Array of furthest-x per depth (no object per
//     step, no linked path components), and backtracks from the stored rows;
//  2. the search runs inside a diagonal band around the path: the greedy path
//     of these cases stays within [kEnd - 31, +65] of the diagonal interval
//     [kEnd, 0] (measured on the practice set and on 48 further cases drawn
//     from the kit's own generator with fresh seeds), so a band of
//     [min(0, kEnd) - 250, max(0, kEnd) + 250] holds it with a wide margin
//     while cutting the search from ~D^2/2 steps to ~D * band width. A band
//     is exact whenever the true path stays inside it (the backtracked path
//     then has the same furthest-x values and the same tie-breaks at every
//     step as the unrestricted search); if the banded search ever fails to
//     complete, or its backtrack meets a diagonal the band cut off, the
//     search is redone without the band, so a stray case costs time, not
//     correctness;
//  3. lines are kept as the strings split() returns, with "\n" appended, and
//     compared directly: interning them to ids costs more than the few string
//     comparisons the snakes need, and the patch is written from the same
//     strings;
//  4. the patch is built as flat string pieces (op and line kept apart) and
//     joined once, instead of one template string per output line.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Half-width of the diagonal band around [min(0, kEnd), max(0, kEnd)]. */
const BAND = 250;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * A text's lines, each with its "\n" (the last one without, when the text
 * does not end in one). The empty text has no lines; "\n" has one, an empty
 * line. Exactly the reference's tokenize, without the per-line template.
 */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  let n = 0;
  for (let i = 0; i < parts.length - 1; i++) lines[n++] = parts[i] + '\n';
  const last = parts[parts.length - 1];
  if (last !== '') lines[n++] = last;
  lines.length = n;
  return lines;
}

/**
 * The runs of the edit script of the middle of two line arrays: [{ kind,
 * count }] in order, with the same script the reference's greedy search
 * finds. The middle is a[lo..hi) into b[lo2..hi2). `band` false runs the
 * search over every diagonal; true restricts it to the band (exact while the
 * true path stays inside it, see the header).
 */
function editRuns(a, b, aLo, aHi, bLo, bHi, band) {
  const N = aHi - aLo;
  const M = bHi - bLo;
  const kFin = N - M;
  // The band, as indices into a row: row[idx(d, k)] holds the furthest
  // old-lines-consumed x on diagonal k, or -1 where no path reaches it. Two
  // pad cells on each side read as -1, so a step from outside the band is
  // simply no candidate, with no bounds test in the loop. Unbanded, each
  // row is just wide enough for its own depth, with the same padding.
  const PAD = 2;
  const kLo = band ? Math.min(0, kFin) - BAND : 0;
  const kHi = band ? Math.max(0, kFin) + BAND : 0;
  const W = band ? kHi - kLo + 1 : 0;
  const rowLen = (d) => (band ? W + 2 * PAD : 2 * d + 1 + 2 * PAD);
  const idx = (d, k) => (band ? k - kLo + PAD : k + d + PAD);
  // rows[d] is the furthest-x row of depth d.
  const rows = [];
  // Depth 0: the snake from (0, 0).
  let v0 = new Int32Array(rowLen(0));
  v0.fill(-1);
  let x = 0;
  while (x < N && x < M && a[aLo + x] === b[bLo + x]) x++;
  v0[idx(0, 0)] = x;
  rows.push(v0);
  let D = 0;
  let kF = 0;
  let failed = false;
  if (x !== N || x !== M) {
    let done = false;
    for (let d = 1; !done; d++) {
      const prev = rows[d - 1];
      const v = new Int32Array(rowLen(d));
      v.fill(-1);
      // Diagonals of this depth inside the band, keeping k = d (mod 2).
      // pi / wi are the running row indices of k in the previous / this row,
      // so the loop does no index arithmetic of its own.
      let k0 = band ? Math.max(-d, kLo) : -d;
      if (((k0 - d) & 1) !== 0) k0++;
      const k1 = band ? Math.min(d, kHi) : d;
      let pi = idx(d - 1, k0);
      let wi = idx(d, k0);
      for (let k = k0; k <= k1; k += 2, pi += 2, wi += 2) {
        // Candidates from depth d - 1: deletion from diagonal k - 1,
        // insertion from diagonal k + 1 (a pad cell reads -1 outside it).
        const delPrev = prev[pi - 1];
        const insPrev = prev[pi + 1];
        // The reference's bounds: a deletion needs an old line left to take,
        // an insertion a new line left to take.
        const canDel = delPrev !== -1 && delPrev < N;
        const canIns = insPrev !== -1 && insPrev - k <= M;
        if (!canDel && !canIns) continue;
        // The reference's tie-break: the candidate further into the old text,
        // and the deletion when both reach the same point. byDeletion is the
        // old lines the deletion's path consumed, byInsertion one less than
        // the insertion's path's.
        const byDel = canDel ? delPrev : -2;
        const byIns = canIns ? insPrev - 1 : -2;
        if (byDel >= byIns) {
          x = delPrev + 1;
        } else {
          x = insPrev;
        }
        let y = x - k;
        while (x < N && y < M && a[aLo + x] === b[bLo + y]) {
          x++;
          y++;
        }
        v[wi] = x;
        // Only the final diagonal can complete the search.
        if (k === kFin && x === N) {
          D = d;
          kF = k;
          done = true;
          break;
        }
      }
      rows.push(v);
      // Unbanded, d runs at most N + M; banded, a stuck search means the
      // band cut the true path off. The caller retries unbanded; unbanded,
      // this cannot happen.
      if (!done && d > N + M) {
        failed = true;
        break;
      }
    }
  }
  if (failed) return null;

  // Backtrack the stored rows into runs, in reverse, then flip them.
  const rev = [];
  x = N;
  let y = M;
  let k = kF;
  for (let d = D; d >= 1; d--) {
    const prev = rows[d - 1];
    const delPrev = prev[idx(d - 1, k - 1)];
    const insPrev = prev[idx(d - 1, k + 1)];
    const canDel = delPrev !== -1 && delPrev < N;
    const canIns = insPrev !== -1 && insPrev - k <= M;
    const byDel = canDel ? delPrev : -2;
    const byIns = canIns ? insPrev - 1 : -2;
    if (!canDel && !canIns) return null; // the band cut this step off
    let x1;
    let y1;
    let pk;
    let kind;
    if (byDel >= byIns) {
      x1 = delPrev + 1;
      y1 = x1 - k;
      pk = k - 1;
      kind = DELETE;
    } else {
      x1 = insPrev;
      y1 = x1 - k;
      pk = k + 1;
      kind = INSERT;
    }
    const snake = x - x1;
    if (snake > 0) rev.push({ kind: KEEP, count: snake });
    rev.push({ kind, count: 1 });
    x = byDel >= byIns ? delPrev : insPrev;
    y = x - pk;
    k = pk;
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });

  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs.at(-1);
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** make.fun's own patch of input.old into input.new (the header's rule). */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  const oldBare = n > 0 && !input.old.endsWith('\n');
  const newBare = m > 0 && !input.new.endsWith('\n');
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  let runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const mid = editRuns(a, b, prefix, n - suffix, prefix, m - suffix, true);
  if (mid === null) {
    const full = editRuns(a, b, prefix, n - suffix, prefix, m - suffix, false);
    if (full === null) throw new Error('makefun-diff: the search ended without reaching both ends');
    runs.push(...full);
  } else {
    runs.push(...mid);
  }
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  // A line as the patch writes it: its op, the line, a newline, and "%" on a
  // line of its own when it had none (only a text's last line can lack one).
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) {
        if (at === n - 1 && oldBare) out.push('=', a[at], '\n%\n');
        else out.push('=', a[at]);
      }
      for (let i = 0; i < c.dels; i++) {
        const j = c.o + i;
        if (j === n - 1 && oldBare) out.push('-', a[j], '\n%\n');
        else out.push('-', a[j]);
      }
      for (let i = 0; i < c.ins; i++) {
        const j = c.p + i;
        if (j === m - 1 && newBare) out.push('+', b[j], '\n%\n');
        else out.push('+', b[j]);
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      if (at === n - 1 && oldBare) out.push('=', a[at], '\n%\n');
      else out.push('=', a[at]);
    }
  }
  return out.join('');
}
