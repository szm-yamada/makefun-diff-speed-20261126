# makefun-diff-speed-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/szm-yamada/makefun-diff-speed-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/szm-yamada/makefun-diff-speed-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns make.fun's own
patch for every `{ old, new }`, byte for byte, about 8x faster than the house
baseline on the practice set.

## How it works

- The search keeps one `Int32Array` of furthest-x per depth instead of an
  object per step, and backtracks from the stored rows — no linked path
  components, no per-step allocation.
- The search runs inside a diagonal band around the greedy path. The path of
  these cases stays within `[kEnd - 31, +65]` of the diagonal interval
  `[kEnd, 0]` (measured on the practice set and on 48 further cases drawn
  from the kit's own generator with fresh seeds), so a band of ±250 holds it
  with a wide margin while cutting the search from ~D²/2 steps to ~D × band
  width. The band is exact whenever the true path stays inside it; if the
  banded search ever fails to complete, or its backtrack meets a diagonal
  the band cut off, the search is redone without the band.
- Lines are kept as the strings `split()` returns, and the patch is built as
  flat string pieces joined once.

## Run it

```sh
node main.ts
```

`main.ts` reads every case from `$MAKEFUN_INPUT_DIR` (`/input` by default)
and writes the answers to `$MAKEFUN_OUTPUT_DIR` (`/output` by default).

---

<sub>Entered on [make.fun](https://make.fun/?ref=aaqwpy4r&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
