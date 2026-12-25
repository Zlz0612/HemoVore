# 修仙主题 · 素材来源

外部素材目前只有一套标题字体，其余都是自制。

| 素材 | 位置 | 来源 | 许可 |
|---|---|---|---|
| 场景道具模型 | `public/models/xianxia/*.glb` | 本项目自制，由 `scripts/blender/` 里的脚本在 Blender 5.3.1 中生成，没有用到下载的模型、贴图或字体 | 随本项目 |
| 玩家、敌人、首领、武器和飞行物模型 | `src/render/xianxia/` | 本项目自制，几何体、纹样和着色器都由代码生成，没有用到下载的模型或贴图 | 随本项目 |
| 山门场景：青石板、镇魔阵图、旌旗和匾额的字、远山、月亮、薄雾、落叶 | `src/render/xianxia/` 的 `City.tsx`、`Ground.tsx`、`Backdrop.tsx`、`halls.ts` | 本项目自制，由 Canvas 和着色器生成；阵图图案为自行设计 | 随本项目 |
| 第二、三关场景：剑架、货垛、篷车、封印石匣、钟楼和钟、灵炉、浑仪，引雷阵、周天星图，雨、云海、崖壁、落雷 | `src/render/xianxia/` 的 `props.ts`、`Weather.tsx`、`Ground.tsx`、`Backdrop.tsx`、`Projectiles.tsx`、`looks.ts` | 本项目自制，几何体、纹样和着色器都由代码生成。星图上的二十八宿名称是传统星名，连线只是示意，不是真实星位 | 随本项目 |
| 马善政毛笔楷书（Ma Shan Zheng） | npm 依赖 `@fontsource/ma-shan-zheng` 5.3.2，只由 `src/theme/xianxia.load.ts` 加载，用于标题、关卡名、横幅，以及场景里的旌旗、匾额和阵图 | https://fontsource.org/fonts/ma-shan-zheng | OFL-1.1，Copyright 2018 The MaShanZheng Project Authors |
| 配乐和灵气音效 | `src/theme/xianxia.sound.ts` | 本项目自制，运行时用 WebAudio 合成，没有音频文件或采样 | 随本项目 |
| 界面回纹框 | `src/theme/xianxia.css` 里的内联 SVG | 本项目手写 | 随本项目 |

## 重新生成模型

```
blender --background --factory-startup --python scripts/blender/xian_props.py
blender --background --factory-startup --python scripts/blender/xian_arch.py
```

脚本末尾加 `-- <目录> [模型名…]` 可以同时输出预览图，或只生成指定的模型。尺寸或面数不合要求时脚本会报错退出。

每个模型最多三个网格，按材质名区分：`body` 是实体，`glow` 是发光件，`face` 是留给 Canvas 写字的面。颜色都在顶点色里，没有贴图。

## 模型的使用约定

![模型总览](xianxia_models.webp)

- P4 已接入，载入和材质在 `src/render/xianxia/sceneKit.tsx`。
- `hall_roof`、`hall_column`、`hall_wall` 的底面归一化为 1×1（开间为 1×0.12）、高 1，要按每栋殿宇的尺寸缩放。上图里它们的比例因此显得矮胖。
- 不用 GLB 自带的材质（`glow` 的自发光是纯白的），统一换成读顶点色的材质。高的东西都套了 `applyCutaway`，四种障碍物没有套。
- `hall_roof` 檐下的平底只铺到占地的 ±0.415，墙要在这个范围以内，否则檐角下会透光。
- `banner` 的旗杆在 x = -0.64。旗面是背靠背的两层，摆动时要用同一套位移，否则会互相穿插；顶端约 0.2 米被金边盖住，写字要避开。
- `gate` 的 |x| < 8.5、高 5.8 米以下没有任何几何体，不会挡住出怪路线。脚本里有断言检查。
