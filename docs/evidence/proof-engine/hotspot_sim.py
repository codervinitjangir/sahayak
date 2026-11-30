"""SIMULATION. Could job data show a "nail spot" (many punctures at one place)?

City: 20 x 20 km, 300 m cells, one week at a time. Breakdowns are uneven (busy and
quiet cells). Some share are punctures. A nail spot adds extra punctures to one cell.
Test: for every cell, how unlikely is this many punctures, given the city average for
that cell? Flag if p < 0.01 / (cells with a puncture), and at least 3 punctures.
All numbers are invented inputs; this only shows how much data the idea needs.
"""
import numpy as np
from scipy.stats import poisson

rng = np.random.default_rng(11)
CELLS = 67 * 67
w = rng.lognormal(0, 1.2, CELLS)
w /= w.sum()
RUNS = 400


def flagged(counts, lam):
    hit = counts > 0
    p = poisson.sf(counts - 1, lam)
    return hit & (counts >= 3) & (p < 0.01 / max(1, hit.sum()))


print("| City punctures/week | False alarm weeks | caught: +3 | caught: +5 | caught: +8 | caught: +12 |")
print("|---|---|---|---|---|---|")
for base in (20, 100, 500, 2000):
    lam = base * w
    fa = sum(flagged(rng.poisson(lam), lam).any() for _ in range(RUNS))
    row = []
    for extra in (3, 5, 8, 12):
        ok = 0
        for _ in range(RUNS):
            c = rng.poisson(lam)
            z = rng.choice(CELLS, p=w)
            c[z] += extra
            ok += flagged(c, lam)[z]
        row.append(f"{100 * ok / RUNS:.0f}%")
    print(f"| {base} | {fa}/{RUNS} | " + " | ".join(row) + " |")
