import * as THREE from 'three/webgpu';
import { clamp, DEG2RAD, lerp } from '../core/math';
import { Track } from '../core/track';
import { RigMeshBuilder } from '../avatars/primitives';

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

class StaticColorMeshBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];

  emit(
    px: number, py: number, pz: number,
    nx: number, ny: number, nz: number,
    r: number, g: number, b: number,
  ): number {
    const id = this.pos.length / 3;
    this.pos.push(px, py, pz);
    this.nrm.push(nx, ny, nz);
    this.col.push(srgbToLinear(r), srgbToLinear(g), srgbToLinear(b));
    return id;
  }

  quad(i0: number, i1: number, i2: number, i3: number): void {
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }

  quadDouble(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    na: [number, number, number],
    nb: [number, number, number],
    nc: [number, number, number],
    nd: [number, number, number],
    ca: [number, number, number],
    cb: [number, number, number],
    cc: [number, number, number],
    cd: [number, number, number],
  ): void {
    const i0 = this.emit(a[0], a[1], a[2], na[0], na[1], na[2], ca[0], ca[1], ca[2]);
    const i1 = this.emit(b[0], b[1], b[2], nb[0], nb[1], nb[2], cb[0], cb[1], cb[2]);
    const i2 = this.emit(c[0], c[1], c[2], nc[0], nc[1], nc[2], cc[0], cc[1], cc[2]);
    const i3 = this.emit(d[0], d[1], d[2], nd[0], nd[1], nd[2], cd[0], cd[1], cd[2]);
    this.quad(i0, i1, i2, i3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

function buildPostGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  b.setColor(0.92, 0.90, 0.85);
  b.push();
  b.translate(0, -0.18, 0);
  b.addFrustum(0.14, 0.13, 1.03, 8);
  b.translate(0, 1.08, 0);
  b.setColor(0.98, 0.55, 0.18);
  b.addSphere(0.18, 8, 6);
  b.pop();
  return b.build();
}

function buildPumpkinGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  b.setColor(0.95, 0.46, 0.12);
  for (const angle of [0, 60, 120]) {
    b.push();
    b.translate(0, 0.68, 0);
    b.rotateDeg(angle, 0, 1, 0);
    b.scale(1.15, 0.85, 0.88);
    b.addSphere(0.95, 10, 8);
    b.pop();
  }
  b.push();
  b.translate(0, 1.38, 0);
  b.rotateDeg(14, 0, 0, 1);
  b.setColor(0.24, 0.52, 0.20);
  b.addFrustum(0.18, 0.08, 0.55, 7);
  b.pop();
  return b.build();
}

function buildTreeGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  b.push();
  b.translate(0, -0.45, 0);
  b.setColor(0.48, 0.32, 0.20);
  b.addFrustum(0.50, 0.30, 3.25, 8);
  b.pop();

  b.push();
  b.translate(0, 3.6, 0);
  b.setColor(0.32, 0.68, 0.36);
  b.addSphere(1.85, 10, 8);
  b.translate(0.9, -0.4, 0.5);
  b.setColor(0.38, 0.74, 0.40);
  b.addSphere(1.25, 9, 7);
  b.translate(-1.7, 0.1, -0.7);
  b.addSphere(1.30, 9, 7);
  b.pop();
  return b.build();
}

function buildGateGeometry(hw: number, isFinish: boolean): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  const gateH = 8.5;
  const pillarCol: [number, number, number] = isFinish ? [0.95, 0.72, 0.15] : [0.35, 0.72, 0.95];

  for (const side of [-1, 1]) {
    b.push();
    b.translate(side * hw, 0, 0);
    b.push();
    b.translate(0, -2.6, 0);
    b.setColor(0.55, 0.56, 0.62);
    b.addFrustum(0.72, 0.60, 2.75, 12);
    b.pop();

    b.setColor(...pillarCol);
    b.addFrustum(0.55, 0.45, gateH, 12);

    b.translate(0, gateH + 0.55, 0);
    b.setColor(0.98, 0.50, 0.14);
    b.scale(1.15, 0.88, 1.15);
    b.addSphere(0.75, 12, 8);
    b.pop();
  }

  b.push();
  b.translate(0, gateH - 0.6, 0);
  if (isFinish) b.setColor(0.18, 0.14, 0.24);
  else b.setColor(0.16, 0.30, 0.48);
  b.addBox(hw * 2.15, 1.7, 0.8);

  b.translate(0, 0.95, 0);
  if (isFinish) b.setColor(1.0, 0.82, 0.22);
  else b.setColor(0.60, 0.90, 1.0);
  b.addBox(hw * 2.2, 0.25, 0.9);
  b.pop();

  return b.build();
}

/**
 * 정적 트랙 + 구릉 초원 + 제방 + 연석 + 게이트 + Instanced 장식/포스트 (총 5~6 Draw Calls)
 */
export class TrackRenderer {
  readonly group = new THREE.Group();
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  constructor(track: Track) {
    const mainMat = new THREE.MeshLambertNodeMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    const instMat = new THREE.MeshLambertNodeMaterial({
      vertexColors: true,
    });
    this.materials.push(mainMat, instMat);

    // 1. 지형 + 제방 + 도로 + 중앙선 + 연석 + 연속 경계 레일 통합 메시
    const worldGeom = this.buildWorldMesh(track);
    this.geometries.push(worldGeom);
    const worldMesh = new THREE.Mesh(worldGeom, mainMat);
    worldMesh.frustumCulled = false;
    this.group.add(worldMesh);

    // 2. 출발 & 결승 게이트 (2개)
    const gateHw = track.halfWidth + 1.0;
    this.addGate(track, 0.0, gateHw, false, instMat);
    this.addGate(track, track.totalLength - 1.0, gateHw, true, instMat);

    // 3. 경계 레일 포스트 (InstancedMesh 1 Draw Call)
    const postGeom = buildPostGeometry();
    this.geometries.push(postGeom);
    const postCoords: Array<[number, number, number]> = [];
    const n = track.sampleCount;
    const hw = track.halfWidth;
    for (let i = 0; i < n; i += 8) {
      const i3 = i * 3;
      const px = track.points[i3], py = track.points[i3 + 1], pz = track.points[i3 + 2];
      const rx = track.rights[i3], ry = track.rights[i3 + 1], rz = track.rights[i3 + 2];
      for (const side of [-1, 1]) {
        const off = side * (hw + 0.52);
        postCoords.push([px + rx * off, py + ry * off, pz + rz * off]);
      }
    }
    const postInst = new THREE.InstancedMesh(postGeom, instMat, postCoords.length);
    const mat4 = new THREE.Matrix4();
    for (let k = 0; k < postCoords.length; k++) {
      const [x, y, z] = postCoords[k];
      mat4.makeTranslation(x, y, z);
      postInst.setMatrixAt(k, mat4);
    }
    postInst.instanceMatrix.needsUpdate = true;
    postInst.frustumCulled = false;
    this.group.add(postInst);

    // 4. 호박 & 나무 장식 (각 1 InstancedMesh)
    const pumpkins = track.decorations.filter((d) => d.kind === 'pumpkin');
    const trees = track.decorations.filter((d) => d.kind === 'tree');
    const q = new THREE.Quaternion();
    const posV = new THREE.Vector3();
    const sclV = new THREE.Vector3();
    const yAxis = new THREE.Vector3(0, 1, 0);

    if (pumpkins.length > 0) {
      const pGeom = buildPumpkinGeometry();
      this.geometries.push(pGeom);
      const pInst = new THREE.InstancedMesh(pGeom, instMat, pumpkins.length);
      for (let k = 0; k < pumpkins.length; k++) {
        const d = pumpkins[k];
        posV.set(d.x, d.y, d.z);
        q.setFromAxisAngle(yAxis, d.rotDeg * DEG2RAD);
        sclV.set(d.scale, d.scale, d.scale);
        mat4.compose(posV, q, sclV);
        pInst.setMatrixAt(k, mat4);
      }
      pInst.instanceMatrix.needsUpdate = true;
      pInst.frustumCulled = false;
      this.group.add(pInst);
    }

    if (trees.length > 0) {
      const tGeom = buildTreeGeometry();
      this.geometries.push(tGeom);
      const tInst = new THREE.InstancedMesh(tGeom, instMat, trees.length);
      for (let k = 0; k < trees.length; k++) {
        const d = trees[k];
        posV.set(d.x, d.y, d.z);
        q.setFromAxisAngle(yAxis, d.rotDeg * DEG2RAD);
        sclV.set(d.scale, d.scale, d.scale);
        mat4.compose(posV, q, sclV);
        tInst.setMatrixAt(k, mat4);
      }
      tInst.instanceMatrix.needsUpdate = true;
      tInst.frustumCulled = false;
      this.group.add(tInst);
    }
  }

  private addGate(track: Track, s: number, hw: number, isFinish: boolean, mat: THREE.Material): void {
    const p = new Float32Array(3), t = new Float32Array(3), r = new Float32Array(3), u = new Float32Array(3);
    track.sampleInto(s, p, t, r, u);
    const geom = buildGateGeometry(hw, isFinish);
    this.geometries.push(geom);
    const mesh = new THREE.Mesh(geom, mat);
    const m = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(r[0], r[1], r[2]),
      new THREE.Vector3(u[0], u[1], u[2]),
      new THREE.Vector3(t[0], t[1], t[2]),
    );
    m.setPosition(p[0], p[1], p[2]);
    mesh.applyMatrix4(m);
    this.group.add(mesh);
  }

  private buildWorldMesh(track: Track): THREE.BufferGeometry {
    const b = new StaticColorMeshBuilder();

    // 1. 구릉 초원 지형
    const nx = track.terrainNx;
    const nz = track.terrainNz;
    const xs = track.terrainXs;
    const zs = track.terrainZs;
    const ys = track.terrainY;
    const nrms = track.terrainNormals;

    const vertIds = new Int32Array(nx * nz);
    for (let ix = 0; ix < nx; ix++) {
      const vx = xs[ix];
      for (let iz = 0; iz < nz; iz++) {
        const ci = ix * nz + iz;
        const vy = ys[ci];
        const vz = zs[iz];
        const ht = clamp((vy + 2.8) / 8.5, 0, 1);
        const patch = 0.022 * Math.sin(vx * 0.052) * Math.cos(vz * 0.052);
        const rc = clamp(lerp(0.31, 0.44, ht) + patch, 0.25, 0.52);
        const gc = clamp(lerp(0.58, 0.72, ht) + patch, 0.50, 0.78);
        const bc = clamp(lerp(0.31, 0.39, ht) + patch * 0.6, 0.26, 0.46);
        vertIds[ci] = b.emit(vx, vy, vz, nrms[ci * 3], nrms[ci * 3 + 1], nrms[ci * 3 + 2], rc, gc, bc);
      }
    }
    for (let ix = 0; ix < nx - 1; ix++) {
      for (let iz = 0; iz < nz - 1; iz++) {
        const i00 = vertIds[ix * nz + iz];
        const i01 = vertIds[ix * nz + (iz + 1)];
        const i11 = vertIds[(ix + 1) * nz + (iz + 1)];
        const i10 = vertIds[(ix + 1) * nz + iz];
        b.quad(i00, i01, i11, i10);
      }
    }

    const n = track.sampleCount;
    const hw = track.halfWidth;
    const curbW = track.curbWidth;
    const edgeBase = hw + curbW;
    const pts = track.points;
    const rts = track.rights;
    const ups = track.ups;
    const tans = track.tangents;

    // 2. 3단 곡선 잔디 제방
    const profileF = [0.0, 0.28, 0.68, 1.0];
    const profileDrop = [0.0, 0.18, 0.64, 1.0];
    const profileCols: Array<[number, number, number]> = [
      [0.34, 0.59, 0.32],
      [0.35, 0.62, 0.34],
      [0.36, 0.64, 0.35],
      [0.35, 0.62, 0.34],
    ];

    for (const side of [-1, 1]) {
      const ring = new Float32Array(n * 4 * 3);
      for (let i = 0; i < n; i++) {
        const i3 = i * 3;
        const px = pts[i3], py = pts[i3 + 1], pz = pts[i3 + 2];
        const rx = rts[i3], ry = rts[i3 + 1], rz = rts[i3 + 2];
        const curv = track.curvatures[i];

        const shx = px + rx * (side * edgeBase);
        const shy = py + ry * (side * edgeBase);
        const shz = pz + rz * (side * edgeBase);

        const prx = px + rx * (side * (edgeBase + 3.0));
        const prz = pz + rz * (side * (edgeBase + 3.0));
        const gy = track.getGroundHeight(prx, prz);
        const hDiff = Math.max(0.75, shy - gy);
        let wOut = clamp(1.9 + hDiff * 0.72, 1.9, 6.2);

        if (side * curv > 1e-4) {
          const safeMax = Math.max(0.85, 0.84 / Math.abs(curv) - edgeBase);
          wOut = Math.min(wOut, safeMax);
        }

        const yTop = shy - 0.02;
        const yBot = gy - 0.95;
        for (let k = 0; k < 4; k++) {
          const off = (i * 4 + k) * 3;
          ring[off] = shx + rx * (side * wOut * profileF[k]);
          ring[off + 1] = lerp(yTop, yBot, profileDrop[k]);
          ring[off + 2] = shz + rz * (side * wOut * profileF[k]);
        }
      }

      for (let band = 0; band < 3; band++) {
        const c0 = profileCols[band];
        const c1 = profileCols[band + 1];
        for (let i = 0; i < n - 1; i++) {
          const r0x = rts[i * 3] * side * 0.72, r0y = 0.70, r0z = rts[i * 3 + 2] * side * 0.72;
          const n0L = Math.hypot(r0x, r0y, r0z) || 1;
          const n0: [number, number, number] = [r0x / n0L, r0y / n0L, r0z / n0L];

          const r1x = rts[(i + 1) * 3] * side * 0.72, r1y = 0.70, r1z = rts[(i + 1) * 3 + 2] * side * 0.72;
          const n1L = Math.hypot(r1x, r1y, r1z) || 1;
          const n1: [number, number, number] = [r1x / n1L, r1y / n1L, r1z / n1L];

          const o00 = (i * 4 + band) * 3;
          const o10 = ((i + 1) * 4 + band) * 3;
          const o11 = ((i + 1) * 4 + band + 1) * 3;
          const o01 = (i * 4 + band + 1) * 3;

          const p00: [number, number, number] = [ring[o00], ring[o00 + 1], ring[o00 + 2]];
          const p10: [number, number, number] = [ring[o10], ring[o10 + 1], ring[o10 + 2]];
          const p11: [number, number, number] = [ring[o11], ring[o11 + 1], ring[o11 + 2]];
          const p01: [number, number, number] = [ring[o01], ring[o01 + 1], ring[o01 + 2]];

          if (side > 0) b.quadDouble(p00, p10, p11, p01, n0, n1, n1, n0, c0, c0, c1, c1);
          else b.quadDouble(p00, p01, p11, p10, n0, n0, n1, n1, c0, c1, c1, c0);
        }
      }
    }

    // 시작/끝 단면 경사 마감
    for (const [endIdx, dirSign] of [[0, -1], [n - 1, 1]] as const) {
      const e3 = endIdx * 3;
      const px = pts[e3], py = pts[e3 + 1], pz = pts[e3 + 2];
      const tx = tans[e3], ty = tans[e3 + 1], tz = tans[e3 + 2];
      const rx = rts[e3], ry = rts[e3 + 1], rz = rts[e3 + 2];
      const pl: [number, number, number] = [px - rx * edgeBase, py - ry * edgeBase, pz - rz * edgeBase];
      const pr: [number, number, number] = [px + rx * edgeBase, py + ry * edgeBase, pz + rz * edgeBase];
      const gEnd = track.getGroundHeight(px + tx * dirSign * 3.0, pz + tz * dirSign * 3.0) - 1.0;
      const bl: [number, number, number] = [pl[0] + tx * dirSign * 3.2, gEnd, pl[2] + tz * dirSign * 3.2];
      const br: [number, number, number] = [pr[0] + tx * dirSign * 3.2, gEnd, pr[2] + tz * dirSign * 3.2];
      const nxv = tx * dirSign, nyv = ty * dirSign + 0.65, nzv = tz * dirSign;
      const nL = Math.hypot(nxv, nyv, nzv) || 1;
      const nrm: [number, number, number] = [nxv / nL, nyv / nL, nzv / nL];
      const col: [number, number, number] = [0.35, 0.62, 0.34];
      b.quadDouble(pl, pr, br, bl, nrm, nrm, nrm, nrm, col, col, col, col);
    }

    // 3. 아스팔트 도로 표면 + 출발/결승 체크무늬
    const startIdx = track.startSampleIdx;
    for (let i = 0; i < n - 1; i++) {
      const a = i * 3, c = (i + 1) * 3;
      const u0: [number, number, number] = [ups[a], ups[a + 1], ups[a + 2]];
      const u1: [number, number, number] = [ups[c], ups[c + 1], ups[c + 2]];

      const isStartCheck = i >= startIdx && i < startIdx + 4;
      const isFinishCheck = i >= n - 6;

      if (isStartCheck || isFinishCheck) {
        const cols = 8;
        const phase = i % 2;
        for (let colIdx = 0; colIdx < cols; colIdx++) {
          const f0 = -hw + (2 * hw * colIdx) / cols;
          const f1 = -hw + (2 * hw * (colIdx + 1)) / cols;
          const cc: [number, number, number] = (colIdx + phase) % 2 === 0 ? [0.96, 0.96, 0.96] : [0.12, 0.12, 0.15];
          const p0l: [number, number, number] = [pts[a] + rts[a] * f0 + u0[0] * 0.02, pts[a + 1] + rts[a + 1] * f0 + u0[1] * 0.02, pts[a + 2] + rts[a + 2] * f0 + u0[2] * 0.02];
          const p0r: [number, number, number] = [pts[a] + rts[a] * f1 + u0[0] * 0.02, pts[a + 1] + rts[a + 1] * f1 + u0[1] * 0.02, pts[a + 2] + rts[a + 2] * f1 + u0[2] * 0.02];
          const p1r: [number, number, number] = [pts[c] + rts[c] * f1 + u1[0] * 0.02, pts[c + 1] + rts[c + 1] * f1 + u1[1] * 0.02, pts[c + 2] + rts[c + 2] * f1 + u1[2] * 0.02];
          const p1l: [number, number, number] = [pts[c] + rts[c] * f0 + u1[0] * 0.02, pts[c + 1] + rts[c + 1] * f0 + u1[1] * 0.02, pts[c + 2] + rts[c + 2] * f0 + u1[2] * 0.02];
          b.quadDouble(p0l, p0r, p1r, p1l, u0, u0, u1, u1, cc, cc, cc, cc);
        }
        continue;
      }

      const shade = Math.floor(i / 3) % 2 === 0 ? 0.27 : 0.258;
      const rc: [number, number, number] = [shade, shade + 0.01, shade + 0.04];
      const p0l: [number, number, number] = [pts[a] - rts[a] * hw, pts[a + 1] - rts[a + 1] * hw, pts[a + 2] - rts[a + 2] * hw];
      const p0r: [number, number, number] = [pts[a] + rts[a] * hw, pts[a + 1] + rts[a + 1] * hw, pts[a + 2] + rts[a + 2] * hw];
      const p1r: [number, number, number] = [pts[c] + rts[c] * hw, pts[c + 1] + rts[c + 1] * hw, pts[c + 2] + rts[c + 2] * hw];
      const p1l: [number, number, number] = [pts[c] - rts[c] * hw, pts[c + 1] - rts[c + 1] * hw, pts[c + 2] - rts[c + 2] * hw];
      b.quadDouble(p0l, p0r, p1r, p1l, u0, u0, u1, u1, rc, rc, rc, rc);
    }

    // 4. 중앙 노란 점선
    const lineCol: [number, number, number] = [0.98, 0.85, 0.38];
    const lw = 0.18;
    for (let i = startIdx + 5; i < n - 7; i++) {
      if (Math.floor(i / 3) % 2 !== 0) continue;
      const a = i * 3, c = (i + 1) * 3;
      const u0: [number, number, number] = [ups[a], ups[a + 1], ups[a + 2]];
      const u1: [number, number, number] = [ups[c], ups[c + 1], ups[c + 2]];
      const p0l: [number, number, number] = [pts[a] + u0[0] * 0.03 - rts[a] * lw, pts[a + 1] + u0[1] * 0.03 - rts[a + 1] * lw, pts[a + 2] + u0[2] * 0.03 - rts[a + 2] * lw];
      const p0r: [number, number, number] = [pts[a] + u0[0] * 0.03 + rts[a] * lw, pts[a + 1] + u0[1] * 0.03 + rts[a + 1] * lw, pts[a + 2] + u0[2] * 0.03 + rts[a + 2] * lw];
      const p1r: [number, number, number] = [pts[c] + u1[0] * 0.03 + rts[c] * lw, pts[c + 1] + u1[1] * 0.03 + rts[c + 1] * lw, pts[c + 2] + u1[2] * 0.03 + rts[c + 2] * lw];
      const p1l: [number, number, number] = [pts[c] + u1[0] * 0.03 - rts[c] * lw, pts[c + 1] + u1[1] * 0.03 - rts[c + 1] * lw, pts[c + 2] + u1[2] * 0.03 - rts[c + 2] * lw];
      b.quadDouble(p0l, p0r, p1r, p1l, u0, u0, u1, u1, lineCol, lineCol, lineCol, lineCol);
    }

    // 5. 좌우 입체 연석 + 바깥 립 + 연속 경계 레일 바
    const railCol: [number, number, number] = [0.95, 0.86, 0.65];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 3, c = (i + 1) * 3;
      const isOrange = Math.floor(i / 3) % 2 === 0;
      const cTop: [number, number, number] = isOrange ? [0.95, 0.48, 0.16] : [0.96, 0.95, 0.92];
      const cSide: [number, number, number] = isOrange ? [0.82, 0.40, 0.13] : [0.84, 0.83, 0.80];
      const u0: [number, number, number] = [ups[a], ups[a + 1], ups[a + 2]];
      const u1: [number, number, number] = [ups[c], ups[c + 1], ups[c + 2]];

      for (const side of [-1, 1]) {
        const a0: [number, number, number] = [pts[a] + rts[a] * (side * hw) + u0[0] * 0.045, pts[a + 1] + rts[a + 1] * (side * hw) + u0[1] * 0.045, pts[a + 2] + rts[a + 2] * (side * hw) + u0[2] * 0.045];
        const b0: [number, number, number] = [pts[a] + rts[a] * (side * edgeBase) + u0[0] * 0.045, pts[a + 1] + rts[a + 1] * (side * edgeBase) + u0[1] * 0.045, pts[a + 2] + rts[a + 2] * (side * edgeBase) + u0[2] * 0.045];
        const a1: [number, number, number] = [pts[c] + rts[c] * (side * hw) + u1[0] * 0.045, pts[c + 1] + rts[c + 1] * (side * hw) + u1[1] * 0.045, pts[c + 2] + rts[c + 2] * (side * hw) + u1[2] * 0.045];
        const b1: [number, number, number] = [pts[c] + rts[c] * (side * edgeBase) + u1[0] * 0.045, pts[c + 1] + rts[c + 1] * (side * edgeBase) + u1[1] * 0.045, pts[c + 2] + rts[c + 2] * (side * edgeBase) + u1[2] * 0.045];

        if (side > 0) b.quadDouble(a0, b0, b1, a1, u0, u0, u1, u1, cTop, cTop, cTop, cTop);
        else b.quadDouble(b0, a0, a1, b1, u0, u0, u1, u1, cTop, cTop, cTop, cTop);

        const d0: [number, number, number] = [pts[a] + rts[a] * (side * (edgeBase + 0.05)) - u0[0] * 0.06, pts[a + 1] + rts[a + 1] * (side * (edgeBase + 0.05)) - u0[1] * 0.06, pts[a + 2] + rts[a + 2] * (side * (edgeBase + 0.05)) - u0[2] * 0.06];
        const d1: [number, number, number] = [pts[c] + rts[c] * (side * (edgeBase + 0.05)) - u1[0] * 0.06, pts[c + 1] + rts[c + 1] * (side * (edgeBase + 0.05)) - u1[1] * 0.06, pts[c + 2] + rts[c + 2] * (side * (edgeBase + 0.05)) - u1[2] * 0.06];
        const rn: [number, number, number] = [rts[a] * side, rts[a + 1] * side, rts[a + 2] * side];
        if (side > 0) b.quadDouble(b0, d0, d1, b1, rn, rn, rn, rn, cSide, cSide, cSide, cSide);
        else b.quadDouble(d0, b0, b1, d1, rn, rn, rn, rn, cSide, cSide, cSide, cSide);

        // 연속 3D 경계 레일 바 리본
        const rOff = side * (hw + 0.52);
        const rhLo = 0.60, rhHi = 0.68;
        const rl0: [number, number, number] = [pts[a] + rts[a] * rOff + u0[0] * rhLo, pts[a + 1] + rts[a + 1] * rOff + u0[1] * rhLo, pts[a + 2] + rts[a + 2] * rOff + u0[2] * rhLo];
        const rh0: [number, number, number] = [pts[a] + rts[a] * rOff + u0[0] * rhHi, pts[a + 1] + rts[a + 1] * rOff + u0[1] * rhHi, pts[a + 2] + rts[a + 2] * rOff + u0[2] * rhHi];
        const rh1: [number, number, number] = [pts[c] + rts[c] * rOff + u1[0] * rhHi, pts[c + 1] + rts[c + 1] * rOff + u1[1] * rhHi, pts[c + 2] + rts[c + 2] * rOff + u1[2] * rhHi];
        const rl1: [number, number, number] = [pts[c] + rts[c] * rOff + u1[0] * rhLo, pts[c + 1] + rts[c + 1] * rOff + u1[1] * rhLo, pts[c + 2] + rts[c + 2] * rOff + u1[2] * rhLo];
        b.quadDouble(rl0, rh0, rh1, rl1, rn, rn, rn, rn, railCol, railCol, railCol, railCol);
      }
    }

    return b.build();
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries = [];
    this.materials = [];
  }
}
