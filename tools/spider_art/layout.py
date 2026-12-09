# Shared layout constants (canvas 1920x720, 1x pixels)
S = 720/700.0            # source -> canvas scale
IMG_X = 671              # where the picture sits
IMG_W = round(561*S)     # 577
SUN = (IMG_X + 292*S, 338*S)

# Gauge geometry --------------------------------------------------------
SEG_GAP = 5
def seg_rects(x, y, w, h, n, gap=SEG_GAP):
    """Segment rectangles exactly as gauge.bar draws them (bottom = first)."""
    sh = (h - gap*(n-1))/n
    out = []
    for i in range(n):
        y1 = y + h - i*(sh+gap)
        out.append((x, y1-sh, x+w, y1))
    return out

# Building A : speed (left tall)
A = dict(x0=80, x1=330, side=(300, 330), top=238, crown=(110, 270, 205), antenna=(190, 150))
A_SIGN = (98, 252, 282, 322)
A_BARS = [(99, 340, 46, 280), (167, 340, 46, 280), (235, 340, 46, 280)]
A_SEGS = 16
# Building C : fuel + gear (left middle)
C = dict(x0=400, x1=592, side=(566, 592), top=402)
C_SIGN = (420, 296, 548, 372)       # gear billboard on the roof
C_PLAQUE = (414, 414, 556, 446)     # FUEL label + %
C_BARS = [(430, 460, 44, 160), (500, 460, 44, 160)]
C_SEGS = 10
# Building D : oil (right middle)
D = dict(x0=1262, x1=1404, side=(1262, 1284), top=346)
D_PLAQUE = (1268, 358, 1400, 392)
D_BARS = [(1298, 406, 38, 214), (1352, 406, 38, 214)]
D_SEGS = 10
# Building B : rpm (right tall)
B = dict(x0=1690, x1=1898, side=(1690, 1720), top=238, crown=(1745, 1872, 205), antenna=(1808, 150))
B_SIGN = (1726, 252, 1892, 322)
B_BARS = [(1730, 340, 40, 280), (1788, 340, 40, 280), (1846, 340, 40, 280)]
B_SEGS = 16

AMBER = '#ffc04a'
GEAR_BOX = (452, 312, 64, 58)   # x, y, w, h inside the rooftop GEAR billboard

# digit slots (x, y, w, h), right-most first
SPEED_SLOTS = [(198, 266, 40, 40), (152, 266, 40, 40), (106, 266, 40, 40)]   # ones, tens, hundreds
RPM_SLOTS = [(1792, 266, 40, 40), (1734, 266, 40, 40)]                       # hundreds, thousands
RPM_DOT = (1777, 298)
FUEL_SLOTS = [(514, 420, 20, 20), (491, 420, 20, 20), (468, 420, 20, 20)]
OIL_SLOTS = [(1346, 365, 20, 20), (1325, 365, 20, 20), (1304, 365, 20, 20)]
