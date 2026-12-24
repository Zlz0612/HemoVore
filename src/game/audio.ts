// 全程序化音效 + 音乐（WebAudio），无需任何音频资源文件
type Bus = GainNode

/** 主题自带的配乐和「血肉」音效。只管声音：不设置就用本文件里的原版 */
export interface SoundKit {
  /** 每分钟拍数，按战斗强度（0 平静 1 交战 2 首领） */
  bpm(intensity: number): number
  /** 开始一局：准备采样、接上铺底音；返回停止函数 */
  start(a: AudioEngine): () => void
  /** 第 s 个十六分音符（从开局起累加） */
  step(a: AudioEngine, s: number, t: number, intensity: number): void
  /** 代替 squelch 的音效 */
  squelch(a: AudioEngine, t: number, big: boolean): void
}

export class AudioEngine {
  kit: SoundKit | null = null
  private kitStop: (() => void) | null = null
  ctx: AudioContext | null = null
  master!: GainNode
  sfx!: Bus
  music!: Bus
  verb!: ConvolverNode
  verbSend!: GainNode
  noise!: AudioBuffer
  last: Record<string, number> = {}
  muted = false
  intensity = 0
  private step = 0
  private nextT = 0
  private timer: number | null = null
  private drone: { osc: OscillatorNode[]; filt: BiquadFilterNode; g: GainNode } | null = null

  init() {
    if (this.ctx) { this.ctx.resume(); return }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new AC()
    this.ctx = ctx
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2
    this.master = ctx.createGain(); this.master.gain.value = 0.75
    this.master.connect(comp).connect(ctx.destination)
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master)
    this.music = ctx.createGain(); this.music.gain.value = 0.42; this.music.connect(this.master)
    // 噪声缓冲
    const len = ctx.sampleRate * 2
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    // 城市混响：指数衰减噪声脉冲
    this.verb = ctx.createConvolver()
    const il = Math.floor(ctx.sampleRate * 1.8)
    const ir = ctx.createBuffer(2, il, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c)
      for (let i = 0; i < il; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / il, 3.2)
    }
    this.verb.buffer = ir
    this.verbSend = ctx.createGain(); this.verbSend.gain.value = 0.25
    this.verbSend.connect(this.verb).connect(this.master)
  }

  setMuted(m: boolean) {
    this.muted = m
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.75, this.ctx.currentTime, 0.05)
  }

  private ok(name: string, ms: number) {
    if (!this.ctx || this.muted) return false
    const now = performance.now()
    if ((this.last[name] ?? 0) + ms > now) return false
    this.last[name] = now
    return true
  }
  noiseSrc(rate = 1) {
    const s = this.ctx!.createBufferSource()
    s.buffer = this.noise
    s.playbackRate.value = rate
    s.loop = true
    return s
  }
  gain(v: number, out: AudioNode = this.sfx, verb = 0) {
    const g = this.ctx!.createGain(); g.gain.value = v; g.connect(out)
    if (verb > 0) { const s = this.ctx!.createGain(); s.gain.value = verb; g.connect(s).connect(this.verbSend) }
    return g
  }
  env(g: GainNode, t: number, a: number, peak: number, dec: number) {
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(peak, t + a)
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec)
  }
  tone(type: OscillatorType, f0: number, f1: number, t: number, dur: number, vol: number, verb = 0.2, out?: AudioNode) {
    const ctx = this.ctx!
    const o = ctx.createOscillator(); o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
    const g = this.gain(0, out, verb)
    this.env(g, t, 0.005, vol, dur)
    o.connect(g); o.start(t); o.stop(t + dur + 0.05)
  }
  hiss(t: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q = 1, verb = 0.15, rate = 1) {
    const ctx = this.ctx!
    const n = this.noiseSrc(rate)
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q
    f.frequency.setValueAtTime(f0, t)
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur)
    const g = this.gain(0, this.sfx, verb)
    this.env(g, t, 0.004, vol, dur)
    n.connect(f).connect(g)
    n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.05)
  }

  // ───────── 音效 ─────────
  slash(heavy = false, blade = false) {
    if (!this.ok('slash', 40)) return
    const t = this.ctx!.currentTime
    this.hiss(t, heavy ? 0.28 : 0.16, heavy ? 0.5 : 0.35, 'bandpass', blade ? 5200 : 3800, blade ? 700 : 1100, 1.2, 0.2)
    if (heavy) this.tone('sine', 140, 45, t + 0.05, 0.3, 0.5)
  }
  hit(heavy = false) {
    if (!this.ok('hit', 35)) return
    const t = this.ctx!.currentTime
    this.tone('sine', heavy ? 160 : 210, 45, t, heavy ? 0.22 : 0.12, heavy ? 0.9 : 0.55, 0.1)
    this.hiss(t, heavy ? 0.22 : 0.12, heavy ? 0.55 : 0.4, 'lowpass', 2400, 300, 2, 0.1)
  }
  /** 湿润的血肉声 */
  squelch(big = false) {
    if (!this.ok('squelch', big ? 60 : 70)) return
    const ctx = this.ctx!, t = ctx.currentTime
    if (this.kit) { this.kit.squelch(this, t, big); return }
    const n = this.noiseSrc(0.6)
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 6
    const dur = big ? 0.45 : 0.22
    f.frequency.setValueAtTime(big ? 500 : 900, t)
    f.frequency.linearRampToValueAtTime(big ? 180 : 300, t + dur * 0.4)
    f.frequency.linearRampToValueAtTime(big ? 700 : 1200, t + dur)
    const g = this.gain(0, this.sfx, 0.15)
    this.env(g, t, 0.01, big ? 1.3 : 0.7, dur)
    n.connect(f).connect(g); n.start(t, Math.random()); n.stop(t + dur + 0.05)
    if (big) this.tone('sine', 90, 35, t, 0.4, 0.8, 0.1)
  }
  gun(vol = 0.25) {
    if (!this.ok('gun', 45)) return
    const t = this.ctx!.currentTime
    this.hiss(t, 0.09, vol, 'highpass', 1800, 900, 0.7, 0.45)
    this.tone('square', 520, 90, t, 0.05, vol * 0.4, 0.3)
  }
  spear() {
    if (!this.ok('spear', 60)) return
    const t = this.ctx!.currentTime
    this.hiss(t, 0.3, 0.45, 'bandpass', 900, 4200, 3, 0.25)
    this.tone('sawtooth', 120, 380, t, 0.22, 0.12, 0.2)
  }
  explosion(big = false) {
    if (!this.ok('boom', 70)) return
    const t = this.ctx!.currentTime
    this.tone('sine', big ? 110 : 140, 28, t, big ? 0.9 : 0.5, big ? 1.2 : 0.8, 0.4)
    this.hiss(t, big ? 1.0 : 0.5, big ? 0.9 : 0.6, 'lowpass', 3000, 120, 0.8, 0.5, 0.7)
  }
  nova() {
    if (!this.ok('nova', 200)) return
    const t = this.ctx!.currentTime
    this.hiss(t - 0.0, 0.25, 0.4, 'bandpass', 300, 3000, 2, 0.4)
    this.tone('sine', 70, 25, t + 0.2, 1.2, 1.5, 0.5)
    this.hiss(t + 0.2, 1.1, 1.0, 'lowpass', 5000, 100, 0.7, 0.6, 0.5)
    this.squelch(true)
  }
  dash() {
    if (!this.ok('dash', 80)) return
    const t = this.ctx!.currentTime
    this.hiss(t, 0.22, 0.4, 'bandpass', 600, 3500, 1.5, 0.2)
  }
  devour() {
    if (!this.ok('devour', 150)) return
    const t = this.ctx!.currentTime
    this.tone('sawtooth', 70, 40, t, 0.7, 0.25, 0.4)
    this.hiss(t, 0.6, 0.5, 'bandpass', 400, 1600, 4, 0.3, 0.5)
  }
  hurt() {
    if (!this.ok('hurt', 120)) return
    const t = this.ctx!.currentTime
    this.tone('triangle', 180, 60, t, 0.25, 0.5, 0.1)
    this.hiss(t, 0.15, 0.4, 'lowpass', 1500, 200, 1, 0.05)
  }
  roar(deep = 1) {
    if (!this.ok('roar', 400)) return
    const ctx = this.ctx!, t = ctx.currentTime
    const o = ctx.createOscillator(); o.type = 'sawtooth'
    o.frequency.setValueAtTime(110 * deep, t)
    o.frequency.linearRampToValueAtTime(70 * deep, t + 1.2)
    const lfo = ctx.createOscillator(); lfo.frequency.value = 28
    const lg = ctx.createGain(); lg.gain.value = 25
    lfo.connect(lg).connect(o.frequency)
    const ws = ctx.createWaveShaper()
    const curve = new Float32Array(256)
    for (let i = 0; i < 256; i++) { const x = (i / 128) - 1; curve[i] = Math.tanh(x * 4) }
    ws.curve = curve
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900
    const g = this.gain(0, this.sfx, 0.6)
    this.env(g, t, 0.08, 0.55, 1.3)
    o.connect(ws).connect(f).connect(g)
    o.start(t); lfo.start(t); o.stop(t + 1.5); lfo.stop(t + 1.5)
    this.hiss(t, 1.2, 0.3, 'bandpass', 400, 200, 2, 0.4)
  }
  evolve() {
    if (!this.ok('evolve', 500)) return
    const t = this.ctx!.currentTime
    this.roar(0.7)
    ;[0, 0.12, 0.24].forEach((d, i) => this.tone('sawtooth', [146.8, 174.6, 220][i], [73, 87, 110][i], t + d, 0.9, 0.12, 0.6))
  }
  ui() {
    if (!this.ok('ui', 50)) return
    const t = this.ctx!.currentTime
    this.tone('triangle', 660, 440, t, 0.09, 0.2, 0.2)
  }
  pick() {
    if (!this.ok('pick', 100)) return
    const t = this.ctx!.currentTime
    ;[293.7, 349.2, 440, 587.3].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.06, 0.35, 0.18, 0.5))
  }
  coin() {
    if (!this.ok('coin', 45)) return
    const t = this.ctx!.currentTime
    const f = 1320 + Math.random() * 240
    this.tone('square', f, f, t, 0.05, 0.05, 0.1)
    this.tone('sine', f * 1.5, f * 1.5, t + 0.05, 0.12, 0.07, 0.2)
  }
  /** 抽卡揭晓：稀有度越高越华丽 */
  reveal(tier: 0 | 1 | 2 | 3) {
    if (!this.ok('reveal', 80)) return
    const t = this.ctx!.currentTime
    const base = [392, 440, 523.3, 659.3][tier]
    const n = 2 + tier
    for (let i = 0; i < n; i++) this.tone('triangle', base * (1 + i * 0.25), base * (1 + i * 0.25), t + i * 0.07, 0.4 + tier * 0.15, 0.14, 0.5)
    if (tier >= 2) this.hiss(t, 0.8, 0.1, 'bandpass', 6000, 2000, 2, 0.6)
  }
  heartbeat() {
    if (!this.ok('heart', 600)) return
    const t = this.ctx!.currentTime
    this.tone('sine', 60, 40, t, 0.15, 0.7, 0)
    this.tone('sine', 55, 38, t + 0.18, 0.15, 0.5, 0)
  }

  // ───────── 音乐：暗黑工业节拍 ─────────
  startMusic() {
    if (!this.ctx || this.timer !== null) return
    const ctx = this.ctx
    if (this.kit) {
      this.kitStop = this.kit.start(this)
      this.nextT = ctx.currentTime + 0.1
      this.step = 0
      this.timer = window.setInterval(() => this.scheduleKit(this.kit!), 50)
      return
    }
    // 底噪 drone
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 220; filt.Q.value = 3
    const g = ctx.createGain(); g.gain.value = 0.0001
    g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 3)
    const osc = [36.7, 36.9, 73.4].map((f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(filt); o.start(); return o })
    filt.connect(g).connect(this.music)
    this.drone = { osc, filt, g }
    this.nextT = ctx.currentTime + 0.1
    this.step = 0
    this.timer = window.setInterval(() => this.schedule(), 50)
  }
  stopMusic() {
    if (this.timer !== null) { clearInterval(this.timer); this.timer = null }
    if (this.kitStop) { this.kitStop(); this.kitStop = null }
    if (this.drone && this.ctx) {
      const t = this.ctx.currentTime
      this.drone.g.gain.setTargetAtTime(0.0001, t, 0.4)
      this.drone.osc.forEach((o) => o.stop(t + 2))
      this.drone = null
    }
  }
  private scheduleKit(kit: SoundKit) {
    const now = this.ctx!.currentTime
    // 页面在后台时定时器会变慢：错过的拍子直接跳过，不要回来时一起响
    if (this.nextT < now - 0.2) this.nextT = now + 0.05
    while (this.nextT < now + 0.15) {
      kit.step(this, this.step, this.nextT, this.intensity)
      this.nextT += 60 / kit.bpm(this.intensity) / 4
      this.step++
    }
  }
  private schedule() {
    const ctx = this.ctx!
    const bpm = this.intensity >= 2 ? 132 : 104
    const sx = 60 / bpm / 4
    while (this.nextT < ctx.currentTime + 0.15) {
      this.playStep(this.step % 32, this.nextT)
      this.nextT += sx
      this.step++
    }
    if (this.drone) this.drone.filt.frequency.setTargetAtTime(this.intensity >= 2 ? 420 : 160 + 60 * Math.sin(ctx.currentTime * 0.3), ctx.currentTime, 0.5)
  }
  private playStep(s: number, t: number) {
    const I = this.intensity
    const m = this.music
    const kick = s % 8 === 0 || (I >= 2 && s % 8 === 6) || (I >= 1 && s === 27)
    if (kick) this.tone('sine', 150, 38, t, 0.32, 0.9, 0, m)
    if (I >= 1 && (s % 16 === 8)) this.mHiss(t, 0.18, 0.35, 'bandpass', 1800, 900)
    if (I >= 1 && s % 4 === 2) this.mHiss(t, 0.04, 0.12, 'highpass', 8000, 6000)
    if (I >= 2 && s % 2 === 1) this.mHiss(t, 0.025, 0.06, 'highpass', 9000, 7000)
    // 低音线：D 小调
    const bass = [38, 0, 38, 0, 0, 38, 0, 41, 38, 0, 38, 0, 36, 0, 33, 0]
    const n = bass[s % 16]
    if (n && I >= 1) {
      const f = 440 * Math.pow(2, (n - 69 + 12) / 12)
      const o = this.ctx!.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f
      const fl = this.ctx!.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 8
      fl.frequency.setValueAtTime(I >= 2 ? 1400 : 700, t); fl.frequency.exponentialRampToValueAtTime(90, t + 0.18)
      const g = this.ctx!.createGain(); g.gain.value = 0
      this.env(g, t, 0.005, 0.32, 0.2)
      o.connect(fl).connect(g).connect(m); o.start(t); o.stop(t + 0.3)
    }
    if (I >= 2 && s % 16 === 0) {
      const root = [146.8, 138.6, 130.8, 110][Math.floor(s / 16) % 4]
      ;[1, 1.19, 1.5].forEach((r) => this.tone('sawtooth', root * r * 2, root * r * 2, t, 0.5, 0.05, 0.6, m))
    }
  }
  mHiss(t: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number) {
    const ctx = this.ctx!
    const n = this.noiseSrc()
    const f = ctx.createBiquadFilter(); f.type = type
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur)
    const g = ctx.createGain(); g.connect(this.music)
    this.env(g, t, 0.002, vol, dur)
    n.connect(f).connect(g); n.start(t, Math.random()); n.stop(t + dur + 0.02)
  }
}

export const audio = new AudioEngine()
