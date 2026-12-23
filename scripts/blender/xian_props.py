"""修仙主题道具：石狮、大香炉、倒塌的石碑、断石栏、石灯笼。运行方式见 xian_lib.py。"""
import math
import os
import random
import sys

import bmesh
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from xian_lib import *  # noqa: E402,F403


# ── 辅助 ──
def put(m, bm, color, **kw):
    """封闭网格统一把法线翻到外侧、切成三角形再并入模型。

    必须在这里切：并入后的面没有法线，finish() 切凹多边形时会把缺口填平，还会切出朝反的三角形。
    """
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.normal_update()
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    return m.add(bm, color, **kw)


def merge(dst, src, mat):
    """把另一个 Model 整体变换后并进 dst，保留颜色。"""
    for k, bm in src.parts.items():
        d = dst.parts[k]
        sc, dc = bm.loops.layers.float_color['Col'], d.loops.layers.float_color['Col']
        vmap = {v: d.verts.new(mat @ v.co) for v in bm.verts}
        for f in bm.faces:
            nf = d.faces.new([vmap[v] for v in f.verts])
            nf.smooth = f.smooth
            for a, b in zip(f.loops, nf.loops):
                b[dc] = a[sc]
        bm.free()


def tube(m, path, radii, color, seg=8, **kw):
    """沿路径放样。radii：每个点一个 (横向半径, 另一方向半径)。路径不能和 X 轴平行。"""
    path = [Vector(p) for p in path]
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        s = (Vector((1, 0, 0)) - t * t.x).normalized()
        u = t.cross(s)
        rx, ry = radii[i]
        rings.append([bm.verts.new(p + s * rx * math.cos(math.tau * (k + .5) / seg) + u * ry * math.sin(math.tau * (k + .5) / seg)) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            bm.faces.new((a[k], a[j], b[j], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    return put(m, bm, color, **kw)


def prism(m, outline, h, color, top=1.0, **kw):
    """平面轮廓（逆时针）沿 Z 拉伸 h；top 是顶面相对底面的缩放，做倒角感。"""
    bm = bmesh.new()
    a = [bm.verts.new((x, y, 0)) for x, y in outline]
    b = [bm.verts.new((x * top, y * top, h)) for x, y in outline]
    n = len(a)
    for i in range(n):
        bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(a[::-1])
    bm.faces.new(b)
    return put(m, bm, color, **kw)


def ribbon(m, pts, w, h, color, mat='glow', **kw):
    """平面折线拉成有宽度的凸线（只要顶面和侧面，底面贴在石头上不可见）。"""
    pts = [Vector((*p, 0)) for p in pts]
    bm = bmesh.new()
    rows = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        n = Vector((-t.y, t.x, 0)) * w / 2
        up = Vector((0, 0, h))
        rows.append([bm.verts.new(p + n), bm.verts.new(p + n * .8 + up), bm.verts.new(p - n * .8 + up), bm.verts.new(p - n)])
    for a, b in zip(rows, rows[1:]):
        for k in range(3):
            bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
    bm.normal_update()
    if sum(f.normal.z for f in bm.faces) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    return m.add(bm, color, mat=mat, **kw)


def rock(m, size, color, at, seed, **kw):
    """碎石：抖动过的二十面体，底部压平到地面。at 是底面中心。"""
    rnd = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1)
    for v in bm.verts:
        v.co *= rnd.uniform(.78, 1.12)
        v.co = Vector((v.co.x * size[0] / 2, v.co.y * size[1] / 2, max(0, (v.co.z * .5 + .42) * size[2])))
    return put(m, bm, color, at=at, rot=(0, 0, rnd.uniform(0, 6)), shade=.25, **kw)


def moss(m, size, at, seed):
    """贴地的一片青苔：边缘不规则的薄片。at 是底面中心。"""
    rnd = random.Random(seed)
    o = []
    for i in range(10):
        a, k = math.tau * i / 10, rnd.uniform(.72, 1.0)
        o.append((k * math.cos(a) * size[0] / 2, k * math.sin(a) * size[1] / 2))
    prism(m, o, .035, MOSS, top=.82, at=at)


def spiral(cx, cy, r0, r1, a0, turns, n):
    return [(cx + (r0 + (r1 - r0) * i / n) * math.cos(a0 + turns * math.tau * i / n),
             cy + (r0 + (r1 - r0) * i / n) * math.sin(a0 + turns * math.tau * i / n)) for i in range(n + 1)]


# ── 石狮 ──
def curl(m, p, n, r, color):
    """一颗螺髻：朝法线 n 鼓起的五边形小丘。"""
    q = Vector((0, 0, 1)).rotation_difference(Vector(n).normalized())
    bm = bmesh.new()
    rings = [[bm.verts.new((rr * r * math.cos(math.tau * i / 5 + z), rr * r * math.sin(math.tau * i / 5 + z), z * r)) for i in range(5)]
             for rr, z in ((1, -.3), (.92, .45), (.42, .85))]
    for a, b in zip(rings, rings[1:]):
        for i in range(5):
            bm.faces.new((a[i], a[(i + 1) % 5], b[(i + 1) % 5], b[i]))
    bm.faces.new(rings[-1])
    bm.transform(Matrix.Translation(p) @ q.to_matrix().to_4x4())
    m.add(bm, color, shade=.3)


def lion():
    m = Model('lion')
    # 须弥座
    m.box((2.2, 4.6, .16), STONE_DARK)
    m.box((2.04, 4.44, .1), STONE, at=(0, 0, .16))
    m.box((1.84, 4.24, .18), STONE_DARK, at=(0, 0, .26))
    for y in (-1.95, -.65, .65, 1.95):
        m.box((1.92, .22, .18), STONE, at=(0, y, .26))
    m.box((2.12, 4.52, .14), STONE, at=(0, 0, .44), bevel=.03)
    z0 = .58

    L = Model('l')
    C, D = STONE_LIGHT, STONE_DARK
    # 躯干、后腿、前腿
    tube(L, [(0, .42, .22), (0, .22, .5), (0, -.25, .82), (0, -.6, 1.02), (0, -.78, 1.3)],
         [(.34, .2), (.52, .42), (.5, .42), (.5, .42), (.4, .34)], C, seg=10, shade=.35)
    L.ball(.5, C, at=(0, -.72, .78), sub=1, scale=(.92, .72, 1.0), shade=.2)
    for s in (-1, 1):
        L.ball(.46, C, at=(s * .5, .05, .38), sub=2, scale=(.62, 1.05, .92), shade=.35)
        L.box((.34, .5, .2), C, at=(s * .58, -.42, 0), bevel=.06, shade=.2)
    tube(L, [(-.4, -.8, .85), (-.42, -.98, .5), (-.42, -1.02, .12)], [(.2, .2), (.16, .16), (.17, .17)], C, seg=7, shade=.25)
    L.box((.42, .46, .2), C, at=(-.42, -1.14, 0), bevel=.06)
    # 右爪踩绣球
    L.ball(.3, VERMILION, at=(.46, -1.2, .29), sub=2)
    for rot in ((0, 0, 0), (0, math.pi / 2, .5)):
        L.cyl(.325, .325, .07, GOLD, at=(.46, -1.2, .255) if not rot[1] else (.46 - .035 * math.cos(.5), -1.2 - .035 * math.sin(.5), .29), seg=12, rot=rot)
    tube(L, [(.4, -.75, .95), (.48, -1.05, .82), (.47, -1.16, .62)], [(.2, .2), (.17, .17), (.17, .15)], C, seg=7, shade=.2)
    L.box((.4, .42, .16), C, at=(.46, -1.24, .55), bevel=.05, rot=(.25, 0, 0))

    # 项圈和铃铛
    L.cyl(.55, .5, .12, VERMILION, at=(0, -.76, .98), seg=12, rot=(.35, 0, 0))
    L.ball(.13, GOLD, at=(0, -1.27, .82), sub=1)

    # 头（局部坐标：前方是 -Y）
    H = Model('h')
    H.ball(.5, C, sub=2, scale=(1.0, .9, .84))
    H.box((.66, .42, .2), C, at=(0, -.5, -.06), bevel=.07)          # 上唇
    H.box((.5, .36, .1), VERMILION_DARK, at=(0, -.46, -.15))         # 口
    H.box((.56, .36, .14), C, at=(0, -.44, -.28), bevel=.05)         # 下颌
    H.box((.3, .2, .15), STONE_DARK, at=(0, -.63, .08), bevel=.05)   # 鼻
    H.box((.2, .3, .14), C, at=(0, -.42, .13))            # 鼻梁
    for s in (-1, 1):
        H.ball(.14, GOLD, at=(s * .25, -.42, .17), sub=1)
        H.box((.09, .09, .13), TILE, at=(s * .26, -.545, .15), rot=(-.5, 0, 0))
        H.box((.34, .13, .1), C, at=(s * .27, -.36, .29), rot=(0, s * -.3, s * .2))  # 眉
        H.cyl(.13, .02, .24, C, at=(s * .5, -.12, .28), seg=5, rot=(0, s * .8, 0))
    # 卷鬃：绕着脸一圈一圈往后排
    for th, n, r, lim in ((76, 11, .17, 128), (102, 10, .18, 128), (128, 7, .19, 130)):
        for i in range(n):
            a = math.radians(-lim + 2 * lim * (i + .5) / n)
            t = math.radians(th)
            d = Vector((math.sin(t) * math.sin(a), -math.cos(t), math.sin(t) * math.cos(a)))
            curl(H, (d.x * .53, d.y * .48, d.z * .44), d, r, D)
    merge(L, H, Matrix.Translation((0, -.92, 1.27)) @ Matrix.Rotation(-.38, 4, 'X'))
    # 颈后披鬃
    for y, z, n, w, r in ((-.42, 1.33, 4, .36, .23), (-.21, 1.23, 3, .28, .19), (-.04, 1.12, 2, .13, .18), (.12, 1.0, 1, 0, .18)):
        for i in range(n):
            x = w * (2 * i / (n - 1) - 1) if n > 1 else 0
            curl(L, (x, y, z - x * x * 1.1), (x * 1.6, .5, .85), r, D)
    # 上翘的卷尾
    tube(L, [(0, .4, .3), (0, .66, .5), (0, .68, .85), (0, .5, 1.1)], [(.14, .14), (.2, .2), (.25, .23), (.07, .07)], D, seg=6)
    for s in (-1, 1):
        tube(L, [(s * .08, .6, .5), (s * .26, .66, .72), (s * .3, .56, .98)], [(.1, .1), (.13, .11), (.03, .03)], D, seg=5)
    merge(m, L, Matrix.Translation((0, -.52, z0)) @ Matrix.Scale(.95, 4))

    # 后半座：第二级台座和矮石栏
    m.box((1.8, 1.5, .16), STONE_LIGHT, at=(0, 1.4, z0))
    z1 = z0 + .16
    moss(m, (.56, .46), (.45, 1.74, z1), 12)
    for x, y in ((-.76, .8), (.76, .8), (-.76, 2.0), (.76, 2.0), (0, 2.0)):
        m.box((.22, .22, .5), STONE, at=(x, y, z1))
        m.lathe([(.08, 0), (.14, .08), (.1, .2), (0, .27)], STONE_LIGHT, at=(x, y, z1 + .5), seg=6)
    for x in (-.76, .76):
        m.box((.1, 1.0, .24), STONE_DARK, at=(x, 1.4, z1))
        m.box((.15, 1.0, .1), STONE_LIGHT, at=(x, 1.4, z1 + .32))
    for x in (-.38, .38):
        m.box((.54, .1, .24), STONE_DARK, at=(x, 2.0, z1))
        m.box((.54, .15, .1), STONE_LIGHT, at=(x, 2.0, z1 + .32))
    return m.finish((2.2, 4.6, 2.4), 2600)


# ── 大香炉 ──
def censer():
    m = Model('censer')
    m.box((2.2, 4.6, .16), STONE_DARK, bevel=.03)
    m.box((2.0, 4.4, .14), STONE, at=(0, 0, .16), bevel=.03)
    m.cyl(1.0, .94, .14, STONE_LIGHT, at=(0, 0, .3), seg=8, rot=(0, 0, math.pi / 8))
    z = .44
    # 三足
    for a in (-90, 30, 150):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        tube(m, [(c * .77, s * .77, z - .07), (c * .66, s * .66, z + .16), (c * .6, s * .6, z + .36), (c * .58, s * .58, z + .62)],
             [(.13, .13), (.09, .09), (.15, .15), (.22, .22)], BRONZE, seg=7, shade=.3)
    # 炉身：外壁向上，翻过口沿再向下到炉灰
    m.lathe([(.3, .32), (.62, .42), (.8, .62), (.82, .8)], BRONZE, at=(0, 0, z), seg=18, shade=.45)
    m.lathe([(.82, .76), (.87, .78), (.87, .88), (.82, .9)], GOLD, at=(0, 0, z), seg=18)
    m.lathe([(.8, .88), (.74, 1.02), (.76, 1.1)], BRONZE, at=(0, 0, z), seg=18)
    m.lathe([(.76, 1.08), (.94, 1.12), (.94, 1.22), (.74, 1.22), (.72, 1.12)], BRONZE_LIGHT, at=(0, 0, z), seg=18)
    m.lathe([(.73, 1.1), (.45, 1.17), (0, 1.2)], PLASTER, at=(0, 0, z), seg=12)
    # 炉腹的兽面凸块
    for i in range(6):
        a = math.tau * i / 6 + math.pi / 6
        m.box((.24, .1, .2), BRONZE_LIGHT, at=(math.sin(a) * .82, -math.cos(a) * .82, z + .52), rot=(0, 0, a), bevel=.03)
    # 双耳
    for s in (-1, 1):
        x = s * .86
        for y in (-.24, .24):
            m.box((.13, .13, .42), BRONZE_LIGHT, at=(x, y, z + 1.18), rot=(0, s * .14, 0))
        m.box((.15, .64, .14), GOLD, at=(x + s * .06, 0, z + 1.56), bevel=.03, rot=(0, s * .14, 0))
    # 三炷香
    for x, y, h in ((-.22, .06, .5), (0, -.04, .62), (.22, .06, .5)):
        m.cyl(.04, .035, h, VERMILION, at=(x, y, z + 1.17), seg=5)
        m.ball(.065, EMBER, at=(x, y, z + 1.17 + h + .02), mat='glow')
    # 前后供案
    for s in (-1, 1):
        y = s * 1.68
        m.box((1.5, .62, .1), VERMILION, at=(0, y, .8), bevel=.02)
        m.box((1.3, .44, .12), VERMILION_DARK, at=(0, y, .68))
        for e in (-1, 1):
            m.box((.1, .62, .14), VERMILION, at=(e * .75, y, .86), rot=(0, e * .5, 0))
            for f in (-1, 1):
                m.box((.12, .12, .4), VERMILION_DARK, at=(e * .56, y + f * .18, .3))
            # 烛台
            m.lathe([(.13, 0), (.05, .06), (.05, .16), (.13, .22), (.13, .25)], GOLD, at=(e * .46, y, .9), seg=7)
            m.cyl(.06, .055, .22, PLASTER, at=(e * .46, y, 1.15), seg=6)
            m.lathe([(.03, 0), (.075, .08), (0, .24)], LAMP, at=(e * .46, y, 1.37), seg=6, mat='glow')
        # 果盘
        m.lathe([(.1, 0), (.08, .06), (.24, .12), (.24, .15)], BRONZE_LIGHT, at=(0, y, .9), seg=9)
        for a in (0, 1, 2):
            m.ball(.1, EMBER, at=(.1 * math.cos(a * 2.09), y + .1 * math.sin(a * 2.09), 1.12), sub=1)
        m.ball(.1, EMBER, at=(0, y, 1.25), sub=1)
    return m.finish((2.2, 4.6, 2.4), 2600)


# ── 倒塌的石碑 ──
def stele():
    m = Model('stele')
    # 碎裂的铺地石座，撑满占地
    m.box((2.6, 5.6, .1), STONE_DARK)
    slabs = [
        ([(-1.26, -2.76), (.1, -2.76), (-.12, -1.2), (-1.26, -1.32)], STONE),
        ([(.18, -2.76), (1.26, -2.76), (1.26, -1.0), (-.04, -1.2)], TILE_LIGHT),
        ([(-1.26, -1.24), (-.08, -1.12), (.1, .5), (-1.26, .3)], TILE_LIGHT),
        ([(0, -1.12), (1.26, -.92), (1.26, .72), (.18, .5)], STONE),
        ([(-1.26, .38), (.1, .58), (1.26, .8), (1.26, 2.76), (-1.26, 2.76)], STONE),
    ]
    for o, c in slabs:
        prism(m, o, .1, c, at=(0, 0, .09))
    z = .19
    # 碑座：崩掉一角
    base = [(-1.12, -.62), (.75, -.62), (.95, -.3), (1.12, -.22), (1.12, .62), (-1.12, .62)]
    prism(m, base, .3, STONE_DARK, at=(0, 1.95, z))
    prism(m, base, .2, STONE_LIGHT, top=.93, at=(0, 1.95, z + .3))
    z1 = z + .5
    # 下半截：立着，略歪，断口参差。局部 XY 是碑面，Z 是厚度
    S = Model('s')
    prism(S, [(-.78, 0), (.78, 0), (.78, .62), (.5, .78), (.3, .7), (.02, 1.08), (-.25, 1.0), (-.5, 1.34), (-.78, 1.22)], .4, STONE_LIGHT)
    ribbon(S, [(-.55, .12), (-.55, 1.0)], .07, .03, JADE, at=(0, 0, .4))
    ribbon(S, [(0, .16), (.26, .5), (0, .86), (-.26, .5), (0, .16)], .08, .03, JADE, at=(0, 0, .4))
    prism(S, [(0, .38), (.09, .5), (0, .62), (-.09, .5)], .03, JADE, mat='glow', at=(0, 0, .4))
    ribbon(S, [(.55, .12), (.55, .55)], .07, .03, JADE, at=(0, 0, .4))
    merge(m, S, Matrix.Translation((0, 2.3, z1 - .07)) @ Matrix.Rotation(.08, 4, 'Y') @ Matrix.Rotation(math.radians(82), 4, 'X'))
    # 上半截：碑额朝 -Y 倒下，断口压在碑座前沿上（前沿 y=1.33），碑额着地
    T = Model('t')
    slab = [(-.78, 0), (-.5, .16), (-.24, -.1), (.04, .02), (.3, -.28), (.52, -.2), (.78, -.34), (.78, -3.1), (-.78, -3.1)]
    prism(T, slab[::-1], .38, STONE_LIGHT)
    # 碑额：云头轮廓，比碑身宽一圈、厚一点
    head = [(-.92, -3.05)]
    for cx, cy, r, a0, a1, n in ((-.66, -3.4, .3, 150, 262, 4), (0, -3.55, .58, 205, 335, 7), (.66, -3.4, .3, 278, 390, 4)):
        head += [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
    head += [(.92, -3.05)]
    prism(T, head, .48, STONE, at=(0, 0, -.05))
    # 灵纹：边线、中脉、两侧的回旋
    f = .38
    ribbon(T, [(0, -.12), (0, -2.93)], .09, .03, JADE, at=(0, 0, f))
    for s in (-1, 1):
        ribbon(T, [(s * .66, -.46), (s * .66, -2.93)], .06, .03, JADE, at=(0, 0, f))
        for y in (-.72, -1.82):  # 从中脉左右对称卷出的云气
            ribbon(T, [(s * .02, y), (s * .22, y + .1), (s * .42, y + .02), (s * .48, y - .2), (s * .36, y - .36), (s * .2, y - .3), (s * .22, y - .16)], .07, .03, JADE, at=(0, 0, f))
    ribbon(T, spiral(0, -3.56, .26, .26, 0, 1, 12), .08, .03, JADE, at=(0, 0, .43))
    prism(T, [(0, -3.68), (.1, -3.56), (0, -3.44), (-.1, -3.56)], .03, JADE, mat='glow', at=(0, 0, .43))
    for s in (-1, 1):
        prism(T, [(s * .56, -3.55), (s * .56 + .1, -3.4), (s * .56, -3.25), (s * .56 - .1, -3.4)], .03, JADE, mat='glow', at=(0, 0, .43))
    merge(m, T, Matrix.Translation((.06, 1.66, z1 + .035)) @ Matrix.Rotation(-.1, 4, 'Z') @ Matrix.Rotation(math.radians(7.6), 4, 'X'))
    # 碎石和青苔
    for i, (x, y, w, d, h, c) in enumerate((
            (-.98, .95, .4, .5, .4, STONE_LIGHT), (.98, .72, .42, .46, .34, STONE), (1.04, -.1, .32, .36, .26, STONE_LIGHT),
            (-1.04, -.5, .34, .3, .22, STONE_LIGHT), (-1.0, -2.35, .4, .5, .4, STONE_LIGHT), (.98, -2.3, .42, .5, .5, STONE_LIGHT),
            (1.03, 1.3, .42, .4, .34, STONE_LIGHT), (-1.06, -1.6, .26, .26, .18, STONE_DARK), (.62, -2.58, .26, .24, .18, STONE_DARK))):
        rock(m, (w, d, h), c, (x, y, z - .02), i + 3)
    for i, (x, y, w, d) in enumerate(((-.94, .3, .5, .6), (.92, -1.1, .5, .6), (-.75, -1.95, .5, .5))):
        moss(m, (w * 1.2, d * 1.2), (x, y, z), i + 40)
    return m.finish((2.6, 5.6, 2.2), 1800)


# ── 断石栏 ──
def railing():
    m = Model('railing')
    m.box((4.0, .9, .14), STONE_DARK, bevel=.03)
    m.box((3.9, .56, .1), STONE, at=(0, 0, .14))
    z = .24
    px = (-1.74, 0, 1.74)
    for x in px:
        m.box((.32, .36, .56), STONE_LIGHT, at=(x, 0, z), bevel=.03, shade=.25)
        m.box((.38, .42, .06), STONE, at=(x, 0, z + .56))
        m.lathe([(.12, 0), (.19, .1), (.17, .2), (0, .33)], STONE_LIGHT, at=(x, 0, z + .62), seg=8)
    # 完整的一块：地伏板、净瓶、寻杖
    cx, w = -.87, 1.42
    m.box((w, .16, .3), TILE_LIGHT, at=(cx, 0, z))
    for s in (-1, 1):
        m.box((w - .3, .05, .17), STONE_LIGHT, at=(cx, s * .085, z + .07))
    for dx in (-.42, 0, .42):
        m.lathe([(.05, 0), (.09, .06), (.05, .14)], STONE_LIGHT, at=(cx + dx, 0, z + .3), seg=6)
    m.box((w, .22, .13), STONE_LIGHT, at=(cx, 0, z + .42), bevel=.03)
    # 断裂的一块：竖直面上的参差轮廓
    up = (math.pi / 2, 0, 0)
    prism(m, [(.16, 0), (1.58, 0), (1.58, .3), (1.42, .28), (1.3, .13), (1.12, .16), (.98, .03), (.76, .06), (.66, .2), (.52, .2), (.46, .3), (.16, .3)], .16, TILE_LIGHT, at=(0, .08, z), rot=up)
    prism(m, [(.16, .42), (.46, .42), (.4, .47), (.5, .5), (.44, .55), (.16, .55)], .22, STONE_LIGHT, at=(0, .11, z), rot=up)
    prism(m, [(1.42, .42), (1.58, .42), (1.58, .55), (1.4, .55), (1.46, .49)], .22, STONE_LIGHT, at=(0, .11, z), rot=up)
    m.lathe([(.05, 0), (.09, .06), (.05, .14)], STONE_LIGHT, at=(.32, 0, z + .3), seg=6)
    prism(m, [(.24, .07), (.62, .07), (.54, .13), (.46, .15), (.42, .24), (.24, .24)], .22, STONE_LIGHT, at=(0, .11, z), rot=up)  # 残留的雕花
    # 掉下来的寻杖和碎石
    m.box((.58, .19, .14), STONE_LIGHT, at=(1.0, -.24, .2), bevel=.03, rot=(0, .06, .28))
    prism(m, [(-.2, -.12), (.16, -.14), (.24, .02), (.06, .06), (0, .15), (-.18, .1)], .14, TILE_LIGHT, at=(.98, .22, .2), rot=(.2, 0, .3))
    rock(m, (.3, .26, .2), STONE, (.5, -.28, .14), 5)
    rock(m, (.24, .2, .16), STONE_LIGHT, (1.42, -.29, .14), 6)
    moss(m, (.62, .24), (-1.28, -.18, z), 9)
    moss(m, (.7, .22), (-.42, .17, z), 10)
    return m.finish((4.0, .9, 1.2), 1200)


# ── 石灯笼 ──
def hex_roof(m, rings, color, **kw):
    """六角翘檐顶。rings：[(角半径, 边中点半径, 角高, 边中点高), …] 从檐底到顶。"""
    bm = bmesh.new()
    rs = []
    for rc, re, zc, ze in rings:
        rs.append([bm.verts.new(((rc if i % 2 == 0 else re) * math.cos(math.tau * i / 12), (rc if i % 2 == 0 else re) * math.sin(math.tau * i / 12), zc if i % 2 == 0 else ze)) for i in range(12)])
    for a, b in zip(rs, rs[1:]):
        for i in range(12):
            bm.faces.new((a[i], a[(i + 1) % 12], b[(i + 1) % 12], b[i]))
    bm.faces.new(rs[0][::-1])
    bm.faces.new(rs[-1])
    return put(m, bm, color, **kw)


def stone_lantern():
    m = Model('stone_lantern')
    m.lathe([(.45, 0), (.45, .14), (.38, .18), (.36, .28), (.22, .34)], STONE_DARK, seg=6)
    m.lathe([(.17, .3), (.14, .7), (.14, .9), (.18, 1.1)], STONE, seg=6, shade=.2)
    m.lathe([(.2, .72), (.2, .82)], STONE_LIGHT, seg=6)
    m.lathe([(.18, 1.06), (.4, 1.26), (.42, 1.38), (.36, 1.42)], STONE_LIGHT, seg=6, shade=.3)
    # 灯室：发光芯 + 六根角柱 + 上下框
    m.lathe([(.28, 1.42), (.26, 2.06)], LAMP, seg=6, mat='glow')
    m.lathe([(.33, 1.4), (.33, 1.47)], STONE_DARK, seg=6)
    for i in range(6):
        a = math.tau * i / 6
        m.box((.07, .07, .62), STONE_DARK, at=(.29 * math.cos(a), .29 * math.sin(a), 1.43), rot=(0, 0, a))
    hex_roof(m, [(.36, .28, 2.04, 2.04), (.45, .345, 2.16, 2.08), (.45, .345, 2.21, 2.14), (.27, .22, 2.27, 2.25), (.11, .095, 2.48, 2.48)], TILE_LIGHT)
    for i in range(6):
        a = math.tau * i / 6
        c, s = math.cos(a), math.sin(a)
        bm = bmesh.new()
        n = Vector((-s, c, 0)) * .025
        pts = [Vector((c * r, s * r, z)) for r, z in ((.45, 2.21), (.27, 2.27), (.11, 2.48))]
        sink = Vector((0, 0, .03))  # 两侧埋进瓦面，不留缝
        rows = [(bm.verts.new(p - n - sink), bm.verts.new(p + Vector((0, 0, .045))), bm.verts.new(p + n - sink)) for p in pts]
        for p, q in zip(rows, rows[1:]):
            bm.faces.new((p[0], q[0], q[1], p[1]))
            bm.faces.new((p[1], q[1], q[2], p[2]))
        bm.faces.new(rows[0])
        bm.normal_update()
        if sum(f.normal.z for f in bm.faces) < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        m.add(bm, STONE_LIGHT)
    m.lathe([(.13, 2.46), (.15, 2.52), (.07, 2.56), (.13, 2.66), (.1, 2.76), (0, 2.88)], STONE_LIGHT, seg=6)
    return m.finish((.9, .9, 2.9), 700, exact=False)


run({'lion': lion, 'censer': censer, 'stele': stele, 'railing': railing, 'stone_lantern': stone_lantern})
