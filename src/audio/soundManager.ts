import { clamp, TAU } from '../core/math';

/**
 * Web Audio API 기반 사운드 매니저
 * - 원본 raceraffle.py의 numpy 효과음(뿅/빵빵/카운트다운 부저) 1:1 절차적 합성
 * - public/assets/bgm.mp3 무한 루프 재생
 * - 100명+ 동시 충돌 대비 DynamicsCompressor + 쿨다운 + 동시 보이스 제한
 */
export class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private bgmGain: GainNode | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
  private bgmSourceNode: MediaElementAudioSourceNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;

  private ppyongBuffers: AudioBuffer[] = [];
  private honkBuffers: AudioBuffer[] = [];
  private beepLowBuffer: AudioBuffer | null = null;
  private beepGoBuffer: AudioBuffer | null = null;
  private ceoSirenBuffer: AudioBuffer | null = null;
  private ceoAbductBuffer: AudioBuffer | null = null;

  private sirenSource: AudioBufferSourceNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenActive = false;
  private pausedState = false;

  muted = false;
  bgmVolume = 0.22;
  private initialized = false;
  private lastPpyongMs = 0;
  private lastHonkMs = 0;
  private activePpyongVoices = 0;

  async unlockAndInit(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 8;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1;

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.bgmVolume;
      this.bgmGain.connect(this.masterGain);

      this.synthesizeAllSfx();
      this.setupBgmElement();
      this.initialized = true;
    }

    if (this.ctx.state === 'suspended') {
      // 브라우저 autoplay 정책으로 pending될 수 있으므로 절대 await로 블로킹하지 않음
      this.ctx.resume().catch(() => {});
    }
  }

  private setupBgmElement(): void {
    if (!this.ctx || !this.bgmGain) return;
    try {
      const audio = new Audio('./assets/bgm.mp3');
      audio.loop = true;
      audio.preload = 'auto';
      audio.crossOrigin = 'anonymous';
      this.bgmAudio = audio;
      this.bgmSourceNode = this.ctx.createMediaElementSource(audio);
      this.bgmSourceNode.connect(this.bgmGain);
    } catch {
      this.bgmAudio = null;
    }
  }

  private synthesizeAllSfx(): void {
    if (!this.ctx) return;
    for (const pm of [0.92, 1.0, 1.10, 1.22]) {
      this.ppyongBuffers.push(this.synthPpyong(pm));
    }
    for (const pm of [0.96, 1.04]) {
      this.honkBuffers.push(this.synthHonk(pm));
    }
    this.beepLowBuffer = this.synthBuzzer(523.25, 0.17, 0.58);
    this.beepGoBuffer = this.synthBuzzer(1046.5, 0.44, 0.68);
    this.ceoSirenBuffer = this.synthCeoSirenLoop();
    this.ceoAbductBuffer = this.synthCeoAbduct();
  }

  /**
   * 긴박한 "삐용삐용" 사이렌 무한 루프 버퍼 합성 (주기 0.52초)
   */
  private synthCeoSirenLoop(): AudioBuffer {
    const sr = 44100;
    const dur = 0.52;
    const n = Math.floor(sr * dur);
    const sig = new Float32Array(n);

    // 위상이 루프 경계에서 자연스럽게 이어지도록 주파수 적분 후 정수 사이클로 정규화
    const rawPhase = new Float64Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n; // 0..1
      // 0..0.5: 680Hz -> 1420Hz ("삐~"), 0.5..1.0: 1420Hz -> 680Hz ("용~")
      const tri = u < 0.5 ? u * 2.0 : (1.0 - u) * 2.0;
      const shaped = tri * tri * (3.0 - 2.0 * tri);
      const freq = 680.0 + 740.0 * shaped;
      rawPhase[i] = acc;
      acc += freq / sr;
    }
    const totalCycles = Math.max(1, Math.round(acc));
    const phaseScale = (TAU * totalCycles) / acc;

    for (let i = 0; i < n; i++) {
      const u = i / n;
      const p = rawPhase[i] * phaseScale;
      // 삐용삐용 긴박한 사이렌 음색 (기음 + 홀/짝 배음 + 부드러운 포화)
      const wave =
        0.66 * Math.sin(p) +
        0.22 * Math.sin(2 * p) +
        0.10 * Math.sin(3 * p) +
        0.04 * Math.sin(5 * p);
      // 살짝 맥동하는 강약 (삐! 용! 리듬감 강조)
      const pulse = 0.82 + 0.18 * Math.sin(TAU * u * 2.0 - Math.PI * 0.5);
      sig[i] = Math.tanh(wave * 1.25) * pulse;
    }

    return this.toBuffer(sig, sr, 0.52);
  }

  /**
   * 대표님 버터 납치 + 유턴 타이어 스키드 효과음
   */
  private synthCeoAbduct(): AudioBuffer {
    const sr = 44100;
    const dur = 0.58;
    const n = Math.floor(sr * dur);
    const sig = new Float32Array(n);
    let phase = 0;
    let screechPhase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      // 1) 띠용-뿅 납치 팝 (0 ~ 0.24s)
      let popPart = 0;
      if (t < 0.26) {
        const u = t / 0.26;
        const freq = 340.0 * Math.pow(3.6, u) * (1.0 - 0.35 * u * u);
        phase += (TAU * freq) / sr;
        const env = Math.min(1, t / 0.008) * Math.exp(-t * 9.5);
        popPart = (0.78 * Math.sin(phase) + 0.22 * Math.sin(2 * phase)) * env;
      }
      // 2) 유턴 타이어 스키드 끽- (0.14 ~ 0.58s)
      let skidPart = 0;
      if (t >= 0.14) {
        const lt = t - 0.14;
        const sf = 1580.0 - 420.0 * (lt / 0.44) + 95.0 * Math.sin(TAU * 28.0 * lt);
        screechPhase += (TAU * sf) / sr;
        const env = Math.min(1, lt / 0.03) * Math.min(1, (0.44 - lt) / 0.09);
        skidPart = (0.42 * Math.sin(screechPhase) + 0.18 * Math.sin(1.47 * screechPhase)) * env * 0.55;
      }
      sig[i] = popPart + skidPart;
    }
    return this.toBuffer(sig, sr, 0.65);
  }

  private toBuffer(samples: Float32Array, sr: number, volume: number): AudioBuffer {
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    const scale = peak > 1e-6 ? (0.80 / peak) * volume : 0;
    const buf = this.ctx!.createBuffer(1, samples.length, sr);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      ch[i] = samples[i] * scale;
    }
    return buf;
  }

  private synthPpyong(pitchMul: number): AudioBuffer {
    const sr = 44100;
    const dur = 0.24;
    const n = Math.floor(sr * dur);
    const sig = new Float32Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const u = t / dur;
      const freq = 290.0 * pitchMul * Math.pow(5.1, Math.pow(u, 0.72));
      phase += (TAU * freq) / sr;
      const wave = 0.80 * Math.sin(phase) + 0.16 * Math.sin(2 * phase) + 0.04 * Math.sin(3 * phase);
      const pop = 0.28 * Math.sin(TAU * 420.0 * pitchMul * t) * Math.exp(-t * 95.0);
      const attack = Math.min(1.0, t / 0.005);
      const decay = Math.exp(-t * 10.5);
      const fadeOut = Math.min(1.0, (dur - t) / 0.025);
      sig[i] = (wave + pop) * attack * decay * fadeOut;
    }
    return this.toBuffer(sig, sr, 0.65);
  }

  private synthHonk(pitchMul: number): AudioBuffer {
    const sr = 44100;
    const dur = 0.48;
    const n = Math.floor(sr * dur);
    const sig = new Float32Array(n);
    const f1 = 392.0 * pitchMul;
    const f2 = 493.88 * pitchMul;

    const hornTone = (f: number, t: number) => {
      const p = TAU * f * t;
      return (
        0.50 * Math.sin(p) +
        0.30 * Math.sin(2 * p) +
        0.20 * Math.sin(3 * p) +
        0.12 * Math.sin(4 * p) +
        0.07 * Math.sin(5 * p)
      );
    };

    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const raw = Math.tanh((0.55 * hornTone(f1, t) + 0.45 * hornTone(f2, t)) * 1.45);
      let env = 0;
      if (t >= 0.0 && t < 0.145) {
        const lt = t;
        env = Math.min(1, lt / 0.01) * Math.min(1, (0.145 - lt) / 0.018);
      } else if (t >= 0.21 && t < 0.45) {
        const lt = t - 0.21;
        env = Math.min(1, lt / 0.01) * Math.min(1, (0.24 - lt) / 0.018);
      }
      sig[i] = raw * env;
    }
    return this.toBuffer(sig, sr, 0.50);
  }

  private synthBuzzer(freq: number, dur: number, volume: number): AudioBuffer {
    const sr = 44100;
    const n = Math.floor(sr * dur);
    const sig = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const p = TAU * freq * t;
      const wave = 0.72 * Math.sin(p) + 0.20 * Math.sin(3 * p) + 0.08 * Math.sin(5 * p);
      const a = Math.min(1, t / 0.006);
      const r = Math.min(1, (dur - t) / 0.030);
      sig[i] = wave * a * r;
    }
    return this.toBuffer(sig, sr, volume);
  }

  private playBuffer(buf: AudioBuffer | null, onEnded?: () => void): void {
    if (!this.initialized || !this.ctx || !this.compressor || !buf || this.muted) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.compressor);
      if (onEnded) src.onended = onEnded;
      src.start();
    } catch {
      onEnded?.();
    }
  }

  playPpyong(): void {
    if (!this.initialized || this.muted || this.ppyongBuffers.length === 0) return;
    const now = performance.now();
    // 100명+ 군집 충돌 시 오디오 스팸 & 클리핑 방지 (45ms 쿨다운 + 최대 6동시 보이스)
    if (now - this.lastPpyongMs < 45 || this.activePpyongVoices >= 6) return;
    this.lastPpyongMs = now;
    this.activePpyongVoices++;
    const buf = this.ppyongBuffers[Math.floor(Math.random() * this.ppyongBuffers.length)];
    this.playBuffer(buf, () => {
      this.activePpyongVoices = Math.max(0, this.activePpyongVoices - 1);
    });
  }

  playHonk(): void {
    if (!this.initialized || this.muted || this.honkBuffers.length === 0) return;
    const now = performance.now();
    if (now - this.lastHonkMs < 300) return;
    this.lastHonkMs = now;
    const buf = this.honkBuffers[Math.floor(Math.random() * this.honkBuffers.length)];
    this.playBuffer(buf);
  }

  playCountdown(tickVal: number): void {
    if (!this.initialized || this.muted) return;
    this.playBuffer(tickVal <= 0 ? this.beepGoBuffer : this.beepLowBuffer);
  }

  startCeoSiren(): void {
    if (!this.initialized || !this.ctx || !this.compressor || !this.ceoSirenBuffer) return;
    this.stopCeoSiren();
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.ceoSirenBuffer;
      src.loop = true;

      const gain = this.ctx.createGain();
      const now = this.ctx.currentTime;
      const targetGain = this.pausedState ? 0 : 0.48;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(targetGain, now + 0.04);

      src.connect(gain);
      gain.connect(this.compressor);
      src.start(now);

      this.sirenSource = src;
      this.sirenGain = gain;
      this.sirenActive = true;
    } catch {
      this.sirenSource = null;
      this.sirenGain = null;
      this.sirenActive = false;
    }
  }

  stopCeoSiren(): void {
    this.sirenActive = false;
    const src = this.sirenSource;
    const gain = this.sirenGain;
    this.sirenSource = null;
    this.sirenGain = null;

    if (!src || !gain || !this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.linearRampToValueAtTime(0.0001, now + 0.045);
      src.stop(now + 0.06);
    } catch {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
  }

  playCeoAbduct(): void {
    if (!this.initialized || this.muted) return;
    this.playBuffer(this.ceoAbductBuffer);
  }

  startBgm(): void {
    if (!this.bgmAudio) return;
    this.bgmAudio.currentTime = 0;
    this.bgmAudio.play().catch(() => {
      // Autoplay 정책으로 막힐 경우 다음 클릭 시 재시도 가능
    });
  }

  stopBgm(): void {
    this.stopCeoSiren();
    if (!this.bgmAudio) return;
    this.bgmAudio.pause();
    this.bgmAudio.currentTime = 0;
  }

  setPaused(paused: boolean): void {
    this.pausedState = paused;
    if (this.sirenActive && this.sirenGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.sirenGain.gain.cancelScheduledValues(now);
      this.sirenGain.gain.setValueAtTime(this.sirenGain.gain.value, now);
      this.sirenGain.gain.linearRampToValueAtTime(paused ? 0.0001 : 0.48, now + 0.04);
    }
    if (!this.bgmAudio) return;
    if (paused) this.bgmAudio.pause();
    else this.bgmAudio.play().catch(() => {});
  }

  adjustBgmVolume(delta: number): number {
    this.bgmVolume = clamp(this.bgmVolume + delta, 0, 1);
    if (this.bgmGain) this.bgmGain.gain.value = this.bgmVolume;
    return this.bgmVolume;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain) this.masterGain.gain.value = this.muted ? 0 : 1;
    return this.muted;
  }

  /**
   * 녹화(MediaRecorder)용 오디오 스트림 반환
   * - AudioContext가 running 상태일 때만 반환하여 MediaRecorder 정지/블로킹 방지
   */
  async getRecordingAudioStream(): Promise<MediaStream | null> {
    if (!this.ctx || !this.masterGain) return null;
    if (this.ctx.state === 'suspended') {
      try {
        await Promise.race([
          this.ctx.resume(),
          new Promise<void>((resolve) => setTimeout(resolve, 200)),
        ]);
      } catch {
        return null;
      }
    }
    if (this.ctx.state !== 'running') return null;

    if (!this.recordDest) {
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.recordDest);
    }
    return this.recordDest.stream;
  }
}
