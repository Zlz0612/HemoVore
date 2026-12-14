# Mixamo 下载清单（写实版角色）

网址：https://www.mixamo.com （用 Adobe 账号登录，免费，可商用）

下载好的文件**全部放进** `E:\UEProject\HemoVore\assets-src\mixamo\` 对应的子文件夹，文件名保持 Mixamo 默认的即可，我来转换、压缩、减面。
（这个文件夹已经加进 .gitignore，原始 FBX 不会进仓库。）

> 角色名和动画名是我凭记忆写的，Mixamo 偶尔会改名。**搜不到就选最接近的**，在文件名里看得出是哪个动作就行。

---

## 一、下载设置（很重要）

| 下载内容 | Format | Skin | Frames per Second | Keyframe Reduction | In Place |
|---|---|---|---|---|---|
| 角色本体（每个角色下载 1 次） | FBX Binary (.fbx) | **With Skin** | 30 | none | — |
| 动画 | FBX Binary (.fbx) | **Without Skin** | 30 | none | 跑步类**勾选** |

- **更新：全部用默认设置即可**（FBX Binary、With Skin、30、none），动画也选 With Skin 没关系，我转换时只提取动画；忘了勾 In Place 也没事，我会在转换时去掉位移。
- 下载动画前，先在左侧选中**对应的角色**（士兵动画选 Swat，怪物动画选 Mutant），这样动画是按这个角色的骨骼比例做的。
- 有 “Overdrive / Character Arm-Space” 滑条的保持默认即可。

---

## 二、敌人士兵 → 文件夹 `assets-src\mixamo\soldier\`

**角色：`Swat`**（With Skin，下载 1 次）

所有普通兵（治安队员、枪手、自爆兵）和重装处刑者都用这个模型，靠装备、配色和缩放来区分。

| # | 动画（搜索关键字） | 用在哪 | In Place |
|---|---|---|---|
| 1 | Rifle Idle | 枪手待机 | — |
| 2 | Rifle Run | 枪手移动 | ✅ |
| 3 | Firing Rifle | 枪手射击 | — |
| 4 | Run（普通跑步） | 近战兵 / 自爆兵冲锋 | ✅ |
| 5 | Fast Run 或 Sprint | 重装兵冲锋、猎杀者 | ✅ |
| 6 | Standing Melee Attack Horizontal（或 Punching） | 近战兵挥击 | — |
| 7 | Standing Melee Attack Downward | 重装兵双手砸击 | — |
| 8 | Hit Reaction | 受击硬直 | — |
| 9 | Stunned（搜不到就搜 Dizzy） | 眩晕 | — |
| 10 | Falling Idle | 被抓起、被抛飞 | — |
| 11 | Dying | 死亡 1 | — |
| 12 | Falling Back Death | 死亡 2 | — |
| 13 | Dodge（选一个向侧面闪避的） | 猎杀者闪避 | — |
| 14 | Throw（扔东西的动作） | 猎杀者扔榴弹 | — |

**可选：`Vanguard By T. Choonyung`**（With Skin）→ 放进 `assets-src\mixamo\hunter\`
精英“猎杀者”换成这个重甲角色会更有区分度。如果下了它，再在它身上下载一遍上表的 #4、#5、#8、#9、#10、#11、#13、#14。

---

## 三、玩家怪物 → 文件夹 `assets-src\mixamo\mutant\`

**角色：`Mutant`**（With Skin，下载 1 次）

| # | 动画（搜索关键字） | 用在哪 | In Place |
|---|---|---|---|
| 1 | Mutant Idle（或 Mutant Breathing Idle） | 待机 | — |
| 2 | Mutant Run | 移动 | ✅ |
| 3 | Mutant Swiping | 爪击 1、2 段 | — |
| 4 | Mutant Punch | 刃形态斩击 | — |
| 5 | Mutant Jump Attack（搜不到就选 Mutant Jumping） | 重击 / 冲刺 | — |
| 6 | Mutant Roaring | 血爆、吞噬开场 | — |
| 7 | Mutant Flexing Muscles | 进化 / 体型成长 | — |
| 8 | Mutant Dying | 死亡 | — |
| 9 | Mutant Swiping（第二个不同版本，可选） | 连招变化 | — |

---

## 四、Boss

Boss 是机甲，Mixamo 没有合适的，**不用下载**。我直接把现在的机甲换成写实的金属 PBR 材质和细节。

---

下载完告诉我一声就行，不需要按顺序；先下完士兵那组我就能先接敌人。
