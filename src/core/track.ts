import { clamp, lerp, SeededRandom, smoothstep, TAU } from './math';

export const DEFAULT_TRACK_HALF_WIDTH = 7.6;

export interface TrackDecoration {
  kind: 'pumpkin' | 'tree';
  x: number;
  y: number;
  z: number;
  scale: number;
  rotDeg: number;
}

export function computeRequiredRunupLength(participantCount: number, halfWidth = DEFAULT_TRACK_HALF_WIDTH): number {
  const usableHalfW = Math.max(2.0, halfWidth - 1.25);
  const maxColsByWidth = Math.max(4, Math.floor((usableHalfW * 2) / 1.85) + 1);
  const cols = Math.min(Math.max(4, Math.ceil(Math.sqrt(participantCount * 1.4))), maxColsByWidth);
  const rows = Math.ceil(participantCount / cols);
  // row 0은 s=4.5, 마지막 row는 4.5 - (rows-1)*1.9. 0 이하로 내려가면 런업 연장
  const minS = 4.5 - (rows - 1) * 1.9;
  if (minS >= 1.5) return 0;
  return Math.ceil(-minS + 6.0);
}

/**
 * 3D 경주 트랙 생성기 (원본 raceraffle.py Track 100% 고증 + 100명+ 런업 그리드 연장 + 플랫 Float32Array 고속화)
 */
export class Track {
  readonly halfWidth: number;
  readonly curbWidth = 0.85;
  readonly seed: number;
  readonly runupLength: number;
  readonly totalLength: number; // 출발선(s=0) ~ 결승선(s=totalLength)
  readonly ds: number;
  readonly sampleCount: number;
  readonly startSampleIdx: number;

  // 플랫 배열 (length = sampleCount * 3)
  readonly points: Float32Array;
  readonly tangents: Float32Array;
  readonly rights: Float32Array;
  readonly ups: Float32Array;
  readonly curvatures: Float32Array;

  readonly minBound = new Float32Array(3);
  readonly maxBound = new Float32Array(3);
  readonly centerPoint = new Float32Array(3);

  // 구릉 초원 지형 높이맵
  terrainX0 = 0;
  terrainX1 = 0;
  terrainZ0 = 0;
  terrainZ1 = 0;
  terrainNx = 0;
  terrainNz = 0;
  terrainDx = 1;
  terrainDz = 1;
  terrainXs!: Float32Array;
  terrainZs!: Float32Array;
  terrainY!: Float32Array;        // [ix * nz + iz]
  terrainDist!: Float32Array;
  terrainNormals!: Float32Array;  // [(ix * nz + iz) * 3]

  readonly decorations: TrackDecoration[] = [];

  private readonly rng: SeededRandom;

  constructor(
    targetLength = 600.0,
    halfWidth = 7.6,
    runupLength = 0.0,
    seed?: number,
  ) {
    this.halfWidth = halfWidth;
    this.runupLength = Math.max(0, runupLength);
    this.seed = seed !== undefined ? seed : Math.floor(Math.random() * 999999) + 1;
    this.rng = new SeededRandom(this.seed);

    // 1. 19 제어점 생성 (급커브 3곳 포함)
    const numCtrl = 19;
    const ctrlPts: Array<[number, number, number]> = [];
    let x = 0;
    let z = 0;
    let y = 0;
    let zDir = this.rng.next() < 0.5 ? 1.0 : -1.0;
    const hillPhase1 = this.rng.uniform(0, TAU);
    const hillPhase2 = this.rng.uniform(0, TAU);

    ctrlPts.push([-26.0, 0.0, 0.0]);
    ctrlPts.push([0.0, 0.0, 0.0]);
    ctrlPts.push([26.0, 0.0, 0.0]);
    x = 26.0;

    const sharpIndices = new Set([5, 10, 14]);
    let i = 3;
    while (i < numCtrl - 2) {
      const frac = (i - 2) / Math.max(1, numCtrl - 5);
      const edgeFade = Math.sin(clamp(frac, 0, 1) * Math.PI);

      if (sharpIndices.has(i) && i < numCtrl - 3) {
        if (z > 12.0) zDir = -1.0;
        else if (z < -12.0) zDir = 1.0;

        const dx1 = this.rng.uniform(22.0, 28.0);
        const dz1 = zDir * this.rng.uniform(44.0, 58.0);
        x += dx1;
        z = clamp(z + dz1, -78.0, 78.0);
        const wave1 = 0.55 * Math.sin(i * 0.62 + hillPhase1) + 0.30 * Math.sin(i * 1.12 + hillPhase2) + 0.15;
        y = lerp(y, Math.max(0.0, (3.2 + 4.0 * wave1) * Math.pow(edgeFade, 0.7)), 0.65);
        ctrlPts.push([x, y, z]);

        zDir = z > 0 ? -1.0 : 1.0;
        const dx2 = this.rng.uniform(28.0, 34.0);
        const dz2 = zDir * this.rng.uniform(48.0, 62.0);
        x += dx2;
        z = clamp(z + dz2, -78.0, 78.0);
        i++;
        const frac2 = (i - 2) / Math.max(1, numCtrl - 5);
        const edgeFade2 = Math.sin(clamp(frac2, 0, 1) * Math.PI);
        const wave2 = 0.55 * Math.sin(i * 0.62 + hillPhase1) + 0.30 * Math.sin(i * 1.12 + hillPhase2) + 0.15;
        y = lerp(y, Math.max(0.0, (3.2 + 4.0 * wave2) * Math.pow(edgeFade2, 0.7)), 0.65);
        ctrlPts.push([x, y, z]);
        i++;
        continue;
      }

      const dx = this.rng.uniform(26.0, 34.0);
      const dz = zDir * this.rng.uniform(20.0, 34.0) * (0.55 + 0.45 * edgeFade);
      x += dx;
      z = clamp(z + dz, -74.0, 74.0);

      if (Math.abs(z) > 34.0 || (Math.abs(z) > 14.0 && this.rng.next() < 0.70)) {
        zDir = z > 0 ? -1.0 : 1.0;
      }

      const wave = 0.55 * Math.sin(i * 0.62 + hillPhase1) + 0.30 * Math.sin(i * 1.12 + hillPhase2) + 0.15;
      const yTarget = Math.max(0.0, (3.2 + 4.0 * wave) * Math.pow(edgeFade, 0.7));
      y = lerp(y, yTarget, 0.62);
      ctrlPts.push([x, y, z]);
      i++;
    }

    // 결승 직선 구간
    ctrlPts.push([x + 30.0, y * 0.35, z * 0.85]);
    ctrlPts.push([x + 62.0, 0.0, z * 0.78]);
    ctrlPts.push([x + 94.0, 0.0, z * 0.78]);

    // 2. Centripetal Catmull-Rom (alpha=0.5) 고밀도 샘플링
    const substeps = 32;
    const rawCount = (ctrlPts.length - 3) * substeps + 1;
    const rawArr = new Float32Array(rawCount * 3);
    let wr = 0;
    for (let k = 1; k < ctrlPts.length - 2; k++) {
      const p0 = ctrlPts[k - 1];
      const p1 = ctrlPts[k];
      const p2 = ctrlPts[k + 1];
      const p3 = ctrlPts[k + 2];
      for (let j = 0; j < substeps; j++) {
        const pt = Track.centripetalCatmullRom(p0, p1, p2, p3, j / substeps, 0.5);
        rawArr[wr++] = pt[0];
        rawArr[wr++] = pt[1];
        rawArr[wr++] = pt[2];
      }
    }
    const lastPt = ctrlPts[ctrlPts.length - 2];
    rawArr[wr++] = lastPt[0];
    rawArr[wr++] = lastPt[1];
    rawArr[wr++] = lastPt[2];

    // 3. 목표 길이로 스케일 정규화
    const rawCum = Track.cumulativeArcLength(rawArr, rawCount);
    const scale1 = targetLength / Math.max(rawCum[rawCount - 1], 1.0);
    const yScale1 = Math.min(scale1 * 1.15, 1.25);
    for (let k = 0; k < rawCount; k++) {
      rawArr[k * 3] *= scale1;
      rawArr[k * 3 + 1] *= yScale1;
      rawArr[k * 3 + 2] *= scale1;
    }

    // 4. 등간격 리샘플링 -> 스무딩 -> 재정규화 -> 최종 리샘플링
    const res1 = Track.resampleUniform(rawArr, rawCount, 0.70);
    const res = this.smoothTrackPoints(res1.pts, res1.count, res1.ds);

    const cum2 = Track.cumulativeArcLength(res.pts, res.count);
    const scale2 = targetLength / Math.max(cum2[res.count - 1], 1.0);
    const yScale2 = Math.min(scale2 * 1.05, 1.12);
    for (let k = 0; k < res.count; k++) {
      res.pts[k * 3] *= scale2;
      res.pts[k * 3 + 1] *= yScale2;
      res.pts[k * 3 + 2] *= scale2;
    }

    const mainRes = Track.resampleUniform(res.pts, res.count, 0.70);
    this.ds = mainRes.ds;
    this.totalLength = mainRes.totalLen;

    // 4.5 100명+ 출발 그리드용 후방 평탄 런업 구간 연장 (s < 0)
    const runupSteps = this.runupLength > 0 ? Math.ceil(this.runupLength / this.ds) : 0;
    this.runupLength = runupSteps * this.ds;
    this.startSampleIdx = runupSteps;
    const totalSamples = runupSteps + mainRes.count;
    this.sampleCount = totalSamples;
    this.points = new Float32Array(totalSamples * 3);

    // 시작 접선 방향 (+X 방향 평탄 출발선)
    const p0x = mainRes.pts[0], p0y = mainRes.pts[1], p0z = mainRes.pts[2];
    const p1x = mainRes.pts[3], p1y = mainRes.pts[4], p1z = mainRes.pts[5];
    let t0x = p1x - p0x, t0z = p1z - p0z;
    const t0Len = Math.hypot(t0x, t0z) || 1;
    t0x /= t0Len;
    t0z /= t0Len;

    for (let k = 0; k < runupSteps; k++) {
      const distBack = (runupSteps - k) * this.ds;
      this.points[k * 3] = p0x - t0x * distBack;
      this.points[k * 3 + 1] = p0y;
      this.points[k * 3 + 2] = p0z - t0z * distBack;
    }
    this.points.set(mainRes.pts, runupSteps * 3);

    // 5. 접선(Forward), 우측(Right), 위쪽(Up) 프레임 및 부호 곡률 계산
    this.tangents = new Float32Array(totalSamples * 3);
    this.rights = new Float32Array(totalSamples * 3);
    this.ups = new Float32Array(totalSamples * 3);
    this.curvatures = new Float32Array(totalSamples);

    for (let k = 0; k < totalSamples; k++) {
      const i0 = Math.max(0, k - 2);
      const i1 = Math.min(totalSamples - 1, k + 2);
      let tx = this.points[i1 * 3] - this.points[i0 * 3];
      let ty = this.points[i1 * 3 + 1] - this.points[i0 * 3 + 1];
      let tz = this.points[i1 * 3 + 2] - this.points[i0 * 3 + 2];
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen; ty /= tLen; tz /= tLen;

      // r = normalize(cross(t, (0,1,0))) = (-tz, 0, tx)
      let rx = -tz, ry = 0, rz = tx;
      const rLen = Math.hypot(rx, rz) || 1;
      rx /= rLen; rz /= rLen;

      // u = normalize(cross(r, t))
      let ux = ry * tz - rz * ty;
      let uy = rz * tx - rx * tz;
      let uz = rx * ty - ry * tx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen; uy /= uLen; uz /= uLen;

      const k3 = k * 3;
      this.tangents[k3] = tx; this.tangents[k3 + 1] = ty; this.tangents[k3 + 2] = tz;
      this.rights[k3] = rx;   this.rights[k3 + 1] = ry;   this.rights[k3 + 2] = rz;
      this.ups[k3] = ux;      this.ups[k3 + 1] = uy;      this.ups[k3 + 2] = uz;
    }

    const inv2ds = 1.0 / (2.0 * this.ds);
    for (let k = 1; k < totalSamples - 1; k++) {
      const p3 = (k - 1) * 3;
      const n3 = (k + 1) * 3;
      const k3 = k * 3;
      const dtx = (this.tangents[n3] - this.tangents[p3]) * inv2ds;
      const dty = (this.tangents[n3 + 1] - this.tangents[p3 + 1]) * inv2ds;
      const dtz = (this.tangents[n3 + 2] - this.tangents[p3 + 2]) * inv2ds;
      this.curvatures[k] = dtx * this.rights[k3] + dty * this.rights[k3 + 1] + dtz * this.rights[k3 + 2];
    }
    this.curvatures[0] = this.curvatures[1];
    this.curvatures[totalSamples - 1] = this.curvatures[totalSamples - 2];

    // 바운딩 박스
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let k = 0; k < totalSamples; k++) {
      const px = this.points[k * 3];
      const py = this.points[k * 3 + 1];
      const pz = this.points[k * 3 + 2];
      if (px < minX) minX = px; if (px > maxX) maxX = px;
      if (py < minY) minY = py; if (py > maxY) maxY = py;
      if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
    }
    this.minBound[0] = minX; this.minBound[1] = minY; this.minBound[2] = minZ;
    this.maxBound[0] = maxX; this.maxBound[1] = maxY; this.maxBound[2] = maxZ;
    this.centerPoint[0] = (minX + maxX) * 0.5;
    this.centerPoint[1] = (minY + maxY) * 0.5;
    this.centerPoint[2] = (minZ + maxZ) * 0.5;

    // 6. 구릉 초원 지형 높이맵
    this.buildTerrainGrid();

    // 7. 호박 & 나무 장식
    this.generateDecorations();
  }

  private static centripetalCatmullRom(
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    u: number,
    alpha = 0.5,
  ): [number, number, number] {
    const knot = (ti: number, a: [number, number, number], b: [number, number, number]) => {
      const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      return ti + Math.pow(Math.max(d, 1e-4), alpha);
    };
    const t0 = 0;
    const t1 = knot(t0, p0, p1);
    const t2 = knot(t1, p1, p2);
    const t3 = knot(t2, p2, p3);
    const t = t1 + (t2 - t1) * u;

    const out: [number, number, number] = [0, 0, 0];
    for (let d = 0; d < 3; d++) {
      const a1 = ((t1 - t) / (t1 - t0)) * p0[d] + ((t - t0) / (t1 - t0)) * p1[d];
      const a2 = ((t2 - t) / (t2 - t1)) * p1[d] + ((t - t1) / (t2 - t1)) * p2[d];
      const a3 = ((t3 - t) / (t3 - t2)) * p2[d] + ((t - t2) / (t3 - t2)) * p3[d];
      const b1 = ((t2 - t) / (t2 - t0)) * a1 + ((t - t0) / (t2 - t0)) * a2;
      const b2 = ((t3 - t) / (t3 - t1)) * a2 + ((t - t1) / (t3 - t1)) * a3;
      out[d] = ((t2 - t) / (t2 - t1)) * b1 + ((t - t1) / (t2 - t1)) * b2;
    }
    return out;
  }

  private static cumulativeArcLength(arr: Float32Array, count: number): Float32Array {
    const cum = new Float32Array(count);
    let total = 0;
    for (let i = 1; i < count; i++) {
      const dx = arr[i * 3] - arr[(i - 1) * 3];
      const dy = arr[i * 3 + 1] - arr[(i - 1) * 3 + 1];
      const dz = arr[i * 3 + 2] - arr[(i - 1) * 3 + 2];
      total += Math.hypot(dx, dy, dz);
      cum[i] = total;
    }
    return cum;
  }

  private static resampleUniform(
    arr: Float32Array,
    count: number,
    dsTarget: number,
  ): { pts: Float32Array; count: number; ds: number; totalLen: number } {
    const cum = Track.cumulativeArcLength(arr, count);
    const totalLen = cum[count - 1];
    const nSamples = Math.max(4, Math.floor(totalLen / dsTarget) + 1);
    const ds = totalLen / (nSamples - 1);
    const pts = new Float32Array(nSamples * 3);

    let srcIdx = 0;
    for (let i = 0; i < nSamples; i++) {
      const s = i === nSamples - 1 ? totalLen : i * ds;
      while (srcIdx < count - 2 && cum[srcIdx + 1] < s) {
        srcIdx++;
      }
      const s0 = cum[srcIdx];
      const s1 = cum[srcIdx + 1];
      const f = s1 > s0 ? clamp((s - s0) / (s1 - s0), 0, 1) : 0;
      pts[i * 3] = lerp(arr[srcIdx * 3], arr[(srcIdx + 1) * 3], f);
      pts[i * 3 + 1] = lerp(arr[srcIdx * 3 + 1], arr[(srcIdx + 1) * 3 + 1], f);
      pts[i * 3 + 2] = lerp(arr[srcIdx * 3 + 2], arr[(srcIdx + 1) * 3 + 2], f);
    }
    return { pts, count: nSamples, ds, totalLen };
  }

  private smoothTrackPoints(
    inPts: Float32Array,
    inCount: number,
    inDs: number,
  ): { pts: Float32Array; count: number; ds: number } {
    let pts: Float32Array = new Float32Array(inPts);
    let n = inCount;
    let ds = inDs;

    // 1) 고도(Y) 가우시안 스무딩 3회
    const radY = 10;
    const ky = new Float32Array(radY * 2 + 1);
    let kySum = 0;
    for (let k = -radY; k <= radY; k++) {
      const v = Math.exp(-0.5 * Math.pow(k / 4.2, 2));
      ky[k + radY] = v;
      kySum += v;
    }
    for (let k = 0; k < ky.length; k++) ky[k] /= kySum;

    let yCol = new Float32Array(n);
    for (let i = 0; i < n; i++) yCol[i] = pts[i * 3 + 1];
    const yNext = new Float32Array(n);
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < n; i++) {
        let acc = 0;
        for (let k = -radY; k <= radY; k++) {
          const idx = clamp(i + k, 0, n - 1);
          acc += yCol[idx] * ky[k + radY];
        }
        yNext[i] = acc;
      }
      yCol.set(yNext);
    }
    for (let i = 0; i < n; i++) {
      const s = i * ds;
      const sEnd = (n - 1 - i) * ds;
      const wStart = smoothstep((s - 8.0) / 28.0);
      const wEnd = smoothstep((sEnd - 12.0) / 30.0);
      pts[i * 3 + 1] = Math.max(0.0, yCol[i] * wStart * wEnd);
    }

    // 2) 수평(X, Z) 곡률 제한 반복 스무딩 + 호길이 재매개변수화
    const minRadius = this.halfWidth + this.curbWidth + 3.2;
    const maxCurv = 1.0 / minRadius;

    for (let outer = 0; outer < 14; outer++) {
      const lockMask = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const s = i * ds;
        const sEnd = (n - 1 - i) * ds;
        lockMask[i] = smoothstep((s - 8.0) / 14.0) * smoothstep((sEnd - 10.0) / 16.0);
      }

      const rawW = new Float32Array(n);
      const smW = new Float32Array(n);
      const nextX = new Float32Array(n);
      const nextZ = new Float32Array(n);
      let converged = false;

      for (let inner = 0; inner < 18; inner++) {
        let maxExcess = 0;
        rawW.fill(0);
        for (let i = 1; i < n - 1; i++) {
          const xPrev = pts[(i - 1) * 3], zPrev = pts[(i - 1) * 3 + 2];
          const xCur = pts[i * 3], zCur = pts[i * 3 + 2];
          const xNext = pts[(i + 1) * 3], zNext = pts[(i + 1) * 3 + 2];

          const vpx = xCur - xPrev, vpz = zCur - zPrev;
          const vnx = xNext - xCur, vnz = zNext - zCur;
          const lp = Math.max(Math.hypot(vpx, vpz), 1e-4);
          const ln = Math.max(Math.hypot(vnx, vnz), 1e-4);
          const duX = vnx / ln - vpx / lp;
          const duZ = vnz / ln - vpz / lp;
          const curv = Math.hypot(duX, duZ) / (0.5 * (lp + ln));
          const excess = Math.max(0.0, curv - maxCurv * 0.90);
          if (excess > maxExcess) maxExcess = excess;
          rawW[i] = clamp((excess / maxCurv) * 2.2, 0.0, 0.72);
        }

        if (maxExcess <= 1e-5) {
          converged = true;
          break;
        }

        // 11-tap box blur on weights
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let k = -5; k <= 5; k++) {
            sum += rawW[clamp(i + k, 0, n - 1)];
          }
          smW[i] = (sum / 11.0) * lockMask[i];
        }

        for (let i = 1; i < n - 1; i++) {
          const avg1X = 0.5 * (pts[(i - 1) * 3] + pts[(i + 1) * 3]);
          const avg1Z = 0.5 * (pts[(i - 1) * 3 + 2] + pts[(i + 1) * 3 + 2]);
          const iM4 = Math.max(0, i - 4);
          const iP4 = Math.min(n - 1, i + 4);
          const avg4X = 0.5 * (pts[iM4 * 3] + pts[iP4 * 3]);
          const avg4Z = 0.5 * (pts[iM4 * 3 + 2] + pts[iP4 * 3 + 2]);
          const tx = 0.60 * avg1X + 0.40 * avg4X;
          const tz = 0.60 * avg1Z + 0.40 * avg4Z;
          const w = smW[i];
          nextX[i] = pts[i * 3] * (1.0 - w) + tx * w;
          nextZ[i] = pts[i * 3 + 2] * (1.0 - w) + tz * w;
        }
        for (let i = 1; i < n - 1; i++) {
          pts[i * 3] = nextX[i];
          pts[i * 3 + 2] = nextZ[i];
        }
      }

      if (converged) break;
      const re = Track.resampleUniform(pts, n, ds);
      pts = re.pts;
      n = re.count;
      ds = re.ds;
    }

    // 3) 미세한 곡률 불연속 정리 (r=3 가우시안 2회)
    const rXz = 3;
    const k2 = new Float32Array(rXz * 2 + 1);
    let k2Sum = 0;
    for (let k = -rXz; k <= rXz; k++) {
      const v = Math.exp(-0.5 * Math.pow(k / 1.35, 2));
      k2[k + rXz] = v;
      k2Sum += v;
    }
    for (let k = 0; k < k2.length; k++) k2[k] /= k2Sum;

    const tmp = new Float32Array(n);
    for (let iter = 0; iter < 2; iter++) {
      for (const dim of [0, 2]) {
        for (let i = 0; i < n; i++) {
          let acc = 0;
          for (let k = -rXz; k <= rXz; k++) {
            acc += pts[clamp(i + k, 0, n - 1) * 3 + dim] * k2[k + rXz];
          }
          const s = i * ds;
          const sEnd = (n - 1 - i) * ds;
          const w = smoothstep((s - 6.0) / 14.0) * smoothstep((sEnd - 8.0) / 16.0);
          tmp[i] = lerp(pts[i * 3 + dim], acc, w);
        }
        for (let i = 0; i < n; i++) pts[i * 3 + dim] = tmp[i];
      }
    }

    return { pts, count: n, ds };
  }

  private buildTerrainGrid(): void {
    const margin = 165.0;
    this.terrainX0 = this.minBound[0] - margin;
    this.terrainX1 = this.maxBound[0] + margin;
    this.terrainZ0 = this.minBound[2] - margin;
    this.terrainZ1 = this.maxBound[2] + margin;

    const cell = 7.5;
    const nx = Math.max(24, Math.ceil((this.terrainX1 - this.terrainX0) / cell) + 1);
    const nz = Math.max(24, Math.ceil((this.terrainZ1 - this.terrainZ0) / cell) + 1);
    this.terrainNx = nx;
    this.terrainNz = nz;

    this.terrainXs = new Float32Array(nx);
    this.terrainZs = new Float32Array(nz);
    for (let i = 0; i < nx; i++) this.terrainXs[i] = lerp(this.terrainX0, this.terrainX1, i / (nx - 1));
    for (let j = 0; j < nz; j++) this.terrainZs[j] = lerp(this.terrainZ0, this.terrainZ1, j / (nz - 1));
    this.terrainDx = this.terrainXs[1] - this.terrainXs[0];
    this.terrainDz = this.terrainZs[1] - this.terrainZs[0];

    const p1 = this.rng.uniform(0, TAU);
    const p2 = this.rng.uniform(0, TAU);
    const p3 = this.rng.uniform(0, TAU);
    const p4 = this.rng.uniform(0, TAU);

    // 2스텝 간격 트랙 포인트 캐시
    const subCount = Math.ceil(this.sampleCount / 2);
    const subX = new Float32Array(subCount);
    const subY = new Float32Array(subCount);
    const subZ = new Float32Array(subCount);
    for (let k = 0; k < subCount; k++) {
      const idx = Math.min(k * 2, this.sampleCount - 1) * 3;
      subX[k] = this.points[idx];
      subY[k] = this.points[idx + 1];
      subZ[k] = this.points[idx + 2];
    }

    const totalCells = nx * nz;
    const heightGrid = new Float32Array(totalCells);
    const distGrid = new Float32Array(totalCells);
    const trackYGrid = new Float32Array(totalCells);

    const innerR = this.halfWidth + this.curbWidth + 2.4;
    const outerR = 38.0;
    const invSpan = 1.0 / Math.max(outerR - innerR, 1.0);

    for (let ix = 0; ix < nx; ix++) {
      const gx = this.terrainXs[ix];
      const rowOff = ix * nz;
      for (let iz = 0; iz < nz; iz++) {
        const gz = this.terrainZs[iz];
        const cellIdx = rowOff + iz;

        const hills =
          1.75 * Math.sin(gx * 0.017 + p1) * Math.cos(gz * 0.019 + p2) +
          1.05 * Math.sin(gx * 0.031 - gz * 0.024 + p3) +
          0.55 * Math.cos(gx * 0.048 + gz * 0.043 + p4);
        const baseH = -1.6 + hills;

        let bestD2 = Infinity;
        let bestY = 0;
        for (let k = 0; k < subCount; k++) {
          const dx = gx - subX[k];
          const dz = gz - subZ[k];
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestY = subY[k];
          }
        }
        const dist = Math.sqrt(bestD2);
        distGrid[cellIdx] = dist;
        trackYGrid[cellIdx] = bestY;

        const tBlend = clamp((dist - innerR) * invSpan, 0, 1);
        const tSmooth = tBlend * tBlend * (3 - 2 * tBlend);

        const farT = clamp((dist - 46.0) / 85.0, 0, 1);
        const farSmooth = farT * farT * (3 - 2 * farT);
        const farHills = Math.max(0.0, hills + 1.8) * 1.9 * farSmooth;

        const underTrackH = bestY - 1.25;
        let targetOuterH = baseH + farHills;
        const nearCap = bestY - 0.55 + Math.max(0.0, dist - innerR) * 0.20;
        if (targetOuterH > nearCap) targetOuterH = nearCap;

        heightGrid[cellIdx] = underTrackH * (1 - tSmooth) + targetOuterH * tSmooth;
      }
    }

    // 3x3 스무딩 2회 + 트랙 직하 안전 클램프
    const smGrid = new Float32Array(totalCells);
    const roadClampR = this.halfWidth + this.curbWidth + 1.8;
    for (let iter = 0; iter < 2; iter++) {
      for (let ix = 0; ix < nx; ix++) {
        const xm = Math.max(0, ix - 1) * nz;
        const x0 = ix * nz;
        const xp = Math.min(nx - 1, ix + 1) * nz;
        for (let iz = 0; iz < nz; iz++) {
          const zm = Math.max(0, iz - 1);
          const zp = Math.min(nz - 1, iz + 1);
          const val =
            (heightGrid[xm + zm] + 2 * heightGrid[xm + iz] + heightGrid[xm + zp] +
             2 * heightGrid[x0 + zm] + 4 * heightGrid[x0 + iz] + 2 * heightGrid[x0 + zp] +
             heightGrid[xp + zm] + 2 * heightGrid[xp + iz] + heightGrid[xp + zp]) / 16.0;
          const ci = x0 + iz;
          smGrid[ci] = distGrid[ci] < roadClampR ? Math.min(val, trackYGrid[ci] - 1.05) : val;
        }
      }
      heightGrid.set(smGrid);
    }

    this.terrainY = heightGrid;
    this.terrainDist = distGrid;
    this.terrainNormals = new Float32Array(totalCells * 3);

    // 중앙차분 법선
    for (let ix = 0; ix < nx; ix++) {
      const ix0 = Math.max(0, ix - 1);
      const ix1 = Math.min(nx - 1, ix + 1);
      const spanX = (ix1 - ix0) * this.terrainDx;
      for (let iz = 0; iz < nz; iz++) {
        const iz0 = Math.max(0, iz - 1);
        const iz1 = Math.min(nz - 1, iz + 1);
        const spanZ = (iz1 - iz0) * this.terrainDz;

        const dhdx = (heightGrid[ix1 * nz + iz] - heightGrid[ix0 * nz + iz]) / spanX;
        const dhdz = (heightGrid[ix * nz + iz1] - heightGrid[ix * nz + iz0]) / spanZ;
        const nxv = -dhdx, nyv = 1.0, nzv = -dhdz;
        const invL = 1.0 / Math.max(Math.hypot(nxv, nyv, nzv), 1e-5);
        const o = (ix * nz + iz) * 3;
        this.terrainNormals[o] = nxv * invL;
        this.terrainNormals[o + 1] = nyv * invL;
        this.terrainNormals[o + 2] = nzv * invL;
      }
    }
  }

  getGroundHeight(x: number, z: number): number {
    const fx = (x - this.terrainX0) / this.terrainDx;
    const fz = (z - this.terrainZ0) / this.terrainDz;
    const ix0 = clamp(Math.floor(fx), 0, this.terrainNx - 2);
    const iz0 = clamp(Math.floor(fz), 0, this.terrainNz - 2);
    const tx = clamp(fx - ix0, 0, 1);
    const tz = clamp(fz - iz0, 0, 1);

    const nz = this.terrainNz;
    const h00 = this.terrainY[ix0 * nz + iz0];
    const h10 = this.terrainY[(ix0 + 1) * nz + iz0];
    const h01 = this.terrainY[ix0 * nz + (iz0 + 1)];
    const h11 = this.terrainY[(ix0 + 1) * nz + (iz0 + 1)];
    const h0 = h00 * (1 - tx) + h10 * tx;
    const h1 = h01 * (1 - tx) + h11 * tx;
    return h0 * (1 - tz) + h1 * tz;
  }

  private generateDecorations(): void {
    const n = this.sampleCount;
    const minClear = this.halfWidth + this.curbWidth + 5.8;
    const minClearSq = minClear * minClear;

    for (let i = 10; i < n - 10; i += 10) {
      const i3 = i * 3;
      for (const side of [-1.0, 1.0]) {
        if (this.rng.next() < 0.62) {
          const offset = side * (this.halfWidth + this.curbWidth + this.rng.uniform(6.5, 22.0));
          const px = this.points[i3] + this.rights[i3] * offset;
          const pz = this.points[i3 + 2] + this.rights[i3 + 2] * offset;

          let tooClose = false;
          for (let k = 0; k < n; k += 4) {
            const dx = this.points[k * 3] - px;
            const dz = this.points[k * 3 + 2] - pz;
            if (dx * dx + dz * dz < minClearSq) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;

          const py = this.getGroundHeight(px, pz) - 0.14;
          const kind = this.rng.next() < 0.44 ? 'pumpkin' : 'tree';
          this.decorations.push({
            kind,
            x: px,
            y: py,
            z: pz,
            scale: this.rng.uniform(0.88, 1.52),
            rotDeg: this.rng.uniform(0, 360),
          });
        }
      }
    }
  }

  /**
   * Zero-GC 트랙 샘플링: s in [-runupLength, totalLength]
   */
  sampleInto(
    s: number,
    outP: Float32Array,
    outT: Float32Array,
    outR: Float32Array,
    outU: Float32Array,
  ): void {
    const sShifted = clamp(s + this.runupLength, 0, this.totalLength + this.runupLength);
    const idxF = sShifted / this.ds;
    const i0 = Math.min(Math.floor(idxF), this.sampleCount - 1);
    const i1 = Math.min(i0 + 1, this.sampleCount - 1);
    const frac = idxF - i0;
    const inv = 1.0 - frac;

    const a = i0 * 3;
    const b = i1 * 3;

    outP[0] = this.points[a] * inv + this.points[b] * frac;
    outP[1] = this.points[a + 1] * inv + this.points[b + 1] * frac;
    outP[2] = this.points[a + 2] * inv + this.points[b + 2] * frac;

    let tx = this.tangents[a] * inv + this.tangents[b] * frac;
    let ty = this.tangents[a + 1] * inv + this.tangents[b + 1] * frac;
    let tz = this.tangents[a + 2] * inv + this.tangents[b + 2] * frac;
    const tL = Math.hypot(tx, ty, tz) || 1;
    outT[0] = tx / tL; outT[1] = ty / tL; outT[2] = tz / tL;

    let rx = this.rights[a] * inv + this.rights[b] * frac;
    let ry = this.rights[a + 1] * inv + this.rights[b + 1] * frac;
    let rz = this.rights[a + 2] * inv + this.rights[b + 2] * frac;
    const rL = Math.hypot(rx, ry, rz) || 1;
    outR[0] = rx / rL; outR[1] = ry / rL; outR[2] = rz / rL;

    let ux = this.ups[a] * inv + this.ups[b] * frac;
    let uy = this.ups[a + 1] * inv + this.ups[b + 1] * frac;
    let uz = this.ups[a + 2] * inv + this.ups[b + 2] * frac;
    const uL = Math.hypot(ux, uy, uz) || 1;
    outU[0] = ux / uL; outU[1] = uy / uL; outU[2] = uz / uL;
  }

  /**
   * Zero-GC 트랙(s, d, h) -> 월드(x, y, z) 변환
   */
  trackToWorldInto(s: number, d: number, h: number, out: Float32Array, offset: number): void {
    const sShifted = clamp(s + this.runupLength, 0, this.totalLength + this.runupLength);
    const idxF = sShifted / this.ds;
    const i0 = Math.min(Math.floor(idxF), this.sampleCount - 1);
    const i1 = Math.min(i0 + 1, this.sampleCount - 1);
    const frac = idxF - i0;
    const inv = 1.0 - frac;

    const a = i0 * 3;
    const b = i1 * 3;

    const px = this.points[a] * inv + this.points[b] * frac;
    const py = this.points[a + 1] * inv + this.points[b + 1] * frac;
    const pz = this.points[a + 2] * inv + this.points[b + 2] * frac;

    let rx = this.rights[a] * inv + this.rights[b] * frac;
    let ry = this.rights[a + 1] * inv + this.rights[b + 1] * frac;
    let rz = this.rights[a + 2] * inv + this.rights[b + 2] * frac;
    const rL = Math.hypot(rx, ry, rz) || 1;
    rx /= rL; ry /= rL; rz /= rL;

    let ux = this.ups[a] * inv + this.ups[b] * frac;
    let uy = this.ups[a + 1] * inv + this.ups[b + 1] * frac;
    let uz = this.ups[a + 2] * inv + this.ups[b + 2] * frac;
    const uL = Math.hypot(ux, uy, uz) || 1;
    ux /= uL; uy /= uL; uz /= uL;

    out[offset] = px + rx * d + ux * h;
    out[offset + 1] = py + ry * d + uy * h;
    out[offset + 2] = pz + rz * d + uz * h;
  }
}
