import * as THREE from 'three/webgpu';
import { lerp, TAU } from '../core/math';
import { AvatarType } from '../types';
import { COLOR_MASK, PART_ID, RigMeshBuilder } from './primitives';

function addLongBipedHair(
  b: RigMeshBuilder,
  topCol: [number, number, number],
  tipCol: [number, number, number],
  length = 1.15,
): void {
  const uSteps = 9;
  const vSteps = 14;
  const grid: Array<Array<[number, number, number]>> = [];
  for (let i = 0; i <= uSteps; i++) {
    const u = i / uSteps;
    const row: Array<[number, number, number]> = [];
    for (let j = 0; j <= vSteps; j++) {
      const v = -1 + (2 * j) / vSteps;
      const ang = v * (0.62 * Math.PI);
      const rx = 0.57 + 0.18 * Math.pow(u, 0.75);
      const rz = 0.48 + 0.22 * Math.pow(u, 0.85);
      const x = Math.sin(ang) * rx;
      const z = -0.04 - Math.cos(ang) * rz - 0.08 * Math.pow(u, 1.4);
      const y = 0.30 - length * u;
      row.push([x, y, z]);
    }
    grid.push(row);
  }
  b.addDoubleSidedGrid(grid, (i) => {
    const t = i / Math.max(uSteps - 1, 1);
    return [
      lerp(topCol[0], tipCol[0], t),
      lerp(topCol[1], tipCol[1], t),
      lerp(topCol[2], tipCol[2], t),
    ];
  });
}

function addBangs(
  b: RigMeshBuilder,
  col: [number, number, number],
  specs: Array<[number, number, number, number, number, number, number, number]>,
  pitchX = -16,
): void {
  b.setColor(col[0], col[1], col[2]);
  for (const [bx, by, bz, sx, sy, sz, rz, ry] of specs) {
    b.push();
    b.translate(bx, by, bz);
    b.rotateDeg(ry, 0, 1, 0);
    b.rotateDeg(rz, 0, 0, 1);
    b.rotateDeg(pitchX, 1, 0, 0);
    b.scale(sx, sy, sz);
    b.addSphere(1.0, 9, 7);
    b.pop();
  }
}

// ============================================================================
// 1. 사족보행 울먹 수녀 스피키 (Speaki)
// ============================================================================
export function buildSpeakiGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  const HEAD_Y = 1.05;
  const HEAD_Z = 0.38;

  // ---- 1. 수평 몸통 & 치마 (TORSO) ----
  b.setRig(PART_ID.TORSO, 0, 0.56, -0.14, 0, 0);
  b.push();
  b.translate(0, 0.56, -0.14);

  // 메인 몸통
  b.push();
  b.setColor(0.30, 0.26, 0.35);
  b.scale(0.34, 0.29, 0.54);
  b.addSphere(1.0, 14, 10);
  b.pop();

  // 앞가슴 흰 둥근 칼라
  b.push();
  b.translate(0, -0.02, 0.38);
  b.setColor(0.96, 0.96, 0.98);
  b.scale(0.28, 0.22, 0.22);
  b.addSphere(1.0, 10, 7);
  b.pop();

  // 가슴 앞 살구 오렌지 나비 리본
  b.push();
  b.translate(0, -0.05, 0.55);
  b.setColor(0.96, 0.72, 0.46);
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.13, 0, 0);
    b.rotateDeg(sx * 18, 0, 0, 1);
    b.scale(0.14, 0.095, 0.07);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }
  b.setColor(0.98, 0.78, 0.52);
  b.scale(0.068, 0.068, 0.07);
  b.addSphere(1.0, 8, 6);
  b.pop();

  // 엉덩이 치마 + 속치마 + 프릴 + 금색 십자가 점
  b.push();
  b.translate(0, 0.02, -0.34);

  b.push();
  b.setColor(0.31, 0.27, 0.36);
  b.scale(0.41, 0.33, 0.36);
  b.addSphere(1.0, 14, 10);
  b.pop();

  b.push();
  b.translate(0, -0.17, -0.02);
  b.setColor(0.94, 0.63, 0.38);
  b.scale(0.36, 0.14, 0.31);
  b.addSphere(1.0, 10, 7);
  b.pop();

  b.setColor(0.96, 0.96, 0.98);
  for (let k = 0; k < 10; k++) {
    const ang = (TAU * k) / 10;
    b.push();
    b.translate(Math.cos(ang) * 0.37, -0.18, Math.sin(ang) * 0.31);
    b.scale(0.085, 0.07, 0.085);
    b.addSphere(1.0, 7, 5);
    b.pop();
  }

  b.setColor(0.94, 0.68, 0.38);
  for (let k = 0; k < 8; k++) {
    const ang = (TAU * k) / 8;
    b.push();
    b.translate(Math.cos(ang) * 0.40, -0.08, Math.sin(ang) * 0.34);
    b.addBox(0.04, 0.04, 0.04);
    b.pop();
  }

  // 허리 옆 해골 가면 장식 2개 (PROP_WAIST)
  for (const side of [1, -1]) {
    b.setRig(PART_ID.PROP_WAIST, side * 0.33, 0.61, -0.42, 0, side);
    b.push();
    b.translate(side * 0.33, 0.03, 0.06);
    b.rotateDeg(side > 0 ? 12 : 168, 0, 1, 0);

    b.push();
    b.setColor(0.95, 0.94, 0.96);
    b.scale(0.16, 0.25, 0.27);
    b.addSphere(1.0, 10, 8);
    b.pop();

    b.push();
    b.translate(0.02, -0.18, 0);
    b.setColor(0.95, 0.94, 0.96);
    b.addBox(0.20, 0.12, 0.24);
    b.pop();

    b.setColor(0.32, 0.27, 0.36);
    for (const sz of [-0.10, 0.10]) {
      b.push();
      b.translate(0.135, 0.02, sz);
      b.scale(0.05, 0.085, 0.075);
      b.addSphere(1.0, 7, 5);
      b.pop();
    }
    for (const sz of [-0.05, 0.05]) {
      b.push();
      b.translate(0.12, -0.21, sz);
      b.addBox(0.03, 0.07, 0.022);
      b.pop();
    }
    b.pop();
  }
  b.pop(); // end skirt

  // ---- 2. 뒷다리 2개 (LEFT_LEG / RIGHT_LEG) ----
  for (const side of [1, -1]) {
    const pid = side > 0 ? PART_ID.LEFT_LEG : PART_ID.RIGHT_LEG;
    b.setRig(pid, side * 0.21, 0.42, -0.48, 0, side);
    b.push();
    b.translate(side * 0.21, -0.14, -0.34);

    b.push();
    b.translate(0, -0.22, 0.02);
    b.setColor(0.95, 0.95, 0.97);
    b.scale(0.18, 0.20, 0.25);
    b.addSphere(1.0, 9, 7);
    b.pop();

    b.push();
    b.translate(0, -0.24, -0.18);
    b.setColor(0.24, 0.22, 0.28);
    b.scale(0.15, 0.16, 0.07);
    b.addSphere(1.0, 8, 6);
    b.pop();

    b.push();
    b.translate(0, -0.25, -0.28);
    b.setColor(0.22, 0.21, 0.26);
    b.scale(0.145, 0.165, 0.12);
    b.addSphere(1.0, 8, 6);
    b.pop();
    b.pop();
  }
  b.pop(); // end torso

  // ---- 3. 앞다리 2개 (LEFT_ARM / RIGHT_ARM) ----
  for (const side of [1, -1]) {
    const pid = side > 0 ? PART_ID.LEFT_ARM : PART_ID.RIGHT_ARM;
    b.setRig(pid, side * 0.24, 0.56, 0.20, 0, side);
    b.push();
    b.translate(side * 0.24, 0.56, 0.20);

    b.push();
    b.translate(0, -0.44, 0);
    b.setColor(0.31, 0.27, 0.36);
    b.addFrustum(0.125, 0.145, 0.44, 10);
    b.pop();

    b.push();
    b.translate(0, -0.44, 0);
    b.setColor(0.96, 0.96, 0.98);
    b.scale(0.145, 0.055, 0.145);
    b.addSphere(1.0, 8, 6);
    b.pop();

    b.push();
    b.translate(0, -0.50, 0.03);
    b.setColor(1.0, 0.93, 0.87);
    b.scale(0.13, 0.08, 0.16);
    b.addSphere(1.0, 8, 6);
    b.pop();
    b.pop();
  }

  // ---- 4. 머리 & 앞머리 & 옆머리 & 커튼 뒷머리 & 수녀 베일 ----
  b.push();
  b.translate(0, HEAD_Y, HEAD_Z);

  // (a) 찐빵 얼굴 본체
  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0);
  b.addSquishyHead(28, 18);

  // (b) 작은 귀
  b.setColor(1.0, 0.92, 0.85);
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.61, -0.05, -0.04);
    b.scale(0.09, 0.13, 0.10);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }

  // (c) 앞머리
  addBangs(b, [0.94, 0.90, 0.77], [
    [-0.37, 0.25, 0.42, 0.14, 0.22, 0.060, -14, 22],
    [-0.19, 0.28, 0.49, 0.13, 0.22, 0.058, -5, 10],
    [0.00, 0.29, 0.51, 0.14, 0.23, 0.058, 0, 0],
    [0.19, 0.28, 0.49, 0.13, 0.22, 0.058, 5, -10],
    [0.37, 0.25, 0.42, 0.14, 0.22, 0.060, 14, -22],
  ], -18);

  // (e) 왼쪽 삐죽 머리카락 뿔
  b.push();
  b.translate(-0.62, 0.27, 0.18);
  b.rotateDeg(36, 0, 0, 1);
  b.setColor(0.94, 0.90, 0.77);
  b.scale(0.15, 0.065, 0.075);
  b.addSphere(1.0, 8, 6);
  b.pop();

  // (g) 참가자 고유 컬러 리본 핀
  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0, COLOR_MASK.ACCENT);
  b.push();
  b.translate(0.40, 0.52, 0.24);
  b.rotateDeg(-25, 0, 0, 1);
  b.setColor(1, 1, 1);
  b.scale(0.095, 0.055, 0.06);
  b.addSphere(1.0, 8, 6);
  b.pop();

  // (d) 볼따구 양옆 긴 옆머리 2가닥 (SIDE_HAIR, parentHead=1)
  for (const sx of [-1, 1]) {
    b.setRig(PART_ID.SIDE_HAIR, sx * 0.57, HEAD_Y + 0.16, HEAD_Z + 0.18, 1, sx);
    b.push();
    b.translate(sx * 0.57, 0.16, 0.18);
    b.rotateDeg(sx * -7, 0, 0, 1);
    b.translate(0, -0.34, 0);
    b.setColor(0.93, 0.89, 0.76);
    b.scale(0.11, 0.40, 0.12);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }

  // (f) 커튼형 뒷머리 + 수녀 베일 (HAIR_BACK, parentHead=1)
  b.setRig(PART_ID.HAIR_BACK, 0, HEAD_Y, HEAD_Z, 1, 0);

  // 커튼 뒷머리
  {
    const uSteps = 9, vSteps = 12;
    const grid: Array<Array<[number, number, number]>> = [];
    for (let i = 0; i <= uSteps; i++) {
      const u = i / uSteps;
      const row: Array<[number, number, number]> = [];
      for (let j = 0; j <= vSteps; j++) {
        const v = -1 + (2 * j) / vSteps;
        const ang = v * (0.44 * Math.PI);
        const rx = 0.58 + 0.14 * u;
        const x = Math.sin(ang) * rx;
        const z = -0.35 - Math.cos(ang) * (0.28 + 0.65 * u) - 0.18 * u;
        const y = 0.18 - 1.06 * u;
        row.push([x, y, z]);
      }
      grid.push(row);
    }
    b.addDoubleSidedGrid(grid, (i) => {
      const shade = 1.0 - 0.08 * (i / uSteps);
      return [0.93 * shade, 0.89 * shade, 0.76 * shade];
    });
    for (const sx of [-1, 1]) {
      b.push();
      b.translate(sx * 0.57, -0.38, -0.08);
      b.rotateDeg(sx * -6, 0, 0, 1);
      b.rotateDeg(8, 1, 0, 0);
      b.setColor(0.91, 0.87, 0.74);
      b.scale(0.13, 0.56, 0.18);
      b.addSphere(1.0, 9, 7);
      b.pop();
    }
  }

  // 수녀 베일 본체 + 흰 헤드밴드 + 주황 십자가 + 스캘럽 프릴 + 금빛 자수
  {
    const uSteps = 14, vSteps = 16;
    const grid: Array<Array<[number, number, number]>> = [];
    for (let i = 0; i <= uSteps; i++) {
      const u = i / uSteps;
      const row: Array<[number, number, number]> = [];
      for (let j = 0; j <= vSteps; j++) {
        const v = -1 + (2 * j) / vSteps;
        const theta = v * (0.55 * Math.PI);
        let z = 0.44 * (1 - u) - 1.18 * Math.pow(u, 1.12);
        const domeY = 0.62 + 0.17 * Math.sin(u * Math.PI * 0.90) - 0.56 * Math.pow(u, 1.75);
        const rx = 0.69 + 0.12 * Math.sin(u * Math.PI) + 0.05 * u;
        const ry = 0.44 + 0.08 * Math.sin(u * Math.PI * 0.8) - 0.12 * u;
        const x = Math.sin(theta) * rx;
        const y = domeY - (1 - Math.cos(theta)) * ry;
        z -= (1 - Math.cos(theta)) * 0.28 * (1 - u * 0.65);
        row.push([x, y, z]);
      }
      grid.push(row);
    }
    b.addDoubleSidedGrid(grid, () => [0.35, 0.31, 0.40]);

    // 흰색 헤드밴드 (앞 2띠)
    const bandGrid: Array<Array<[number, number, number]>> = [];
    for (let i = 0; i <= 2; i++) {
      const mul = i === 0 ? 1.0 : 0.7;
      bandGrid.push(
        grid[i].map(([px, py, pz]) => [px, py + 0.012 * mul, pz + 0.018 * mul]),
      );
    }
    b.addDoubleSidedGrid(bandGrid, () => [0.96, 0.96, 0.98]);

    // 이마 주황 십자가
    const cb = grid[1][vSteps >> 1];
    b.push();
    b.translate(cb[0], cb[1] + 0.022, cb[2] + 0.028);
    b.rotateDeg(-36, 1, 0, 0);
    b.setColor(0.94, 0.64, 0.36);
    b.addBox(0.105, 0.030, 0.020);
    b.addBox(0.030, 0.105, 0.020);
    b.pop();

    // 스캘럽 흰 프릴
    b.setColor(0.96, 0.96, 0.98);
    for (const sideJ of [0, vSteps]) {
      for (let i = 2; i <= uSteps; i += 2) {
        const pt = grid[i][sideJ];
        b.push();
        b.translate(pt[0], pt[1] - 0.03, pt[2]);
        b.scale(0.06, 0.072, 0.085);
        b.addSphere(1.0, 6, 5);
        b.pop();
      }
    }
    for (let j = 1; j < vSteps; j += 2) {
      const pt = grid[uSteps][j];
      b.push();
      b.translate(pt[0], pt[1] - 0.025, pt[2] - 0.015);
      b.scale(0.075, 0.062, 0.055);
      b.addSphere(1.0, 6, 5);
      b.pop();
    }

    // 양옆 금빛 자수 라인 + 십자가 패턴
    b.setColor(0.93, 0.67, 0.36);
    for (const sideIdx of [1, vSteps - 1]) {
      const sideSign = sideIdx === 1 ? -1 : 1;
      const linePts: Array<[number, number, number]> = [];
      for (let i = 3; i < uSteps; i++) {
        const pt = grid[i][sideIdx];
        linePts.push([pt[0] + sideSign * 0.022, pt[1] + 0.015, pt[2]]);
      }
      b.addTubePolyline(linePts, 0.012);
      for (let i = 4; i < uSteps; i += 3) {
        const pt = grid[i][sideIdx];
        b.push();
        b.translate(pt[0] + sideSign * 0.032, pt[1] + 0.042, pt[2]);
        b.addBox(0.020, 0.060, 0.018);
        b.addBox(0.020, 0.018, 0.060);
        b.pop();
      }
    }
  }

  b.pop(); // end head
  return b.build();
}

// ============================================================================
// 2. 파자마 고양이 수인 코미 (Komi)
// ============================================================================
export function buildKomiGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  const HEAD_Y = 1.56;
  const HEAD_Z = 0.03;

  // 1. 양다리
  for (const side of [1, -1]) {
    b.setRig(side > 0 ? PART_ID.LEFT_LEG : PART_ID.RIGHT_LEG, side * 0.18, 0.54, 0, 0, side);
    b.push();
    b.translate(side * 0.18, 0.54, 0);
    b.setColor(0.99, 0.96, 0.96);
    b.push();
    b.translate(0, -0.52, 0);
    b.addFrustum(0.135, 0.165, 0.52, 10);
    b.pop();
    b.push();
    b.translate(0, -0.52, 0.04);
    b.scale(0.135, 0.075, 0.17);
    b.addSphere(1.0, 8, 6);
    b.pop();
    b.pop();
  }

  // 2. 파자마 반바지 + 하얀 잠옷 티셔츠
  b.setRig(PART_ID.TORSO, 0, 0.7, 0, 0, 0);
  b.push();
  b.translate(0, 0.55, 0);
  b.setColor(0.96, 0.71, 0.77);
  b.scale(0.41, 0.21, 0.34);
  b.addSphere(1.0, 10, 7);
  b.pop();

  b.push();
  b.translate(0, 0.58, 0);
  b.setColor(0.98, 0.97, 0.99);
  b.addFrustum(0.43, 0.28, 0.56, 14);
  b.translate(0, 0.53, 0.02);
  b.setColor(0.95, 0.72, 0.78);
  b.scale(0.28, 0.06, 0.26);
  b.addSphere(1.0, 9, 6);
  b.pop();

  // 고양이 꼬리 (TAIL)
  b.setRig(PART_ID.TAIL, 0, 0.64, -0.34, 0, 0);
  b.push();
  b.translate(0, 0.64, -0.34);
  b.rotateDeg(-58, 1, 0, 0);
  b.setColor(0.95, 0.94, 0.97);
  b.addFrustum(0.065, 0.055, 0.55, 9);
  b.translate(0, 0.55, 0);
  b.rotateDeg(-20, 1, 0, 0);
  b.setColor(0.97, 0.88, 0.92);
  b.addFrustum(0.055, 0.032, 0.32, 9);
  b.translate(0, 0.32, 0);
  b.scale(0.045, 0.045, 0.045);
  b.addSphere(1.0, 7, 5);
  b.pop();

  // 3. 양팔 (왼손 +X 핑크 땡땡이 베개)
  for (const side of [1, -1]) {
    b.setRig(side > 0 ? PART_ID.LEFT_ARM : PART_ID.RIGHT_ARM, side * 0.33, 1.05, 0, 0, side);
    b.push();
    b.translate(side * 0.33, 1.05, 0);

    b.push();
    b.translate(0, -0.14, 0);
    b.setColor(0.98, 0.97, 0.99);
    b.addFrustum(0.125, 0.12, 0.16, 9);
    b.pop();

    b.push();
    b.translate(0, -0.38, 0);
    b.setColor(1.0, 0.94, 0.90);
    b.addFrustum(0.095, 0.115, 0.38, 9);
    b.pop();

    b.push();
    b.translate(0, -0.40, 0);
    b.setColor(1.0, 0.94, 0.90);
    b.scale(0.095, 0.095, 0.095);
    b.addSphere(1.0, 7, 5);
    b.pop();

    if (side > 0) {
      // 핑크 땡땡이 베개
      b.push();
      b.translate(0.06, -0.38, 0.04);
      b.rotateDeg(-18, 1, 0, 0);

      b.push();
      b.translate(0, -0.32, 0.04);
      b.setColor(0.96, 0.72, 0.78);
      b.scale(0.11, 0.34, 0.22);
      b.addSphere(1.0, 10, 8);
      b.pop();

      b.setColor(0.99, 0.97, 0.98);
      const dots: Array<[number, number, number]> = [
        [0.095, -0.18, 0.00], [0.095, -0.28, 0.10], [0.095, -0.32, -0.06],
        [0.095, -0.44, 0.07], [0.095, -0.46, -0.05],
        [-0.095, -0.20, 0.06], [-0.095, -0.34, -0.04], [-0.095, -0.44, 0.04],
      ];
      for (const [dx, dy, dz] of dots) {
        b.push();
        b.translate(dx, dy, dz);
        b.scale(0.025, 0.042, 0.042);
        b.addSphere(1.0, 6, 4);
        b.pop();
      }
      b.setColor(0.98, 0.80, 0.85);
      for (const fz of [-0.12, -0.04, 0.04, 0.12]) {
        b.push();
        b.translate(0, -0.63, fz + 0.04);
        b.scale(0.07, 0.05, 0.055);
        b.addSphere(1.0, 6, 4);
        b.pop();
      }
      b.pop();
    }
    b.pop();
  }

  // 4. 머리 + 고양이 귀 + 바보털 + 앞머리/옆머리/뒷머리
  b.push();
  b.translate(0, HEAD_Y, HEAD_Z);

  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0);
  b.addSquishyHead(28, 18);

  addBangs(b, [0.95, 0.94, 0.97], [
    [-0.36, 0.26, 0.43, 0.14, 0.22, 0.065, -14, 22],
    [-0.18, 0.29, 0.49, 0.14, 0.23, 0.062, -4, 10],
    [0.00, 0.30, 0.51, 0.15, 0.24, 0.062, 0, 0],
    [0.18, 0.29, 0.49, 0.14, 0.23, 0.062, 4, -10],
    [0.36, 0.26, 0.43, 0.14, 0.22, 0.065, 14, -22],
  ]);

  // 컬러 머리핀
  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0, COLOR_MASK.ACCENT);
  b.push();
  b.translate(-0.34, 0.35, 0.46);
  b.setColor(1, 1, 1);
  b.scale(0.09, 0.05, 0.05);
  b.addSphere(1.0, 7, 5);
  b.pop();

  // 고양이 귀 2개 (WING_OR_EAR, parentHead=1)
  for (const sx of [-1, 1]) {
    b.setRig(PART_ID.WING_OR_EAR, sx * 0.36, HEAD_Y + 0.44, HEAD_Z + 0.04, 1, sx);
    b.push();
    b.translate(sx * 0.36, 0.44, 0.04);
    b.rotateDeg(sx * -24, 0, 0, 1);
    b.rotateDeg(8, 1, 0, 0);
    b.setColor(0.96, 0.95, 0.98);
    b.addFrustum(0.18, 0.025, 0.36, 9);
    b.translate(0, 0.04, 0.075);
    b.setColor(0.95, 0.68, 0.76);
    b.addFrustum(0.11, 0.015, 0.24, 7);
    b.pop();
  }

  // 아호게
  b.setRig(PART_ID.AHOGE, 0, HEAD_Y + 0.56, HEAD_Z + 0.06, 1, 0);
  b.push();
  b.translate(0, 0.56, 0.06);
  b.rotateDeg(-18, 0, 0, 1);
  b.setColor(0.96, 0.95, 0.98);
  b.addFrustum(0.045, 0.01, 0.20, 6);
  b.pop();

  // 긴 옆머리
  for (const sx of [-1, 1]) {
    b.setRig(PART_ID.SIDE_HAIR, sx * 0.56, HEAD_Y + 0.15, HEAD_Z + 0.18, 1, sx);
    b.push();
    b.translate(sx * 0.56, 0.15, 0.18);
    b.rotateDeg(sx * -7, 0, 0, 1);
    b.translate(0, -0.34, 0);
    b.setColor(0.95, 0.94, 0.97);
    b.scale(0.12, 0.40, 0.12);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }

  // 은백+연분홍 장발
  b.setRig(PART_ID.HAIR_BACK, 0, HEAD_Y, HEAD_Z, 1, 0);
  addLongBipedHair(b, [0.95, 0.94, 0.97], [0.97, 0.82, 0.87], 1.18);

  b.pop();
  return b.build();
}

// ============================================================================
// 3. 골든 리트리버 강아지 수인 버터 (Butter)
// ============================================================================
export function buildButterGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  const HEAD_Y = 1.56;
  const HEAD_Z = 0.03;

  // 1. 갈색 & 노랑 줄무늬 오버니 삭스 다리
  const brown: [number, number, number] = [0.44, 0.33, 0.31];
  const yellow: [number, number, number] = [0.98, 0.85, 0.44];
  for (const side of [1, -1]) {
    b.setRig(side > 0 ? PART_ID.LEFT_LEG : PART_ID.RIGHT_LEG, side * 0.18, 0.54, 0, 0, side);
    b.push();
    b.translate(side * 0.18, 0.54, 0);

    b.push();
    b.translate(0, -0.10, 0);
    b.setColor(1.0, 0.93, 0.88);
    b.addFrustum(0.158, 0.165, 0.10, 10);
    b.pop();

    for (let k = 0; k < 6; k++) {
      const yBot = -0.10 - (k + 1) * 0.062;
      const rTop = 0.160 - k * 0.004;
      const rBot = 0.160 - (k + 1) * 0.004;
      const col = k % 2 === 0 ? brown : yellow;
      b.push();
      b.translate(0, yBot, 0);
      b.setColor(col[0], col[1], col[2]);
      b.addFrustum(rBot, rTop, 0.063, 10);
      b.pop();
    }

    b.push();
    b.translate(0, -0.52, 0.04);
    b.setColor(0.96, 0.78, 0.82);
    b.scale(0.145, 0.085, 0.19);
    b.addSphere(1.0, 8, 6);
    b.pop();
    b.pop();
  }

  // 2. 연분홍 반바지 + 버터 노란 원피스 + 칼라 + 금방울 + 리본
  b.setRig(PART_ID.TORSO, 0, 0.7, 0, 0, 0);
  b.push();
  b.translate(0, 0.55, 0);
  b.setColor(0.98, 0.80, 0.84);
  b.scale(0.41, 0.21, 0.34);
  b.addSphere(1.0, 10, 7);
  b.pop();

  b.push();
  b.translate(0, 0.58, 0);
  b.setColor(0.98, 0.84, 0.42);
  b.addFrustum(0.43, 0.28, 0.56, 14);

  b.push();
  b.translate(0, 0.50, 0);
  b.setColor(0.99, 0.98, 0.97);
  b.scale(0.30, 0.11, 0.27);
  b.addSphere(1.0, 9, 6);
  b.pop();

  b.push();
  b.translate(0, 0.53, 0.26);
  b.setColor(0.98, 0.80, 0.22);
  b.scale(0.075, 0.075, 0.075);
  b.addSphere(1.0, 8, 6);
  b.pop();

  b.push();
  b.translate(0, 0.36, 0.32);
  b.setColor(0.99, 0.85, 0.36);
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.12, 0, 0);
    b.rotateDeg(sx * 16, 0, 0, 1);
    b.scale(0.13, 0.085, 0.06);
    b.addSphere(1.0, 7, 5);
    b.pop();
  }
  b.setColor(0.95, 0.74, 0.25);
  b.scale(0.055, 0.055, 0.055);
  b.addSphere(1.0, 7, 5);
  b.pop();
  b.pop();

  // 허리 강아지 얼굴 가방 (PROP_WAIST)
  b.setRig(PART_ID.PROP_WAIST, 0.28, 0.66, 0.26, 0, 1);
  b.push();
  b.translate(0.28, 0.66, 0.26);
  b.rotateDeg(28, 0, 1, 0);
  b.push();
  b.setColor(0.76, 0.62, 0.52);
  b.scale(0.21, 0.19, 0.11);
  b.addSphere(1.0, 9, 7);
  b.pop();
  b.setColor(0.62, 0.48, 0.40);
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.21, 0.04, 0);
    b.rotateDeg(sx * 24, 0, 0, 1);
    b.scale(0.08, 0.13, 0.06);
    b.addSphere(1.0, 7, 5);
    b.pop();
  }
  b.setColor(0.20, 0.14, 0.12);
  for (const sx of [-0.075, 0.075]) {
    b.push();
    b.translate(sx, 0.02, 0.105);
    b.addSphere(0.028, 6, 4);
    b.pop();
  }
  b.push();
  b.translate(0, -0.02, 0.11);
  b.addSphere(0.025, 6, 4);
  b.pop();
  b.pop();

  // 복실 강아지 꼬리 (TAIL)
  b.setRig(PART_ID.TAIL, 0, 0.64, -0.34, 0, 0);
  b.push();
  b.translate(0, 0.64, -0.34);
  b.rotateDeg(-36, 1, 0, 0);
  b.setColor(0.88, 0.78, 0.66);
  b.scale(0.18, 0.24, 0.36);
  b.translate(0, 0.3, -0.6);
  b.addSphere(1.0, 8, 6);
  b.translate(0, 0.45, -0.55);
  b.setColor(0.92, 0.84, 0.74);
  b.scale(0.78, 0.78, 0.78);
  b.addSphere(1.0, 8, 6);
  b.pop();

  // 3. 양팔 (오른손 -X에 Y자 나무 새총)
  for (const side of [1, -1]) {
    b.setRig(side > 0 ? PART_ID.LEFT_ARM : PART_ID.RIGHT_ARM, side * 0.33, 1.05, 0, 0, side);
    b.push();
    b.translate(side * 0.33, 1.05, 0);

    b.push();
    b.translate(0, -0.13, 0);
    b.setColor(0.99, 0.98, 0.97);
    b.addFrustum(0.125, 0.12, 0.15, 9);
    b.pop();

    b.push();
    b.translate(0, -0.38, 0);
    b.setColor(1.0, 0.94, 0.88);
    b.addFrustum(0.095, 0.115, 0.38, 9);
    b.pop();

    b.push();
    b.translate(0, -0.40, 0);
    b.setColor(1.0, 0.94, 0.88);
    b.scale(0.095, 0.095, 0.095);
    b.addSphere(1.0, 7, 5);
    b.pop();

    if (side < 0) {
      b.push();
      b.translate(-0.04, -0.36, 0.10);
      b.rotateDeg(22, 1, 0, 0);

      b.setColor(0.62, 0.42, 0.26);
      b.addFrustum(0.042, 0.045, 0.22, 7);
      for (const sx of [-1, 1]) {
        b.push();
        b.translate(0, 0.20, 0);
        b.rotateDeg(sx * -26, 0, 0, 1);
        b.setColor(0.64, 0.44, 0.28);
        b.addFrustum(0.036, 0.030, 0.22, 7);
        b.pop();
      }
      b.setColor(0.95, 0.80, 0.42);
      b.addTubePolyline([[-0.10, 0.39, 0], [0, 0.35, -0.04], [0.10, 0.39, 0]], 0.011);

      b.push();
      b.translate(0, 0.17, 0.045);
      b.setColor(0.98, 0.84, 0.38);
      for (const sx of [-0.055, 0.055]) {
        b.push();
        b.translate(sx, 0, 0);
        b.scale(0.06, 0.04, 0.03);
        b.addSphere(1.0, 6, 4);
        b.pop();
      }
      b.pop();
      b.pop();
    }
    b.pop();
  }

  // 4. 머리 + 처진 강아지 귀 + 노란 리본 머리띠 + 베이지 장발
  b.push();
  b.translate(0, HEAD_Y, HEAD_Z);

  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0);
  b.addSquishyHead(28, 18);

  // 노란 머리띠 & 큰 나비 리본
  b.push();
  b.translate(0, 0.44, 0.18);
  b.rotateDeg(-20, 1, 0, 0);
  b.setColor(0.98, 0.84, 0.38);
  b.scale(0.56, 0.08, 0.10);
  b.addSphere(1.0, 9, 6);
  b.pop();

  b.push();
  b.translate(0, 0.54, 0.22);
  b.setColor(0.99, 0.86, 0.40);
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.15, 0, 0);
    b.rotateDeg(sx * 16, 0, 0, 1);
    b.scale(0.16, 0.10, 0.07);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }
  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0, COLOR_MASK.ACCENT);
  b.setColor(1, 1, 1);
  b.scale(0.07, 0.07, 0.07);
  b.addSphere(1.0, 7, 5);
  b.pop();

  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0);
  addBangs(b, [0.88, 0.79, 0.66], [
    [-0.36, 0.26, 0.43, 0.14, 0.22, 0.065, -14, 22],
    [-0.18, 0.29, 0.49, 0.14, 0.22, 0.062, -4, 10],
    [0.00, 0.30, 0.51, 0.15, 0.23, 0.062, 0, 0],
    [0.18, 0.29, 0.49, 0.14, 0.22, 0.062, 4, -10],
    [0.36, 0.26, 0.43, 0.14, 0.22, 0.065, 14, -22],
  ]);

  // 처진 강아지 귀 2개 (WING_OR_EAR, parentHead=1)
  for (const sx of [-1, 1]) {
    b.setRig(PART_ID.WING_OR_EAR, sx * 0.55, HEAD_Y + 0.34, HEAD_Z + 0.04, 1, sx);
    b.push();
    b.translate(sx * 0.55, 0.34, 0.04);
    b.rotateDeg(sx * 28, 0, 0, 1);
    b.rotateDeg(6, 1, 0, 0);
    b.translate(sx * 0.06, -0.26, 0);

    b.push();
    b.setColor(0.87, 0.78, 0.65);
    b.scale(0.17, 0.36, 0.13);
    b.addSphere(1.0, 9, 7);
    b.pop();

    if (sx > 0) {
      b.push();
      b.translate(0.06, 0.065, 0.11);
      b.setColor(0.99, 0.85, 0.38);
      for (const rx of [-0.07, 0.07]) {
        b.push();
        b.translate(rx, 0, 0);
        b.scale(0.085, 0.055, 0.04);
        b.addSphere(1.0, 7, 5);
        b.pop();
      }
      b.pop();
    }
    b.pop();
  }

  // 아호게
  b.setRig(PART_ID.AHOGE, 0.04, HEAD_Y + 0.58, HEAD_Z + 0.04, 1, 0);
  b.push();
  b.translate(0.04, 0.58, 0.04);
  b.rotateDeg(22, 0, 0, 1);
  b.setColor(0.87, 0.78, 0.65);
  b.addFrustum(0.045, 0.01, 0.20, 6);
  b.pop();

  // 옆머리
  for (const sx of [-1, 1]) {
    b.setRig(PART_ID.SIDE_HAIR, sx * 0.56, HEAD_Y + 0.15, HEAD_Z + 0.18, 1, sx);
    b.push();
    b.translate(sx * 0.56, 0.15, 0.18);
    b.rotateDeg(sx * -7, 0, 0, 1);
    b.translate(0, -0.32, 0);
    b.setColor(0.88, 0.79, 0.66);
    b.scale(0.12, 0.38, 0.12);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }

  // 베이지 장발
  b.setRig(PART_ID.HAIR_BACK, 0, HEAD_Y, HEAD_Z, 1, 0);
  addLongBipedHair(b, [0.88, 0.79, 0.66], [0.89, 0.76, 0.71], 1.08);

  b.pop();
  return b.build();
}

// ============================================================================
// 4. 요정 왕국 여왕 에르핀 (Erpin)
// ============================================================================
export function buildErpinGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  const HEAD_Y = 1.56;
  const HEAD_Z = 0.03;

  // 1. 가터 + 흰 오버니 삭스 + 금장 부츠 다리
  for (const side of [1, -1]) {
    b.setRig(side > 0 ? PART_ID.LEFT_LEG : PART_ID.RIGHT_LEG, side * 0.18, 0.54, 0, 0, side);
    b.push();
    b.translate(side * 0.18, 0.54, 0);

    b.push(); b.translate(0, -0.15, 0); b.setColor(1.00, 0.93, 0.89); b.addFrustum(0.156, 0.166, 0.15, 10); b.pop();
    b.push(); b.translate(0, -0.075, 0.145); b.setColor(0.40, 0.30, 0.28); b.addBox(0.055, 0.15, 0.03); b.pop();
    b.push(); b.translate(0, -0.46, 0); b.setColor(0.98, 0.97, 0.99); b.addFrustum(0.136, 0.158, 0.31, 10); b.pop();
    b.push(); b.translate(0, -0.165, 0); b.setColor(0.76, 0.64, 0.62); b.addFrustum(0.161, 0.163, 0.032, 10); b.pop();
    b.push(); b.translate(0, -0.47, 0); b.setColor(0.95, 0.78, 0.32); b.addFrustum(0.140, 0.142, 0.036, 10); b.pop();
    b.push(); b.translate(0, -0.52, 0.04); b.setColor(0.98, 0.97, 0.99); b.scale(0.145, 0.085, 0.19); b.addSphere(1.0, 8, 6); b.pop();
    b.pop();
  }

  // 2. 드레스 + 속치마 + 벨트 + 에이프런 + 브로치
  b.setRig(PART_ID.TORSO, 0, 0.7, 0, 0, 0);
  b.push();
  b.translate(0, 0.56, 0);
  b.setColor(0.84, 0.28, 0.32);
  b.scale(0.42, 0.20, 0.35);
  b.addSphere(1.0, 10, 7);
  b.pop();

  b.push();
  b.translate(0, 0.58, 0);
  b.setColor(0.99, 0.98, 1.00);
  b.addFrustum(0.43, 0.28, 0.56, 14);

  b.push(); b.translate(0, 0.24, 0); b.setColor(0.38, 0.28, 0.26); b.addFrustum(0.365, 0.360, 0.042, 14); b.pop();

  b.setColor(0.94, 0.74, 0.28);
  for (const sx of [-0.11, 0.11]) {
    b.push(); b.translate(sx, 0.38, 0.29); b.rotateDeg(-12, 1, 0, 0); b.addBox(0.028, 0.25, 0.03); b.pop();
  }

  // 에이프런 + 크리스탈 3개
  b.push();
  b.translate(0, 0.13, 0.36);
  b.rotateDeg(-18, 1, 0, 0);
  b.setColor(0.94, 0.74, 0.28); b.addBox(0.26, 0.24, 0.035);
  b.translate(0, 0.01, 0.014);
  b.setColor(0.99, 0.98, 1.00); b.addBox(0.20, 0.19, 0.026);
  b.setColor(0.80, 0.86, 0.98);
  b.push(); b.translate(0, -0.01, 0.02); b.scale(0.032, 0.055, 0.020); b.addSphere(1.0, 6, 4); b.pop();
  for (const sx of [-0.055, 0.055]) {
    b.push(); b.translate(sx, -0.02, 0.018); b.rotateDeg(sx * -22, 0, 0, 1); b.scale(0.022, 0.038, 0.018); b.addSphere(1.0, 6, 4); b.pop();
  }
  b.pop();

  // 어깨 미니 케이프 & 다이아 브로치
  b.push(); b.translate(0, 0.50, 0); b.setColor(0.84, 0.24, 0.28); b.scale(0.35, 0.11, 0.31); b.addSphere(1.0, 9, 6); b.pop();
  b.push();
  b.translate(0, 0.46, 0.28); b.rotateDeg(45, 0, 0, 1);
  b.setColor(0.95, 0.76, 0.28); b.addBox(0.11, 0.11, 0.04);
  b.translate(0, 0, 0.018);
  b.setColor(0.82, 0.88, 0.98); b.addBox(0.065, 0.065, 0.03);
  b.pop();
  b.pop(); // end dress

  // 등 뒤 붉은 솜털 망토 (HAIR_BACK, parentHead=0)
  b.setRig(PART_ID.HAIR_BACK, 0, 1.06, -0.18, 0, 0);
  b.push();
  b.translate(0, 1.06, -0.18);
  {
    const uSteps = 7, vSteps = 12;
    const grid: Array<Array<[number, number, number]>> = [];
    for (let i = 0; i <= uSteps; i++) {
      const u = i / uSteps;
      const row: Array<[number, number, number]> = [];
      for (let j = 0; j <= vSteps; j++) {
        const v = -1 + (2 * j) / vSteps;
        const ang = v * (0.48 * Math.PI);
        const rx = 0.34 + 0.42 * Math.pow(u, 0.85);
        const rz = 0.14 + 0.30 * u;
        row.push([Math.sin(ang) * rx, -0.92 * u, -Math.cos(ang) * rz - 0.04 * u]);
      }
      grid.push(row);
    }
    b.addDoubleSidedGrid(grid, () => [0.84, 0.24, 0.28], () => [0.68, 0.17, 0.22]);

    b.setColor(0.98, 0.97, 0.99);
    for (let j = 0; j <= vSteps; j += 2) {
      const pt = grid[uSteps][j];
      const isCorner = j === 0 || j === vSteps;
      const rf = isCorner ? 0.145 : 0.105;
      b.push();
      b.translate(pt[0], pt[1] + 0.02, pt[2] + (isCorner ? 0.04 : 0));
      b.scale(rf * 1.15, rf * 0.95, rf);
      b.addSphere(1.0, 7, 5);
      b.pop();
    }
  }
  b.pop();

  // 등 뒤 하얀 요정 날개 2장 (WING_OR_EAR, parentHead=0)
  for (const sx of [1, -1]) {
    b.setRig(PART_ID.WING_OR_EAR, sx * 0.56, 1.10, -0.22, 0, sx);
    b.push();
    b.translate(sx * 0.56, 1.10, -0.22);
    b.rotateDeg(sx * 14, 0, 1, 0);
    if (sx < 0) b.rotateDeg(180, 0, 1, 0);

    const feathers: Array<[number, number, number, number, number, number, number, [number, number, number]]> = [
      [0.28, 0.16, -0.02, 0.28, 0.14, 0.065, 24, [0.99, 0.98, 1.00]],
      [0.24, 0.01, -0.03, 0.23, 0.115, 0.060, 6, [0.98, 0.96, 0.99]],
      [0.18, -0.11, -0.04, 0.18, 0.095, 0.055, -10, [0.96, 0.92, 0.97]],
    ];
    for (const [fx, fy, fz, fsx, fsy, fsz, rz, col] of feathers) {
      b.push();
      b.translate(fx, fy, fz);
      b.rotateDeg(rz, 0, 0, 1);
      b.setColor(col[0], col[1], col[2]);
      b.scale(fsx, fsy, fsz);
      b.addSphere(1.0, 8, 6);
      b.pop();
    }
    b.push();
    b.translate(0.18, 0.34, -0.02);
    b.rotateDeg(42, 0, 0, 1);
    b.setColor(1.0, 0.99, 1.0);
    b.scale(0.13, 0.032, 0.032);
    b.addSphere(1.0, 6, 4);
    b.pop();
    b.pop();
  }

  // 3. 양팔 (오른손 -X에 황금 마법 지팡이)
  const gold: [number, number, number] = [0.94, 0.74, 0.28];
  const goldDark: [number, number, number] = [0.76, 0.56, 0.20];
  const white: [number, number, number] = [0.98, 0.97, 0.99];
  const cryMain: [number, number, number] = [0.82, 0.88, 0.98];
  const crySide: [number, number, number] = [0.88, 0.80, 0.96];

  for (const side of [1, -1]) {
    b.setRig(side > 0 ? PART_ID.LEFT_ARM : PART_ID.RIGHT_ARM, side * 0.33, 1.05, 0, 0, side);
    b.push();
    b.translate(side * 0.33, 1.05, 0);

    b.push(); b.translate(0, -0.38, 0); b.setColor(0.99, 0.98, 1.00); b.addFrustum(0.095, 0.115, 0.38, 9); b.pop();
    b.setColor(0.95, 0.76, 0.28);
    for (const cy of [-0.12, -0.35]) {
      b.push(); b.translate(0, cy, 0); b.scale(0.112, 0.028, 0.112); b.addSphere(1.0, 7, 5); b.pop();
    }
    b.push(); b.translate(0, -0.40, 0); b.setColor(1.00, 0.93, 0.89); b.scale(0.095, 0.095, 0.095); b.addSphere(1.0, 7, 5); b.pop();

    if (side < 0) {
      // 황금 크리스탈 마법 지팡이
      b.push();
      b.translate(-0.14, -0.38, 0.18);
      b.rotateDeg(14, 1, 0, 0);
      b.rotateDeg(22, 0, 0, 1);

      b.push(); b.translate(0, -0.34, 0); b.setColor(...white); b.addFrustum(0.032, 0.034, 0.34, 8); b.pop();
      b.push(); b.translate(0, -0.66, 0); b.setColor(...gold); b.addFrustum(0.030, 0.034, 0.32, 8); b.pop();
      b.push(); b.translate(0, -0.71, 0); b.setColor(...gold); b.scale(0.075, 0.075, 0.045); b.addSphere(1.0, 7, 5); b.pop();
      b.push(); b.translate(0, -0.71, 0.032); b.setColor(...cryMain); b.scale(0.035, 0.040, 0.025); b.addSphere(1.0, 6, 4); b.pop();

      b.push(); b.setColor(...gold); b.addFrustum(0.038, 0.040, 0.56, 8); b.pop();
      b.push(); b.translate(0, 0.52, 0); b.setColor(...goldDark); b.scale(0.072, 0.040, 0.072); b.addSphere(1.0, 8, 5); b.pop();

      const ringCy = 0.84, ringR = 0.28, segs = 14;
      b.setColor(...gold);
      for (let k = 0; k < segs; k++) {
        const am = (TAU * (k + 0.5)) / segs;
        b.push();
        b.translate(Math.cos(am) * ringR, ringCy + Math.sin(am) * ringR, 0);
        b.rotateDeg((am * 180) / Math.PI + 90, 0, 0, 1);
        b.scale(0.078, 0.042, 0.046);
        b.addSphere(1.0, 6, 4);
        b.pop();
      }
      b.push();
      b.translate(0, ringCy + ringR + 0.045, 0);
      b.setColor(...gold); b.addBox(0.22, 0.075, 0.070);
      b.translate(0, 0.02, 0.022);
      b.setColor(...white); b.addBox(0.14, 0.048, 0.048);
      b.pop();

      // 링 내부 3 크리스탈
      b.push();
      b.translate(0, ringCy - 0.11, 0);
      b.setColor(...cryMain);
      b.addFrustum(0.074, 0.008, 0.27, 6);
      b.rotateDeg(180, 1, 0, 0);
      b.addFrustum(0.074, 0.022, 0.10, 6);
      b.pop();
      for (const [csx, ang, hc] of [[-1, 32, 0.16], [1, -28, 0.15]] as const) {
        b.push();
        b.translate(csx * 0.082, ringCy - 0.13, 0);
        b.rotateDeg(ang, 0, 0, 1);
        b.setColor(...crySide);
        b.addFrustum(0.046, 0.006, hc, 6);
        b.pop();
      }
      // 리본 2가닥
      for (const [rsx, rLen] of [[-1, 0.46], [1, 0.36]] as const) {
        b.push();
        b.translate(rsx * 0.19, ringCy - 0.24 - rLen * 0.5, -0.02);
        b.rotateDeg(rsx * 8, 0, 0, 1);
        b.setColor(...white); b.addBox(0.105, rLen, 0.026);
        b.translate(0, -rLen * 0.5, 0);
        b.setColor(...gold); b.addBox(0.115, 0.042, 0.032);
        b.pop();
      }
      b.pop();
    }
    b.pop();
  }

  // 4. 머리 + 황금 티아라 왕관 + 앞머리 + 관자놀이 보석 + 금발 장발/브레이드
  b.push();
  b.translate(0, HEAD_Y, HEAD_Z);

  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0);
  b.addSquishyHead(28, 18);

  // 황금 티아라 왕관
  b.push();
  b.translate(0, 0.46, 0.30);
  b.rotateDeg(-18, 1, 0, 0);
  b.setColor(0.96, 0.78, 0.30);
  b.push(); b.scale(0.52, 0.13, 0.10); b.addSphere(1.0, 9, 6); b.pop();
  b.push(); b.translate(0, 0.06, 0.025); b.addFrustum(0.22, 0.030, 0.24, 4); b.pop();
  for (const sx of [-1, 1]) {
    b.push(); b.translate(sx * 0.32, 0.03, -0.02); b.rotateDeg(sx * -18, 0, 0, 1); b.addBox(0.26, 0.13, 0.055); b.pop();
  }
  b.push(); b.translate(0, 0.12, 0.105); b.setColor(0.84, 0.90, 1.00); b.scale(0.056, 0.088, 0.036); b.addSphere(1.0, 7, 5); b.pop();
  for (const sx of [-0.11, 0.11]) {
    b.push(); b.translate(sx, 0.07, 0.098); b.setColor(0.90, 0.82, 0.98); b.scale(0.038, 0.056, 0.030); b.addSphere(1.0, 7, 5); b.pop();
  }
  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0, COLOR_MASK.ACCENT);
  b.push(); b.translate(0, 0.30, 0.025); b.setColor(1, 1, 1); b.scale(0.058, 0.058, 0.058); b.addSphere(1.0, 7, 5); b.pop();
  b.pop();

  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0);
  addBangs(b, [1.00, 0.92, 0.66], [
    [-0.40, 0.24, 0.41, 0.16, 0.24, 0.075, -18, 26],
    [-0.20, 0.29, 0.48, 0.16, 0.22, 0.068, -10, 12],
    [0.00, 0.30, 0.51, 0.17, 0.21, 0.070, 6, 0],
    [0.20, 0.29, 0.48, 0.16, 0.22, 0.068, 12, -12],
    [0.40, 0.24, 0.41, 0.16, 0.24, 0.075, 18, -26],
  ]);

  // 관자놀이 마름모 보석
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.62, 0.12, 0.27);
    b.rotateDeg(sx * -28, 0, 1, 0);
    b.rotateDeg(45, 0, 0, 1);
    b.setColor(0.95, 0.76, 0.28); b.addBox(0.10, 0.10, 0.04);
    b.translate(0, 0, 0.018);
    b.setColor(0.86, 0.90, 1.00); b.addBox(0.055, 0.055, 0.03);
    b.pop();
  }

  // 옆머리 2가닥
  for (const sx of [-1, 1]) {
    b.setRig(PART_ID.SIDE_HAIR, sx * 0.58, HEAD_Y + 0.16, HEAD_Z + 0.18, 1, sx);
    b.push();
    b.translate(sx * 0.58, 0.16, 0.18);
    b.rotateDeg(sx * -8, 0, 0, 1);
    b.translate(0, -0.34, 0);
    b.setColor(1.00, 0.91, 0.66);
    b.scale(0.13, 0.42, 0.12);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }

  // 풍성한 금발 장발 + 끝단 컬 + 양쪽 브레이드
  b.setRig(PART_ID.HAIR_BACK, 0, HEAD_Y, HEAD_Z, 1, 0);
  {
    const uSteps = 9, vSteps = 14;
    const topCol: [number, number, number] = [1.00, 0.93, 0.68];
    const tipCol: [number, number, number] = [0.99, 0.80, 0.62];
    const grid: Array<Array<[number, number, number]>> = [];
    for (let i = 0; i <= uSteps; i++) {
      const u = i / uSteps;
      const flare = 0.08 * Math.pow(Math.max(0, u - 0.65), 1.6) * 4.0;
      const row: Array<[number, number, number]> = [];
      for (let j = 0; j <= vSteps; j++) {
        const v = -1 + (2 * j) / vSteps;
        const ang = v * (0.66 * Math.PI);
        const rx = 0.58 + 0.28 * Math.pow(u, 0.82) + flare;
        const rz = 0.48 + 0.24 * Math.pow(u, 0.88) + flare * 0.6;
        row.push([Math.sin(ang) * rx, 0.30 - 1.24 * u, -0.05 - Math.cos(ang) * rz - 0.10 * Math.pow(u, 1.35)]);
      }
      grid.push(row);
    }
    b.addDoubleSidedGrid(grid, (i) => {
      const t = i / Math.max(uSteps - 1, 1);
      return [lerp(topCol[0], tipCol[0], t), lerp(topCol[1], tipCol[1], t), lerp(topCol[2], tipCol[2], t)];
    });

    b.setColor(...tipCol);
    for (const sx of [-1, 1]) {
      b.push();
      b.translate(sx * 0.86, -0.88, -0.26);
      b.rotateDeg(sx * -34, 0, 0, 1);
      b.scale(0.20, 0.11, 0.14);
      b.addSphere(1.0, 8, 6);
      b.pop();
    }

    for (const sx of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const t = k / 5;
        const bx = sx * (0.52 + 0.12 * t) + (k % 2 === 0 ? 0.025 : -0.025);
        const by = -0.10 - k * 0.145;
        const bz = -0.10 - 0.06 * t;
        b.push();
        b.translate(bx, by, bz);
        b.rotateDeg(sx * (k % 2 === 0 ? 18 : -18), 0, 0, 1);
        b.setColor(lerp(0.99, 0.96, t), lerp(0.90, 0.78, t), lerp(0.64, 0.56, t));
        b.scale(0.095, 0.105, 0.085);
        b.addSphere(1.0, 7, 5);
        b.pop();
      }
    }
  }

  b.pop();
  return b.build();
}

// ============================================================================
// 5. 어둠의 용족 키디언 (Kidian)
// ============================================================================
export function buildKidianGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  const HEAD_Y = 1.56;
  const HEAD_Z = 0.03;

  // 1. 붕대 감은 맨다리
  for (const side of [1, -1]) {
    b.setRig(side > 0 ? PART_ID.LEFT_LEG : PART_ID.RIGHT_LEG, side * 0.18, 0.54, 0, 0, side);
    b.push();
    b.translate(side * 0.18, 0.54, 0);

    b.push(); b.translate(0, -0.52, 0); b.setColor(0.99, 0.93, 0.92); b.addFrustum(0.135, 0.165, 0.52, 10); b.pop();
    b.push(); b.translate(0, -0.17, 0); b.rotateDeg(6, 0, 0, 1); b.setColor(0.64, 0.54, 0.42); b.addFrustum(0.159, 0.161, 0.032, 10); b.pop();
    b.push(); b.translate(0, -0.11, 0); b.rotateDeg(-5, 0, 0, 1); b.setColor(0.90, 0.87, 0.83); b.addFrustum(0.162, 0.164, 0.042, 10); b.pop();
    b.push(); b.translate(0.03, -0.32, 0.145); b.rotateDeg(18, 0, 0, 1); b.setColor(0.96, 0.94, 0.92); b.addBox(0.075, 0.035, 0.020); b.pop();
    b.push(); b.translate(0, -0.47, 0); b.setColor(0.90, 0.87, 0.83); b.addFrustum(0.142, 0.146, 0.075, 10); b.pop();
    b.push(); b.translate(0, -0.52, 0.04); b.setColor(0.90, 0.87, 0.83); b.scale(0.140, 0.080, 0.180); b.addSphere(1.0, 8, 6); b.pop();
    b.pop();
  }

  // 2. 누더기 검은 원피스 + 찢어진 플랩 + 밧줄 벨트
  b.setRig(PART_ID.TORSO, 0, 0.7, 0, 0, 0);
  b.push(); b.translate(0, 0.55, 0); b.setColor(0.22, 0.21, 0.26); b.scale(0.39, 0.20, 0.33); b.addSphere(1.0, 10, 7); b.pop();

  b.push();
  b.translate(0, 0.58, 0);
  b.setColor(0.28, 0.27, 0.31);
  b.addFrustum(0.42, 0.27, 0.54, 14);

  const flaps: Array<[number, number, number, number, number, number]> = [
    [-0.28, 0.02, 0.26, 22, 18, 0.24],
    [0.04, 0.02, 0.34, -6, 12, 0.22],
    [0.30, 0.02, 0.22, -20, 14, 0.20],
    [-0.34, 0.02, -0.10, 26, -8, 0.26],
    [0.00, 0.02, -0.34, 0, -16, 0.22],
    [0.32, 0.02, -0.14, -22, -10, 0.23],
  ];
  b.setColor(0.22, 0.21, 0.25);
  for (const [fx, fy, fz, rz, rxA, flen] of flaps) {
    b.push();
    b.translate(fx, fy, fz);
    b.rotateDeg(rz, 0, 0, 1);
    b.rotateDeg(rxA, 1, 0, 0);
    b.rotateDeg(180, 1, 0, 0);
    b.addFrustum(0.115, 0.014, flen, 5);
    b.pop();
  }
  b.push(); b.translate(0, 0.16, 0); b.setColor(0.58, 0.44, 0.36); b.addFrustum(0.388, 0.382, 0.045, 14); b.pop();
  b.push(); b.translate(0, 0.52, 0); b.setColor(0.99, 0.93, 0.92); b.scale(0.27, 0.08, 0.24); b.addSphere(1.0, 9, 6); b.pop();
  b.push(); b.translate(0, 0.49, 0.02); b.setColor(0.56, 0.44, 0.36); b.addFrustum(0.285, 0.275, 0.028, 12); b.pop();
  b.pop();

  // 허리 파우치 (PROP_WAIST)
  b.setRig(PART_ID.PROP_WAIST, 0.32, 0.67, 0.16, 0, 1);
  b.push();
  b.translate(0.32, 0.67, 0.16);
  b.rotateDeg(18, 0, 0, 1);
  b.push(); b.setColor(0.56, 0.49, 0.47); b.scale(0.145, 0.155, 0.125); b.addSphere(1.0, 8, 6); b.pop();
  b.push(); b.translate(0, 0.13, 0); b.setColor(0.42, 0.34, 0.32); b.scale(0.085, 0.035, 0.085); b.addSphere(1.0, 7, 5); b.pop();
  b.push(); b.translate(0, 0.16, 0); b.setColor(0.54, 0.47, 0.45); b.addFrustum(0.055, 0.10, 0.075, 7); b.pop();
  b.pop();

  // 등 뒤 드래곤 박쥐 날개 2장 (WING_OR_EAR, parentHead=0)
  for (const sx of [1, -1]) {
    b.setRig(PART_ID.WING_OR_EAR, sx * 0.20, 0.96, -0.26, 0, sx);
    b.push();
    b.translate(sx * 0.20, 0.96, -0.26);
    b.rotateDeg(sx * 24, 0, 1, 0);
    if (sx < 0) b.rotateDeg(180, 0, 1, 0);

    b.setColor(0.34, 0.28, 0.34);
    b.push(); b.rotateDeg(-58, 0, 0, 1); b.addFrustum(0.038, 0.030, 0.34, 7); b.pop();
    b.push(); b.translate(0.28, 0.18, -0.02); b.rotateDeg(-122, 0, 0, 1); b.addFrustum(0.030, 0.016, 0.36, 7); b.pop();
    for (const [ang, len] of [[-144, 0.42], [-166, 0.38]] as const) {
      b.push(); b.translate(0.26, 0.16, -0.02); b.rotateDeg(ang, 0, 0, 1); b.addFrustum(0.022, 0.010, len, 6); b.pop();
    }
    const pRoot: [number, number, number] = [0, 0, -0.02];
    const pTop: [number, number, number] = [0.28, 0.18, -0.02];
    const pTip1: [number, number, number] = [0.58, -0.02, -0.04];
    const pDip1: [number, number, number] = [0.44, -0.10, -0.03];
    const pTip2: [number, number, number] = [0.39, -0.26, -0.04];
    const pDip2: [number, number, number] = [0.26, -0.16, -0.03];
    const pTip3: [number, number, number] = [0.16, -0.25, -0.04];
    const pBot: [number, number, number] = [0.03, -0.13, -0.02];
    b.setColor(0.76, 0.62, 0.42);
    b.addDoubleSidedTriangles([
      [pRoot, pTop, pTip1],
      [pRoot, pTip1, pDip1],
      [pRoot, pDip1, pTip2],
      [pRoot, pTip2, pDip2],
      [pRoot, pDip2, pTip3],
      [pRoot, pTip3, pBot],
    ]);
    b.pop();
  }

  // 드래곤 꼬리 (TAIL)
  b.setRig(PART_ID.TAIL, 0, 0.62, -0.32, 0, 0);
  b.push();
  b.translate(0, 0.62, -0.32);
  b.rotateDeg(-108, 1, 0, 0);
  b.setColor(0.32, 0.28, 0.36); b.addFrustum(0.115, 0.085, 0.46, 9);
  b.push(); b.translate(0, 0.22, -0.055); b.setColor(0.76, 0.62, 0.44); b.scale(0.075, 0.21, 0.045); b.addSphere(1.0, 7, 5); b.pop();
  b.translate(0, 0.44, 0);
  b.rotateDeg(18, 0, 0, 1);
  b.rotateDeg(16, 1, 0, 0);
  b.setColor(0.32, 0.28, 0.36); b.addFrustum(0.085, 0.052, 0.42, 9);
  b.push(); b.translate(0, 0.28, 0); b.setColor(0.90, 0.87, 0.82); b.addFrustum(0.066, 0.058, 0.11, 9); b.pop();
  b.translate(0, 0.40, 0);
  b.setColor(0.30, 0.26, 0.34); b.addFrustum(0.050, 0.014, 0.20, 7);
  b.pop();

  // 3. 비대칭 양팔 (왼팔 소매+붕대 / 오른팔 맨팔+반창고)
  for (const side of [1, -1]) {
    b.setRig(side > 0 ? PART_ID.LEFT_ARM : PART_ID.RIGHT_ARM, side * 0.33, 1.05, 0, 0, side);
    b.push();
    b.translate(side * 0.33, 1.05, 0);

    if (side > 0) {
      b.push(); b.translate(0, -0.38, 0); b.setColor(0.28, 0.27, 0.31); b.addFrustum(0.095, 0.115, 0.38, 9); b.pop();
      b.push(); b.translate(0, -0.18, 0); b.setColor(0.90, 0.87, 0.83); b.addFrustum(0.112, 0.115, 0.065, 9); b.pop();
    } else {
      b.push(); b.translate(0, -0.38, 0); b.setColor(0.99, 0.93, 0.92); b.addFrustum(0.095, 0.115, 0.38, 9); b.pop();
      b.push(); b.translate(0, -0.24, 0.09); b.setColor(0.95, 0.93, 0.90); b.addBox(0.055, 0.025, 0.02); b.pop();
    }
    b.push(); b.translate(0, -0.40, 0); b.setColor(0.99, 0.93, 0.92); b.scale(0.095, 0.095, 0.095); b.addSphere(1.0, 7, 5); b.pop();
    b.pop();
  }

  // 4. 머리 + 드래곤 뿔 2개 + 뾰족 귀 + 다크 보라 양갈래 트윈테일
  b.push();
  b.translate(0, HEAD_Y, HEAD_Z);

  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0);
  b.addSquishyHead(28, 18);

  // 뾰족 용족 귀
  b.setColor(0.99, 0.93, 0.92);
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.60, -0.02, 0.02);
    b.rotateDeg(sx * -78, 0, 0, 1);
    b.rotateDeg(14, 1, 0, 0);
    b.addFrustum(0.085, 0.012, 0.24, 7);
    b.pop();
  }

  // 검은 드래곤 뿔 2개 + 비늘 돌기
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.34, 0.44, 0.04);
    b.rotateDeg(sx * -34, 0, 0, 1);
    b.rotateDeg(-18, 1, 0, 0);
    b.setColor(0.28, 0.23, 0.28); b.addFrustum(0.115, 0.078, 0.19, 8);
    b.translate(0, 0.17, 0);
    b.rotateDeg(-26, 1, 0, 0);
    b.rotateDeg(sx * -12, 0, 0, 1);
    b.setColor(0.24, 0.19, 0.24); b.addFrustum(0.076, 0.022, 0.18, 7);
    b.pop();

    b.setColor(0.32, 0.26, 0.28);
    for (const [dx, dz] of [[-0.06, 0.07], [0.06, 0.06], [0, 0.09]] as const) {
      b.push();
      b.translate(sx * 0.34 + dx, 0.43, 0.04 + dz);
      b.scale(0.048, 0.042, 0.042);
      b.addSphere(1.0, 6, 4);
      b.pop();
    }
  }

  addBangs(b, [0.36, 0.32, 0.42], [
    [-0.38, 0.26, 0.42, 0.15, 0.23, 0.068, -16, 24],
    [-0.19, 0.29, 0.49, 0.15, 0.23, 0.065, -6, 10],
    [0.00, 0.30, 0.51, 0.16, 0.24, 0.065, 2, 0],
    [0.19, 0.29, 0.49, 0.15, 0.23, 0.065, 6, -10],
    [0.38, 0.26, 0.42, 0.15, 0.23, 0.068, 16, -24],
  ]);

  b.setColor(0.34, 0.25, 0.24);
  for (const [ox, oy, oz, ro] of [
    [0.08, 0.40, 0.47, 0.052],
    [-0.02, 0.42, 0.46, 0.032],
    [0.17, 0.36, 0.46, 0.028],
    [0.46, 0.10, 0.36, 0.042],
  ] as const) {
    b.push(); b.translate(ox, oy, oz); b.scale(ro, ro, ro * 0.75); b.addSphere(1.0, 6, 4); b.pop();
  }

  b.setColor(0.35, 0.31, 0.41);
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.54, 0.12, 0.20);
    b.rotateDeg(sx * -8, 0, 0, 1);
    b.translate(0, -0.22, 0);
    b.scale(0.12, 0.26, 0.11);
    b.addSphere(1.0, 7, 5);
    b.pop();
  }

  // 아호게
  b.setRig(PART_ID.AHOGE, 0.02, HEAD_Y + 0.56, HEAD_Z + 0.04, 1, 0);
  b.push();
  b.translate(0.02, 0.56, 0.04);
  b.rotateDeg(-20, 0, 0, 1);
  b.setColor(0.35, 0.31, 0.41);
  b.addFrustum(0.045, 0.010, 0.21, 6);
  b.pop();

  // 양갈래 트윈테일 (SIDE_HAIR, parentHead=1)
  for (const sx of [-1, 1]) {
    b.setRig(PART_ID.SIDE_HAIR, sx * 0.57, HEAD_Y - 0.08, HEAD_Z + 0.06, 1, sx);
    b.push();
    b.translate(sx * 0.57, -0.08, 0.06);
    b.rotateDeg(sx * 18, 0, 0, 1);

    b.push(); b.translate(0, -0.14, 0); b.setColor(0.78, 0.63, 0.40); b.addFrustum(0.088, 0.096, 0.16, 8); b.pop();
    if (sx > 0) {
      b.setRig(PART_ID.SIDE_HAIR, sx * 0.57, HEAD_Y - 0.08, HEAD_Z + 0.06, 1, sx, COLOR_MASK.ACCENT);
      b.push(); b.translate(0, -0.02, 0); b.setColor(1, 1, 1); b.scale(0.105, 0.044, 0.105); b.addSphere(1.0, 7, 5); b.pop();
      b.setRig(PART_ID.SIDE_HAIR, sx * 0.57, HEAD_Y - 0.08, HEAD_Z + 0.06, 1, sx);
    }
    b.push(); b.translate(0, -0.50, -0.02); b.setColor(0.34, 0.30, 0.40); b.scale(0.130, 0.38, 0.115); b.addSphere(1.0, 8, 6); b.pop();
    b.push(); b.translate(0, -0.78, -0.04); b.rotateDeg(180, 1, 0, 0); b.setColor(0.28, 0.25, 0.34); b.addFrustum(0.095, 0.014, 0.34, 7); b.pop();
    b.pop();
  }

  // 다크 보라 볼륨 뒷머리 + 삐죽 털
  b.setRig(PART_ID.HAIR_BACK, 0, HEAD_Y, HEAD_Z, 1, 0);
  {
    const uSteps = 9, vSteps = 14;
    const topCol: [number, number, number] = [0.36, 0.32, 0.42];
    const tipCol: [number, number, number] = [0.28, 0.25, 0.34];
    const grid: Array<Array<[number, number, number]>> = [];
    for (let i = 0; i <= uSteps; i++) {
      const u = i / uSteps;
      const puff = 0.08 * Math.sin(u * Math.PI);
      const row: Array<[number, number, number]> = [];
      for (let j = 0; j <= vSteps; j++) {
        const v = -1 + (2 * j) / vSteps;
        const ang = v * (0.62 * Math.PI);
        const rx = 0.57 + puff + 0.04 * u;
        const rz = 0.50 + puff + 0.05 * u;
        row.push([Math.sin(ang) * rx, 0.34 - 0.72 * u, -0.04 - Math.cos(ang) * rz]);
      }
      grid.push(row);
    }
    b.addDoubleSidedGrid(grid, (i) => {
      const t = i / Math.max(uSteps - 1, 1);
      return [lerp(topCol[0], tipCol[0], t), lerp(topCol[1], tipCol[1], t), lerp(topCol[2], tipCol[2], t)];
    });
    b.setColor(...topCol);
    for (const [tx, ty, tz, rz, rxA, len] of [
      [0.56, 0.08, -0.18, -72, 10, 0.22],
      [-0.56, 0.08, -0.18, 72, 10, 0.22],
      [0.42, -0.12, -0.44, -48, -30, 0.20],
      [-0.42, -0.12, -0.44, 48, -30, 0.20],
    ] as const) {
      b.push();
      b.translate(tx, ty, tz);
      b.rotateDeg(rz, 0, 0, 1);
      b.rotateDeg(rxA, 1, 0, 0);
      b.addFrustum(0.11, 0.02, len, 7);
      b.pop();
    }
  }

  b.pop();
  return b.build();
}

// ============================================================================
// 6. 사족보행 핑크 장미 번 도로롱 (Doro)
// ============================================================================
export function buildDoroGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  const HEAD_Y = 0.94;
  const HEAD_Z = 0.40;

  const bodyWhite: [number, number, number] = [0.97, 0.97, 0.99];
  const bodyShade: [number, number, number] = [0.93, 0.92, 0.96];
  const hairMain: [number, number, number] = [0.96, 0.66, 0.77];
  const hairLight: [number, number, number] = [0.98, 0.74, 0.83];
  const hairRose: [number, number, number] = [0.84, 0.45, 0.62];
  const ribbonPurple: [number, number, number] = [0.64, 0.50, 0.76];
  const ribbonPurpleLight: [number, number, number] = [0.74, 0.62, 0.85];

  // ---- 1. 통통한 하얀 4족 몸통 & 엉덩이 (TORSO) ----
  b.setRig(PART_ID.TORSO, 0, 0.50, -0.10, 0, 0);
  b.push();
  b.translate(0, 0.50, -0.10);

  // 메인 통통한 하얀 바디
  b.push();
  b.setColor(...bodyWhite);
  b.scale(0.38, 0.31, 0.56);
  b.addSphere(1.0, 14, 10);
  b.pop();

  // 앞가슴 둥근 연결부
  b.push();
  b.translate(0, 0.04, 0.30);
  b.setColor(...bodyWhite);
  b.scale(0.32, 0.25, 0.24);
  b.addSphere(1.0, 10, 7);
  b.pop();

  // 복실복실하고 동그란 하얀 엉덩이 볼륨
  b.push();
  b.translate(0, 0.04, -0.34);
  b.setColor(...bodyWhite);
  b.scale(0.41, 0.34, 0.35);
  b.addSphere(1.0, 14, 10);
  b.pop();

  // 배 아래 부드러운 음영 볼륨
  b.push();
  b.translate(0, -0.12, -0.06);
  b.setColor(...bodyShade);
  b.scale(0.31, 0.16, 0.44);
  b.addSphere(1.0, 10, 7);
  b.pop();

  // ---- 2. 하얀 뒷다리 2개 (LEFT_LEG / RIGHT_LEG) ----
  for (const side of [1, -1]) {
    const pid = side > 0 ? PART_ID.LEFT_LEG : PART_ID.RIGHT_LEG;
    b.setRig(pid, side * 0.23, 0.40, -0.40, 0, side);
    b.push();
    b.translate(side * 0.23, -0.10, -0.30);

    // 둥근 허벅지 연결부
    b.push();
    b.translate(0, -0.05, 0);
    b.setColor(...bodyWhite);
    b.scale(0.17, 0.18, 0.18);
    b.addSphere(1.0, 9, 7);
    b.pop();

    // 짧고 통통한 하얀 뒷다리
    b.push();
    b.translate(0, -0.36, 0);
    b.setColor(...bodyWhite);
    b.addFrustum(0.105, 0.15, 0.36, 10);
    b.pop();

    // 뭉툭하고 귀여운 하얀 뒷발
    b.push();
    b.translate(0, -0.35, 0.03);
    b.setColor(...bodyWhite);
    b.scale(0.12, 0.085, 0.15);
    b.addSphere(1.0, 8, 6);
    b.pop();

    b.pop();
  }
  b.pop(); // end torso

  // ---- 3. 하얀 앞다리 2개 (LEFT_ARM / RIGHT_ARM) ----
  for (const side of [1, -1]) {
    const pid = side > 0 ? PART_ID.LEFT_ARM : PART_ID.RIGHT_ARM;
    b.setRig(pid, side * 0.24, 0.44, 0.22, 0, side);
    b.push();
    b.translate(side * 0.24, 0.44, 0.22);

    // 둥근 어깨 연결부
    b.push();
    b.translate(0, -0.04, 0);
    b.setColor(...bodyWhite);
    b.scale(0.155, 0.16, 0.16);
    b.addSphere(1.0, 8, 6);
    b.pop();

    // 짧고 통통한 하얀 앞다리
    b.push();
    b.translate(0, -0.38, 0);
    b.setColor(...bodyWhite);
    b.addFrustum(0.105, 0.145, 0.38, 10);
    b.pop();

    // 뭉툭하고 귀여운 하얀 앞발
    b.push();
    b.translate(0, -0.37, 0.03);
    b.setColor(...bodyWhite);
    b.scale(0.12, 0.085, 0.15);
    b.addSphere(1.0, 8, 6);
    b.pop();

    b.pop();
  }

  // ---- 4. 머리 & 핑크 헤어 & 장미 만두머리 & 보라·흰 리본 ----
  b.push();
  b.translate(0, HEAD_Y, HEAD_Z);

  // (a) 찐빵 볼따구 얼굴 본체
  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0);
  b.addSquishyHead(28, 18);

  // (b) 정수리 가르마 볼륨 + 뒤통수 핑크 헤어 캡
  for (const sx of [-1, 1]) {
    b.push();
    b.translate(sx * 0.24, 0.41, -0.02);
    b.rotateDeg(sx * -10, 0, 0, 1);
    b.setColor(...hairLight);
    b.scale(0.44, 0.24, 0.56);
    b.addSphere(1.0, 10, 7);
    b.pop();
  }
  b.push();
  b.translate(0, 0.12, -0.18);
  b.setColor(...hairMain);
  b.scale(0.65, 0.52, 0.52);
  b.addSphere(1.0, 12, 8);
  b.pop();

  // (c) 가운데 갈라진 뾰족 앞머리
  addBangs(b, hairMain, [
    [-0.42, 0.24, 0.39, 0.14, 0.25, 0.065, -16, 26],
    [-0.24, 0.29, 0.48, 0.13, 0.24, 0.060, -8, 13],
    [-0.06, 0.30, 0.52, 0.11, 0.23, 0.056, -4, 3],
    [0.06, 0.30, 0.52, 0.11, 0.23, 0.056, 4, -3],
    [0.24, 0.29, 0.48, 0.13, 0.24, 0.060, 8, -13],
    [0.42, 0.24, 0.39, 0.14, 0.25, 0.065, 16, -26],
  ], -18);

  // (d) 옆쪽으로 살짝 뻗치는 핑크 삐침머리 포인트
  for (const [px, py, pz, rz, ry] of [
    [0.64, 0.06, 0.16, -54, -14],
    [-0.64, 0.04, 0.14, 52, 14],
  ] as const) {
    b.push();
    b.translate(px, py, pz);
    b.rotateDeg(ry, 0, 1, 0);
    b.rotateDeg(rz, 0, 0, 1);
    b.setColor(...hairMain);
    b.addFrustum(0.085, 0.015, 0.24, 7);
    b.pop();
  }

  // (e) 도로롱 시그니처: 왼쪽 뒤(-X) 큼직한 핑크 장미 만두머리(사이드 번)
  b.push();
  b.translate(-0.52, 0.24, -0.22);
  b.rotateDeg(-22, 0, 1, 0);
  b.rotateDeg(12, 0, 0, 1);

  // 메인 핑크 번 구체
  b.push();
  b.setColor(...hairMain);
  b.scale(0.30, 0.29, 0.27);
  b.addSphere(1.0, 12, 8);
  b.pop();

  // 장미 소용돌이 외곽 꽃잎 5장 (진한 로즈 핑크)
  b.setColor(...hairRose);
  for (let k = 0; k < 5; k++) {
    const ang = (TAU * k) / 5;
    b.push();
    b.translate(-0.18, Math.sin(ang) * 0.11, Math.cos(ang) * 0.11);
    b.rotateDeg((ang * 180) / Math.PI, 1, 0, 0);
    b.scale(0.08, 0.13, 0.09);
    b.addSphere(1.0, 7, 5);
    b.pop();
  }
  // 장미 안쪽 밝은 꽃잎 4장 + 중심 봉오리
  b.setColor(...hairLight);
  for (let k = 0; k < 4; k++) {
    const ang = (TAU * k) / 4 + 0.4;
    b.push();
    b.translate(-0.23, Math.sin(ang) * 0.06, Math.cos(ang) * 0.06);
    b.scale(0.06, 0.085, 0.065);
    b.addSphere(1.0, 7, 5);
    b.pop();
  }
  b.push();
  b.translate(-0.26, 0, 0);
  b.setColor(...hairRose);
  b.scale(0.05, 0.055, 0.055);
  b.addSphere(1.0, 7, 5);
  b.pop();
  b.pop(); // end rose bun

  // (f) 장미 번 아래 보라색 나비 리본 + 참가자 고유 컬러 중앙 보석
  b.push();
  b.translate(-0.56, -0.02, -0.26);
  b.rotateDeg(-34, 0, 1, 0);
  b.rotateDeg(14, 0, 0, 1);

  b.setColor(...ribbonPurple);
  for (const sz of [-1, 1]) {
    b.push();
    b.translate(0, 0, sz * 0.11);
    b.rotateDeg(sz * 20, 1, 0, 0);
    b.scale(0.06, 0.09, 0.13);
    b.addSphere(1.0, 8, 6);
    b.pop();

    // 아래로 내려오는 보라 리본 꼬리
    b.push();
    b.translate(-0.02, -0.15, sz * 0.05);
    b.rotateDeg(sz * -14, 1, 0, 0);
    b.scale(0.035, 0.14, 0.055);
    b.addSphere(1.0, 7, 5);
    b.pop();
  }
  // 리본 중앙 매듭
  b.push();
  b.setColor(...ribbonPurpleLight);
  b.scale(0.065, 0.065, 0.065);
  b.addSphere(1.0, 7, 5);
  b.pop();

  // 참가자 고유 컬러 보석 포인트 (ACCENT)
  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0, COLOR_MASK.ACCENT);
  b.push();
  b.translate(-0.05, 0, 0);
  b.setColor(1, 1, 1);
  b.scale(0.045, 0.045, 0.045);
  b.addSphere(1.0, 7, 5);
  b.pop();
  b.pop(); // end purple ribbon

  // 반대편(+X) 머리에도 참가자 고유 컬러 작은 머리핀 추가
  b.setRig(PART_ID.HEAD, 0, HEAD_Y, HEAD_Z, 0, 0, COLOR_MASK.ACCENT);
  b.push();
  b.translate(0.42, 0.44, 0.22);
  b.rotateDeg(-24, 0, 0, 1);
  b.setColor(1, 1, 1);
  b.scale(0.09, 0.048, 0.055);
  b.addSphere(1.0, 8, 6);
  b.pop();

  // (g) 볼따구 양옆 핑크 옆머리 2가닥 (SIDE_HAIR, parentHead=1)
  for (const sx of [-1, 1]) {
    b.setRig(PART_ID.SIDE_HAIR, sx * 0.56, HEAD_Y + 0.16, HEAD_Z + 0.16, 1, sx);
    b.push();
    b.translate(sx * 0.56, 0.16, 0.16);
    b.rotateDeg(sx * -8, 0, 0, 1);
    b.translate(0, -0.32, 0.02);
    b.setColor(...hairMain);
    b.scale(0.13, 0.36, 0.14);
    b.addSphere(1.0, 8, 6);
    // 끝부분 안쪽/바깥쪽 살짝 감싸는 뾰족 팁
    b.translate(sx * -0.05, -0.32, 0.06);
    b.rotateDeg(sx * 24, 0, 0, 1);
    b.scale(0.65, 0.55, 0.72);
    b.addSphere(1.0, 7, 5);
    b.pop();
  }

  // (h) 핑크 커튼 뒷머리 + 번 뒤 큰 하얀 리본 꼬리 2장 (HAIR_BACK, parentHead=1 -> 달릴 때 펄럭임!)
  b.setRig(PART_ID.HAIR_BACK, 0, HEAD_Y, HEAD_Z, 1, 0);
  {
    const uSteps = 8, vSteps = 12;
    const grid: Array<Array<[number, number, number]>> = [];
    for (let i = 0; i <= uSteps; i++) {
      const u = i / uSteps;
      const row: Array<[number, number, number]> = [];
      for (let j = 0; j <= vSteps; j++) {
        const v = -1 + (2 * j) / vSteps;
        const ang = v * (0.48 * Math.PI);
        const rx = 0.58 + 0.10 * Math.sin(u * Math.PI);
        const x = Math.sin(ang) * rx;
        const z = -0.26 - Math.cos(ang) * (0.30 + 0.36 * u);
        const y = 0.24 - 0.78 * u;
        row.push([x, y, z]);
      }
      grid.push(row);
    }
    b.addDoubleSidedGrid(grid, (i) => {
      const t = i / Math.max(uSteps - 1, 1);
      return [
        lerp(hairLight[0], hairMain[0] * 0.94, t),
        lerp(hairLight[1], hairMain[1] * 0.92, t),
        lerp(hairLight[2], hairMain[2] * 0.94, t),
      ];
    });
  }

  // 번 뒤로 길게 뻗어 펄럭이는 큰 하얀 리본 꼬리 2장
  b.setColor(...bodyWhite);
  for (const [ox, oy, oz, ry, rx, rz, sx, sy, sz] of [
    [-0.58, 0.06, -0.46, -24, -18, 22, 0.10, 0.26, 0.24],
    [-0.54, -0.18, -0.50, -18, -32, 16, 0.08, 0.30, 0.20],
  ] as const) {
    b.push();
    b.translate(ox, oy, oz);
    b.rotateDeg(ry, 0, 1, 0);
    b.rotateDeg(rx, 1, 0, 0);
    b.rotateDeg(rz, 0, 0, 1);
    b.scale(sx, sy, sz);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }

  b.pop(); // end head
  return b.build();
}

export function buildAllAvatarGeometries(): Record<AvatarType, THREE.BufferGeometry> {
  return {
    speaki: buildSpeakiGeometry(),
    komi: buildKomiGeometry(),
    butter: buildButterGeometry(),
    erpin: buildErpinGeometry(),
    kidian: buildKidianGeometry(),
    doro: buildDoroGeometry(),
  };
}
