import { SeededRandom } from './math';

/**
 * Zero-GC 링 버퍼 파티클 풀 (최대 2,048개 고정 할당)
 */
export class ParticlePool {
  readonly capacity: number;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly color: Float32Array;
  readonly size: Float32Array;
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  private cursor = 0;
  activeCount = 0;

  constructor(capacity = 2048) {
    this.capacity = capacity;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.color = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
  }

  clear(): void {
    this.life.fill(0);
    this.cursor = 0;
    this.activeCount = 0;
  }

  spawn(
    x: number,
    y: number,
    z: number,
    r: number,
    g: number,
    b: number,
    count: number,
    speed: number,
    rng: SeededRandom,
  ): void {
    const cap = this.capacity;
    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % cap;
      const i3 = i * 3;
      this.pos[i3] = x;
      this.pos[i3 + 1] = y;
      this.pos[i3 + 2] = z;
      this.vel[i3] = rng.uniform(-speed, speed);
      this.vel[i3 + 1] = rng.uniform(2.0, speed * 1.15);
      this.vel[i3 + 2] = rng.uniform(-speed, speed);
      this.color[i3] = r;
      this.color[i3 + 1] = g;
      this.color[i3 + 2] = b;
      const lf = rng.uniform(0.35, 0.95);
      this.size[i] = rng.uniform(0.14, 0.32);
      this.life[i] = lf;
      this.maxLife[i] = lf;
    }
  }

  update(dt: number): void {
    const cap = this.capacity;
    const pos = this.pos;
    const vel = this.vel;
    const life = this.life;
    let alive = 0;
    const grav = 18.0 * dt;

    for (let i = 0; i < cap; i++) {
      const l = life[i];
      if (l <= 0) continue;
      const nl = l - dt;
      if (nl <= 0) {
        life[i] = 0;
        continue;
      }
      life[i] = nl;
      const i3 = i * 3;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;
      vel[i3 + 1] -= grav;
      alive++;
    }
    this.activeCount = alive;
  }
}
