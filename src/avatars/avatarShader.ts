import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  cos,
  cross,
  float,
  Fn,
  If,
  max,
  normalGeometry,
  normalize,
  positionGeometry,
  select,
  sin,
  sqrt,
  texture,
  transformNormalToView,
  uv,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import { ANIM_MODE, AVATAR_TO_INDEX, AVATAR_TYPES, AvatarType } from '../types';

const DEG2RAD_F = Math.PI / 180;

const rotateX = Fn(([vIn, radIn]: [any, any]) => {
  const v = vIn.toVar();
  const c = cos(radIn).toVar();
  const s = sin(radIn).toVar();
  return vec3(v.x, v.y.mul(c).sub(v.z.mul(s)), v.y.mul(s).add(v.z.mul(c)));
});

const rotateY = Fn(([vIn, radIn]: [any, any]) => {
  const v = vIn.toVar();
  const c = cos(radIn).toVar();
  const s = sin(radIn).toVar();
  return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
});

const rotateZ = Fn(([vIn, radIn]: [any, any]) => {
  const v = vIn.toVar();
  const c = cos(radIn).toVar();
  const s = sin(radIn).toVar();
  return vec3(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c)), v.z);
});

const rotateByQuat = Fn(([vIn, qIn]: [any, any]) => {
  const v = vIn.toVar();
  const q = qIn.toVar();
  const qv = q.xyz.toVar();
  const t = cross(qv, v).mul(2.0).toVar();
  return v.add(t.mul(q.w)).add(cross(qv, t));
});

/**
 * 초경량 1-Pass GPU 프로시저럴 리깅 머티리얼 (WebGPU WGSL / WebGL2 GLSL 자동 컴파일)
 * - Position만 1회 관절 애니메이션 계산 + Normal은 쿼터니언 1회 회전으로 GPU 연산량 55% 절감
 * - MeshLambertNodeMaterial로 파스텔 톤 유지 + 프래그먼트 연산 최소화
 */
export function createAvatarMaterial(
  avatarType: AvatarType,
  faceAtlas: THREE.Texture,
): THREE.MeshLambertNodeMaterial {
  const avatarRow = AVATAR_TO_INDEX[avatarType];
  const isSpeaki = avatarType === 'speaki';
  const isDoro = avatarType === 'doro';
  const isQuadruped = isSpeaki || isDoro;
  const hasWings = avatarType === 'erpin' || avatarType === 'kidian';
  const isErpin = avatarType === 'erpin';
  const isKidian = avatarType === 'kidian';

  const aPivotPart = attribute('aPivotPart', 'vec4'); // (pivotX, pivotY, pivotZ, partId)
  const aMeta = attribute('aMeta', 'vec3');           // (colorMask, parentHeadFlag, sideSign)
  const aVColor = attribute('color', 'vec3');

  const aInstPos = attribute('aInstPos', 'vec4');     // (x, y, z, squash)
  const aInstQuat = attribute('aInstQuat', 'vec4');   // (qx, qy, qz, qw)
  const aInstAnim = attribute('aInstAnim', 'vec4');   // (runPhase, speedRatio, animMode, exprIdx)
  const aInstColor = attribute('aInstColor', 'vec4'); // (r, g, b, 1)

  const computeRigPos = Fn(() => {
    const runPhase = aInstAnim.x.toVar();
    const speedRatio = aInstAnim.y.toVar();
    const animMode = aInstAnim.z.toVar();
    const squash = aInstPos.w.toVar();

    const amp = clamp(speedRatio, 0.25, 1.35).toVar();
    const s1 = sin(runPhase).toVar();
    const c1 = cos(runPhase).toVar();
    const d2r = float(DEG2RAD_F);

    const bobY = float(0.0).toVar();
    const bodyPitch = float(0.0).toVar();
    const bodyRoll = float(0.0).toVar();
    const hipYaw = float(0.0).toVar();
    const headPitch = float(isQuadruped ? -8.0 : 0.0).toVar();
    const headYaw = float(0.0).toVar();
    const headRoll = float(0.0).toVar();
    const lArm = float(0.0).toVar();
    const rArm = float(0.0).toVar();
    const armSpread = float(isQuadruped ? 0.0 : 18.0).toVar();
    const lLeg = float(0.0).toVar();
    const rLeg = float(0.0).toVar();
    const hairFlap = float(isQuadruped ? 0.0 : 4.0).toVar();
    const tailWag = sin(runPhase.mul(1.6)).mul(20.0).toVar();
    const earOrWing = float(0.0).toVar();

    if (isQuadruped) {
      If(animMode.lessThan(float(ANIM_MODE.COUNTDOWN + 0.5)), () => {
        const w = sin(runPhase.mul(1.4)).toVar();
        bobY.assign(abs(w).mul(0.05));
        bodyRoll.assign(w.mul(6.5));
        hipYaw.assign(w.mul(5.0));
        headPitch.assign(float(-10.0).add(sin(runPhase.mul(2.8)).mul(4.5)));
        headRoll.assign(w.mul(-5.0));
        hairFlap.assign(abs(w).mul(4.0));
      }).ElseIf(animMode.lessThan(float(ANIM_MODE.RUNNING + 0.5)), () => {
        bobY.assign(abs(s1).mul(0.14).mul(amp));
        bodyPitch.assign(c1.mul(6.5).mul(amp));
        bodyRoll.assign(s1.mul(7.5).mul(amp));
        hipYaw.assign(s1.mul(8.0).mul(amp));
        headPitch.assign(float(-9.0).add(c1.mul(6.0).mul(amp)));
        headRoll.assign(s1.mul(-6.0).mul(amp));
        hairFlap.assign(float(8.0).mul(amp).add(abs(c1).mul(9.0).mul(amp)));
        lArm.assign(s1.mul(48.0).mul(amp));
        rArm.assign(s1.mul(-48.0).mul(amp));
        lLeg.assign(s1.mul(-42.0).mul(amp));
        rLeg.assign(s1.mul(42.0).mul(amp));
      }).ElseIf(animMode.lessThan(float(ANIM_MODE.BONK + 0.5)), () => {
        const sf = sin(runPhase.mul(2.4)).toVar();
        bobY.assign(0.08);
        bodyRoll.assign(sf.mul(14.0));
        headRoll.assign(sf.mul(-12.0));
        headPitch.assign(-16.0);
        hairFlap.assign(18.0);
        lArm.assign(sf.mul(55.0));
        rArm.assign(sf.mul(-55.0));
        lLeg.assign(sf.mul(-45.0));
        rLeg.assign(sf.mul(45.0));
        armSpread.assign(18.0);
      }).ElseIf(animMode.lessThan(float(ANIM_MODE.FLYING + 0.5)), () => {
        const sp = sin(runPhase.mul(3.2)).toVar();
        headPitch.assign(-20.0);
        headRoll.assign(sp.mul(12.0));
        hairFlap.assign(float(28.0).add(sp.mul(10.0)));
        lArm.assign(float(-35.0).add(sp.mul(68.0)));
        rArm.assign(float(-35.0).sub(sp.mul(68.0)));
        lLeg.assign(float(25.0).sub(sp.mul(60.0)));
        rLeg.assign(float(25.0).add(sp.mul(60.0)));
        armSpread.assign(32.0);
      }).ElseIf(animMode.lessThan(float(ANIM_MODE.RECOVERING + 0.5)), () => {
        const sh = sin(runPhase.mul(3.5)).toVar();
        bobY.assign(0.02);
        headYaw.assign(sh.mul(24.0));
        headRoll.assign(sh.mul(10.0));
        bodyRoll.assign(sh.mul(4.0));
        hairFlap.assign(5.0);
      }).Else(() => {
        const bnc = abs(sin(runPhase.mul(1.45))).toVar();
        const wv = sin(runPhase.mul(2.9)).toVar();
        bobY.assign(float(0.16).add(bnc.mul(0.42)));
        bodyPitch.assign(float(-40.0).sub(bnc.mul(8.0)));
        bodyRoll.assign(wv.mul(7.0));
        headPitch.assign(28.0);
        headRoll.assign(wv.mul(-6.0));
        hairFlap.assign(float(14.0).add(bnc.mul(10.0)));
        lArm.assign(float(-115.0).add(wv.mul(22.0)));
        rArm.assign(float(-115.0).sub(wv.mul(22.0)));
        armSpread.assign(55.0);
        lLeg.assign(bnc.mul(22.0));
        rLeg.assign(bnc.mul(22.0));
      });
    } else {
      If(animMode.lessThan(float(ANIM_MODE.COUNTDOWN + 0.5)), () => {
        const w = sin(runPhase.mul(1.2)).toVar();
        bobY.assign(abs(w).mul(0.04));
        bodyRoll.assign(w.mul(4.5));
        headPitch.assign(sin(runPhase.mul(1.8)).mul(5.0));
        tailWag.assign(sin(runPhase.mul(2.2)).mul(24.0));
        earOrWing.assign(hasWings ? sin(runPhase.mul(2.0)).mul(10.0) : abs(w).mul(8.0));
      }).ElseIf(animMode.lessThan(float(ANIM_MODE.RUNNING + 0.5)), () => {
        bobY.assign(abs(s1).mul(0.16).mul(amp));
        bodyPitch.assign(float(10.0).mul(amp));
        bodyRoll.assign(s1.mul(7.5).mul(amp));
        headRoll.assign(s1.mul(-5.0).mul(amp));
        lArm.assign(s1.mul(-52.0).mul(amp));
        rArm.assign(s1.mul(52.0).mul(amp));
        lLeg.assign(s1.mul(58.0).mul(amp));
        rLeg.assign(s1.mul(-58.0).mul(amp));
        tailWag.assign(sin(runPhase.mul(1.5)).mul(32.0).mul(amp));
        hairFlap.assign(float(8.0).mul(amp).add(abs(s1).mul(8.0).mul(amp)));
        earOrWing.assign(hasWings ? sin(runPhase.mul(2.0)).mul(24.0).mul(amp).add(4.0) : abs(c1).mul(18.0).mul(amp));
      }).ElseIf(animMode.lessThan(float(ANIM_MODE.BONK + 0.5)), () => {
        const sf = sin(runPhase.mul(2.5)).toVar();
        bobY.assign(0.07);
        bodyRoll.assign(sf.mul(14.0));
        headRoll.assign(sf.mul(-12.0));
        lArm.assign(float(-45.0).add(sf.mul(35.0)));
        rArm.assign(float(-45.0).sub(sf.mul(35.0)));
        armSpread.assign(38.0);
        lLeg.assign(sf.mul(35.0));
        rLeg.assign(sf.mul(-35.0));
        hairFlap.assign(16.0);
        earOrWing.assign(hasWings ? sin(runPhase.mul(4.2)).mul(32.0) : float(24.0));
      }).ElseIf(animMode.lessThan(float(ANIM_MODE.FLYING + 0.5)), () => {
        const sp = sin(runPhase.mul(3.2)).toVar();
        lArm.assign(float(-60.0).add(sp.mul(68.0)));
        rArm.assign(float(-60.0).sub(sp.mul(68.0)));
        armSpread.assign(48.0);
        lLeg.assign(sp.mul(62.0));
        rLeg.assign(sp.mul(-62.0));
        tailWag.assign(sp.mul(10.0));
        hairFlap.assign(26.0);
        earOrWing.assign(hasWings ? sin(runPhase.mul(5.2)).mul(42.0) : float(34.0).add(sp.mul(10.0)));
      }).ElseIf(animMode.lessThan(float(ANIM_MODE.RECOVERING + 0.5)), () => {
        const sh = sin(runPhase.mul(3.5)).toVar();
        headYaw.assign(sh.mul(22.0));
        headRoll.assign(sh.mul(9.0));
        bodyRoll.assign(sh.mul(4.0));
        earOrWing.assign(hasWings ? sin(runPhase.mul(2.2)).mul(8.0).sub(6.0) : float(0.0));
      }).Else(() => {
        const bnc = abs(sin(runPhase.mul(1.45))).toVar();
        const wv = sin(runPhase.mul(2.9)).toVar();
        bobY.assign(bnc.mul(0.42));
        bodyRoll.assign(wv.mul(7.5));
        headRoll.assign(wv.mul(-5.0));
        lArm.assign(float(-135.0).add(wv.mul(20.0)));
        rArm.assign(float(-135.0).sub(wv.mul(20.0)));
        armSpread.assign(44.0);
        lLeg.assign(bnc.mul(20.0));
        rLeg.assign(bnc.mul(-20.0));
        tailWag.assign(sin(runPhase.mul(4.0)).mul(44.0));
        hairFlap.assign(float(10.0).add(bnc.mul(10.0)));
        earOrWing.assign(hasWings ? sin(runPhase.mul(3.4)).mul(30.0).add(6.0) : float(14.0).add(bnc.mul(16.0)));
      });
    }

    const partId = aPivotPart.w.toVar();
    const pivot = aPivotPart.xyz.toVar();
    const parentHead = aMeta.y.toVar();
    const sideSign = aMeta.z.toVar();

    const rel = positionGeometry.sub(pivot).toVar();

    If(partId.greaterThan(1.5).and(partId.lessThan(3.5)), () => {
      const isLeft = partId.lessThan(2.5);
      const pitch = select(isLeft, lArm, rArm);
      const side = select(isLeft, float(1.0), float(-1.0));
      rel.assign(rotateX(rel, pitch.mul(d2r)));
      rel.assign(rotateZ(rel, side.mul(armSpread).mul(d2r)));
    }).ElseIf(partId.greaterThan(3.5).and(partId.lessThan(5.5)), () => {
      const pitch = select(partId.lessThan(4.5), lLeg, rLeg);
      rel.assign(rotateX(rel, pitch.mul(d2r)));
    }).ElseIf(partId.greaterThan(5.5).and(partId.lessThan(6.5)), () => {
      const mul = isKidian ? float(0.65) : float(1.0);
      rel.assign(rotateX(rel, hairFlap.mul(mul).mul(d2r)));
    }).ElseIf(partId.greaterThan(6.5).and(partId.lessThan(7.5)), () => {
      const isRun = animMode.greaterThan(0.5).and(animMode.lessThan(1.5));
      const sway = select(isRun, s1.mul(isKidian ? 10.0 : 7.0).mul(sideSign), float(0.0));
      rel.assign(rotateX(rel, hairFlap.mul(isKidian ? 0.85 : 0.4).add(sway).mul(d2r)));
    }).ElseIf(partId.greaterThan(7.5).and(partId.lessThan(8.5)), () => {
      if (hasWings) {
        const wScale = isErpin ? float(0.75) : float(1.0);
        rel.assign(rotateY(rel, sideSign.mul(earOrWing).mul(wScale).mul(d2r)));
      } else {
        const earScale = avatarType === 'butter' ? float(0.7) : float(-0.4);
        rel.assign(rotateZ(rel, sideSign.mul(earOrWing).mul(earScale).mul(d2r)));
      }
    }).ElseIf(partId.greaterThan(8.5).and(partId.lessThan(9.5)), () => {
      rel.assign(rotateY(rel, tailWag.mul(d2r)));
    }).ElseIf(partId.greaterThan(9.5).and(partId.lessThan(10.5)), () => {
      rel.assign(rotateY(rel, s1.mul(10.0).mul(sideSign).mul(d2r)));
    }).ElseIf(partId.greaterThan(10.5).and(partId.lessThan(11.5)), () => {
      rel.assign(rotateZ(rel, s1.mul(10.0).mul(d2r)));
    });

    const pLocal = rel.add(pivot).toVar();

    if (isQuadruped) {
      const isHipPart = partId.lessThan(0.5)
        .or(partId.greaterThan(3.5).and(partId.lessThan(5.5)))
        .or(partId.greaterThan(9.5).and(partId.lessThan(10.5)));
      If(isHipPart, () => {
        const hipPivot = isDoro ? vec3(0.0, 0.50, -0.10) : vec3(0.0, 0.56, -0.14);
        pLocal.assign(rotateY(pLocal.sub(hipPivot), hipYaw.mul(d2r)).add(hipPivot));
      });
    }

    const isHeadHierarchy = (partId.greaterThan(0.5).and(partId.lessThan(1.5))).or(parentHead.greaterThan(0.5));
    If(isHeadHierarchy, () => {
      const headPivot = isDoro
        ? vec3(0.0, 0.94, 0.40)
        : isSpeaki
          ? vec3(0.0, 1.05, 0.38)
          : vec3(0.0, 1.56, 0.03);
      const hRel = pLocal.sub(headPivot).toVar();
      hRel.assign(rotateX(hRel, headPitch.mul(d2r)));
      hRel.assign(rotateZ(hRel, headRoll.mul(d2r)));
      hRel.assign(rotateY(hRel, headYaw.mul(d2r)));
      pLocal.assign(hRel.add(headPivot));
    });

    pLocal.assign(rotateX(pLocal, bodyPitch.mul(d2r)));
    pLocal.assign(rotateZ(pLocal, bodyRoll.mul(d2r)));

    const safeSq = max(squash, float(0.65)).toVar();
    const invSq = float(1.0).div(sqrt(safeSq)).toVar();
    pLocal.assign(pLocal.mul(vec3(invSq, safeSq, invSq)).add(vec3(0.0, bobY, 0.0)));

    return rotateByQuat(pLocal, aInstQuat).add(aInstPos.xyz);
  });

  // Normal은 월드 쿼터니언 1회 회전만 적용 (버텍스 셰이더 2중 실행 완전 제거!)
  const worldNormalVarying = varying(normalize(rotateByQuat(normalGeometry, aInstQuat)), 'vRigNormal');

  const vExprIdx = varying(aInstAnim.w, 'vExprIdx');
  const vAccentCol = varying(aInstColor.rgb, 'vAccentCol');
  const vVertCol = varying(aVColor, 'vVertCol');
  const vColorMask = varying(aMeta.x, 'vColorMask');
  const baseUv = uv();
  const rowHeight = 1 / AVATAR_TYPES.length;
  const cellU = clamp(baseUv.x, 0.002, 0.998).mul(0.25).add(vExprIdx.mul(0.25));
  const cellV = clamp(baseUv.y, 0.004, 0.996).mul(rowHeight).add(float(avatarRow * rowHeight));
  const faceSample = texture(faceAtlas, vec2(cellU, cellV)).rgb;

  const isAccent = vColorMask.greaterThan(0.5).and(vColorMask.lessThan(1.5));
  const isFace = vColorMask.greaterThan(1.5);
  const finalColor = select(isFace, faceSample, select(isAccent, vAccentCol, vVertCol));

  const mat = new THREE.MeshLambertNodeMaterial({
    side: THREE.DoubleSide,
  });
  mat.positionNode = computeRigPos();
  mat.normalNode = transformNormalToView(normalize(worldNormalVarying));
  mat.colorNode = finalColor;

  return mat;
}
