import * as THREE from 'three/webgpu';
import { texture, uv, vec2 } from 'three/tsl';
import { RigMeshBuilder } from '../avatars/primitives';
import { DEG2RAD } from '../core/math';
import { RaceSimulation } from '../core/simulation';

/**
 * 대표님 얼굴 텍스처 (제공된 2D 캐릭터 일러스트 기반:
 *  - 정수리·뒷머리·옆머리 검정 베이스 + 이마 위 2D 앞머리 가르마 라인
 *  - 안경 아래 살짝 웃는 눈꼬리 아치 + 분홍 타원 볼터치 + 사선 홍조 + 활짝 웃는 입)
 * addSquishyHead UV: u=0.5 정면(+Z), v=0 정수리, v=1 턱 (flipY=false)
 */
function createCeoFaceTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const HAIR_COL = '#1d1b22';
  const OUTLINE_COL = '#361f1c';

  // 따뜻한 살구빛 피부
  ctx.fillStyle = '#ffead6';
  ctx.fillRect(0, 0, w, h);

  // 기존 치비 아바타(버터/코미) 방식과 동일하게 정수리·뒷머리·양옆을 머리카락 색으로 밀착 채색 (뜨는 틈 0!)
  ctx.fillStyle = HAIR_COL;
  ctx.fillRect(0, 0, w, 86);
  ctx.fillRect(0, 86, 158, h - 86);
  ctx.fillRect(354, 86, w - 354, h - 86);

  // 2D 캐릭터 고증: 이마 위 자연스럽게 내려오는 앞머리 + 중앙-좌측 귀여운 V자 가르마 이마 노출
  ctx.fillStyle = HAIR_COL;
  ctx.beginPath();
  ctx.moveTo(156, 82);
  ctx.lineTo(156, 114);
  ctx.quadraticCurveTo(188, 114, 214, 102);
  // 중앙 좌측 귀여운 역삼각(V) 가르마
  ctx.lineTo(234, 82);
  ctx.lineTo(252, 106);
  ctx.quadraticCurveTo(278, 116, 304, 104);
  ctx.quadraticCurveTo(332, 116, 356, 114);
  ctx.lineTo(356, 82);
  ctx.closePath();
  ctx.fill();

  // 앞머리 하단 얇은 윤곽선 (2D 일러스트 느낌 강조)
  ctx.strokeStyle = '#0e0d12';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(158, 114);
  ctx.quadraticCurveTo(188, 114, 214, 102);
  ctx.lineTo(234, 84);
  ctx.lineTo(252, 106);
  ctx.quadraticCurveTo(278, 116, 304, 104);
  ctx.quadraticCurveTo(332, 116, 354, 114);
  ctx.stroke();

  // 발그레 큰 타원 볼터치 (좌/우 — 일자 안경 바로 아래 배치)
  const drawBlush = (cx: number, cy: number) => {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, 34, 17, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 152, 156, 0.78)';
    ctx.fill();
    // 사선 홍조 줄 4개 (원본 2D 캐릭터 고증)
    ctx.strokeStyle = 'rgba(232, 104, 114, 0.72)';
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    for (const dx of [-16, -5, 6, 17]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx + 4, cy - 8);
      ctx.lineTo(cx + dx - 4, cy + 8);
      ctx.stroke();
    }
    ctx.restore();
  };
  drawBlush(192, 166);
  drawBlush(320, 166);

  // 안경 바로 아래 살짝 보이는 웃는 눈꼬리 아치 (^ ^ 느낌)
  ctx.strokeStyle = OUTLINE_COL;
  ctx.lineWidth = 3.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(204, 150, 12, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(308, 150, 12, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();

  // 활짝 웃는 귀여운 입 (2D 캐릭터의 D자 분홍 입 + 오른쪽 보조개 괄호)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(237, 163);
  ctx.quadraticCurveTo(256, 160, 275, 163);
  ctx.quadraticCurveTo(273, 190, 256, 190);
  ctx.quadraticCurveTo(239, 190, 237, 163);
  ctx.closePath();
  ctx.fillStyle = '#f28c92';
  ctx.fill();
  ctx.lineWidth = 4.0;
  ctx.strokeStyle = OUTLINE_COL;
  ctx.stroke();

  // 오른쪽 입꼬리 보조개
  ctx.beginPath();
  ctx.arc(279, 171, 7.5, -0.7, 0.75);
  ctx.strokeStyle = OUTLINE_COL;
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 올리브그린 "트릭컬" 대각선 띠 텍스처
 */
function createTrickcalSashTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#6f8b52';
  ctx.fillRect(0, 0, 256, 64);

  // 어두운 테두리 라인
  ctx.strokeStyle = '#3c4c2b';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 58);

  // 흰색 "트 릭 컬" 텍스트
  ctx.fillStyle = '#f8f9f0';
  ctx.font = '900 34px "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('트  릭  컬', 128, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 1세대 각그랜저(Hyundai Grandeur 1986) 차체 지오메트리
 * 로컬 좌표: +Z 전방(보닛), +Y 위쪽, +X 운전석(좌측, 창문 열림!)
 */
function buildGrandeurBodyGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();

  const BLACK_BODY: [number, number, number] = [0.09, 0.095, 0.115];
  const BLACK_TOP: [number, number, number] = [0.13, 0.135, 0.16];
  const BLACK_DARK: [number, number, number] = [0.05, 0.052, 0.065];
  const CHROME: [number, number, number] = [0.85, 0.87, 0.91];
  const SILVER_CLAD: [number, number, number] = [0.76, 0.78, 0.82];
  const GLASS_TINT: [number, number, number] = [0.22, 0.30, 0.38];
  const INTERIOR_DARK: [number, number, number] = [0.11, 0.10, 0.12];
  const HEADLIGHT: [number, number, number] = [1.0, 0.98, 0.82];
  const AMBER: [number, number, number] = [0.96, 0.56, 0.10];
  const TAILLIGHT: [number, number, number] = [0.92, 0.14, 0.14];

  // ---- 1. 클래식 3-Box 하부 차체 (각진 긴 보닛 + 도어부 + 각진 트렁크) ----
  // 메인 하체 (지상고 위)
  b.setColor(...BLACK_BODY);
  b.push(); b.translate(0, 0.88, 0.0); b.addBox(2.30, 0.72, 5.42); b.pop();

  // 보닛 상단 평면 (길고 각진 프론트 후드)
  b.setColor(...BLACK_TOP);
  b.push(); b.translate(0, 1.24, 1.72); b.addBox(2.26, 0.10, 1.96); b.pop();
  // 트렁크 상단 평면 (각진 리어 데크)
  b.push(); b.translate(0, 1.22, -2.10); b.addBox(2.26, 0.10, 1.22); b.pop();

  // 언더바디/하단 블랙 스커트
  b.setColor(...BLACK_DARK);
  b.push(); b.translate(0, 0.48, 0.0); b.addBox(2.18, 0.16, 5.20); b.pop();

  // ---- 2. 시그니처 하단 은색 클래딩 / 몰딩 (각그랜저 핵심 외형!) ----
  b.setColor(...SILVER_CLAD);
  for (const sx of [-1.17, 1.17]) {
    // 굵은 하단 투톤 실버 몰딩 (전후 펜더 + 도어 관통)
    b.push(); b.translate(sx, 0.76, 0.0); b.addBox(0.06, 0.22, 5.36); b.pop();
    // 얇은 상단 크롬 벨트라인 몰딩
    b.setColor(...CHROME);
    b.push(); b.translate(sx, 1.22, 0.0); b.addBox(0.05, 0.05, 5.38); b.pop();
    // 앞/뒤 크롬 도어 손잡이
    b.push(); b.translate(sx * 1.015, 1.11, 0.02); b.addBox(0.06, 0.07, 0.24); b.pop();
    b.push(); b.translate(sx * 1.015, 1.11, -1.04); b.addBox(0.06, 0.07, 0.24); b.pop();
    // 크롬 사이드 미러
    b.push(); b.translate(sx * 1.11, 1.36, 0.66); b.addBox(0.24, 0.16, 0.18); b.pop();
    b.setColor(...SILVER_CLAD);
  }

  // ---- 3. 각진 캐빈 & 기둥 (A/B/C 필러, 운전석 앞창문(+X)은 활짝 열림!) ----
  // 캐빈 지붕 (각진 루프 + 크롬 레인거터)
  b.setColor(...BLACK_TOP);
  b.push(); b.translate(0, 2.02, -0.36); b.addBox(2.02, 0.12, 2.18); b.pop();
  b.setColor(...CHROME);
  for (const sx of [-1.02, 1.02]) {
    b.push(); b.translate(sx, 1.98, -0.36); b.addBox(0.04, 0.05, 2.20); b.pop();
  }

  // 실내 어두운 내부 공간 (열린 창문 너머로 어둡게 보이도록)
  b.setColor(...INTERIOR_DARK);
  b.push(); b.translate(0, 1.60, -0.36); b.addBox(1.80, 0.68, 2.02); b.pop();

  // 시트 헤드레스트 (조수석 / 뒷좌석 디테일)
  b.setColor(0.22, 0.20, 0.23);
  b.push(); b.translate(-0.46, 1.68, -0.05); b.addBox(0.36, 0.28, 0.16); b.pop();

  // 앞 유리 & 뒷 유리 (각진 경사)
  b.setColor(...GLASS_TINT);
  b.push(); b.translate(0, 1.64, 0.80); b.rotateDeg(-22, 1, 0, 0); b.addBox(1.88, 0.78, 0.08); b.pop();
  b.push(); b.translate(0, 1.64, -1.52); b.rotateDeg(22, 1, 0, 0); b.addBox(1.88, 0.78, 0.08); b.pop();

  // 앞/뒤 유리 크롬 프레임
  b.setColor(...CHROME);
  b.push(); b.translate(0, 1.98, 0.72); b.addBox(2.02, 0.06, 0.08); b.pop();
  b.push(); b.translate(0, 1.98, -1.44); b.addBox(2.02, 0.06, 0.08); b.pop();

  // 양측 A / B / 굵은 C 필러 (1세대 각그랜저 특유의 굵은 C필러!)
  for (const side of [-1, 1]) {
    const px = side * 0.99;
    b.setColor(...BLACK_BODY);
    // A 필러
    b.push(); b.translate(px, 1.63, 0.78); b.rotateDeg(-22, 1, 0, 0); b.addBox(0.11, 0.80, 0.14); b.pop();
    // B 필러 (앞/뒤 창문 사이 중앙 기둥)
    b.push(); b.translate(px, 1.64, -0.26); b.addBox(0.11, 0.76, 0.16); b.pop();
    // 굵고 각진 C 필러 (뒷창문 뒤)
    b.push(); b.translate(px, 1.64, -1.34); b.rotateDeg(18, 1, 0, 0); b.addBox(0.13, 0.78, 0.42); b.pop();

    // 크롬 창문 프레임
    b.setColor(...CHROME);
    b.push(); b.translate(px + side * 0.03, 1.28, -0.34); b.addBox(0.04, 0.05, 2.28); b.pop();
    b.push(); b.translate(px + side * 0.03, 1.64, -0.26); b.addBox(0.04, 0.74, 0.05); b.pop();
  }

  // 조수석(-X) 앞/뒤 창문 유리 + 운전석(+X) 뒷창문 유리 (운전석 앞창문은 내려서 열림!)
  b.setColor(...GLASS_TINT);
  b.push(); b.translate(-0.98, 1.63, 0.24); b.addBox(0.06, 0.68, 0.86); b.pop();
  b.push(); b.translate(-0.98, 1.63, -0.74); b.addBox(0.06, 0.68, 0.82); b.pop();
  b.push(); b.translate(0.98, 1.63, -0.74); b.addBox(0.06, 0.68, 0.82); b.pop();
  // 열린 운전석 앞창문 하단에 살짝 남은 유리 끝단
  b.push(); b.translate(0.98, 1.32, 0.24); b.addBox(0.05, 0.08, 0.86); b.pop();

  // ---- 4. 전면부: 각진 크롬 라디에이터 그릴 + 사각 헤드라이트 + 주황 깜빡이 + 보닛 엠블럼! ----
  // 앞 범퍼 (검정 + 크롬 상단 라인)
  b.setColor(...BLACK_DARK);
  b.push(); b.translate(0, 0.62, 2.78); b.addBox(2.38, 0.30, 0.24); b.pop();
  b.setColor(...CHROME);
  b.push(); b.translate(0, 0.75, 2.86); b.addBox(2.38, 0.06, 0.08); b.pop();

  // 클래식 세로 크롬 라디에이터 그릴
  b.setColor(...CHROME);
  b.push(); b.translate(0, 1.00, 2.74); b.addBox(0.96, 0.36, 0.08); b.pop();
  b.setColor(...BLACK_DARK);
  for (let gx = -0.36; gx <= 0.37; gx += 0.12) {
    b.push(); b.translate(gx, 1.00, 2.78); b.addBox(0.045, 0.30, 0.04); b.pop();
  }

  // 대형 사각 헤드라이트
  b.setColor(...HEADLIGHT);
  for (const sx of [-0.76, 0.76]) {
    b.push(); b.translate(sx, 1.00, 2.74); b.addBox(0.46, 0.30, 0.08); b.pop();
  }
  // 프론트 코너 주황색 방향지시등 (사진 고증!)
  b.setColor(...AMBER);
  for (const sx of [-1.14, 1.14]) {
    b.push(); b.translate(sx, 0.96, 2.66); b.addBox(0.10, 0.24, 0.24); b.pop();
    // 펜더 하단 사이드 리피터 주황 스트립
    b.push(); b.translate(sx * 1.03, 0.76, 2.38); b.addBox(0.05, 0.08, 0.42); b.pop();
  }

  // ★ 각그랜저 시그니처: 보닛 끝단 수직 후드 오너먼트 엠블럼 ★
  b.setColor(...CHROME);
  b.push(); b.translate(0, 1.33, 2.62); b.addBox(0.06, 0.14, 0.06); b.pop();
  b.push(); b.translate(0, 1.44, 2.62); b.rotateDeg(45, 0, 0, 1); b.addBox(0.14, 0.14, 0.04); b.pop();

  // 앞 번호판 (흰색)
  b.setColor(0.94, 0.95, 0.96);
  b.push(); b.translate(0, 0.60, 2.91); b.addBox(0.68, 0.18, 0.04); b.pop();

  // ---- 5. 후면부: 일자형 각진 테일라이트 + 크롬 범퍼 ----
  b.setColor(...BLACK_DARK);
  b.push(); b.translate(0, 0.62, -2.78); b.addBox(2.38, 0.30, 0.24); b.pop();
  b.setColor(...CHROME);
  b.push(); b.translate(0, 0.75, -2.86); b.addBox(2.38, 0.06, 0.08); b.pop();

  // 일자형 대형 빨강 테일라이트 + 중앙 크롬 장식 + 주황 방향지시등
  b.setColor(...TAILLIGHT);
  b.push(); b.translate(0, 1.00, -2.74); b.addBox(2.16, 0.26, 0.08); b.pop();
  b.setColor(...AMBER);
  for (const sx of [-0.96, 0.96]) {
    b.push(); b.translate(sx, 0.92, -2.76); b.addBox(0.28, 0.10, 0.06); b.pop();
  }
  b.setColor(0.94, 0.95, 0.96);
  b.push(); b.translate(0, 0.96, -2.78); b.addBox(0.62, 0.18, 0.05); b.pop();

  return b.build();
}

/**
 * 멀티스포크 알로이 휠 지오메트리 (1세대 각그랜저 특유의 은색 터빈 휠!)
 */
function buildGrandeurWheelGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  // 검정 타이어
  b.setColor(0.11, 0.11, 0.13);
  b.push();
  b.rotateDeg(90, 0, 0, 1);
  b.translate(0, -0.21, 0);
  b.addFrustum(0.50, 0.50, 0.42, 12);
  b.pop();

  // 은색 알로이 림 (양면)
  b.setColor(0.84, 0.86, 0.90);
  b.push();
  b.rotateDeg(90, 0, 0, 1);
  b.translate(0, -0.225, 0);
  b.addFrustum(0.32, 0.32, 0.45, 10);
  b.pop();

  // 중앙 다크 허브 캡 + 방사형 스포크 느낌 십자/별 돌기
  b.setColor(0.22, 0.24, 0.28);
  b.push();
  b.rotateDeg(90, 0, 0, 1);
  b.translate(0, -0.235, 0);
  b.addFrustum(0.12, 0.12, 0.47, 8);
  b.pop();

  b.setColor(0.92, 0.93, 0.96);
  for (const deg of [0, 45, 90, 135]) {
    b.push();
    b.rotateDeg(deg, 1, 0, 0);
    b.addBox(0.46, 0.56, 0.05);
    b.pop();
  }

  return b.build();
}

/**
 * 대표님 치비 머리 (addSquishyHead로 볼따구 실루엣 100% 재현)
 */
function buildCeoHeadGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  b.addSquishyHead(14, 9);
  return b.build();
}

/**
 * 대표님 덥수룩한 검정 머리카락 + 흑백 줄무늬 상체 + 반대쪽 팔
 */
function buildCeoHairAndTorsoGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  const HAIR: [number, number, number] = [0.115, 0.105, 0.135];
  const STRIPE_W: [number, number, number] = [0.96, 0.96, 0.98];
  const STRIPE_B: [number, number, number] = [0.14, 0.13, 0.16];
  const SKIN: [number, number, number] = [1.0, 0.92, 0.84];

  // ---- 1. 2D 캐릭터 기반 둥글고 밀착된 검정 숏컷 머리카락 (머리 중심 y=0.68, 이마에서 뜨지 않게 정확히 밀착!) ----
  b.setColor(...HAIR);
  // 머리 뒤·정수리에 꼭 밀착되는 둥근 기본 헤어 쉘 (이마 앞쪽으로는 나오지 않음)
  b.push(); b.translate(0, 0.74, -0.14); b.scale(0.66, 0.52, 0.50); b.addSphere(1.0, 10, 8); b.pop();

  // 이마 곡면(addSquishyHead)에 정확히 밀착된 얇은 앞머리 (법선이 곡면을 따라 감싸도록 좌측 ry<0, 우측 ry>0!)
  // [x, y, z, sx, sy, sz, rz, ry, pitchX]
  const fittedBangs: Array<[number, number, number, number, number, number, number, number, number]> = [
    // 좌측 앞머리
    [-0.36, 0.95, 0.36, 0.17, 0.15, 0.055, 14, -34, -22],
    // 중앙-좌측 가르마 왼쪽 뭉치
    [-0.17, 1.00, 0.425, 0.15, 0.13, 0.052, 8, -16, -24],
    // 중앙-우측 살짝 내려오는 메인 앞머리 뭉치 (2D 캐릭터 특징!)
    [0.12, 0.975, 0.45, 0.19, 0.155, 0.055, -10, 12, -22],
    // 우측 앞머리
    [0.36, 0.95, 0.36, 0.17, 0.15, 0.055, -14, 34, -22],
  ];
  for (const [x, y, z, sx, sy, sz, rz, ry, px] of fittedBangs) {
    b.push();
    b.translate(x, y, z);
    b.rotateDeg(ry, 0, 1, 0);
    b.rotateDeg(rz, 0, 0, 1);
    b.rotateDeg(px, 1, 0, 0);
    b.scale(sx, sy, sz);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }

  // 2D 캐릭터 고증: 외곽 실루엣에 살짝 삐죽 나온 잔머리(머리 본체 내부에서 자연스럽게 연결)
  const silhouetteTufts: Array<[number, number, number, number, number, number, number]> = [
    // 좌상단 삐죽 솟은 바보털/잔머리 (2D 일러스트 왼쪽 위 실루엣!)
    [-0.48, 1.07, -0.02, 0.22, 0.10, 0.16, 36],
    // 우상단 둥근 정수리 볼륨 + 작은 삐죽 잔머리
    [0.34, 1.12, -0.04, 0.24, 0.12, 0.20, -18],
    [0.54, 0.98, -0.05, 0.18, 0.10, 0.16, -28],
    // 양옆 살짝 복슬하게 뻗은 옆머리 끝단
    [-0.56, 0.82, -0.06, 0.18, 0.16, 0.20, 26],
    [0.56, 0.82, -0.06, 0.18, 0.16, 0.20, -26],
  ];
  for (const [x, y, z, sx, sy, sz, rz] of silhouetteTufts) {
    b.push();
    b.translate(x, y, z);
    b.rotateDeg(rz, 0, 0, 1);
    b.scale(sx, sy, sz);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }

  // ---- 1.5. 일자 검은색 직사각형 안경 (얼굴 정면 눈 위치에 딱 밀착된 깔끔한 직사각형 바!) ----
  b.setColor(0.015, 0.015, 0.02);
  // 전면 일자 직사각형 본체 (얼굴 표면 z=0.56에 딱 밀착, 얇고 깔끔한 직사각형)
  b.push();
  b.translate(0, 0.675, 0.565);
  b.addBox(1.22, 0.175, 0.055);
  b.pop();
  // 좌/우 얇은 안경다리 (머리 양옆을 따라 깔끔하게 연결)
  for (const sx of [-0.59, 0.59]) {
    b.push();
    b.translate(sx, 0.675, 0.27);
    b.addBox(0.04, 0.05, 0.58);
    b.pop();
  }

  // ---- 2. 흑백 가로 줄무늬 상체 (창문 밖으로 상반신을 살짝 내밈) ----
  const stripes: Array<[number, number, number, [number, number, number]]> = [
    [0.16, 0.36, 0.28, STRIPE_W],
    [0.04, 0.40, 0.31, STRIPE_B],
    [-0.08, 0.42, 0.32, STRIPE_W],
    [-0.20, 0.42, 0.32, STRIPE_B],
    [-0.32, 0.40, 0.30, STRIPE_W],
  ];
  for (const [sy, rx, rz, col] of stripes) {
    b.setColor(...col);
    b.push();
    b.translate(0, sy, -0.04);
    b.scale(rx, 0.11, rz);
    b.addSphere(1.0, 10, 6);
    b.pop();
  }

  // 목
  b.setColor(...SKIN);
  b.push(); b.translate(0, 0.24, 0.0); b.addFrustum(0.16, 0.15, 0.16, 8); b.pop();

  // 창문 틀에 걸친 반대쪽(오른쪽, -X) 팔
  b.setColor(...STRIPE_W);
  b.push(); b.translate(-0.42, 0.05, 0.08); b.rotateDeg(-35, 0, 0, 1); b.scale(0.16, 0.22, 0.16); b.addSphere(1.0, 8, 6); b.pop();
  b.setColor(...STRIPE_B);
  b.push(); b.translate(-0.48, -0.04, 0.14); b.rotateDeg(-35, 0, 0, 1); b.scale(0.15, 0.12, 0.15); b.addSphere(1.0, 8, 6); b.pop();

  return b.build();
}

/**
 * 대표님 따봉(👍) 팔 & 손 지오메트리 (피벗 = 어깨 원점)
 * 창문 밖으로 자신만만하게 팔을 내밀고 엄지를 치켜세운 따봉!
 */
function buildCeoThumbsUpArmGeometry(): THREE.BufferGeometry {
  const b = new RigMeshBuilder();
  const STRIPE_W: [number, number, number] = [0.96, 0.96, 0.98];
  const STRIPE_B: [number, number, number] = [0.14, 0.13, 0.16];
  const SKIN: [number, number, number] = [1.0, 0.91, 0.82];
  const SKIN_SHADE: [number, number, number] = [0.94, 0.80, 0.70];

  // 줄무늬 소매 (어깨에서 바깥/앞쪽 +Z, +X로 뻗어나감)
  b.setColor(...STRIPE_W);
  b.push(); b.translate(0.10, 0.02, 0.14); b.scale(0.17, 0.16, 0.18); b.addSphere(1.0, 8, 6); b.pop();
  b.setColor(...STRIPE_B);
  b.push(); b.translate(0.18, 0.05, 0.26); b.scale(0.15, 0.14, 0.14); b.addSphere(1.0, 8, 6); b.pop();
  b.setColor(...STRIPE_W);
  b.push(); b.translate(0.24, 0.08, 0.36); b.scale(0.14, 0.13, 0.12); b.addSphere(1.0, 8, 6); b.pop();

  // 팔뚝 (피부색)
  b.setColor(...SKIN);
  b.push();
  b.translate(0.30, 0.12, 0.46);
  b.rotateDeg(68, 1, 0, 0);
  b.rotateDeg(-22, 0, 0, 1);
  b.addFrustum(0.11, 0.10, 0.24, 8);
  b.pop();

  // ---- 큼직하고 확실한 따봉 주먹 + 엄지 (👍) ----
  b.push();
  b.translate(0.38, 0.24, 0.64);

  // 주먹 손바닥 본체
  b.setColor(...SKIN);
  b.push(); b.scale(0.16, 0.20, 0.18); b.addSphere(1.0, 10, 8); b.pop();

  // 접힌 4손가락 마디 (위에서 아래로 4단 — 주먹 쥔 디테일!)
  for (let k = 0; k < 4; k++) {
    const fy = 0.11 - k * 0.075;
    b.setColor(k % 2 === 0 ? SKIN[0] : SKIN_SHADE[0], k % 2 === 0 ? SKIN[1] : SKIN_SHADE[1], k % 2 === 0 ? SKIN[2] : SKIN_SHADE[2]);
    b.push();
    b.translate(0.06, fy, 0.11);
    b.scale(0.12, 0.048, 0.085);
    b.addSphere(1.0, 8, 6);
    b.pop();
  }

  // ★ 우뚝 치켜세운 엄지손가락 (따봉!) ★
  b.setColor(...SKIN);
  b.push();
  b.translate(-0.02, 0.16, 0.02);
  b.rotateDeg(-10, 0, 0, 1);
  b.addFrustum(0.075, 0.062, 0.32, 8);
  b.pop();

  // 둥근 엄지 끝마디
  b.push();
  b.translate(0.03, 0.48, 0.02);
  b.scale(0.072, 0.082, 0.072);
  b.addSphere(1.0, 8, 6);
  b.pop();

  b.pop();
  return b.build();
}

function buildGrandeurConesAndShadow(): { coneGeom: THREE.BufferGeometry; shadowGeom: THREE.BufferGeometry } {
  const coneGeom = new THREE.BufferGeometry();
  const verts: number[] = [];
  for (const sx of [-0.76, 0.76]) {
    verts.push(
      sx, 1.00, 2.80,
      sx - 0.95, 0.16, 10.5,
      sx + 0.95, 0.16, 10.5,
    );
  }
  coneGeom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));

  const shadowGeom = new THREE.PlaneGeometry(3.0, 5.9);
  shadowGeom.rotateX(-Math.PI / 2);
  shadowGeom.translate(0, 0.05, 0);
  return { coneGeom, shadowGeom };
}

/**
 * 대표님 각그랜저(1세대 현대 그랜저) + 창문 열고 얼굴 내밀어 따봉하는 대표님 3D 렌더러
 */
export class CeoCarRenderer {
  readonly group = new THREE.Group();
  private readonly carRoot = new THREE.Group();
  private readonly wheels: THREE.Mesh[] = [];
  private readonly ceoRigGroup = new THREE.Group();
  private readonly thumbArmGroup = new THREE.Group();
  private readonly hazardMeshes: THREE.Mesh[] = [];
  private readonly hazardMat: THREE.MeshBasicNodeMaterial;

  private readonly geoms: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly tmpP = new Float32Array(3);
  private readonly tmpT = new Float32Array(3);
  private readonly tmpR = new Float32Array(3);
  private readonly tmpU = new Float32Array(3);
  private readonly basisMat = new THREE.Matrix4();
  private readonly yawMat = new THREE.Matrix4();
  private readonly vX = new THREE.Vector3();
  private readonly vY = new THREE.Vector3();
  private readonly vZ = new THREE.Vector3();

  constructor() {
    this.carRoot.matrixAutoUpdate = false;
    this.carRoot.visible = false;
    this.group.add(this.carRoot);

    // 1. 각그랜저 차체
    const bodyGeom = buildGrandeurBodyGeometry();
    const bodyMat = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
    const bodyMesh = new THREE.Mesh(bodyGeom, bodyMat);
    bodyMesh.frustumCulled = false;
    this.carRoot.add(bodyMesh);
    this.geoms.push(bodyGeom);
    this.mats.push(bodyMat);

    // 2. 4개 멀티스포크 알로이 휠
    const wheelGeom = buildGrandeurWheelGeometry();
    const wheelMat = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
    this.geoms.push(wheelGeom);
    this.mats.push(wheelMat);

    const wheelOffsets: Array<[number, number, number]> = [
      [-1.12, 0.50, 1.62],
      [1.12, 0.50, 1.62],
      [-1.12, 0.50, -1.62],
      [1.12, 0.50, -1.62],
    ];
    for (const [wx, wy, wz] of wheelOffsets) {
      const wm = new THREE.Mesh(wheelGeom, wheelMat);
      wm.position.set(wx, wy, wz);
      wm.frustumCulled = false;
      this.carRoot.add(wm);
      this.wheels.push(wm);
    }

    // 3. 비상등(앞/뒤 좌우 주황 램프 깜빡임)
    const hazardGeom = new THREE.BoxGeometry(0.18, 0.24, 0.24);
    this.hazardMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(1.0, 0.72, 0.14) });
    this.geoms.push(hazardGeom);
    this.mats.push(this.hazardMat);
    const hazardPos: Array<[number, number, number]> = [
      [-1.15, 0.97, 2.70],
      [1.15, 0.97, 2.70],
      [-1.08, 0.92, -2.78],
      [1.08, 0.92, -2.78],
    ];
    for (const [hx, hy, hz] of hazardPos) {
      const hm = new THREE.Mesh(hazardGeom, this.hazardMat);
      hm.position.set(hx, hy, hz);
      hm.frustumCulled = false;
      this.carRoot.add(hm);
      this.hazardMeshes.push(hm);
    }

    // 4. 헤드라이트 콘 & 바닥 그림자
    const { coneGeom, shadowGeom } = buildGrandeurConesAndShadow();
    const coneMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(1.0, 0.95, 0.62),
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shadowMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(0.03, 0.03, 0.06),
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const coneMesh = new THREE.Mesh(coneGeom, coneMat);
    coneMesh.renderOrder = 3;
    coneMesh.frustumCulled = false;
    const shadowMesh = new THREE.Mesh(shadowGeom, shadowMat);
    shadowMesh.renderOrder = 1;
    shadowMesh.frustumCulled = false;
    this.carRoot.add(coneMesh, shadowMesh);
    this.geoms.push(coneGeom, shadowGeom);
    this.mats.push(coneMat, shadowMat);

    // 5. ★ 창문을 열고 얼굴을 내밀어 따봉하는 대표님 캐릭터! ★
    // 운전석 열린 창문(+X 측) 밖으로 몸과 머리를 쭉 내민 위치
    this.ceoRigGroup.position.set(1.14, 1.54, 0.22);
    this.ceoRigGroup.rotation.order = 'YXZ';
    this.ceoRigGroup.rotation.set(14 * DEG2RAD, 74 * DEG2RAD, 0);
    this.ceoRigGroup.scale.setScalar(1.08);
    this.carRoot.add(this.ceoRigGroup);

    // 5-1. 대표님 얼굴 (볼따구 머리 + 검정 검열바/볼터치/웃는 입 텍스처)
    const faceTex = createCeoFaceTexture();
    this.textures.push(faceTex);
    const headGeom = buildCeoHeadGeometry();
    const headMat = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
    headMat.colorNode = texture(faceTex, uv()).rgb;
    const headMesh = new THREE.Mesh(headGeom, headMat);
    headMesh.position.set(0, 0.68, 0);
    headMesh.frustumCulled = false;
    this.ceoRigGroup.add(headMesh);
    this.geoms.push(headGeom);
    this.mats.push(headMat);

    // 5-2. 머리카락 + 줄무늬 상체
    const hairTorsoGeom = buildCeoHairAndTorsoGeometry();
    const hairTorsoMat = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
    const hairTorsoMesh = new THREE.Mesh(hairTorsoGeom, hairTorsoMat);
    hairTorsoMesh.frustumCulled = false;
    this.ceoRigGroup.add(hairTorsoMesh);
    this.geoms.push(hairTorsoGeom);
    this.mats.push(hairTorsoMat);

    // 5-3. 올리브그린 "트릭컬" 대각선 띠
    const sashTex = createTrickcalSashTexture();
    this.textures.push(sashTex);
    const sashGeom = new THREE.PlaneGeometry(0.68, 0.17);
    const sashMat = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
    sashMat.colorNode = texture(sashTex, vec2(uv().x, uv().y.oneMinus())).rgb;
    const sashMesh = new THREE.Mesh(sashGeom, sashMat);
    sashMesh.position.set(0.0, -0.02, 0.29);
    sashMesh.rotation.set(0, 0, -34 * DEG2RAD);
    sashMesh.frustumCulled = false;
    this.ceoRigGroup.add(sashMesh);
    this.geoms.push(sashGeom);
    this.mats.push(sashMat);

    // 5-4. 따봉(👍) 팔 그룹 (어깨 피벗에서 신나게 까딱까딱!)
    this.thumbArmGroup.position.set(0.28, 0.06, 0.08);
    const armGeom = buildCeoThumbsUpArmGeometry();
    const armMat = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
    const armMesh = new THREE.Mesh(armGeom, armMat);
    armMesh.frustumCulled = false;
    this.thumbArmGroup.add(armMesh);
    this.ceoRigGroup.add(this.thumbArmGroup);
    this.geoms.push(armGeom);
    this.mats.push(armMat);
  }

  /**
   * 레이스 시작 전 1프레임 워밍업용 더미 배치 (카메라 시야 밖 아래 y=-9999)
   */
  setWarmupDummy(active: boolean): void {
    if (!active) {
      this.carRoot.visible = false;
      return;
    }
    this.carRoot.matrix.makeTranslation(0, -9999, 0);
    this.carRoot.matrixWorldNeedsUpdate = true;
    this.carRoot.visible = true;
  }

  updateFromSimulation(sim: RaceSimulation): void {
    const car = sim.ceoCar;
    if (!car || car.phase === 'IDLE' || car.phase === 'DONE') {
      this.carRoot.visible = false;
      return;
    }

    sim.track.sampleInto(car.s, this.tmpP, this.tmpT, this.tmpR, this.tmpU);
    const px = this.tmpP[0] + this.tmpR[0] * car.d;
    const py = this.tmpP[1] + this.tmpR[1] * car.d;
    const pz = this.tmpP[2] + this.tmpR[2] * car.d;

    // 오른손 좌표계: X = -R (차량 좌측/운전석), Y = U (위), Z = +T (전진)
    this.vX.set(-this.tmpR[0], -this.tmpR[1], -this.tmpR[2]);
    this.vY.set(this.tmpU[0], this.tmpU[1], this.tmpU[2]);
    this.vZ.set(this.tmpT[0], this.tmpT[1], this.tmpT[2]);

    this.basisMat.makeBasis(this.vX, this.vY, this.vZ);
    this.yawMat.makeRotationY(car.yawOffset);
    this.carRoot.matrix.copy(this.basisMat).multiply(this.yawMat);
    this.carRoot.matrix.setPosition(px, py, pz);
    this.carRoot.matrixWorldNeedsUpdate = true;
    this.carRoot.visible = true;

    // 4바퀴 회전
    const wRad = car.wheelAngle * DEG2RAD;
    for (let i = 0; i < this.wheels.length; i++) {
      this.wheels[i].rotation.x = wRad;
    }

    // 대표님 얼굴 까딱 & 따봉 흔들기 애니메이션
    const bob = Math.sin(car.posePhase);
    const pump = Math.sin(car.posePhase * 1.4);
    this.ceoRigGroup.position.y = 1.54 + bob * 0.05;
    this.ceoRigGroup.rotation.x = (14 + bob * 4.0) * DEG2RAD;
    this.thumbArmGroup.rotation.x = pump * 0.18;
    this.thumbArmGroup.rotation.z = pump * 0.10;

    // 추격 중 비상등 깜빡임 (긴박감 강조)
    const blink = car.phase === 'CHASING' && Math.sin(car.posePhase * 2.2) > 0;
    for (let i = 0; i < this.hazardMeshes.length; i++) {
      this.hazardMeshes[i].visible = blink;
    }
  }

  dispose(): void {
    for (const g of this.geoms) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
