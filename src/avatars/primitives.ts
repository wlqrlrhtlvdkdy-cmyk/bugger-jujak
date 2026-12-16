import * as THREE from 'three/webgpu';
import { clamp, DEG2RAD, TAU } from '../core/math';

export const PART_ID = {
  TORSO: 0,
  HEAD: 1,
  LEFT_ARM: 2,
  RIGHT_ARM: 3,
  LEFT_LEG: 4,
  RIGHT_LEG: 5,
  HAIR_BACK: 6,     // 뒷머리 / 베일 / 망토
  SIDE_HAIR: 7,     // 옆머리 / 트윈테일
  WING_OR_EAR: 8,   // 날개 / 귀 (sideSign으로 좌우 대칭)
  TAIL: 9,          // 꼬리
  PROP_WAIST: 10,   // 허리 소품 (해골 가면 / 강아지 가방 / 파우치)
  AHOGE: 11,        // 정수리 바보털
  PROP_HAND: 12,    // 손 소품 (코미 베개 등 추가 흔들림)
} as const;

export const COLOR_MASK = {
  VERTEX: 0,
  ACCENT: 1,
  FACE_TEX: 2,
} as const;

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * OpenGL 행렬 스택 스타일로 3D 치비 파츠를 단일 BufferGeometry로 베이킹하는 빌더.
 * 각 정점에 (position, normal, uv, color, aPartId, aPivot, aMeta)를 구워 넣어
 * GPU 버텍스 셰이더에서 단일 InstancedMesh로 6종 관절 애니메이션을 수행한다.
 */
export class RigMeshBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private colors: number[] = [];
  private partIds: number[] = [];
  private pivots: number[] = [];
  private metas: number[] = [];
  private indices: number[] = [];

  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  private curColor: [number, number, number] = [1, 1, 1];
  private curPartId = 0;
  private curPivot: [number, number, number] = [0, 0, 0];
  private curColorMask = 0;
  private curParentHead = 0;
  private curSideSign = 0;

  private readonly tmpV = new THREE.Vector3();
  private readonly tmpN = new THREE.Vector3();
  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpNM = new THREE.Matrix3();

  get currentMatrix(): THREE.Matrix4 {
    return this.stack[this.stack.length - 1];
  }

  push(): void {
    this.stack.push(this.currentMatrix.clone());
  }

  pop(): void {
    if (this.stack.length > 1) this.stack.pop();
  }

  translate(x: number, y: number, z: number): void {
    this.tmpM.makeTranslation(x, y, z);
    this.currentMatrix.multiply(this.tmpM);
  }

  rotateDeg(angleDeg: number, ax: number, ay: number, az: number): void {
    const rad = angleDeg * DEG2RAD;
    if (ax === 1 && ay === 0 && az === 0) {
      this.tmpM.makeRotationX(rad);
    } else if (ax === 0 && ay === 1 && az === 0) {
      this.tmpM.makeRotationY(rad);
    } else if (ax === 0 && ay === 0 && az === 1) {
      this.tmpM.makeRotationZ(rad);
    } else {
      const axis = new THREE.Vector3(ax, ay, az).normalize();
      this.tmpM.makeRotationAxis(axis, rad);
    }
    this.currentMatrix.multiply(this.tmpM);
  }

  scale(sx: number, sy: number, sz: number): void {
    this.tmpM.makeScale(sx, sy, sz);
    this.currentMatrix.multiply(this.tmpM);
  }

  setColor(r: number, g: number, b: number): void {
    // Three.js WebGPU Linear color space 변환
    this.curColor[0] = srgbToLinear(clamp(r, 0, 1));
    this.curColor[1] = srgbToLinear(clamp(g, 0, 1));
    this.curColor[2] = srgbToLinear(clamp(b, 0, 1));
  }

  setRig(
    partId: number,
    pivotX: number,
    pivotY: number,
    pivotZ: number,
    parentHead = 0,
    sideSign = 0,
    colorMask = 0,
  ): void {
    this.curPartId = partId;
    this.curPivot[0] = pivotX;
    this.curPivot[1] = pivotY;
    this.curPivot[2] = pivotZ;
    this.curParentHead = parentHead;
    this.curSideSign = sideSign;
    this.curColorMask = colorMask;
  }

  setColorMask(mask: number): void {
    this.curColorMask = mask;
  }

  private emitVertex(
    px: number, py: number, pz: number,
    nx: number, ny: number, nz: number,
    u = 0, v = 0,
  ): number {
    const m = this.currentMatrix;
    this.tmpV.set(px, py, pz).applyMatrix4(m);
    this.tmpNM.getNormalMatrix(m);
    this.tmpN.set(nx, ny, nz).applyMatrix3(this.tmpNM).normalize();

    const idx = this.positions.length / 3;
    this.positions.push(this.tmpV.x, this.tmpV.y, this.tmpV.z);
    this.normals.push(this.tmpN.x, this.tmpN.y, this.tmpN.z);
    this.uvs.push(u, v);
    this.colors.push(this.curColor[0], this.curColor[1], this.curColor[2]);
    this.partIds.push(this.curPartId);
    this.pivots.push(this.curPivot[0], this.curPivot[1], this.curPivot[2]);
    this.metas.push(this.curColorMask, this.curParentHead, this.curSideSign);
    return idx;
  }

  private addQuad(i0: number, i1: number, i2: number, i3: number): void {
    // OpenGL glBegin(GL_QUADS) CCW order -> Two triangles
    this.indices.push(i0, i1, i2, i0, i2, i3);
  }

  addSphere(radius = 1.0, slices = 6, stacks = 4): void {
    slices = Math.max(5, Math.min(slices, 6));
    stacks = Math.max(4, Math.min(stacks, 4));
    const ringStride = slices + 1;
    const base = this.positions.length / 3;
    for (let i = 0; i <= stacks; i++) {
      const t = (Math.PI * i) / stacks;
      const y = Math.cos(t);
      const r = Math.sin(t);
      const v = i / stacks;
      for (let j = 0; j <= slices; j++) {
        const u = j / slices;
        const p = (u - 0.5) * TAU;
        const nx = r * Math.sin(p);
        const ny = y;
        const nz = r * Math.cos(p);
        this.emitVertex(nx * radius, ny * radius, nz * radius, nx, ny, nz, u, v);
      }
    }
    for (let i = 0; i < stacks; i++) {
      for (let j = 0; j < slices; j++) {
        const a = base + i * ringStride + j;
        const b = base + (i + 1) * ringStride + j;
        const c = base + (i + 1) * ringStride + (j + 1);
        const d = base + i * ringStride + (j + 1);
        this.addQuad(a, b, c, d);
      }
    }
  }

  /**
   * 원본 피규어 고증 찐빵 볼따구 머리 메시 (UV: u=0.5가 +Z 정면, v=0이 정수리, v=1이 턱)
   */
  addSquishyHead(slices = 14, stacks = 9): void {
    slices = Math.min(slices, 14);
    stacks = Math.min(stacks, 9);
    const headPt = (theta: number, phi: number): [number, number, number] => {
      const st = Math.sin(theta), ct = Math.cos(theta);
      const sp = Math.sin(phi), cp = Math.cos(phi);
      const rx = 0.65, ry = 0.54, rz = 0.56;
      const cheekV = Math.exp(-Math.pow((theta - 1.92) / 0.52, 2));
      const cheekH = Math.pow(Math.abs(sp), 1.3) * clamp((cp + 0.35) / 1.1, 0, 1);
      const bulge = 1.0 + 0.18 * cheekV * cheekH;
      const chinFlat = 1.0 - 0.10 * Math.pow(Math.max(0, -ct), 2);
      const x = st * sp * rx * bulge;
      const y = ct * ry * chinFlat;
      const z = st * cp * rz * (1.0 + 0.05 * cheekV * Math.max(0, cp));
      return [x, y, z];
    };

    const prevMask = this.curColorMask;
    this.curColorMask = COLOR_MASK.FACE_TEX;
    this.setColor(1, 1, 1);

    const ringStride = slices + 1;
    const base = this.positions.length / 3;
    for (let i = 0; i <= stacks; i++) {
      const t = (Math.PI * i) / stacks;
      const v = i / stacks;
      for (let j = 0; j <= slices; j++) {
        const u = j / slices;
        const p = (u - 0.5) * TAU;
        const [px, py, pz] = headPt(t, p);
        const nx = px / 0.65, ny = py / 0.54, nz = pz / 0.56;
        const nL = Math.hypot(nx, ny, nz) || 1;
        this.emitVertex(px, py, pz, nx / nL, ny / nL, nz / nL, u, v);
      }
    }
    for (let i = 0; i < stacks; i++) {
      for (let j = 0; j < slices; j++) {
        const a = base + i * ringStride + j;
        const b = base + (i + 1) * ringStride + j;
        const c = base + (i + 1) * ringStride + (j + 1);
        const d = base + i * ringStride + (j + 1);
        this.addQuad(a, b, c, d);
      }
    }
    this.curColorMask = prevMask;
  }

  addFrustum(rBottom: number, rTop: number, height: number, slices = 6, capped = true): void {
    slices = Math.max(4, Math.min(slices, 6));
    const slope = (rBottom - rTop) / Math.max(height, 1e-5);
    const invLen = 1.0 / Math.sqrt(1.0 + slope * slope);

    for (let j = 0; j < slices; j++) {
      const a0 = (TAU * j) / slices;
      const a1 = (TAU * (j + 1)) / slices;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);

      const n0x = c0 * invLen, n0y = slope * invLen, n0z = s0 * invLen;
      const n1x = c1 * invLen, n1y = slope * invLen, n1z = s1 * invLen;

      // Three.js CCW outward winding
      const v0 = this.emitVertex(rBottom * c0, 0, rBottom * s0, n0x, n0y, n0z);
      const v1 = this.emitVertex(rTop * c0, height, rTop * s0, n0x, n0y, n0z);
      const v2 = this.emitVertex(rTop * c1, height, rTop * s1, n1x, n1y, n1z);
      const v3 = this.emitVertex(rBottom * c1, 0, rBottom * s1, n1x, n1y, n1z);
      this.indices.push(v0, v3, v2, v0, v2, v1);
    }

    if (capped) {
      if (rTop > 1e-5) {
        const center = this.emitVertex(0, height, 0, 0, 1, 0);
        const ring: number[] = [];
        for (let j = 0; j <= slices; j++) {
          const a = (TAU * j) / slices;
          ring.push(this.emitVertex(rTop * Math.cos(a), height, rTop * Math.sin(a), 0, 1, 0));
        }
        for (let j = 0; j < slices; j++) {
          this.indices.push(center, ring[j + 1], ring[j]);
        }
      }
      if (rBottom > 1e-5) {
        const center = this.emitVertex(0, 0, 0, 0, -1, 0);
        const ring: number[] = [];
        for (let j = 0; j <= slices; j++) {
          const a = (TAU * j) / slices;
          ring.push(this.emitVertex(rBottom * Math.cos(a), 0, rBottom * Math.sin(a), 0, -1, 0));
        }
        for (let j = 0; j < slices; j++) {
          this.indices.push(center, ring[j], ring[j + 1]);
        }
      }
    }
  }

  addBox(sx = 1, sy = 1, sz = 1): void {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const faces: Array<[[number, number, number], Array<[number, number, number]>]> = [
      [[0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
      [[0, 0, -1], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
      [[1, 0, 0], [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]]],
      [[-1, 0, 0], [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]]],
      [[0, 1, 0], [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]]],
      [[0, -1, 0], [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]]],
    ];
    for (const [n, pts] of faces) {
      const i0 = this.emitVertex(pts[0][0], pts[0][1], pts[0][2], n[0], n[1], n[2]);
      const i1 = this.emitVertex(pts[1][0], pts[1][1], pts[1][2], n[0], n[1], n[2]);
      const i2 = this.emitVertex(pts[2][0], pts[2][1], pts[2][2], n[0], n[1], n[2]);
      const i3 = this.emitVertex(pts[3][0], pts[3][1], pts[3][2], n[0], n[1], n[2]);
      this.addQuad(i0, i1, i2, i3);
    }
  }

  /**
   * 2D 파라메트릭 그리드(베일/장발/망토)를 단면(Material DoubleSide로 양면 렌더, 폴리곤 50% 절감!) 메시로 추가
   */
  addDoubleSidedGrid(
    grid: Array<Array<[number, number, number]>>,
    rowOuterColor: (i: number) => [number, number, number],
    _rowInnerColor?: (i: number) => [number, number, number],
  ): void {
    const uSteps = grid.length - 1;
    const vSteps = grid[0].length - 1;
    for (let i = 0; i < uSteps; i++) {
      const oc = rowOuterColor(i);
      this.setColor(oc[0], oc[1], oc[2]);
      for (let j = 0; j < vSteps; j++) {
        const p00 = grid[i][j];
        const p10 = grid[i + 1][j];
        const p11 = grid[i + 1][j + 1];
        const p01 = grid[i][j + 1];

        const e1x = p10[0] - p00[0], e1y = p10[1] - p00[1], e1z = p10[2] - p00[2];
        const e2x = p01[0] - p00[0], e2y = p01[1] - p00[1], e2z = p01[2] - p00[2];
        let nx = e1y * e2z - e1z * e2y;
        let ny = e1z * e2x - e1x * e2z;
        let nz = e1x * e2y - e1y * e2x;
        const nL = Math.hypot(nx, ny, nz) || 1;
        nx /= nL; ny /= nL; nz /= nL;

        const f0 = this.emitVertex(p00[0], p00[1], p00[2], nx, ny, nz);
        const f1 = this.emitVertex(p10[0], p10[1], p10[2], nx, ny, nz);
        const f2 = this.emitVertex(p11[0], p11[1], p11[2], nx, ny, nz);
        const f3 = this.emitVertex(p01[0], p01[1], p01[2], nx, ny, nz);
        this.addQuad(f0, f1, f2, f3);
      }
    }
  }

  addDoubleSidedTriangles(tris: Array<[[number, number, number], [number, number, number], [number, number, number]]>): void {
    for (const [a, b, c] of tris) {
      const f0 = this.emitVertex(a[0], a[1], a[2], 0, 0, 1);
      const f1 = this.emitVertex(b[0], b[1], b[2], 0, 0, 1);
      const f2 = this.emitVertex(c[0], c[1], c[2], 0, 0, 1);
      this.indices.push(f0, f1, f2);
    }
  }

  /**
   * GL_LINE_STRIP을 대체하는 얇은 3D 세그먼트 체인 (WebGPU에서 선 두께 보장)
   */
  addTubePolyline(points: Array<[number, number, number]>, radius = 0.015): void {
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-5) continue;
      this.push();
      this.translate((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5);
      // 방향 정렬
      const dir = new THREE.Vector3(dx / len, dy / len, dz / len);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.tmpM.makeRotationFromQuaternion(q);
      this.currentMatrix.multiply(this.tmpM);
      this.addBox(radius * 2, len, radius * 2);
      this.pop();
    }
  }

  build(): THREE.BufferGeometry {
    // WebGPU maxVertexBuffers(8) 준수 및 GPU 캐시 지역성 최적화를 위해
    // 정점 6개 속성을 단일 InterleavedBuffer(stride=18 floats, 1 slot)로 패킹!
    const vertCount = this.positions.length / 3;
    const stride = 18;
    const data = new Float32Array(vertCount * stride);

    for (let i = 0; i < vertCount; i++) {
      const o = i * stride;
      const i3 = i * 3;
      const i2 = i * 2;
      data[o + 0] = this.positions[i3];
      data[o + 1] = this.positions[i3 + 1];
      data[o + 2] = this.positions[i3 + 2];

      data[o + 3] = this.normals[i3];
      data[o + 4] = this.normals[i3 + 1];
      data[o + 5] = this.normals[i3 + 2];

      data[o + 6] = this.uvs[i2];
      data[o + 7] = this.uvs[i2 + 1];

      data[o + 8] = this.colors[i3];
      data[o + 9] = this.colors[i3 + 1];
      data[o + 10] = this.colors[i3 + 2];

      data[o + 11] = this.pivots[i3];
      data[o + 12] = this.pivots[i3 + 1];
      data[o + 13] = this.pivots[i3 + 2];
      data[o + 14] = this.partIds[i];

      data[o + 15] = this.metas[i3];
      data[o + 16] = this.metas[i3 + 1];
      data[o + 17] = this.metas[i3 + 2];
    }

    const ib = new THREE.InterleavedBuffer(data, stride);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0));
    geom.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 3));
    geom.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 6));
    geom.setAttribute('color', new THREE.InterleavedBufferAttribute(ib, 3, 8));
    geom.setAttribute('aPivotPart', new THREE.InterleavedBufferAttribute(ib, 4, 11));
    geom.setAttribute('aMeta', new THREE.InterleavedBufferAttribute(ib, 3, 15));
    geom.setIndex(this.indices);
    geom.computeBoundingSphere();
    return geom;
  }
}
