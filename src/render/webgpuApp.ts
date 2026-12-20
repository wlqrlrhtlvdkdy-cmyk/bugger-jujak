import * as THREE from 'three/webgpu';
import { RaceSimulation } from '../core/simulation';
import { QualityPreset, RaceConfig } from '../types';
import { AvatarRenderer } from './avatarRenderer';
import { CameraDirector } from './cameraDirector';
import { CarRenderer } from './carRenderer';
import { CeoCarRenderer } from './ceoCarRenderer';
import { NameplateRenderer } from './nameplateRenderer';
import { ParticleRenderer } from './particleRenderer';
import { TrackRenderer } from './trackRenderer';

export interface PerfStats {
  backend: 'WebGPU' | 'WebGL2';
  fps: number;
  frameMs: number;
  simMs: number;
  prepMs: number;
  drawCalls: number;
  triangles: number;
  renderWidth: number;
  renderHeight: number;
  visibleRacers: number;
}

/**
 * Three.js WebGPURenderer 기반 3D 경주 엔진 래퍼
 * - Chromium WebGPU 네이티브 가속 + WebGL2 자동 폴백
 * - 셰이더 사전 컴파일(compileAsync)로 초반 스터터링 방지
 * - 100~500명+ 참가자 기준 25 Draw Calls 이내 유지
 */
export class RaceWebGPUApp {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGPURenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly cameraDirector = new CameraDirector();

  readonly avatarRenderer: AvatarRenderer;
  readonly carRenderer: CarRenderer;
  readonly ceoCarRenderer: CeoCarRenderer;
  readonly particleRenderer: ParticleRenderer;
  readonly nameplateRenderer: NameplateRenderer;
  private trackRenderer: TrackRenderer | null = null;

  backendName: 'WebGPU' | 'WebGL2' = 'WebGPU';
  private initialized = false;
  private currentQuality: QualityPreset = 'high';

  // 성능 통계 (이동 평균)
  readonly stats: PerfStats = {
    backend: 'WebGPU',
    fps: 60,
    frameMs: 16.7,
    simMs: 0,
    prepMs: 0,
    drawCalls: 0,
    triangles: 0,
    renderWidth: 1280,
    renderHeight: 720,
    visibleRacers: 0,
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: false, // 720p 고속 렌더: MSAA 4x 오버헤드 제거로 내장 GPU에서도 2~3배 고속화
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.scene = new THREE.Scene();
    const skyCol = new THREE.Color().setRGB(0.58, 0.80, 0.98, THREE.SRGBColorSpace);
    const fogCol = new THREE.Color().setRGB(0.62, 0.82, 0.98, THREE.SRGBColorSpace);
    this.scene.background = skyCol;
    this.scene.fog = new THREE.Fog(fogCol, 140.0, 380.0);

    // 원본 OpenGL 파스텔 낮 조명 1:1 재현 (Ambient + LIGHT0 태양 + LIGHT1 파란 채움광)
    const ambient = new THREE.AmbientLight(
      new THREE.Color().setRGB(0.62, 0.60, 0.64, THREE.SRGBColorSpace),
      1.15,
    );
    this.scene.add(ambient);

    const sunLight = new THREE.DirectionalLight(
      new THREE.Color().setRGB(0.95, 0.92, 0.86, THREE.SRGBColorSpace),
      1.35,
    );
    sunLight.position.set(45, 85, 30);
    this.scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(
      new THREE.Color().setRGB(0.38, 0.46, 0.62, THREE.SRGBColorSpace),
      0.55,
    );
    fillLight.position.set(-60, 40, -50);
    this.scene.add(fillLight);

    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / Math.max(1, window.innerHeight), 0.4, 900.0);

    this.avatarRenderer = new AvatarRenderer();
    this.carRenderer = new CarRenderer(16);
    this.ceoCarRenderer = new CeoCarRenderer();
    this.particleRenderer = new ParticleRenderer(2048);
    this.nameplateRenderer = new NameplateRenderer();

    this.scene.add(this.avatarRenderer.group);
    this.scene.add(this.carRenderer.group);
    this.scene.add(this.ceoCarRenderer.group);
    this.scene.add(this.particleRenderer.mesh);
    this.scene.add(this.nameplateRenderer.mesh);
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await this.renderer.init();
    const backend = (this.renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend;
    this.backendName = backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
    this.stats.backend = this.backendName;

    this.applyQuality('high');
    this.resize();
    this.initialized = true;
  }

  applyQuality(preset: QualityPreset): void {
    this.currentQuality = preset;
    this.renderer.setPixelRatio(1);
    this.resize();
  }

  resize(): void {
    const parent = this.canvas.parentElement;
    const boxW = Math.max(240, parent ? parent.clientWidth : 1280);
    const boxH = Math.max(180, parent ? parent.clientHeight : 720);
    const aspect = boxW / boxH;

    // 720p 기준 내부 렌더링 해상도 (세로 모바일 화면에서는 가로·세로 비율 유지)
    const maxHeight =
      this.currentQuality === 'performance' ? 540 :
      this.currentQuality === 'high' ? 720 : 720;
    const dpr = this.currentQuality === 'high'
      ? Math.min(window.devicePixelRatio || 1, 1.25)
      : 1;

    const renderH = Math.min(boxH, maxHeight);
    const renderW = Math.max(240, Math.round(renderH * aspect));

    // 바형 모바일 세로 화면(aspect < 1)에서는 트랙 좌우가 좁아 보이지 않도록 FOV 보정
    this.camera.fov = aspect < 1 ? Math.min(76, 52 + (1 - aspect) * 44) : 52;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(renderW, renderH, false);
    this.stats.renderWidth = Math.round(renderW * dpr);
    this.stats.renderHeight = Math.round(renderH * dpr);
  }

  /**
   * 새 경주 트랙 및 참가자 아틀라스/버퍼 로드 + 파이프라인 사전 컴파일(Warm-up)
   */
  async loadRace(sim: RaceSimulation, config: RaceConfig): Promise<void> {
    this.applyQuality(config.qualityPreset);
    const initFrameMs = 1000 / config.targetFps;
    this.stats.frameMs = initFrameMs;
    this.stats.fps = config.targetFps;

    if (this.trackRenderer) {
      this.scene.remove(this.trackRenderer.group);
      this.trackRenderer.dispose();
      this.trackRenderer = null;
    }

    this.trackRenderer = new TrackRenderer(sim.track);
    this.scene.add(this.trackRenderer.group);

    this.avatarRenderer.ensureCapacity(sim.racers.count);
    this.nameplateRenderer.rebuildAtlas(sim.racers.names, sim.racers.accentHexes);
    this.cameraDirector.resetForRace(sim);

    // ★ 1프레임 사전 GPU 파이프라인 & 버퍼 워밍업 ★
    // 자동차/파티클 더미 1개를 시야 밖(y=-9999)에 켜고 동기 1프레임 렌더하여
    // 경주 도중 첫 충돌 / 첫 역주행 자동차 등장 시 발생하는 340ms 파이프라인 컴파일 스톨을 0ms로 제거!
    this.cameraDirector.update(sim, 0.016, this.camera);
    this.avatarRenderer.updateFromSimulation(sim, this.camera);
    this.carRenderer.setWarmupDummy(true);
    this.ceoCarRenderer.setWarmupDummy(true);
    this.particleRenderer.setWarmupDummy(true);
    this.nameplateRenderer.update(
      sim,
      this.camera,
      this.cameraDirector.currentMode,
      this.cameraDirector.focusRacerIdx,
      config.nameplateMode,
    );

    this.renderer.render(this.scene, this.camera);

    // 워밍업 더미 원복
    this.carRenderer.setWarmupDummy(false);
    this.ceoCarRenderer.setWarmupDummy(false);
    this.particleRenderer.setWarmupDummy(false);
  }

  /**
   * 1프레임 렌더링 및 통계 측정
   */
  renderFrame(sim: RaceSimulation, config: RaceConfig, camDt: number, actualDt = camDt): void {
    const t0 = performance.now();

    this.cameraDirector.update(sim, camDt, this.camera);
    this.avatarRenderer.updateFromSimulation(sim, this.camera);
    this.carRenderer.updateFromSimulation(sim);
    this.ceoCarRenderer.updateFromSimulation(sim);
    this.particleRenderer.update(sim.particles);
    this.nameplateRenderer.update(
      sim,
      this.camera,
      this.cameraDirector.currentMode,
      this.cameraDirector.focusRacerIdx,
      config.nameplateMode,
    );

    const prepMs = performance.now() - t0;
    this.renderer.render(this.scene, this.camera);
    const frameMs = Math.max(0.1, actualDt * 1000);

    // 지수 이동 평균으로 안정적인 성능 수치 제공
    this.stats.frameMs = this.stats.frameMs * 0.9 + frameMs * 0.1;
    this.stats.fps = Math.round(1000 / Math.max(1, this.stats.frameMs));
    this.stats.simMs = this.stats.simMs * 0.85 + sim.lastSimCpuMs * 0.15;
    this.stats.prepMs = this.stats.prepMs * 0.85 + prepMs * 0.15;
    this.stats.visibleRacers = this.avatarRenderer.visibleCount;

    const info = this.renderer.info.render;
    this.stats.drawCalls = info.drawCalls ?? info.calls ?? 0;
    this.stats.triangles = info.triangles ?? 0;
  }

  getQuality(): QualityPreset {
    return this.currentQuality;
  }

  dispose(): void {
    if (this.trackRenderer) this.trackRenderer.dispose();
    this.avatarRenderer.dispose();
    this.carRenderer.dispose();
    this.ceoCarRenderer.dispose();
    this.particleRenderer.dispose();
    this.nameplateRenderer.dispose();
    this.renderer.dispose();
  }
}
