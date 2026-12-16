import * as THREE from 'three/webgpu';
import { clamp, lerp } from '../core/math';

type ExprName = 'normal' | 'bonk' | 'flying' | 'winner';
const EXPRS: ExprName[] = ['normal', 'bonk', 'flying', 'winner'];

function drawEllipse(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  fill?: string, stroke?: string, lineWidth = 0,
): void {
  ctx.beginPath();
  ctx.ellipse(x + w * 0.5, y + h * 0.5, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke && lineWidth > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawCircle(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, r: number,
  fill?: string, stroke?: string, lineWidth = 0,
): void {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke && lineWidth > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, x2: number, y2: number,
  color: string, width: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
}

function drawPolyline(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  color: string, width: number,
): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  fill: string,
): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/**
 * Pygame draw.arc(rect, start_rad, stop_rad) 대응 (Pygame는 수학적 반시계, Canvas는 시계 방향)
 */
function drawPygameArc(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  startRad: number, stopRad: number,
  color: string, lineWidth: number,
): void {
  ctx.beginPath();
  // Pygame theta=0은 +X, 양수는 위(-Y in Canvas). 따라서 Canvas angle = -theta, anticlockwise = true
  ctx.ellipse(x + w * 0.5, y + h * 0.5, w * 0.5, h * 0.5, 0, -startRad, -stopRad, true);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.stroke();
}

function drawStar4(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, outerR: number, innerR: number, fill: string,
): void {
  const pts: Array<[number, number]> = [];
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    const r = k % 2 === 0 ? outerR : innerR;
    pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
  }
  drawPolygon(ctx, pts, fill);
}

function paintSpeakiFace(ctx: CanvasRenderingContext2D, expr: ExprName): void {
  const w = 512, h = 256;
  const skin = 'rgb(255,238,224)';
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgb(240,231,200)';
  ctx.fillRect(0, 0, w, 92);
  ctx.fillRect(0, 92, 162, h - 92);
  ctx.fillRect(350, 92, w - 350, h - 92);
  ctx.fillStyle = 'rgb(224,212,178)';
  ctx.fillRect(162, 86, 188, 12);

  // 홍조 + 세로 빗금 2줄
  const blushCol = 'rgba(246,162,168,0.88)';
  const blushLine = 'rgba(224,128,138,0.92)';
  drawEllipse(ctx, 176, 152, 46, 36, blushCol);
  drawEllipse(ctx, 290, 152, 46, 36, blushCol);
  for (const bx of [192, 204]) drawLine(ctx, bx, 162, bx - 2, 178, blushLine, 3);
  for (const bx of [308, 320]) drawLine(ctx, bx, 162, bx + 2, 178, blushLine, 3);

  const leftCx = 222, rightCx = 290, eyeCy = 140;
  const darkBrown = 'rgb(62,36,40)';
  const midBrown = 'rgb(98,60,62)';

  if (expr === 'normal') {
    drawLine(ctx, 206, 114, 228, 108, darkBrown, 4);
    drawLine(ctx, 306, 114, 284, 108, darkBrown, 4);

    for (const [cx, side] of [[leftCx, -1], [rightCx, 1]] as const) {
      drawEllipse(ctx, cx - 19, eyeCy - 16, 38, 32, darkBrown);
      drawEllipse(ctx, cx - 13, eyeCy - 6, 26, 18, midBrown);
      drawEllipse(ctx, cx - 9, eyeCy - 13, 14, 15, '#ffffff');
      drawCircle(ctx, cx + 7, eyeCy + 3, 6, '#ffffff');
      const tx = cx + side * 18;
      const ty = eyeCy + 10;
      drawEllipse(ctx, tx - 10, ty - 7, 20, 15, darkBrown);
      drawEllipse(ctx, tx - 7, ty - 4, 14, 9, 'rgb(242,248,255)');
    }
    drawEllipse(ctx, 244, 156, 24, 34, 'rgb(232,134,144)', darkBrown, 3);
    drawPolygon(ctx, [[238, 152], [274, 152], [274, 164], [256, 155], [238, 164]], skin);
    drawPolyline(ctx, [[240, 163], [256, 154], [272, 163]], darkBrown, 4);
  } else if (expr === 'bonk') {
    drawPolyline(ctx, [[204, 126], [234, 140], [204, 154]], darkBrown, 5);
    drawPolyline(ctx, [[308, 126], [278, 140], [308, 154]], darkBrown, 5);
    for (const tx of [198, 314]) {
      drawCircle(ctx, tx, 154, 9, darkBrown);
      drawCircle(ctx, tx, 154, 6, 'rgb(232,246,255)');
    }
    drawPolyline(ctx, [[240, 174], [248, 167], [256, 174], [264, 167], [272, 174]], darkBrown, 4);
  } else if (expr === 'flying') {
    for (const [cx, side] of [[leftCx, -1], [rightCx, 1]] as const) {
      drawEllipse(ctx, cx + side * 12 - 18, eyeCy + 2, 36, 16, 'rgba(190,232,255,0.94)');
      drawCircle(ctx, cx, eyeCy, 19, '#ffffff', darkBrown, 4);
      drawCircle(ctx, cx, eyeCy, 7, darkBrown);
      drawCircle(ctx, cx - 3, eyeCy - 3, 3, '#ffffff');
    }
    drawEllipse(ctx, 238, 158, 36, 36, 'rgb(236,110,126)', darkBrown, 4);
  } else {
    for (const cx of [leftCx, rightCx]) {
      drawPygameArc(ctx, cx - 18, eyeCy - 10, 36, 28, 0.15, Math.PI - 0.15, darkBrown, 5);
    }
    drawEllipse(ctx, 243, 162, 26, 22, 'rgb(242,126,140)');
    ctx.fillStyle = skin;
    ctx.fillRect(240, 156, 32, 12);
    drawLine(ctx, 243, 168, 269, 168, darkBrown, 4);
  }
}

function paintKomiFace(ctx: CanvasRenderingContext2D, expr: ExprName): void {
  const w = 512, h = 256;
  const skin = 'rgb(255,240,232)';
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgb(242,240,246)';
  ctx.fillRect(0, 0, w, 92);
  for (let y = 92; y < h; y++) {
    const t = clamp((y - 140) / 100, 0, 1);
    const r = Math.round(lerp(242, 246, t));
    const g = Math.round(lerp(240, 214, t));
    const b = Math.round(lerp(246, 224, t));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, y, 160, 1);
    ctx.fillRect(352, y, w - 352, 1);
  }

  drawEllipse(ctx, 176, 152, 46, 32, 'rgba(248,166,178,0.86)');
  drawEllipse(ctx, 290, 152, 46, 32, 'rgba(248,166,178,0.86)');

  const leftCx = 222, rightCx = 290, eyeCy = 140;
  const outline = 'rgb(58,38,44)';

  if (expr === 'normal') {
    drawLine(ctx, 206, 118, 234, 123, outline, 4);
    drawLine(ctx, 306, 118, 278, 123, outline, 4);
    for (const cx of [leftCx, rightCx]) {
      drawEllipse(ctx, cx - 19, eyeCy - 10, 38, 26, '#ffffff');
      drawEllipse(ctx, cx - 15, eyeCy - 8, 30, 22, 'rgb(244,198,64)');
      drawEllipse(ctx, cx - 11, eyeCy - 6, 22, 13, 'rgb(215,145,32)');
      drawEllipse(ctx, cx - 4, eyeCy - 6, 8, 14, 'rgb(62,38,26)');
      drawCircle(ctx, cx - 6, eyeCy - 1, 4, '#ffffff');
      ctx.fillStyle = skin;
      ctx.fillRect(cx - 22, eyeCy - 24, 44, 18);
      drawLine(ctx, cx - 21, eyeCy - 6, cx + 21, eyeCy - 6, outline, 5);
      drawPygameArc(ctx, cx - 19, eyeCy - 10, 38, 26, Math.PI + 0.15, Math.PI * 2 - 0.15, outline, 3);
    }
    drawEllipse(ctx, 249, 165, 16, 17, 'rgb(238,116,136)', outline, 3);
    drawPolygon(ctx, [[240, 158], [272, 158], [272, 167], [256, 163], [240, 167]], skin);
    drawPolyline(ctx, [[243, 164], [250, 169], [256, 163], [262, 169], [269, 164]], outline, 4);
    drawPolygon(ctx, [[260, 166], [265, 166], [263, 172]], '#ffffff');
  } else if (expr === 'bonk') {
    drawPolyline(ctx, [[204, 128], [234, 140], [204, 152]], outline, 5);
    drawPolyline(ctx, [[308, 128], [278, 140], [308, 152]], outline, 5);
    drawPolyline(ctx, [[242, 172], [250, 166], [256, 172], [262, 166], [270, 172]], outline, 4);
  } else if (expr === 'flying') {
    for (const cx of [leftCx, rightCx]) {
      drawCircle(ctx, cx, eyeCy, 19, '#ffffff', outline, 4);
      drawCircle(ctx, cx, eyeCy, 14, 'rgb(245,200,62)');
      drawEllipse(ctx, cx - 3, eyeCy - 10, 6, 20, 'rgb(52,30,22)');
    }
    drawEllipse(ctx, 242, 160, 28, 28, 'rgb(236,110,128)', outline, 3);
  } else {
    for (const cx of [leftCx, rightCx]) {
      drawPygameArc(ctx, cx - 18, eyeCy - 8, 36, 26, 0.15, Math.PI - 0.15, outline, 5);
    }
    drawPolyline(ctx, [[243, 165], [250, 171], [256, 164], [262, 171], [269, 165]], outline, 4);
  }
}

function paintButterFace(ctx: CanvasRenderingContext2D, expr: ExprName): void {
  const w = 512, h = 256;
  const skin = 'rgb(255,240,230)';
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgb(224,202,168)';
  ctx.fillRect(0, 0, w, 92);
  ctx.fillRect(0, 92, 160, h - 92);
  ctx.fillRect(352, 92, w - 352, h - 92);

  drawEllipse(ctx, 174, 152, 48, 34, 'rgba(248,164,172,0.86)');
  drawEllipse(ctx, 290, 152, 48, 34, 'rgba(248,164,172,0.86)');

  const leftCx = 222, rightCx = 290, eyeCy = 142;
  const outline = 'rgb(68,42,38)';

  if (expr === 'normal') {
    for (const [cx, side] of [[leftCx, -1], [rightCx, 1]] as const) {
      drawPygameArc(ctx, cx - 20, eyeCy - 18, 40, 24, Math.PI + 0.18, Math.PI * 2 - 0.18, outline, 6);
      const ex = cx + side * 19;
      drawLine(ctx, ex, eyeCy - 4, ex + side * 6, eyeCy - 10, outline, 4);
      drawLine(ctx, ex - side * 2, eyeCy - 1, ex + side * 5, eyeCy - 4, outline, 3);
    }
    drawPygameArc(ctx, 244, 160, 13, 12, Math.PI, Math.PI * 2, outline, 4);
    drawPygameArc(ctx, 255, 160, 13, 12, Math.PI, Math.PI * 2, outline, 4);
  } else if (expr === 'bonk') {
    drawPolyline(ctx, [[204, 128], [234, 142], [204, 154]], outline, 5);
    drawPolyline(ctx, [[308, 128], [278, 142], [308, 154]], outline, 5);
    drawPygameArc(ctx, 244, 166, 24, 16, 0.1, Math.PI - 0.1, outline, 4);
  } else if (expr === 'flying') {
    for (const cx of [leftCx, rightCx]) {
      drawCircle(ctx, cx, eyeCy, 19, '#ffffff', outline, 4);
      drawCircle(ctx, cx, eyeCy, 12, 'rgb(132,78,42)');
      drawCircle(ctx, cx, eyeCy, 6, 'rgb(52,28,18)');
      drawCircle(ctx, cx - 4, eyeCy - 4, 4, '#ffffff');
    }
    drawEllipse(ctx, 242, 160, 28, 26, 'rgb(238,114,126)', outline, 3);
  } else {
    for (const cx of [leftCx, rightCx]) {
      drawPygameArc(ctx, cx - 19, eyeCy - 10, 38, 28, 0.15, Math.PI - 0.15, outline, 6);
    }
    drawEllipse(ctx, 242, 160, 28, 24, 'rgb(244,122,136)');
    ctx.fillStyle = skin;
    ctx.fillRect(240, 155, 32, 12);
    drawLine(ctx, 242, 167, 270, 167, outline, 4);
  }
}

function paintErpinFace(ctx: CanvasRenderingContext2D, expr: ExprName): void {
  const w = 512, h = 256;
  const skin = 'rgb(255,240,232)';
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgb(255,236,174)';
  ctx.fillRect(0, 0, w, 92);
  for (let y = 92; y < h; y++) {
    const t = clamp((y - 130) / 110, 0, 1);
    const r = Math.round(lerp(255, 252, t));
    const g = Math.round(lerp(236, 206, t));
    const b = Math.round(lerp(174, 156, t));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, y, 160, 1);
    ctx.fillRect(352, y, w - 352, 1);
  }

  const blushCol = 'rgba(250,158,168,0.88)';
  const blushLine = 'rgba(228,118,132,0.92)';
  drawEllipse(ctx, 172, 150, 48, 36, blushCol);
  drawEllipse(ctx, 292, 150, 48, 36, blushCol);
  for (const bx of [185, 196, 207]) drawLine(ctx, bx, 160, bx - 2, 176, blushLine, 3);
  for (const bx of [305, 316, 327]) drawLine(ctx, bx, 160, bx + 2, 176, blushLine, 3);

  const leftCx = 222, rightCx = 290, eyeCy = 140;
  const outline = 'rgb(74,38,46)';
  const browCol = 'rgb(146,94,66)';

  if (expr === 'normal') {
    drawEllipse(ctx, 208, 108, 24, 10, browCol);
    drawEllipse(ctx, 280, 108, 24, 10, browCol);
    for (const [cx, side] of [[leftCx, -1], [rightCx, 1]] as const) {
      drawEllipse(ctx, cx - 21, eyeCy - 15, 42, 32, '#ffffff');
      drawEllipse(ctx, cx - 17, eyeCy - 13, 34, 28, 'rgb(152,48,68)');
      drawEllipse(ctx, cx - 14, eyeCy - 4, 28, 17, 'rgb(226,86,88)');
      drawStar4(ctx, cx, eyeCy + 1, 13, 5, 'rgb(255,224,92)');
      drawStar4(ctx, cx, eyeCy + 1, 7, 3, 'rgb(255,252,220)');
      drawCircle(ctx, cx - 9, eyeCy - 7, 4, '#ffffff');
      drawPygameArc(ctx, cx - 22, eyeCy - 16, 44, 30, 0.08, Math.PI - 0.08, outline, 6);
      drawLine(ctx, cx + side * 19, eyeCy - 7, cx + side * 25, eyeCy - 11, outline, 4);
      drawPygameArc(ctx, cx - 20, eyeCy - 14, 40, 30, Math.PI + 0.25, Math.PI * 2 - 0.25, outline, 3);
    }
    drawEllipse(ctx, 242, 158, 28, 28, 'rgb(226,96,114)', outline, 3);
    drawEllipse(ctx, 246, 170, 20, 14, 'rgb(248,146,156)');
    ctx.fillStyle = skin;
    ctx.fillRect(238, 152, 36, 13);
    drawLine(ctx, 240, 165, 272, 165, outline, 4);
    drawPolygon(ctx, [[261, 165], [268, 165], [265, 173]], '#ffffff');
    drawPolyline(ctx, [[261, 165], [265, 173], [268, 165]], outline, 2);
  } else if (expr === 'bonk') {
    drawPolyline(ctx, [[204, 126], [234, 140], [204, 154]], outline, 5);
    drawPolyline(ctx, [[308, 126], [278, 140], [308, 154]], outline, 5);
    drawPolyline(ctx, [[241, 174], [249, 167], [256, 174], [263, 167], [271, 174]], outline, 4);
  } else if (expr === 'flying') {
    for (const cx of [leftCx, rightCx]) {
      drawCircle(ctx, cx, eyeCy, 20, '#ffffff', outline, 4);
      drawCircle(ctx, cx, eyeCy, 11, 'rgb(198,66,80)');
      drawStar4(ctx, cx, eyeCy, 7, 3, 'rgb(255,232,108)');
    }
    drawEllipse(ctx, 238, 158, 36, 34, 'rgb(234,102,118)', outline, 4);
  } else {
    for (const [cx, side] of [[leftCx, -1], [rightCx, 1]] as const) {
      drawPygameArc(ctx, cx - 19, eyeCy - 10, 38, 28, 0.15, Math.PI - 0.15, outline, 6);
      drawStar4(ctx, cx + side * 22, eyeCy - 14, 7, 3, 'rgb(255,222,86)');
    }
    drawEllipse(ctx, 240, 158, 32, 28, 'rgb(238,108,124)', outline, 3);
    ctx.fillStyle = skin;
    ctx.fillRect(236, 152, 40, 14);
    drawLine(ctx, 240, 166, 272, 166, outline, 4);
    drawPolygon(ctx, [[261, 166], [268, 166], [265, 174]], '#ffffff');
  }
}

function paintKidianFace(ctx: CanvasRenderingContext2D, expr: ExprName): void {
  const w = 512, h = 256;
  const skin = 'rgb(252,240,240)';
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgb(84,76,98)';
  ctx.fillRect(0, 0, w, 92);
  ctx.fillRect(0, 92, 160, h - 92);
  ctx.fillRect(352, 92, w - 352, h - 92);

  drawEllipse(ctx, 172, 150, 50, 34, 'rgba(246,166,176,0.84)');
  drawEllipse(ctx, 290, 150, 50, 34, 'rgba(246,166,176,0.84)');

  const leftCx = 222, rightCx = 290, eyeCy = 142;
  const outline = 'rgb(62,44,52)';

  if (expr === 'normal') {
    drawEllipse(ctx, 208, 112, 24, 9, 'rgb(88,72,82)');
    drawEllipse(ctx, 280, 112, 24, 9, 'rgb(88,72,82)');
    for (const [cx, side] of [[leftCx, -1], [rightCx, 1]] as const) {
      drawPygameArc(ctx, cx - 21, eyeCy - 18, 42, 22, Math.PI + 0.14, Math.PI * 2 - 0.14, outline, 6);
      drawLine(ctx, cx + side * 19, eyeCy - 5, cx + side * 24, eyeCy - 8, outline, 4);
    }
    drawLine(ctx, 249, 166, 263, 166, outline, 4);
  } else if (expr === 'bonk') {
    drawPolyline(ctx, [[204, 128], [234, 142], [204, 154]], outline, 5);
    drawPolyline(ctx, [[308, 128], [278, 142], [308, 154]], outline, 5);
    drawPygameArc(ctx, 246, 166, 20, 14, 0.15, Math.PI - 0.15, outline, 4);
  } else if (expr === 'flying') {
    for (const cx of [leftCx, rightCx]) {
      drawCircle(ctx, cx, eyeCy, 19, '#ffffff', outline, 4);
      drawCircle(ctx, cx, eyeCy, 14, 'rgb(242,186,54)');
      drawCircle(ctx, cx, eyeCy + 3, 8, 'rgb(255,224,108)');
      drawEllipse(ctx, cx - 3, eyeCy - 11, 6, 22, 'rgb(52,32,34)');
      drawCircle(ctx, cx - 6, eyeCy - 5, 4, '#ffffff');
    }
    drawEllipse(ctx, 242, 160, 28, 26, 'rgb(232,114,128)', outline, 3);
  } else {
    for (const cx of [leftCx, rightCx]) {
      drawPygameArc(ctx, cx - 19, eyeCy - 10, 38, 26, 0.18, Math.PI - 0.18, outline, 6);
    }
    drawPygameArc(ctx, 244, 158, 24, 16, Math.PI + 0.20, Math.PI * 2 - 0.20, outline, 4);
  }
}

function paintDoroFace(ctx: CanvasRenderingContext2D, expr: ExprName): void {
  const w = 512, h = 256;
  const skin = 'rgb(255,246,246)';
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, w, h);

  // 파스텔 핑크 머리 베이스 (3D 앞머리/옆머리와 자연스럽게 이어짐)
  ctx.fillStyle = 'rgb(245,168,196)';
  ctx.fillRect(0, 0, w, 92);
  ctx.fillRect(0, 92, 160, h - 92);
  ctx.fillRect(352, 92, w - 352, h - 92);
  ctx.fillStyle = 'rgb(230,142,176)';
  ctx.fillRect(160, 86, 192, 10);

  // 말랑한 파스텔 핑크 볼터치
  drawEllipse(ctx, 172, 152, 48, 34, 'rgba(250,176,198,0.72)');
  drawEllipse(ctx, 292, 152, 48, 34, 'rgba(250,176,198,0.72)');

  const leftCx = 222, rightCx = 290, eyeCy = 140;
  const outline = 'rgb(44,30,42)';

  if (expr === 'normal') {
    for (const cx of [leftCx, rightCx]) {
      // 크고 둥근 라벤더 보라 눈동자
      drawEllipse(ctx, cx - 20, eyeCy - 17, 40, 34, 'rgb(190,164,226)', outline, 4.5);
      // 위쪽 진한 보라 음영
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, eyeCy, 18, 15, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = 'rgb(144,114,186)';
      ctx.fillRect(cx - 22, eyeCy - 18, 44, 17);
      // 아래쪽 밝은 연보라 빛 반사
      drawEllipse(ctx, cx - 13, eyeCy + 2, 26, 14, 'rgb(228,214,248)');
      // 상단 맑은 하이라이트
      drawEllipse(ctx, cx - 10, eyeCy - 12, 13, 9, '#ffffff');
      drawCircle(ctx, cx + 8, eyeCy + 5, 3.5, '#ffffff');
      ctx.restore();
      // 도로롱 특유의 살짝 평평하고 뻔뻔한 윗눈꺼풀 라인
      ctx.fillStyle = skin;
      ctx.fillRect(cx - 24, eyeCy - 24, 48, 11);
      drawLine(ctx, cx - 22, eyeCy - 13, cx + 22, eyeCy - 13, outline, 5.5);
      drawPygameArc(ctx, cx - 20, eyeCy - 17, 40, 34, Math.PI + 0.08, Math.PI * 2 - 0.08, outline, 4);
    }
    // 도로롱 시그니처 :3 (w) 고양이 입
    drawPygameArc(ctx, 241, 158, 15, 13, Math.PI, Math.PI * 2, outline, 4.5);
    drawPygameArc(ctx, 256, 158, 15, 13, Math.PI, Math.PI * 2, outline, 4.5);
  } else if (expr === 'bonk') {
    drawPolyline(ctx, [[204, 127], [234, 140], [204, 153]], outline, 5);
    drawPolyline(ctx, [[308, 127], [278, 140], [308, 153]], outline, 5);
    // 당황 땀방울
    drawEllipse(ctx, 316, 112, 11, 16, 'rgb(186,232,255)', outline, 2.5);
    drawPolyline(ctx, [[241, 170], [249, 164], [256, 170], [263, 164], [271, 170]], outline, 4);
  } else if (expr === 'flying') {
    for (const cx of [leftCx, rightCx]) {
      drawCircle(ctx, cx, eyeCy, 20, '#ffffff', outline, 4);
      drawCircle(ctx, cx, eyeCy, 11, 'rgb(168,136,214)');
      drawCircle(ctx, cx, eyeCy, 5, outline);
      drawCircle(ctx, cx - 4, eyeCy - 4, 3.5, '#ffffff');
    }
    drawEllipse(ctx, 240, 158, 32, 30, 'rgb(242,126,154)', outline, 4);
  } else {
    // 우승 시 행복 ^ ^ 눈 + 반짝이는 라벤더 별 + 활짝 웃는 :3 입
    for (const [cx, side] of [[leftCx, -1], [rightCx, 1]] as const) {
      drawPygameArc(ctx, cx - 19, eyeCy - 10, 38, 28, 0.15, Math.PI - 0.15, outline, 5.5);
      drawStar4(ctx, cx + side * 22, eyeCy - 13, 7, 3, 'rgb(200,156,246)');
    }
    drawEllipse(ctx, 244, 162, 24, 18, 'rgb(244,132,160)');
    ctx.fillStyle = skin;
    ctx.fillRect(240, 154, 32, 12);
    drawPygameArc(ctx, 241, 158, 15, 12, Math.PI, Math.PI * 2, outline, 4.5);
    drawPygameArc(ctx, 256, 158, 15, 12, Math.PI, Math.PI * 2, outline, 4.5);
  }
}

/**
 * 6종 아바타 x 4표정 = 24장의 얼굴 텍스처를 2048x1536 단일 아틀라스로 생성
 * - 가로 4열: normal(0), bonk(1), flying(2), winner(3) (각 512px)
 * - 세로 6행: speaki(0), komi(1), butter(2), erpin(3), kidian(4), doro(5) (각 256px)
 */
export function createFaceAtlasTexture(): THREE.CanvasTexture {
  const cellW = 512;
  const cellH = 256;
  const cols = 4;
  const rows = 6;

  const canvas = document.createElement('canvas');
  canvas.width = cellW * cols;   // 2048
  canvas.height = cellH * rows;  // 1536
  const ctx = canvas.getContext('2d')!;

  const painters = [
    paintSpeakiFace,
    paintKomiFace,
    paintButterFace,
    paintErpinFace,
    paintKidianFace,
    paintDoroFace,
  ];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      ctx.save();
      ctx.translate(col * cellW, row * cellH);
      ctx.beginPath();
      ctx.rect(0, 0, cellW, cellH);
      ctx.clip();
      painters[row](ctx, EXPRS[col]);
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false; // 원본 OpenGL UV(v=0 정수리, v=1 턱) 1:1 일치!
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
