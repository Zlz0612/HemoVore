// 修仙版的配乐和灵气音效：全部用 WebAudio 现场合成，没有音频文件。只被 xianxia.ts 动态导入。
// D 羽五声音阶（D F G A C）：拨弦是主旋律，低沉的钟每四小节一响，交战后加低音拨弦和大鼓，首领战再加密。
import type { AudioEngine, SoundKit } from '../game/audio'

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12)

// ───────── 拨弦：Karplus–Strong，一段噪声在延迟线里循环衰减 ─────────
interface Sample { buf: AudioBuffer; rate: number }
const strings = new Map<number, Sample>()
let bellBuf: AudioBuffer | null = null
let owner: BaseAudioContext | null = null

function makeString(ctx: BaseAudioContext, midi: number): Sample {
  const sr = ctx.sampleRate, f = hz(midi)
  const n = Math.max(2, Math.floor(sr / f - 0.5))
  const len = Math.floor(sr * (midi < 50 ? 1.6 : 2.4))
  const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0)
  // 起振：先把噪声磨软一点，再减去错开 1/5 弦长的自己，模拟拨弦的位置
  const seed = new Float32Array(n)
  let lp = 0
  for (let i = 0; i < n; i++) { lp += (Math.random() * 2 - 1 - lp) * 0.55; seed[i] = lp }
  const off = Math.max(1, Math.floor(n / 5))
  let peak = 0.0001, mean = 0
  for (let i = 0; i < n; i++) { d[i] = seed[i] - seed[(i + off) % n]; mean += d[i] / n }
  for (let i = 0; i < n; i++) { d[i] -= mean; peak = Math.max(peak, Math.abs(d[i])) }
  for (let i = 0; i < n; i++) d[i] /= peak
  const g = Math.pow(0.001, 1 / (f * (midi < 50 ? 2.2 : 4))) // 每圈的衰减
  for (let i = n; i < len; i++) d[i] = g * 0.5 * (d[i - n] + (i > n ? d[i - n - 1] : d[n - 1]))
  // 尾巴收干净，免得截断时有咔哒声
  const fade = Math.floor(sr * 0.2)
  for (let i = 0; i < fade; i++) d[len - 1 - i] *= i / fade
  return { buf, rate: (f * (n + 0.5)) / sr } // 弦长只能取整数，差的音准用播放速度补
}

// ───────── 钟：一组不成整数倍的分音，越高的散得越快 ─────────
const PARTIALS: [ratio: number, amp: number, t60: number][] = [
  [0.5, 0.55, 7], [1, 1, 6], [1.183, 0.5, 4.5], [1.506, 0.35, 3.5], [2, 0.5, 3], [2.514, 0.25, 1.8], [2.662, 0.2, 1.6], [3.011, 0.18, 1.2], [4.166, 0.12, 0.7],
]
function makeBell(ctx: BaseAudioContext) {
  const sr = 22050, len = sr * 7, base = hz(38)
  const buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0)
  for (const [r, amp, t60] of PARTIALS) {
    const w = (2 * Math.PI * base * r) / sr, k = Math.pow(0.001, 1 / (sr * t60))
    let e = amp / 3.4
    for (let i = 0; i < len; i++) { d[i] += Math.sin(w * i) * e; e *= k }
  }
  for (let i = 0; i < 90; i++) d[i] *= i / 90
  for (let i = 0; i < sr; i++) d[len - 1 - i] *= i / sr
  return buf
}

function play(a: AudioEngine, buf: AudioBuffer, rate: number, t: number, vol: number, verb: number, bend = 0) {
  const s = a.ctx!.createBufferSource()
  s.buffer = buf
  s.playbackRate.setValueAtTime(rate * Math.pow(2, bend / 12), t)
  if (bend) s.playbackRate.exponentialRampToValueAtTime(rate, t + 0.11) // 滑音
  s.connect(a.gain(vol, a.music, verb))
  s.start(t)
}
function pluck(a: AudioEngine, midi: number, t: number, vol: number, bend = 0) {
  let s = strings.get(midi)
  if (!s) strings.set(midi, (s = makeString(a.ctx!, midi)))
  play(a, s.buf, s.rate, t, vol, 0.7, bend)
}
function drum(a: AudioEngine, t: number, vol: number) {
  a.tone('sine', 118, 46, t, 0.42, vol, 0.25, a.music)
  a.tone('triangle', 210, 80, t, 0.07, vol * 0.4, 0, a.music)
  a.mHiss(t, 0.05, vol * 0.35, 'lowpass', 1400, 300)
}
/** 鼓边 */
const rim = (a: AudioEngine, t: number, vol: number) => { a.tone('triangle', 820, 560, t, 0.05, vol, 0.3, a.music); a.mHiss(t, 0.03, vol * 0.8, 'bandpass', 2600, 1800) }

// ───────── 谱子：八小节一轮，每小节 16 步 ─────────
// 主旋律：[步, 音高, 力度, 滑音（从低几个半音滑上来）]
const TUNE: [number, number, number, number?][] = [
  [0, 62, 1], [6, 65, 0.7], [8, 67, 0.9], [12, 69, 0.8, -2],
  [16, 67, 1], [24, 65, 0.7], [28, 62, 0.7],
  [32, 60, 0.9], [38, 62, 0.7], [40, 65, 0.9],
  [48, 57, 1], [56, 60, 0.7], [60, 62, 0.8],
  [64, 69, 1], [70, 72, 0.8], [72, 69, 0.9], [76, 67, 0.7],
  [80, 65, 0.9, -3], [88, 67, 0.8], [92, 69, 0.8],
  [96, 74, 1], [102, 72, 0.8], [104, 69, 0.9], [108, 67, 0.7], [110, 65, 0.7],
  [112, 62, 1], [120, 74, 0.45],
]
const TUNE_AT = new Map(TUNE.map((n) => [n[0], n]))
// 低音拨弦，每小节四个音循环
const BASS = [[38, 45, 50, 45], [38, 45, 50, 45], [41, 48, 53, 48], [45, 50, 57, 50], [38, 45, 50, 45], [41, 48, 53, 48], [43, 50, 55, 50], [38, 45, 50, 45]]
// 鼓点力度，每小节 16 步
const DRUM_1 = [1, 0, 0, 0, 0, 0, 0.45, 0, 0.8, 0, 0, 0, 0, 0, 0.4, 0]
const DRUM_2 = [1, 0, 0, 0.5, 0, 0, 0.75, 0, 0.95, 0, 0.45, 0.45, 0, 0, 0.75, 0.4]
// 每四小节末尾的滚奏
const FILL = [0.7, 0, 0.5, 0, 0.7, 0, 0.6, 0, 0.7, 0.6, 0.7, 0.7, 0.8, 0.8, 0.9, 1]

// 灵气声的音高：同一个五声音阶，高两三个八度
const SPARK = [86, 89, 91, 93, 96, 98].map(hz)

const kit: SoundKit = {
  bpm: (I) => (I >= 2 ? 124 : I >= 1 ? 96 : 72),

  start(a) {
    const ctx = a.ctx!, t = ctx.currentTime
    if (owner !== ctx) { owner = ctx; strings.clear(); bellBuf = null }
    bellBuf ??= makeBell(ctx)
    for (const m of new Set([...TUNE.flatMap((n) => [n[1], n[1] + 12]), ...BASS.flat()])) if (!strings.has(m)) strings.set(m, makeString(ctx, m))
    // 铺底：D 和 A 的空五度，音量随慢速起伏
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.085, t + 4)
    const lfo = ctx.createOscillator(), depth = ctx.createGain()
    lfo.frequency.value = 0.11; depth.gain.value = 0.03
    lfo.connect(depth).connect(g.gain)
    const osc = [hz(38), hz(38) * 1.003, hz(45)].map((f) => { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.connect(g); o.start(); return o })
    lfo.start()
    g.connect(a.music)
    return () => {
      const e = ctx.currentTime
      g.gain.cancelScheduledValues(e)
      g.gain.setTargetAtTime(0, e, 0.4)
      depth.gain.setTargetAtTime(0, e, 0.2)
      for (const o of [...osc, lfo]) o.stop(e + 2.5)
    }
  },

  step(a, s, t, I) {
    const at = s % 128, bar = at >> 4, k = at % 16
    // 钟：平时四小节一响，首领战两小节一响
    if (at % (I >= 2 ? 32 : 64) === 0) play(a, bellBuf!, 1, t, I >= 2 ? 0.75 : 0.9, 0.8)

    const n = TUNE_AT.get(at)
    if (n) {
      const [, m, v, bend] = n
      pluck(a, m, t, v * (I < 1 ? 1.05 : 0.75), bend ?? 0) // 平静时只有旋律，弹重一点
      // 首领战：高八度叠一层，长音加轮指
      if (I >= 2) {
        pluck(a, m + 12, t, v * 0.3)
        if (v === 1) for (let i = 1; i <= 4; i++) pluck(a, m, t + i * 0.06, 0.28)
      }
    }
    if (I < 1) return

    if (k % 2 === 0) pluck(a, BASS[bar][(k / 2) % 4], t, k % 8 === 0 ? 0.62 : 0.4)
    const v = I >= 2 ? (bar % 4 === 3 ? FILL[k] : DRUM_2[k]) : DRUM_1[k]
    if (v) drum(a, t, v * (I >= 2 ? 0.95 : 0.8))
    if (k === 4 || k === 12 || (I >= 2 && k % 4 === 2)) rim(a, t, k % 8 === 4 ? 0.16 : 0.08)
  },

  squelch(a, t, big) {
    const i = Math.floor(Math.random() * (SPARK.length - 2))
    // 一缕气声往上走，带两三粒清亮的泛音
    a.hiss(t, big ? 0.5 : 0.2, big ? 0.34 : 0.2, 'bandpass', big ? 900 : 1800, big ? 5200 : 5600, 1.6, 0.5)
    const n = big ? 3 : 2
    for (let j = 0; j < n; j++) {
      const f = SPARK[i + j], at = t + j * (big ? 0.055 : 0.035)
      a.tone('sine', f, f, at, big ? 0.5 : 0.22, big ? 0.13 : 0.085, 0.8)
      a.tone('sine', f * 2.76, f * 2.76, at, big ? 0.16 : 0.08, big ? 0.035 : 0.022, 0.6)
    }
    // 重的那种保留一点低频，打击感不丢
    if (big) a.tone('sine', 147, 62, t, 0.35, 0.5, 0.15)
  },
}
export default kit
