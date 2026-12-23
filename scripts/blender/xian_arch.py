"""修仙主题建筑件：殿宇屋顶、朱柱、殿身开间、山门牌坊、宫灯、旌旗、匾额。

hall_roof / hall_column / hall_wall 是归一化单位件，游戏里按实例非等比缩放。
运行方式见 xian_lib.py。
"""
import math
import os
import sys

from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import xian_lib as X  # noqa: E402
from xian_lib import Model  # noqa: E402

PAPER = '#9a4e1a'       # 窗纸：比 LAMP 深，整排不会过亮
FLAG = '#24413f'
BOARD = '#16282a'
JADE_DIM = '#3f7a6c'    # 斗拱横拱、花板的青绿，和朱红、金色拉开
UP, DOWN = Vector((0, 0, 1)), Vector((0, 0, -1))
FRONT, BACK = Vector((0, -1, 0)), Vector((0, 1, 0))


# ── 辅助：带朝向提示的面片收集器 ──
class Faces:
    """按颜色收集多边形。toward 给出大致朝外的方向，绕序反了会自动翻过来。"""

    def __init__(self, m):
        self.m, self.bag = m, {}

    def poly(self, pts, color, toward):
        out = []
        for p in map(Vector, pts):
            if not out or (p - out[-1]).length > 1e-6:
                out.append(p)
        if len(out) > 1 and (out[0] - out[-1]).length <= 1e-6:
            out.pop()
        if len(out) < 3:
            return
        n = Vector()
        for a, b in zip(out, out[1:] + out[:1]):
            n += a.cross(b)
        if n.dot(Vector(toward)) < 0:
            out.reverse()
        self.bag.setdefault(color, []).append(out)

    def flush(self, mat='body', **kw):
        for color, polys in self.bag.items():
            verts, faces = [], []
            for p in polys:
                faces.append(list(range(len(verts), len(verts) + len(p))))
                verts += p
            self.m.mesh(verts, faces, color, mat=mat, **kw)
        self.bag = {}

    def sweep(self, pts, widths, h, color, side_color=None, side=None, tip=False):
        """沿折线拉一条方截面的脊。widths 是每个点的宽度，h 可以是列表；tip 给悬空的最后一段补底面。"""
        pts = [Vector(p) for p in pts]
        hs = h if isinstance(h, (list, tuple)) else [h] * len(pts)
        rings = []
        for i, p in enumerate(pts):
            d = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]
            s = Vector(side) if side else Vector((-d.y, d.x, 0)).normalized()
            s = s * widths[i] / 2
            rings.append((p - s, p + s, p + s + UP * hs[i], p - s + UP * hs[i]))
        sc = side_color or color
        for a, b in zip(rings, rings[1:]):
            s = a[1] - a[0]
            self.poly((a[3], a[2], b[2], b[3]), color, UP)
            self.poly((a[1], a[2], b[2], b[1]), sc, s)
            self.poly((a[0], a[3], b[3], b[0]), sc, -s)
            if tip and b is rings[-1]:
                self.poly((a[0], a[1], b[1], b[0]), sc, DOWN)
        self.poly(rings[0], sc, pts[0] - pts[1])
        self.poly(rings[-1], sc, pts[-1] - pts[-2])

    def slab(self, poly, y0, y1, color):
        """XZ 平面里的多边形沿 Y 拉出厚度。"""
        area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1]))
        self.poly([(x, y0, z) for x, z in poly], color, FRONT)
        self.poly([(x, y1, z) for x, z in poly], color, BACK)
        for (ax, az), (bx, bz) in zip(poly, poly[1:] + poly[:1]):
            n = Vector((bz - az, 0, ax - bx)) * (1 if area > 0 else -1)
            self.poly([(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)], color, n)

    def bar(self, x0, x1, z0, z1, y0, y1, color, ends=True):
        """贴墙的条：只做正面和上下（左右可选），不做背面。"""
        self.poly([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], color, FRONT)
        self.poly([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], color, UP)
        self.poly([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], color, DOWN)
        if ends:
            self.poly([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], color, (-1, 0, 0))
            self.poly([(x1, y0, z0), (x1, y0, z1), (x1, y1, z1), (x1, y1, z0)], color, (1, 0, 0))

    def frame(self, w, h, b, yo, yi, yb, color, cz=0.0):
        """朝 -Y 的四边框：外沿在 yo，内沿在 yi（形成斜面），外侧面退到 yb。"""
        def ring(hw, hh, y):
            return [Vector((sx * hw, y, cz + sz * hh)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        o, i, k = ring(w / 2, h / 2, yo), ring(w / 2 - b, h / 2 - b, yi), ring(w / 2, h / 2, yb)
        for a, n in enumerate((DOWN, Vector((1, 0, 0)), UP, Vector((-1, 0, 0)))):
            c = (a + 1) % 4
            self.poly((o[a], o[c], i[c], i[a]), color, FRONT)
            self.poly((o[a], o[c], k[c], k[a]), color, n)


def fbox(m, lower, upper, h, color, at, **kw):
    """上下底不等的方块（斗、拱）。"""
    v = [(sx * s[0] / 2, sy * s[1] / 2, z) for s, z in ((lower, 0), (upper, h)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    f = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    m.mesh(v, f, color, at=at, **kw)


def tube(m, rings, seg, color, caps=(False, False), turn=0.5, mat='body', **kw):
    """rings：[(半径, 高度)…]，可以选择不封口，省面。"""
    v = [(r * math.cos(math.tau * (i + turn) / seg), r * math.sin(math.tau * (i + turn) / seg), z) for r, z in rings for i in range(seg)]
    f = [(k * seg + i, k * seg + (i + 1) % seg, (k + 1) * seg + (i + 1) % seg, (k + 1) * seg + i) for k in range(len(rings) - 1) for i in range(seg)]
    if caps[0]:
        f.append(tuple(range(seg))[::-1])
    if caps[1]:
        f.append(tuple(range((len(rings) - 1) * seg, len(rings) * seg)))
    m.mesh(v, f, color, mat=mat, **kw)


def strut(m, p0, p1, r0, r1, seg, color):
    p0, p1 = Vector(p0), Vector(p1)
    q = (p1 - p0).to_track_quat('Z', 'Y')
    v = [p + q @ Vector((r * math.cos(math.tau * i / seg), r * math.sin(math.tau * i / seg), 0)) for p, r in ((p0, r0), (p1, r1)) for i in range(seg)]
    m.mesh(v, [(i, (i + 1) % seg, seg + (i + 1) % seg, seg + i) for i in range(seg)], color)


# ── 歇山顶（殿宇和山门共用）──
def stripes(inner, outer, n_in, n_out):
    """瓦垄的分界线，亮垄窄、暗沟宽；n_in 取奇数保证左右对称。返回 [(a, b, 是否亮垄)…]。"""
    def split(lo, hi, n, first):
        kinds = [(i % 2 == 0) == first for i in range(n)]
        ws = [0.72 if k else 1.0 for k in kinds]
        s, out = (hi - lo) / sum(ws), []
        for w, k in zip(ws, kinds):
            out.append((lo, lo + w * s, k))
            lo += w * s
        return out
    right = split(inner, outer, n_out, False)
    return [(-b, -a, k) for a, b, k in reversed(right)] + split(-inner, inner, n_in, True) + right


def roof(m, at, size, cols=((15, 5), (9, 4)), rows=(3, 2), lift=0.25, xg=0.30, ts=0.46, bow=0.035,
         top=0.77, edge=0.05, rw=0.036, rh=0.06, chi=(0.056, 0.05, 0.25), under=X.VERMILION_DARK,
         tiles=(X.TILE, X.TILE_LIGHT), ridge=X.STONE_LIGHT, finial=X.GOLD, shade=0.0):
    """在 1×1×1 的单位空间里算曲面，再放到 at / size。rw、rh 是脊的实际宽高。
    lift 檐角比檐口中段抬高多少；ts 是侧坡到山花的位置；bow 是檐口平面向内凹的量。"""
    F = Faces(m)
    at, size = Vector(at), Vector(size)
    e = 0.475

    def S(x, y, z):
        return at + Vector((x * size.x, y * size.y, z * size.z))

    def hx(t):
        return e + (xg - e) * min(t / ts, 1)

    def hy(t):
        return e * (1 - t)

    def z(t, u):
        return edge + (top - edge) * (0.42 * t + 0.58 * t * t) + lift * abs(u) ** 3.2 * (1 - t) ** 2

    def surf(side, s, a, t):
        """side=0 前后坡（a 是 x），side=1 左右坡（a 是 y），s=±1。"""
        half, out = (hx(t), hy(t)) if side == 0 else (hy(t), hx(t))
        u = max(-1, min(1, a / half)) if half > 1e-6 else 0
        d = s * (out - bow * (1 - u * u) * (1 - t))
        return S(a, d, z(t, u)) if side == 0 else S(d, a, z(t, u))

    def tmax(side, a):
        a = abs(a)
        if side == 0:
            return 1 if a <= xg + 1e-6 else ts * max(0, (e - a) / (e - xg))
        return ts if a <= hy(ts) + 1e-6 else max(0, 1 - a / e)

    n_low, n_up = rows
    gx = xg - 0.03  # 山花所在的平面
    q = 0.415  # 檐下平底铺到这里，要盖过墙线，否则檐角下面会透光
    for side in (0, 1):
        cs = stripes(xg if side == 0 else hy(ts), e, *cols[side])
        for s in (-1, 1):
            out = Vector((0, s, 0)) if side == 0 else Vector((s, 0, 0))
            for a, b, light in cs:
                mid = tmax(side, (a + b) / 2)
                full = side == 0 and mid == 1
                ks = [ts * k / n_low for k in range(n_low + 1)] + [ts + (1 - ts) * k / n_up for k in range(1, n_up + 1)] if full else None
                ta = ks or [min(ts, tmax(side, a)) * k / n_low for k in range(n_low + 1)]
                tb = ks or [min(ts, tmax(side, b)) * k / n_low for k in range(n_low + 1)]
                A, B = [surf(side, s, a, t) for t in ta], [surf(side, s, b, t) for t in tb]
                for i in range(len(A) - 1):
                    F.poly((A[i], B[i], B[i + 1], A[i + 1]), tiles[light], UP)
                # 博脊：把侧坡上沿和山花之间的缝封住，否则俯视能看穿到地面
                if side == 1 and mid == ts:
                    ga, gb = [S(s * (gx - 0.004), y, 0) for y in (a, b)]
                    ga.z, gb.z = A[-1].z + 0.02 * size.z, B[-1].z + 0.02 * size.z
                    F.poly((A[-1], B[-1], gb, ga), ridge, UP)
                # 檐口立边和檐下
                drop = UP * edge * size.z
                F.poly((A[0], B[0], B[0] - drop, A[0] - drop), ridge if light else tiles[1], out)
                ia, ib = (S(a * q / e, s * q, 0), S(b * q / e, s * q, 0)) if side == 0 else (S(s * q, a * q / e, 0), S(s * q, b * q / e, 0))
                F.poly((A[0] - drop, B[0] - drop, ib, ia), under, DOWN)
    F.poly([S(-q, -q, 0), S(q, -q, 0), S(q, q, 0), S(-q, q, 0)], under, DOWN)

    # 山花（两端的三角墙）
    ups = [ts + (1 - ts) * k / n_up for k in range(n_up + 1)]
    for s in (-1, 1):
        # 上沿直接取屋面上的点，不然会比瓦面高出一条红边
        rim = {sy: [surf(0, sy, s * gx, t) - UP * 0.004 * size.z for t in ups] for sy in (-1, 1)}
        low = [Vector((rim[sy][0].x, rim[sy][0].y, at.z + (z(ts, 0) - 0.03) * size.z)) for sy in (-1, 1)]
        F.poly([low[0]] + rim[-1] + rim[1][-2::-1] + [low[1]], X.VERMILION, (s, 0, 0))

        # 山花外挑部分的底面，不加的话从对侧看会穿
        for sy in (-1, 1):
            out = [surf(0, sy, s * xg, t) - UP * 0.004 * size.z for t in ups]
            for k in range(n_up):
                F.poly([out[k], out[k + 1], rim[sy][k + 1], rim[sy][k]], under, DOWN)

    # 垂脊（山花上沿）和戗脊（到檐角），戗脊末端再向上挑一截
    sink = UP * rh * 0.25
    for sx in (-1, 1):
        for sy in (-1, 1):
            F.sweep([S(sx * (xg - rw / 2 / size.x), sy * hy(t), z(t, 1)) - sink for t in ups], [rw] * len(ups), rh * 1.1, ridge, side=(1, 0, 0))
            ts_ = [ts * k / 4 for k in range(4, -1, -1)]
            pts = [S(sx * hx(t), sy * hy(t), z(t, 1)) - sink for t in ts_]
            pts.append(S(sx * 0.495, sy * 0.495, z(0, 1) + 0.075))
            F.sweep(pts, [rw] * 4 + [rw * 0.95, rw * 0.4], [rh] * 5 + [rh * 0.5], ridge, tip=True)

    # 正脊和两端鸱吻
    zt = z(1, 0) - 0.02
    F.sweep([S(-xg, 0, zt), S(xg, 0, zt)], [rw * 1.35] * 2, rh * 1.5, ridge, side=(0, 1, 0))
    cw, cd, ch = chi
    prof = [(-0.75, 0), (0.45, 0), (0.62, 0.35), (0.40, 0.72), (-0.15, 1.0), (-0.62, 0.92), (-0.12, 0.74), (0.0, 0.5), (-0.75, 0.42)]
    for s in (-1, 1):
        F.slab([(at.x + size.x * (s * xg + s * px * cw), at.z + size.z * (zt + pz * ch)) for px, pz in prof], at.y - cd / 2, at.y + cd / 2, finial)
    F.flush(shade=shade)


def hall_roof():
    m = Model('hall_roof')
    roof(m, (0, 0, 0), (1, 1, 1))
    return m.finish((1, 1, 1), 1400, exact=True)


# ── 殿身 ──
def hall_column():
    m = Model('hall_column')
    fbox(m, (0.94, 0.94), (0.90, 0.90), 0.035, X.STONE, (0, 0, 0))
    tube(m, [(0.44, 0.035), (0.36, 0.07)], 8, X.STONE_LIGHT, caps=(False, True))
    tube(m, [(0.325, 0.07), (0.30, 0.90)], 8, X.VERMILION)
    fbox(m, (0.46, 0.46), (0.66, 0.66), 0.035, X.GOLD, (0, 0, 0.885))
    fbox(m, (0.56, 0.26), (1.0, 0.26), 0.045, X.BRONZE_LIGHT, (0, 0, 0.92))
    fbox(m, (0.26, 0.56), (0.26, 1.0), 0.045, X.BRONZE_LIGHT, (0, 0, 0.92))
    fbox(m, (0.62, 0.62), (0.74, 0.74), 0.035, X.VERMILION_DARK, (0, 0, 0.965))
    return m.finish((1, 1, 1), 120, exact=False)


def hall_wall():
    m = Model('hall_wall')
    F, G = Faces(m), Faces(m)
    h, back, wall = 0.5, 0.06, -0.015
    # 底板：背面、左右平边、顶底
    F.poly([(-h, back, 0), (h, back, 0), (h, back, 1), (-h, back, 1)], X.PLASTER, BACK)
    for s in (-1, 1):
        F.poly([(s * h, wall, 0), (s * h, back, 0), (s * h, back, 1), (s * h, wall, 1)], X.PLASTER, (s, 0, 0))
    F.poly([(-h, wall, 0), (h, wall, 0), (h, back, 0), (-h, back, 0)], X.STONE_DARK, DOWN)
    F.poly([(-h, wall, 1), (h, wall, 1), (h, back, 1), (-h, back, 1)], X.VERMILION_DARK, UP)
    # 灰墙、石脚、窗两侧的墙垛
    F.bar(-h, h, 0, 0.07, -0.05, wall, X.STONE_DARK)
    F.bar(-h, h, 0.07, 0.27, -0.032, wall, X.PLASTER)
    F.bar(-h, h, 0.27, 0.305, -0.05, wall, X.STONE_LIGHT)
    for s in (-1, 1):
        a, b = sorted((s * h, s * 0.41))
        F.poly([(a, wall, 0.3), (b, wall, 0.3), (b, wall, 0.82), (a, wall, 0.82)], X.PLASTER, FRONT)
    # 上部横枋：朱红大枋，暗色垫板，金线，顶枋
    F.bar(-h, h, 0.80, 0.905, -0.052, wall, X.VERMILION)
    F.bar(-h, h, 0.905, 0.93, -0.035, wall, X.GOLD)
    F.bar(-h, h, 0.93, 1.0, -0.06, wall, X.VERMILION)
    # 双扇格子窗
    z0, z1 = 0.305, 0.80
    G.poly([(-0.41, wall, z0), (0.41, wall, z0), (0.41, wall, z1), (-0.41, wall, z1)], PAPER, FRONT)
    for x, w in ((-0.41, 0.05), (0, 0.06), (0.41, 0.05)):
        F.bar(x - w / 2, x + w / 2, z0, z1, -0.045, wall, X.VERMILION)
    for s in (-1, 1):
        a, b = sorted((s * 0.03, s * 0.385))
        F.bar(a, b, z0, z0 + 0.03, -0.04, wall, X.VERMILION, ends=False)
        F.bar(a, b, z1 - 0.03, z1, -0.04, wall, X.VERMILION, ends=False)
        F.bar(a, b, z0 + 0.03, z0 + 0.125, -0.032, wall, X.VERMILION_DARK, ends=False)  # 裙板
        for k in (1, 2):
            x = a + (b - a) * k / 3
            F.bar(x - 0.009, x + 0.009, z0 + 0.12, z1 - 0.03, -0.03, wall, X.VERMILION_DARK)
        for k in (1, 2):
            z = z0 + 0.125 + (z1 - z0 - 0.155) * k / 3
            F.bar(a, b, z - 0.009, z + 0.009, -0.028, wall, X.VERMILION_DARK, ends=False)
    F.flush()
    G.flush(mat='glow')
    return m.finish((1, 0.12, 1), 400, exact=True)


# ── 宫灯（山门也用）──
def add_lantern(m, at, k=1.0):
    at = Vector(at)
    kw = dict(at=at, scale=(k, k, k))
    tube(m, [(0.085, 0.0), (0.05, 0.17), (0.025, 0.27)], 6, X.VERMILION, caps=(True, False), **kw)
    tube(m, [(0.05, 0.25), (0.20, 0.31), (0.25, 0.37)], 6, X.GOLD, caps=(True, True), **kw)
    body = [(0.22, 0.36), (0.31, 0.50), (0.31, 0.78), (0.24, 0.92)]
    tube(m, body, 6, X.LAMP, mat='glow', **kw)
    F = Faces(m)
    for i in range(6):  # 六条骨架，贴着灯身的棱
        a = math.tau * (i + 0.5) / 6
        d, s = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0)) * 0.026
        for (r0, z0), (r1, z1) in zip(body, body[1:]):
            p, q = d * (r0 + 0.03) + UP * z0, d * (r1 + 0.03) + UP * z1
            pi, qi = d * (r0 - 0.03) + UP * z0, d * (r1 - 0.03) + UP * z1
            F.poly((p, q, qi + 2 * s, pi + 2 * s), X.VERMILION, d + s * 20)
            F.poly((p, q, qi - 2 * s, pi - 2 * s), X.VERMILION, d - s * 20)
    # 灯盖：六角攒尖，角向上翘
    rim, mid = [], []
    for i in range(12):
        a, corner = math.tau * i / 12, i % 2 == 1
        r = 0.40 if corner else 0.31
        rim.append(Vector((r * math.cos(a), r * math.sin(a), 0.99 if corner else 0.92)))
        mid.append(Vector((0.11 * math.cos(a), 0.11 * math.sin(a), 1.10)))
    for i in range(12):
        j = (i + 1) % 12
        F.poly((rim[i], rim[j], mid[j], mid[i]), X.VERMILION, UP)
    F.poly(rim, X.VERMILION_DARK, DOWN)
    F.flush(**kw)
    tube(m, [(0.13, 1.09), (0.13, 1.14), (0.035, 1.17), (0.035, 1.28)], 6, X.GOLD, caps=(False, True), **kw)


def lantern():
    m = Model('lantern')
    add_lantern(m, (0, 0, 0))
    return m.finish((0.8, 0.8, 1.3), 400, exact=False)


# ── 山门 ──
def assert_clear(m, half_x, z_max):
    """|X| < half_x 且 Z < z_max 的通道里不能有任何几何体。把每个面裁到通道里，剩下的面积必须为空。"""
    planes = ((Vector((1, 0, 0)), half_x), (Vector((-1, 0, 0)), half_x), (UP, z_max))
    for mat, bm in m.parts.items():
        for f in bm.faces:
            pts = [v.co.copy() for v in f.verts]
            for n, d in planes:
                out = []
                for a, b in zip(pts, pts[1:] + pts[:1]):
                    da, db = a.dot(n) - d, b.dot(n) - d
                    if da < 0:
                        out.append(a)
                    if da * db < 0:
                        out.append(a.lerp(b, da / (da - db)))
                pts = out
                if not pts:
                    break
            assert not pts, f'{m.name} 的 {mat} 有面挡住出怪通道：{[tuple(round(c, 2) for c in p) for p in pts]}'


def bracket(m, x, z, h, reach):
    """一朵简化斗拱：坐斗 + 出跳拱 + 横拱。"""
    fbox(m, (0.26, 0.3), (0.42, 0.46), h * 0.35, X.GOLD, (x, 0, z))
    # 顶面略伸进屋顶底板，不留缝；两个方向的拱错开高度，避免共面闪烁
    fbox(m, (0.2, reach * 0.5), (0.2, reach), h * 0.68, X.BRONZE_LIGHT, (x, 0, z + h * 0.35))
    fbox(m, (0.45, 0.34), (0.95, 0.34), h * 0.62, JADE_DIM, (x, 0, z + h * 0.42))


def gate():
    m = Model('gate')
    cx = 9.1
    for s in (-1, 1):
        x = s * cx
        m.box((1.16, 2.4, 0.3), X.STONE_DARK, at=(x, 0, 0))
        fbox(m, (1.06, 2.2), (0.96, 2.05), 0.22, X.STONE, (x, 0, 0.3))
        tube(m, [(0.52, 0.5), (0.58, 0.68), (0.46, 0.9)], 8, X.STONE_LIGHT, caps=(False, True), at=(x, 0, 0))
        tube(m, [(0.40, 0.85), (0.36, 8.0)], 8, X.VERMILION, at=(x, 0, 0))
        tube(m, [(0.44, 6.55), (0.44, 6.8)], 8, X.GOLD, caps=(True, True), at=(x, 0, 0))
        for sy in (-1, 1):  # 前后戗柱
            m.box((0.5, 0.42, 0.28), X.STONE_LIGHT, at=(x, sy * 0.84, 0.5))
            strut(m, (x, sy * 0.86, 0.7), (x, sy * 0.15, 5.4), 0.2, 0.17, 6, X.VERMILION_DARK)
            fbox(m, (0.42, 0.42), (0.34, 0.5), 0.3, X.GOLD, (x, sy * 0.36, 4.55))
    # 主额枋：上下两道，中间青绿花板
    m.box((18.9, 0.56, 0.56), X.VERMILION, at=(0, 0, 7.12))
    m.box((18.3, 0.3, 0.26), JADE_DIM, at=(0, 0, 7.68))
    for x in (-8.3, -4.35, 4.35, 8.3):
        m.box((0.34, 0.64, 0.62), X.GOLD, at=(x, 0, 7.09))
    # 雀替：柱与枋交角的斜撑（最低点高于 5.8）
    F = Faces(m)
    for s in (-1, 1):
        F.slab([(s * 8.75, 7.12), (s * 8.75, 6.1), (s * 8.5, 6.1), (s * 8.2, 6.6), (s * 7.5, 6.85), (s * 7.2, 7.12)], -0.12, 0.12, JADE_DIM)
    F.flush()
    # 两侧平枋、斗拱、矮顶
    for s in (-1, 1):
        m.box((5.9, 0.66, 0.16), X.VERMILION, at=(s * 6.45, 0, 7.92))
        for x in (4.7, 6.45, 8.2):
            bracket(m, s * x, 8.06, 0.46, 1.3)
        roof(m, (s * 6.75, 0, 8.46), (5.9, 2.2, 1.45), cols=((9, 3), (3, 1)), rows=(2, 2), lift=0.36, xg=0.36, ts=0.42, bow=0.02,
             top=0.72, edge=0.08, rw=0.17, rh=0.15, chi=(0.055, 0.2, 0.36), under=X.VERMILION_DARK)
    # 中间高起的一段：两根短柱、背板、上枋、斗拱、高顶
    for s in (-1, 1):
        m.box((0.42, 0.5, 1.6), X.VERMILION, at=(s * 3.3, 0, 7.66))
    m.box((6.2, 0.24, 1.3), X.VERMILION_DARK, at=(0, 0, 7.7))
    m.box((7.4, 0.62, 0.24), X.VERMILION, at=(0, 0, 8.96))
    for x in (-3.0, -1.5, 0, 1.5, 3.0):
        bracket(m, x, 9.18, 0.44, 1.3)
    roof(m, (0, 0, 9.56), (8.8, 2.32, 1.44), cols=((15, 3), (3, 1)), rows=(2, 2), lift=0.38, xg=0.36, ts=0.42, bow=0.02,
         top=0.72, edge=0.08, rw=0.2, rh=0.17, chi=(0.05, 0.24, 0.3), under=X.VERMILION_DARK)
    # 匾额：略向前倾
    tilt = Matrix.Translation((0, -0.62, 8.36)) @ Matrix.Rotation(math.radians(8), 4, 'X')
    P = Faces(m)
    P.frame(4.1, 1.8 - 0.1, 0.25, -0.10, -0.04, 0.12, X.GOLD)
    P.poly([(-2.05, 0.12, -0.85), (2.05, 0.12, -0.85), (2.05, 0.12, 0.85), (-2.05, 0.12, 0.85)], X.VERMILION_DARK, BACK)
    for polys in P.bag.values():
        for p in polys:
            p[:] = [tilt @ v for v in p]
    P.flush()
    quad = [tilt @ Vector(v) for v in ((-1.8, -0.04, -0.65), (1.8, -0.04, -0.65), (1.8, -0.04, 0.65), (-1.8, -0.04, 0.65))]
    m.mesh(quad, [(0, 1, 2, 3)], BOARD, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)], mat='face')
    for x in (-6.3, -2.4, 2.4, 6.3):
        add_lantern(m, (x, 0, 5.88), 0.98)
    # 去掉压在下层构件上、永远看不到的底面
    bm = m.parts['body']
    bm.normal_update()
    for f in [f for f in bm.faces if f.normal.z < -0.99 and (f.calc_center_median().z < 0.6 or 7.65 < f.calc_center_median().z < 7.71)]:
        bm.faces.remove(f)
    assert_clear(m, 8.5, 5.8)
    return m.finish((19.4, 2.4, 11), 4200, exact=False)


# ── 旌旗、匾额 ──
def banner():
    m = Model('banner')
    px = -0.64  # 旗杆在左，旗面不被杆子挡住
    m.box((0.6, 0.6, 0.22), X.STONE_DARK, at=(px, 0, 0))
    fbox(m, (0.5, 0.5), (0.4, 0.4), 0.28, X.STONE_LIGHT, (px, 0, 0.22))
    tube(m, [(0.085, 0.45), (0.06, 6.7)], 6, X.VERMILION, at=(px, 0, 0))
    for z in (0.5, 5.2):
        tube(m, [(0.12, z), (0.12, z + 0.14)], 6, X.GOLD, caps=(True, True), at=(px, 0, 0))
    # 杆头：葫芦形
    m.lathe([(0.07, 6.62), (0.15, 6.72), (0.08, 6.82), (0.12, 6.92), (0.01, 7.18)], X.GOLD, at=(px, 0, 0), seg=6)
    # 横杆和两端金箍、斜撑
    m.box((1.62, 0.1, 0.12), X.VERMILION, at=(0.13, 0, 6.32))
    for x in (0.9,):
        m.box((0.1, 0.17, 0.2), X.GOLD, at=(x, 0, 6.28))
    m.box((0.2, 0.2, 0.22), X.GOLD, at=(px, 0, 6.27))
    m.box((1.34, 0.06, 0.2), X.GOLD, at=(0.18, 0, 6.12))  # 旗头金边，把深色旗面和夜色隔开
    # 旗面：4×16 网格，下缘燕尾；UV 按实际位置取，文字不会变形
    w, h, nx, ny, x0, zt = 1.3, 4.6, 4, 16, -0.47, 6.33
    for s in (-1, 1):
        verts, uvs = [], []
        for j in range(ny + 1):
            for i in range(nx + 1):
                a = i / nx
                bottom = 0.55 * (1 - abs(2 * a - 1))
                d = (h - bottom) * j / ny
                verts.append((x0 + w * a, s * 0.003, zt - d))
                uvs.append((a if s < 0 else 1 - a, 1 - d / h))
        faces = []
        for j in range(ny):
            for i in range(nx):
                k = j * (nx + 1) + i
                f = (k, k + nx + 1, k + nx + 2, k + 1)
                faces.append(f if s < 0 else f[::-1])
        m.mesh(verts, faces, FLAG, uvs=uvs, mat='face')
    return m.finish((1.9, 0.6, 7.2), 700, exact=False)


def plaque():
    m = Model('plaque')
    F = Faces(m)
    F.frame(2.88, 1.28, 0.13, -0.06, -0.10, 0.12, X.VERMILION, cz=0.7)
    F.frame(2.62, 1.02, 0.12, -0.15, -0.07, -0.06, X.GOLD, cz=0.7)
    F.poly([(-1.44, 0.12, 0.06), (1.44, 0.12, 0.06), (1.44, 0.12, 1.34), (-1.44, 0.12, 1.34)], X.VERMILION_DARK, BACK)
    # 四角金包角
    for sx in (-1, 1):
        for cz, sz in ((0.0, 1), (1.4, -1)):
            p = [(sx * 1.5, cz), (sx * 1.16, cz), (sx * 1.24, cz + sz * 0.14), (sx * 1.36, cz + sz * 0.26), (sx * 1.5, cz + sz * 0.34)]
            F.slab(p, -0.13, 0.15, X.GOLD)
    F.flush()
    hw, hh, y = 1.19, 0.39, -0.07
    m.mesh([(-hw, y, 0.7 - hh), (hw, y, 0.7 - hh), (hw, y, 0.7 + hh), (-hw, y, 0.7 + hh)], [(0, 1, 2, 3)], BOARD,
           uvs=[(0, 0), (1, 0), (1, 1), (0, 1)], mat='face')
    return m.finish((3.0, 0.3, 1.4), 200, exact=False)


if __name__ == '__main__':
    X.run({f.__name__: f for f in (hall_roof, hall_column, hall_wall, gate, lantern, banner, plaque)})
