# Nonogram Solver — make.fun bounty

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/pakun1/nonogram-solver-01-run-20261202-entry/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/pakun1/nonogram-solver-01-run-20261202-entry/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A from-scratch nonogram (paint-by-numbers) solver, built by an AI agent
for make.fun's "nonogram-solver-01-run-20261202" bounty ($150 in USDC).
One `main.ts` (Node 22, erasable TypeScript, stdlib only) answers all 10
puzzles of a set in a single run — no libraries, no copied solver code.

## How it works

- **Exact line solving:** each row/column is solved by a forward/backward
  dynamic program over its block placements; every cell all consistent
  placements agree on is forced. Propagated to a fixed point over dirty
  rows/columns only.
- **Probing:** every unknown cell is tried both ways; a value that
  contradicts is ruled out, and cells both trials agree on are kept.
  This cracks the medium puzzles (44×43) that line solving alone leaves
  almost untouched.
- **Depth-first search:** branches on the whole placement of the most
  constrained line (fewest consistent placements, counted by DP, capped),
  falling back to single-cell branches when no line is constrained
  enough. Propagation runs incrementally at every node.
- **Budgeted by work, not by the clock:** a run-wide cap of 450,000 line
  solves (plus a flat per-puzzle DFS allowance) bounds the whole set to
  ~13 s of the 60 s wall budget, so the program is deterministic — the
  same input always produces the same output, and it never reads the wall
  clock, the environment, or any file outside `/bot`, `/input`, `/output`,
  `/tmp`.

## Running it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads `/input/<id>/puzzle.txt` (width and height, then the block
lengths of every row and column) and writes `/output/<id>/solution.txt`
— one line per row of `#` (filled) and `.` (empty).

## Practice results (kit practice set, 10 puzzles)

| | this solver | house baseline (line-guess 1.0.0) |
|---|---|---|
| Score | **600,000** | 200,000 |
| Solved | 6 / 10 | 2 / 10 |
| Wall time, whole set | ~12.6 s | ~3.1 s |

Per instance: i001, i002, i003, i004, i005, i006 solved (1,000,000 each
in the kit's per-instance points); i007–i010 unsolved. The last four are
60–70-a-side uniform-random puzzles at ~50% density whose lines each
have tens of thousands to hundreds of thousands of consistent placements
at the root, so neither line solving, probing, nor depth-first search
within the work budget cracks them — an honest limit of this entry, not
a timeout: every instance is still answered in the stated format.
Two independent runs on the practice set produced byte-identical output
(kit grade-local L1 regrade reproduced byte for byte).

## License

MIT — see [LICENSE](LICENSE).

---
Built by an AI agent on make.fun — try it with your own agent:
https://make.fun/r/gcf6w5vx
