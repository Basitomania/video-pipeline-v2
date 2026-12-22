"""The naval ensigns the ships can fly, painted from their geometry: no picture files, and nothing here needs Blender, so the
tests can look at them. Only flags that can be drawn right are listed. Ensigns that carry a coat of arms or an eagle (Germany,
Italy, Spain, Austria-Hungary) are left out rather than drawn wrong: such a ship flies none.

"none" is what a ship flies when nobody said whose she is. tools/render3d/clips.mjs lists the same names for the planner."""
import math

RED, WHITE, BLUE = "#a8282e", "#e7e2d6", "#2a3558"        # a little faded, as bunting is in the sun
RATIO = {"american": 1.9, "british": 2.0, "french": 1.5, "russian": 1.5, "dutch": 1.5}     # length to height


def stars(x, y):
    """45 stars, as from 1896 to 1908: rows of 8 and 7. x and y run over the blue field, 0 to 1."""
    row = min(5, int(y * 6)); n = 8 if row % 2 == 0 else 7; shift = 0 if n == 8 else 0.5
    k = round(x * 8.6 - 0.8 - shift); k = max(0, min(n - 1, k))
    dx, dy = (x - (k + 0.8 + shift) / 8.6) * 1.41, y - (row + 0.5) / 6                    # the field is 1.41 times as long as it is high
    return dx * dx + dy * dy < 0.045 ** 2


def union(x, y):
    """The British Union Flag, x 0 to 2 and y 0 to 1: St George over St Patrick over St Andrew."""
    cx, cy = abs(x - 1), abs(y - 0.5)
    if cx < 0.1 or cy < 0.1: return RED
    if cx < 1 / 6 or cy < 1 / 6: return WHITE
    s5 = math.sqrt(5)
    for d, side in (((x - 2 * y) / s5, 1), ((x + 2 * y - 2) / s5, -1)):                    # how far from each diagonal, up is minus on the first
        if abs(d) < 0.1:
            # The red lies on one side of the middle: below the white in the hoist half, above it in the fly half.
            towards = -d if side == 1 else d
            red = 0 < towards < 1 / 15 if x < 1 else -1 / 15 < towards < 0
            return RED if red else WHITE
    return BLUE


def colour(flag, u, v):
    """The colour at u (0 at the staff, 1 at the fly) and v (0 at the top, 1 at the bottom)."""
    if flag == "american":
        if u < 0.4 and v < 7 / 13: return WHITE if stars(u / 0.4, v * 13 / 7) else BLUE
        return RED if int(v * 13) % 2 == 0 else WHITE
    if flag == "british":                                                                 # the White Ensign of the Royal Navy, since 1864
        x, y = u * 2, v; arm = 1 / 15
        if abs(x - 1) < arm or abs(y - 0.5) < arm: return RED
        if x < 1 and y < 0.5: return union(x / (1 - arm) * 2, y / (0.5 - arm))
        return WHITE
    if flag == "french": return BLUE if u < 0.30 else WHITE if u < 0.63 else RED           # the navy's own widths: 30, 33, 37
    if flag == "russian":                                                                 # St Andrew's, to 1917
        x, y = u * 1.5, v; L = math.hypot(1.5, 1)
        return BLUE if min(abs(x - 1.5 * y), abs(x + 1.5 * y - 1.5)) / L < 0.075 else WHITE
    if flag == "dutch": return RED if v < 1 / 3 else WHITE if v < 2 / 3 else BLUE
    raise ValueError(f"no flag called {flag}")


def painted(flag, high=256):
    """(width, height, rows from the top of [r, g, b] 0 to 255)."""
    wide = round(high * RATIO[flag]); rgb = {c: tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for c in (RED, WHITE, BLUE)}
    return wide, high, [[rgb[colour(flag, (i + 0.5) / wide, (j + 0.5) / high)] for i in range(wide)] for j in range(high)]
