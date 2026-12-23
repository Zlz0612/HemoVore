"""修仙主题模型的公共工具：几何体拼装、顶点色、尺寸检查、导出 GLB、渲染预览。

运行：blender --background --factory-startup --python scripts/blender/<脚本>.py -- <预览输出目录> [模型名…]

约定（渲染端依赖这些，不能随意改）：
- Blender 里 Z 向上、单位米；导出后 Y 向上，Blender 的 +Y 变成游戏的 -Z。
- 模型原点在占地中心的地面上（z = 0）。
- 每个 GLB 最多三个网格，按材质名区分：
    body  实体，颜色写在顶点色里
    glow  发光件（灯火、灵纹），颜色写在顶点色里，渲染端乘亮度
    face  需要贴 Canvas 文字的面，带 0~1 的 UV
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'models', 'xianxia')
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = ARGS[0] if ARGS else None
ONLY = set(ARGS[1:])

# 配色（sRGB 十六进制），取自 XIANXIA.md 的配色表
STONE = '#6f7f82'
STONE_DARK = '#46565a'
STONE_LIGHT = '#94a3a3'
MOSS = '#48604f'
VERMILION = '#a23a2a'
VERMILION_DARK = '#6e2620'
WOOD = '#5a4033'
TILE = '#33474d'
TILE_LIGHT = '#4b636a'
PLASTER = '#8d9896'
GOLD = '#c9a24c'
BRONZE = '#5f6a55'
BRONZE_LIGHT = '#8a8f63'
LAMP = '#ffb45a'
EMBER = '#ff8a3a'
JADE = '#4fe0c0'


def linear(hexcol):
    def f(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    h = hexcol.lstrip('#')
    return tuple(f(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


class Model:
    """往里加零件，最后按材质合并成 body / glow / face 三个网格。"""

    def __init__(self, name):
        self.name = name
        self.parts = {'body': bmesh.new(), 'glow': bmesh.new(), 'face': bmesh.new()}
        for bm in self.parts.values():
            bm.loops.layers.float_color.new('Col')
            bm.loops.layers.uv.new('UVMap')

    def add(self, bm, color, mat='body', at=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), shade=0.0):
        """把 bm 并进模型。shade：按高度加一点明暗渐变（0~0.5），底部更暗。"""
        m = Matrix.Translation(at) @ (Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X')) @ Matrix.Diagonal((*scale, 1))
        bm.transform(m)
        if m.determinant() < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        zs = [v.co.z for v in bm.verts] or [0]
        z0, z1 = min(zs), max(zs)
        dst = self.parts[mat]
        col, uv = dst.loops.layers.float_color['Col'], dst.loops.layers.uv['UVMap']
        src_uv = bm.loops.layers.uv.active
        c = linear(color)
        vmap = {v: dst.verts.new(v.co) for v in bm.verts}
        for f in bm.faces:
            nf = dst.faces.new([vmap[v] for v in f.verts])
            nf.smooth = f.smooth
            for a, b in zip(f.loops, nf.loops):
                k = 1 - shade * (1 - (a.vert.co.z - z0) / max(1e-6, z1 - z0))
                b[col] = (c[0] * k, c[1] * k, c[2] * k, 1)
                if src_uv:
                    b[uv].uv = a[src_uv].uv
        bm.free()
        return self

    # ── 常用零件 ──
    def box(self, size, color, at=(0, 0, 0), bevel=0.0, **kw):
        """at 是底面中心。"""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bm.transform(Matrix.Translation((0, 0, size[2] / 2)) @ Matrix.Diagonal((*size, 1)))
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect='EDGES')
        return self.add(bm, color, at=at, **kw)

    def cyl(self, r0, r1, h, color, at=(0, 0, 0), seg=10, **kw):
        """圆台，at 是底面中心。seg=4/6/8 可做方柱、六角柱、八角柱。"""
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=h)
        bm.transform(Matrix.Translation((0, 0, h / 2)))
        return self.add(bm, color, at=at, **kw)

    def lathe(self, profile, color, at=(0, 0, 0), seg=12, smooth=False, **kw):
        """profile：[(半径, 高度), …] 从下到上，绕 Z 轴旋转成型，两端自动封口。"""
        bm = bmesh.new()
        rings = [[bm.verts.new((r * math.cos(math.tau * i / seg), r * math.sin(math.tau * i / seg), z)) for i in range(seg)] for r, z in profile]
        for a, b in zip(rings, rings[1:]):
            for i in range(seg):
                j = (i + 1) % seg
                bm.faces.new((a[i], a[j], b[j], b[i])).smooth = smooth
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
        return self.add(bm, color, at=at, **kw)

    def ball(self, r, color, at=(0, 0, 0), sub=1, smooth=False, **kw):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
        for f in bm.faces:
            f.smooth = smooth
        return self.add(bm, color, at=at, **kw)

    def mesh(self, verts, faces, color, uvs=None, smooth=False, **kw):
        """直接给顶点和面。uvs：和顶点一一对应。"""
        bm = bmesh.new()
        vs = [bm.verts.new(v) for v in verts]
        layer = bm.loops.layers.uv.new('UVMap') if uvs else None
        for f in faces:
            nf = bm.faces.new([vs[i] for i in f])
            nf.smooth = smooth
            if layer:
                for lp, i in zip(nf.loops, f):
                    lp[layer].uv = uvs[i]
        return self.add(bm, color, **kw)

    # ── 输出 ──
    def finish(self, size, max_tris, tol=0.03, exact=True):
        """size：(宽 X, 深 Y, 高 Z)。exact 时宽深必须贴合碰撞体（误差 tol），否则只检查不超出。"""
        objs = []
        pts, tris = [], 0
        for mat, bm in self.parts.items():
            if not bm.faces:
                bm.free()
                continue
            bm.normal_update()  # 新建的面还没有法线，不先算的话凹多边形会切错
            bmesh.ops.triangulate(bm, faces=bm.faces[:])
            tris += len(bm.faces)
            pts += [v.co.copy() for v in bm.verts]
            me = bpy.data.meshes.new(f'{self.name}_{mat}')
            bm.to_mesh(me)
            bm.free()
            me.color_attributes.active_color_index = 0
            me.materials.append(material(mat))
            ob = bpy.data.objects.new(f'{self.name}_{mat}', me)
            bpy.context.scene.collection.objects.link(ob)
            objs.append(ob)
        lo = Vector((min(p[i] for p in pts) for i in range(3)))
        hi = Vector((max(p[i] for p in pts) for i in range(3)))
        dim = hi - lo
        err = []
        for i, ax in enumerate('XY'):
            if exact and abs(dim[i] - size[i]) > tol:
                err.append(f'{ax} 应为 {size[i]:.2f}，实际 {dim[i]:.2f}')
            if max(abs(lo[i]), abs(hi[i])) > size[i] / 2 + tol:
                err.append(f'{ax} 超出占地：{lo[i]:.2f}~{hi[i]:.2f}，允许 ±{size[i] / 2:.2f}')
        if hi.z > size[2] + tol:
            err.append(f'高度超出：{hi.z:.2f} > {size[2]:.2f}')
        if tris > max_tris:
            err.append(f'面数超出：{tris} > {max_tris}')
        path = export(self.name, objs)
        print(f'[模型] {self.name} 尺寸 {dim.x:.2f}×{dim.y:.2f}×{dim.z:.2f} 底 {lo.z:.2f} 三角面 {tris} 网格 {len(objs)} 文件 {os.path.getsize(path) / 1024:.1f} KB {"失败：" + "；".join(err) if err else "通过"}')
        if PREVIEW:
            render(self.name, lo, hi)
        for ob in objs:
            bpy.data.objects.remove(ob)
        return not err


def material(kind):
    m = bpy.data.materials.get(kind)
    if m:
        return m
    m = bpy.data.materials.new(kind)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = 0.85
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], b.inputs['Base Color'])
    if kind == 'glow':
        nt.links.new(vc.outputs['Color'], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = 3.0
    m.use_backface_culling = True  # 和游戏里一样单面渲染，法线反了能在预览里看出来
    return m


def export(name, objs):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objs:
        ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
        export_animations=False, export_vertex_color='NAME', export_vertex_color_name='Col',
        export_all_vertex_colors=False, export_texcoords=any(o.name.endswith('_face') for o in objs),
    )
    return path


def render(name, lo, hi):
    """两张预览：<名>_near 斜侧近看；<名>_game 用游戏镜头的俯角，旁边放 1.8 米的人形参照。"""
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = 900, 700
    sc.view_settings.view_transform = 'Standard'
    w = sc.world or bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.10, 0.15, 0.17, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 1.6
    tmp = []

    def link(ob):
        sc.collection.objects.link(ob)
        tmp.append(ob)
        return ob
    for e, rot, col in ((3.2, (0.9, 0.1, -0.7), (1, 0.88, 0.69)), (1.0, (1.0, 0, 2.4), (0.5, 0.82, 0.75))):
        l = bpy.data.lights.new('sun', 'SUN')
        l.energy, l.color = e, col
        link(bpy.data.objects.new('sun', l)).rotation_euler = rot
    me = bpy.data.meshes.new('ground')
    me.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    gm = bpy.data.materials.get('ground') or bpy.data.materials.new('ground')
    gm.use_nodes = True
    gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.05, 0.075, 0.08, 1)
    me.materials.append(gm)
    link(bpy.data.objects.new('ground', me))
    bpy.ops.mesh.primitive_cylinder_add(radius=0.28, depth=1.8, location=(hi.x + 1.0, 0, 0.9))
    man = bpy.context.object
    tmp.append(man)
    ctr = (lo + hi) / 2
    size = max((hi - lo).length, 2.0)
    cam = link(bpy.data.objects.new('cam', bpy.data.cameras.new('cam')))
    cam.data.clip_end = 500
    sc.camera = cam
    for tag, d, lens in (('near', Vector((0.75, -1.0, 0.42)), 50), ('game', Vector((0.0, -0.78, 1.15)), 42)):
        cam.data.lens = lens
        cam.location = ctr + d.normalized() * size * (1.75 if tag == 'near' else 2.1)
        cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
        man.hide_render = tag == 'near'
        sc.render.filepath = os.path.join(PREVIEW, f'{name}_{tag}.png')
        bpy.ops.render.render(write_still=True)
    for ob in tmp:
        bpy.data.objects.remove(ob)


def run(builders):
    """builders：{名字: 函数}。函数返回 finish() 的结果。有失败时以非零码退出。"""
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob)
    ok = all([fn() for name, fn in builders.items() if not ONLY or name in ONLY])
    print('[完成] 全部通过' if ok else '[完成] 有模型没通过检查')
    sys.stdout.flush()
    os._exit(0 if ok else 1)
