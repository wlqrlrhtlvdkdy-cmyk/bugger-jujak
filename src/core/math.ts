export const TAU = Math.PI * 2;
export const DEG2RAD = Math.PI / 180;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(x: number): number {
  const c = clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * 결정론적 고속 PRNG (Mulberry32)
 */
export class SeededRandom {
  private state: number;

  constructor(seed?: number) {
    this.state = (seed !== undefined ? seed : Math.floor(Math.random() * 0x7fffffff)) >>> 0;
    if (this.state === 0) this.state = 0x6d2b79f5;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  uniform(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }

  randInt(lo: number, hiExclusive: number): number {
    return lo + Math.floor(this.next() * (hiExclusive - lo));
  }

  choice<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }
}

export function generateDistinctColor(index: number, total: number): [number, number, number] {
  const hue = (index / Math.max(total, 1) + 0.07) % 1.0;
  const sat = 0.78;
  const val = 0.96;
  const i = Math.floor(hue * 6.0);
  const f = hue * 6.0 - i;
  const p = val * (1.0 - sat);
  const q = val * (1.0 - f * sat);
  const t = val * (1.0 - (1.0 - f) * sat);
  switch (i % 6) {
    case 0: return [val, t, p];
    case 1: return [q, val, p];
    case 2: return [p, val, t];
    case 3: return [p, q, val];
    case 4: return [t, p, val];
    default: return [val, p, q];
  }
}

export function rgbFloatToHex(r: number, g: number, b: number): string {
  const ri = clamp(Math.round(r * 255), 0, 255);
  const gi = clamp(Math.round(g * 255), 0, 255);
  const bi = clamp(Math.round(b * 255), 0, 255);
  return `#${ri.toString(16).padStart(2, '0')}${gi.toString(16).padStart(2, '0')}${bi.toString(16).padStart(2, '0')}`;
}

/**
 * 3x3 직교 기저 (xAxis, yAxis, zAxis)를 쿼터니언 (qx, qy, qz, qw)로 변환 (Zero-GC)
 */
export function basisToQuaternion(
  m00: number, m10: number, m20: number, // xAxis
  m01: number, m11: number, m21: number, // yAxis
  m02: number, m12: number, m22: number, // zAxis
  out: Float32Array,
  offset: number,
): void {
  const trace = m00 + m11 + m22;
  let s: number;
  if (trace > 0) {
    s = 0.5 / Math.sqrt(trace + 1.0);
    out[offset + 3] = 0.25 / s;
    out[offset + 0] = (m21 - m12) * s;
    out[offset + 1] = (m02 - m20) * s;
    out[offset + 2] = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    s = 2.0 * Math.sqrt(1.0 + m00 - m11 - m22);
    out[offset + 3] = (m21 - m12) / s;
    out[offset + 0] = 0.25 * s;
    out[offset + 1] = (m01 + m10) / s;
    out[offset + 2] = (m02 + m20) / s;
  } else if (m11 > m22) {
    s = 2.0 * Math.sqrt(1.0 + m11 - m00 - m22);
    out[offset + 3] = (m02 - m20) / s;
    out[offset + 0] = (m01 + m10) / s;
    out[offset + 1] = 0.25 * s;
    out[offset + 2] = (m12 + m21) / s;
  } else {
    s = 2.0 * Math.sqrt(1.0 + m22 - m00 - m11);
    out[offset + 3] = (m10 - m01) / s;
    out[offset + 0] = (m02 + m20) / s;
    out[offset + 1] = (m12 + m21) / s;
    out[offset + 2] = 0.25 * s;
  }
}

/**
 * Y-X-Z 오일러 회전(도 단위, OpenGL glRotatef(ry,Y); glRotatef(rx,X); glRotatef(rz,Z) 순서)을
 * 기존 쿼터니언 qA에 우측 곱셈하여 out에 저장 (Zero-GC)
 */
export function multiplyQuatEulerYXZ(
  ax: number, ay: number, az: number, aw: number,
  rotYDeg: number, rotXDeg: number, rotZDeg: number,
  out: Float32Array,
  offset: number,
): void {
  const hy = rotYDeg * DEG2RAD * 0.5;
  const hx = rotXDeg * DEG2RAD * 0.5;
  const hz = rotZDeg * DEG2RAD * 0.5;
  const cy = Math.cos(hy), sy = Math.sin(hy);
  const cx = Math.cos(hx), sx = Math.sin(hx);
  const cz = Math.cos(hz), sz = Math.sin(hz);

  // qB = qY * qX * qZ
  const bx = cy * sx * cz + sy * cx * sz;
  const by = sy * cx * cz - cy * sx * sz;
  const bz = cy * cx * sz - sy * sx * cz;
  const bw = cy * cx * cz + sy * sx * sz;

  // out = qA * qB
  out[offset + 0] = aw * bx + ax * bw + ay * bz - az * by;
  out[offset + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[offset + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[offset + 3] = aw * bw - ax * bx - ay * by - az * bz;
}
