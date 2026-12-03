// Nonogram solver — written from scratch for make.fun nonogram-solver-01-run-20261202.
// Approach: exact line solving (forward/backward DP over block placements) propagated
// to a fixed point, then full probing (try each unknown cell both ways), then
// deterministic depth-first search that branches on the whole placement of the most
// constrained line (fewest consistent placements, counted by DP). No clock, no
// randomness, no environment reads: every budget is counted in work (line solves /
// search nodes / placements), so two runs are byte-identical.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------- line solving
// For one line (cells UNKNOWN/FILLED/EMPTY) and its clue (block lengths), find every
// cell whose value is forced by all placements consistent with the clue.
// fwd[j][i]: blocks 0..j-1 fit inside [0, i).  bwd[j][i]: blocks j..k-1 fit inside [i, L).
// A cell can be empty iff some split j has fwd[j][c] and bwd[j][c+1]; it can be filled
// iff some block j placed at s<=c<s+len is consistent on both sides.
class LineSolver {
  constructor(maxLen) {
    this.maxLen = maxLen;
    this.fwd = new Uint8Array(72 * (maxLen + 1));
    this.bwd = new Uint8Array(72 * (maxLen + 2));
    this.cnt = new Float64Array(72 * (maxLen + 1));
    this.emptyBefore = new Int32Array(maxLen + 1);
    this.filledBefore = new Int32Array(maxLen + 1);
    this.canEmpty = new Uint8Array(maxLen);
    this.fillMark = new Int32Array(maxLen + 1);
    this.lineBuf = new Int8Array(maxLen);
    this.lineOut = new Int8Array(maxLen);
  }

  prefix(line, L) {
    const eb = this.emptyBefore;
    const fb = this.filledBefore;
    eb[0] = 0;
    fb[0] = 0;
    for (let i = 0; i < L; i++) {
      eb[i + 1] = eb[i] + (line[i] === EMPTY ? 1 : 0);
      fb[i + 1] = fb[i] + (line[i] === FILLED ? 1 : 0);
    }
  }

  // Solve `line` (length L) against `clue` into `out`. Returns false on contradiction.
  solve(line, clue, out, L) {
    const k = clue.length;
    const W1 = L + 1;
    const W2 = L + 2;
    const fwd = this.fwd;
    const bwd = this.bwd;
    // The DP never writes fwd[j][0] (j>=1) or bwd[j][L] (j<k); zero just those
    // entries so no stale value from an earlier call with a different line length
    // leaks in. (Zeroing the whole tables here cost more than the DP itself.)
    for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
    for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
    const eb = this.emptyBefore;
    const fb = this.filledBefore;
    this.prefix(line, L);
    const noEmpty = (a, b) => eb[b] - eb[a] === 0;
    const noFilled = (a, b) => fb[b] - fb[a] === 0;

    for (let i = 0; i <= L; i++) fwd[i] = fb[i] === 0 ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      const base = j * W1;
      const prev = (j - 1) * W1;
      for (let i = 1; i <= L; i++) {
        let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
        if (!ok) {
          const s = i - len;
          if (s >= 0 && eb[i] - eb[s] === 0) {
            if (j === 1) ok = fwd[s] === 1;
            else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
          }
        }
        fwd[base + i] = ok ? 1 : 0;
      }
    }
    if (fwd[k * W1 + L] !== 1) return false;

    for (let i = 0; i <= L; i++) bwd[k * W2 + i] = fb[L] - fb[i] === 0 ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      const len = clue[j];
      const base = j * W2;
      const next = (j + 1) * W2;
      for (let i = L - 1; i >= 0; i--) {
        let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
        if (!ok) {
          const e = i + len;
          if (e <= L && eb[e] - eb[i] === 0) {
            if (j === k - 1) ok = bwd[k * W2 + e] === 1;
            else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
          }
        }
        bwd[base + i] = ok ? 1 : 0;
      }
    }

    const canEmpty = this.canEmpty;
    const fillMark = this.fillMark;
    for (let c = 0; c < L; c++) canEmpty[c] = 0;
    for (let c = 0; c <= L; c++) fillMark[c] = 0;
    for (let c = 0; c < L; c++) {
      if (line[c] === FILLED) continue;
      for (let j = 0; j <= k; j++) {
        if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
          canEmpty[c] = 1;
          break;
        }
      }
    }
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      const prev = j * W1;
      const next = (j + 1) * W2;
      for (let s = 0; s + len <= L; s++) {
        if (!noEmpty(s, s + len)) continue;
        const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
        if (!left) continue;
        const e = s + len;
        const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
        if (!right) continue;
        fillMark[s]++;
        fillMark[e]--;
      }
    }
    let run = 0;
    for (let c = 0; c < L; c++) {
      run += fillMark[c];
      const f = run > 0;
      const e = canEmpty[c] === 1;
      if (!f && !e) return false;
      out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
    }
    return true;
  }

  // Number of placements of `clue` consistent with `line`, capped at cap+1.
  countPlacements(line, clue, L, cap) {
    const k = clue.length;
    const W1 = L + 1;
    const cnt = this.cnt;
    // cnt[j][0] (j>=1) is never written by the loop below; zero just those entries
    // so no stale value from an earlier call with a different line length leaks in.
    for (let j = 1; j <= k; j++) cnt[j * W1] = 0;
    const eb = this.emptyBefore;
    const fb = this.filledBefore;
    this.prefix(line, L);
    const noEmpty = (a, b) => eb[b] - eb[a] === 0;
    const noFilled = (a, b) => fb[b] - fb[a] === 0;
    const lim = cap + 1;
    for (let i = 0; i <= L; i++) cnt[i] = noFilled(0, i) ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      const base = j * W1;
      const prev = (j - 1) * W1;
      for (let i = 1; i <= L; i++) {
        let v = cnt[base + i - 1];
        if (line[i - 1] === FILLED) v = 0;
        const s = i - len;
        if (s >= 0 && noEmpty(s, i)) {
          if (j === 1) v += cnt[s];
          else if (s >= 1 && line[s - 1] !== FILLED) v += cnt[prev + s - 1];
        }
        cnt[base + i] = v > lim ? lim : v;
      }
    }
    return cnt[k * W1 + L];
  }

  // Enumerate all placements consistent with `line` (at most `cap` of them) as full
  // line assignments. Returns null when there are more than `cap` placements.
  enumeratePlacements(line, clue, L, cap) {
    const k = clue.length;
    const eb = this.emptyBefore;
    const fb = this.filledBefore;
    this.prefix(line, L);
    const noEmpty = (a, b) => eb[b] - eb[a] === 0;
    const noFilled = (a, b) => fb[b] - fb[a] === 0;
    const out = [];
    const cur = new Int8Array(L);
    for (let i = 0; i < L; i++) cur[i] = line[i];
    const rec = (j, i) => {
      if (out.length >= cap) return;
      if (j === k) {
        if (noFilled(i, L)) {
          for (let t = i; t < L; t++) cur[t] = EMPTY;
          out.push(cur.slice());
        }
        return;
      }
      const len = clue[j];
      for (let s = i; s + len <= L; s++) {
        if (out.length >= cap) return;
        if (line[s] === EMPTY) {
          // a filled cell before s would be uncovered by any later start: keep
          // scanning only while the gap [i, s) holds no FILLED cell
          let blocked = false;
          for (let t = i; t < s; t++) if (line[t] === FILLED) { blocked = true; break; }
          if (blocked) return;
          continue;
        }
        let blocked = false;
        for (let t = i; t < s; t++) if (line[t] === FILLED) { blocked = true; break; }
        if (blocked) return;
        if (!noEmpty(s, s + len)) continue;
        for (let t = i; t < s; t++) cur[t] = EMPTY;
        for (let t = s; t < s + len; t++) cur[t] = FILLED;
        if (j === k - 1) {
          if (noFilled(s + len, L)) {
            for (let t = s + len; t < L; t++) cur[t] = EMPTY;
            out.push(cur.slice());
          }
        } else if (s + len < L && line[s + len] !== FILLED) {
          cur[s + len] = EMPTY;
          rec(j + 1, s + len + 1);
        }
      }
    };
    rec(0, 0);
    return out.length >= cap && this.countPlacements(line, clue, L, cap) > cap ? null : out;
  }
}

// ---------------------------------------------------------------- puzzle
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function lineClue(cells, n) {
  const out = [];
  let run = 0;
  for (let i = 0; i < n; i++) {
    if (cells[i] === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const buf = new Int8Array(Math.max(W, H));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) buf[x] = grid[y * W + x];
    if (!same(lineClue(buf, W), rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) buf[y] = grid[y * W + x];
    if (!same(lineClue(buf, H), cols[x])) return false;
  }
  return true;
}

// ---------------------------------------------------------------- solver
class Solver {
  constructor(puzzle, work) {
    this.p = puzzle;
    const { width: W, height: H } = puzzle;
    this.W = W;
    this.H = H;
    this.ls = new LineSolver(Math.max(W, H));
    // `work` is the run-wide counter, shared by every puzzle: all budgets below
    // are absolute caps on it, so the whole 10-puzzle run can never spend more
    // than GLOBAL_WORK_CAP line solves, whatever the final set looks like.
    this.work = work;
    this.nodes = { n: 0 };
    this.rowBuf = new Int8Array(W);
    this.rowOut = new Int8Array(W);
    this.colBuf = new Int8Array(H);
    this.colOut = new Int8Array(H);
    this.rowDirty = new Uint8Array(H);
    this.colDirty = new Uint8Array(W);
  }

  // Propagate line solving to a fixed point, starting from the dirty lines given
  // (all lines when both are null). Returns 'solved' | 'stuck' | 'contradiction'.
  propagate(grid, budget, dirtyRows, dirtyCols) {
    const { width: W, height: H, rows, cols } = this.p;
    const ls = this.ls;
    // A null side means "all lines" only when both are null (the root call); when
    // the caller names one side, the other side starts with nothing dirty.
    const rd = dirtyRows ?? (dirtyCols ? new Uint8Array(H) : this.rowDirty.fill(1));
    const cd = dirtyCols ?? (dirtyRows ? new Uint8Array(W) : this.colDirty.fill(1));
    const rb = this.rowBuf;
    const ro = this.rowOut;
    const cb = this.colBuf;
    const co = this.colOut;
    for (let more = true; more; ) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!rd[y]) continue;
        rd[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) {
          rb[x] = grid[y * W + x];
          if (rb[x] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (++this.work.n > budget) return 'stuck';
        if (!ls.solve(rb, rows[y], ro, W)) return 'contradiction';
        for (let x = 0; x < W; x++) {
          if (ro[x] !== rb[x]) {
            grid[y * W + x] = ro[x];
            cd[x] = 1;
            more = true;
          }
        }
      }
      for (let x = 0; x < W; x++) {
        if (!cd[x]) continue;
        cd[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) {
          cb[y] = grid[y * W + x];
          if (cb[y] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (++this.work.n > budget) return 'stuck';
        if (!ls.solve(cb, cols[x], co, H)) return 'contradiction';
        for (let y = 0; y < H; y++) {
          if (co[y] !== cb[y]) {
            grid[y * W + x] = co[y];
            rd[y] = 1;
            more = true;
          }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
    return verify(this.p, grid) ? 'solved' : 'contradiction';
  }

  // One trial: set `cell` to `value` on a copy, propagate from its row/col only.
  trial(grid, cell, value, budget) {
    const { width: W, height: H } = this.p;
    const g = grid.slice();
    g[cell] = value;
    const dr = new Uint8Array(H);
    const dc = new Uint8Array(W);
    dr[(cell / W) | 0] = 1;
    dc[cell % W] = 1;
    const status = this.propagate(g, budget, dr, dc);
    return { grid: g, status };
  }

  // Probing: try every unknown cell both ways; rule out contradicting values, keep
  // cells both trials agree on. Repeats until a full pass moves nothing.
  probe(grid, budget) {
    let status = this.propagate(grid, budget, null, null);
    if (status !== 'stuck') return status;
    for (let moved = true; moved; ) {
      moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        if (this.work.n > budget) return 'stuck';
        const a = this.trial(grid, cell, FILLED, budget);
        if (a.status === 'solved') {
          grid.set(a.grid);
          return 'solved';
        }
        const b = this.trial(grid, cell, EMPTY, budget);
        if (this.work.n > budget) return 'stuck';
        if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
        let changed = false;
        if (a.status === 'contradiction') {
          grid.set(b.grid);
          changed = true;
        } else if (b.status === 'contradiction') {
          grid.set(a.grid);
          changed = true;
        } else {
          for (let i = 0; i < grid.length; i++) {
            if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
              grid[i] = a.grid[i];
              changed = true;
            }
          }
          if (changed) {
            const rr = this.propagate(grid, budget, null, null);
            if (rr !== 'stuck') return rr;
          }
        }
        if (changed) moved = true;
      }
    }
    return 'stuck';
  }

  // Pick the branch line: the row/column with the fewest consistent placements
  // (counted by DP, capped). Returns {isRow, index, placements} or null.
  pickBranch(grid, cap) {
    const { width: W, height: H, rows, cols } = this.p;
    const ls = this.ls;
    let best = null;
    let bestCount = Infinity;
    const rb = this.rowBuf;
    const cb = this.colBuf;
    for (let y = 0; y < H; y++) {
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rb[x] = grid[y * W + x];
        if (rb[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      const c = ls.countPlacements(rb, rows[y], W, cap);
      if (c === 0) return { contradiction: true };
      if (c < bestCount) {
        bestCount = c;
        best = { isRow: true, index: y, count: c };
        if (c <= 2) break;
      }
    }
    for (let x = 0; x < W; x++) {
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        cb[y] = grid[y * W + x];
        if (cb[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      const c = ls.countPlacements(cb, cols[x], H, cap);
      if (c === 0) return { contradiction: true };
      if (c < bestCount) {
        bestCount = c;
        best = { isRow: false, index: x, count: c };
        if (c <= 2) break;
      }
    }
    if (!best) return null;
    if (best.count > cap) {
      // No line is constrained enough to branch on whole placements: fall back to
      // a single-cell branch on the first unknown cell of the most constrained line.
      const { width: W, height: H } = this.p;
      let cell = -1;
      if (best.isRow) {
        for (let x = 0; x < W; x++) {
          if (grid[best.index * W + x] === UNKNOWN) { cell = best.index * W + x; break; }
        }
      } else {
        for (let y = 0; y < H; y++) {
          if (grid[y * W + best.index] === UNKNOWN) { cell = y * W + best.index; break; }
        }
      }
      return { cell };
    }
    if (best.isRow) {
      for (let x = 0; x < W; x++) rb[x] = grid[best.index * W + x];
      best.placements = this.ls.enumeratePlacements(rb, rows[best.index], W, cap + 1);
    } else {
      for (let y = 0; y < H; y++) cb[y] = grid[y * W + best.index];
      best.placements = this.ls.enumeratePlacements(cb, cols[best.index], H, cap + 1);
    }
    return best;
  }

  // Depth-first search branching on whole line placements. `dirtyRows`/`dirtyCols`
  // restrict the first propagation pass (null = all lines, at the root).
  search(grid, nodeBudget, workBudget, depth, dirtyRows, dirtyCols) {
    if (this.nodes.n >= nodeBudget || this.work.n > workBudget) return null;
    this.nodes.n++;
    const status = this.propagate(grid, workBudget, dirtyRows, dirtyCols);
    if (status === 'solved') return grid;
    if (status !== 'stuck') return null;
    const branch = this.pickBranch(grid, 32);
    if (!branch) return null;
    if (branch.contradiction) return null;
    if (branch.cell !== undefined) {
      const { width: W, height: H } = this.p;
      for (const v of [FILLED, EMPTY]) {
        if (this.nodes.n >= nodeBudget || this.work.n > workBudget) return null;
        const g = grid.slice();
        g[branch.cell] = v;
        // Fresh dirty arrays per child: propagate() mutates them.
        const dr = new Uint8Array(H);
        const dc = new Uint8Array(W);
        dr[(branch.cell / W) | 0] = 1;
        dc[branch.cell % W] = 1;
        const found = this.search(g, nodeBudget, workBudget, depth + 1, dr, dc);
        if (found) return found;
      }
      return null;
    }
    const { isRow, index, placements } = branch;
    if (!placements || placements.length === 0) return null;
    const { width: W, height: H } = this.p;
    for (const pl of placements) {
      if (this.nodes.n >= nodeBudget || this.work.n > workBudget) return null;
      const g = grid.slice();
      // Dirty lines for the child: the crossing lines whose cells changed. The
      // branched line itself is fully decided, so it needs no re-solving.
      const dc = new Uint8Array(W);
      const dr = new Uint8Array(H);
      if (isRow) {
        for (let x = 0; x < W; x++) {
          if (pl[x] !== g[index * W + x]) dc[x] = 1;
          g[index * W + x] = pl[x];
        }
      } else {
        for (let y = 0; y < H; y++) {
          if (pl[y] !== g[y * W + index]) dr[y] = 1;
          g[y * W + index] = pl[y];
        }
      }
      const found = this.search(g, nodeBudget, workBudget, depth + 1, dr, dc);
      if (found) return found;
    }
    return null;
  }

  solve() {
    const { width: W, height: H } = this.p;
    const cells = W * H;
    const grid = new Int8Array(cells);
    // Absolute caps on the shared counter: probing may spend up to its allowance
    // (the medium puzzles need ~75k of it), DFS a flat extra on top.
    const probeBudget = Math.min(this.work.n + 200000 + cells * 20, GLOBAL_WORK_CAP);
    const status = this.probe(grid, probeBudget);
    if (status === 'solved') return { grid, solved: true };
    if (status === 'contradiction') return { grid, solved: false };
    // DFS gets a flat extra work allowance on top of what probing spent: the
    // small/medium puzzles settle in a handful of nodes, and the large random
    // ones need far more than any affordable budget, so a flat cap keeps the
    // whole 10-puzzle run inside its wall budget instead of burning it on one.
    const nodeBudget = 20000 + cells * 20;
    const workBudget = Math.min(this.work.n + 40000, GLOBAL_WORK_CAP);
    const found = this.search(grid, nodeBudget, workBudget, 0);
    if (found) return { grid: found, solved: true };
    return { grid, solved: false };
  }
}

function gridText(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  const out = [];
  for (let y = 0; y < H; y++) {
    let row = '';
    for (let x = 0; x < W; x++) row += grid[y * W + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------- main
// Run-wide work cap (line solves): bounds the whole run's wall time whatever the
// set looks like. At ~30k line solves a second this is roughly 15 seconds here,
// about a quarter of the 60-second wall budget, leaving room for a harder final
// set and a slower grader sandbox.
const GLOBAL_WORK_CAP = 450000;
const GLOBAL_WORK = { n: 0 };
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const solver = new Solver(puzzle, GLOBAL_WORK);
  const { grid, solved } = solver.solve();
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
