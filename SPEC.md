# RaceRaffle Web 포팅 및 고성능 WebGPU 아키텍처 명세서

- **원본 프로젝트**: `C:\Users\pache\Desktop\raceraffle` (`raceraffle.py`, 6,660 lines + `bgm.mp3`)
- **타겟 프로젝트**: `C:\Users\pache\Desktop\raceraffleweb`
- **핵심 목표**: Python(Pygame + PyOpenGL 고정 파이프라인 + Tkinter) 기반 3D 달리기 경주 추첨기를 **Chromium WebGPU 가속 웹 애플리케이션**으로 100% 기능 포팅하되, **100명~500명 이상의 대규모 참가자 환경에서도 60fps+(무렉·무스터터링)**으로 쾌적하게 구동되도록 아키텍처를 재설계한다.

---

## 1. 원본 프로젝트 분석 및 100명+ 병목 진단

원본 `raceraffle.py`는 소수~중규모(12~24명) 기준으로 훌륭하게 구현되어 있으나, **100명 이상 + 웹 환경**으로 단순 직역(1:1 포팅)할 경우 아래 6가지 치명적 병목이 발생한다.

| 영역 | 원본 구현 (`raceraffle.py`) | 100명+ 웹 포팅 시 발생 문제 | 본 명세의 해결 전략 |
| :--- | :--- | :--- | :--- |
| **3D 아바타 렌더링** | 5종 아바타 × 40~75개 파츠마다 개별 `glPushMatrix`/`glCallList`/즉시모드 드로우 | 100명 기준 프레임당 **5,000~7,500+ 드로우콜** → JS/WebGPU 커맨드 인코딩 포화 및 심각한 프레임 드랍 | **파츠 통합 메시 + PartID 기반 GPU 버텍스 프로시저럴 리깅 + `InstancedMesh`** → **5~10 드로우콜로 압축 (99.7% 감소)** |
| **얼굴 표정 텍스처** | 5종 × 4표정 = 20개 개별 텍스처 바인딩 전환 | 아바타마다 텍스처 바인딩 변경으로 배치 단절 | **단일 `Texture2DArray` (20 layers) 또는 2048×1024 아틀라스** + 인스턴스별 `exprIndex` 전달 |
| **3D 빌보드 이름표** | 참가자당 개별 텍스처 생성 + 매 프레임 1명당 1 `glBindTexture` & `GL_QUADS` | 100개+ 텍스처 스위칭 + 알파 오버드로우 + 화면이 이름표로 뒤덮이는 시인성 붕괴 | **동적 텍스처 아틀라스 1장 + 1회 Instanced Billboard 드로우** + **스마트 이름표 LOD/컬링** |
| **물리/충돌 시뮬레이션** | `_resolve_player_collisions()` $O(N^2)$ 이중 루프 + 매 프레임 `np.array` 임시 객체 대량 생성 | 100명×4배속 시 ~20,000쌍 검사, 300명 시 ~180,000쌍 검사 + JS 힙 할당으로 **GC 스터터링(끊김)** 발생 | **SoA `TypedArray` Zero-GC 메모리 레이아웃** + **`s`축 1D Sweep-and-Prune ($O(N)$ 근사)** |
| **출발 그리드 스폰** | `cols <= 7`, `s = max(0.5, 4.5 - row * 1.9)` 고정 | 22명 이상부터 모두 `s=0.5` 동일 위치에 겹쳐 스폰 → 시작 즉시 충돌 폭발 | **출발선 후방 그리드 구간(`s < 0`) 자동 연장** + **인원 비례 트랙 폭 자동 스케일링 옵션** |
| **2D HUD & 오디오** | 매 65ms마다 전체 해상도 Pygame Surface CPU 렌더링 → `glTexImage2D` 업로드 / 16채널 효과음 | 4K/HiDPI 환경 풀스크린 텍스처 업로드 대역폭 낭비 + 30명 동시 충돌 시 오디오 클리핑 | **HTML/CSS GPU 합성 레이어 HUD + 소형 `<canvas>` 진행 바** / **Web Audio 보이스 풀링 + 쿨다운 + 컴프레서** |

---

## 2. 기술 스택 및 렌더링 백엔드 선정

### 2.1 권장 기술 스택
- **언어 & 빌드**: TypeScript 5.x + Vite 6.x (ESM, Web Worker 번들링, 정적 호스팅 최적화)
- **3D WebGPU 엔진**: **Three.js (`three/webgpu` + TSL: Three Shading Language)**
  - **선정 이유**:
    1. Chromium WebGPU(Dawn 백엔드: Windows D3D12 / Vulkan / macOS Metal)를 네이티브로 지원하며, WebGPU 비활성/미지원 브라우저에서도 **WebGL2로 자동 폴백**된다.
    2. **TSL(Three Shading Language)**로 작성한 커스텀 버텍스/프래그먼트 노드가 WebGPU에서는 **WGSL**로, 폴백 시 GLSL로 자동 컴파일된다.
    3. `InstancedMesh`, `StorageInstancedBufferAttribute`, `DataArrayTexture` 등 대규모 인스턴싱 프리미티브가 완비되어 있어 5종 아바타의 프로시저럴 파츠 리깅과 호환성이 매우 높다.
- **UI 레이어**: 경량 React 19 (또는 Preact / Vanilla TS DOM) + Tailwind CSS (또는 모듈 CSS)
  - 3D 캔버스 루프(`requestAnimationFrame`)와 UI 상태 갱신을 완전 분리(10~15Hz 스로틀링 브릿지)하여 DOM 리렌더링이 3D 프레임 타임에 영향을 주지 않도록 설계한다.
- **오디오**: 브라우저 내장 **Web Audio API** (`AudioContext`, `AudioBuffer`, `DynamicsCompressorNode`, `GainNode`)

### 2.2 Chromium WebGPU 초기화 및 안전 정책
1. **고성능 GPU 우선 선택**: `powerPreference: 'high-performance'` 적용.
2. **MSAA + DPR 제어**: `antialias: true` (4x MSAA), `devicePixelRatio = Math.min(window.devicePixelRatio, 2.0)`로 4K 고배율 디스플레이에서의 필레이트(Fill-rate) 과부하 방지.
3. **파이프라인 사전 워밍업(Shader Pre-compilation)**: 레이스 카운트다운 진입 직전, 모든 5종 아바타·트랙·자동차·파티클·이름표 파이프라인을 `renderer.compileAsync(scene, camera)`로 사전 컴파일하여 **초반 프레임 히치(Shader Compilation Hitch) 제거**.
4. **Device Lost & 탭 전환 복구**:
   - `device.lost` 이벤트 감지 시 사용자 알림 및 자동 컨텍스트 재초기화.
   - `document.visibilitychange` 감지 시 `dt` 스파이크 방지 및 일시정지/BGM 자동 제어.
5. **WebGL2 폴백 표시**: `navigator.gpu` 미지원 또는 어댑터 획득 실패 시 WebGL2 모드로 자동 전환하고 우상단 작은 배지로 현재 가속 백엔드(`WebGPU` / `WebGL2`) 표시.

---

## 3. 100명+ 무렉을 위한 핵심 GPU 렌더링 아키텍처

### 3.1 목표 드로우콜 예산 (Draw Call Budget)
참가자 수가 **12명이든, 100명이든, 500명이든 드로우콜 수는 $O(1)$로 고정**한다.

| 렌더 패스 / 오브젝트 | 구현 방식 | 프레임당 Draw Call |
| :--- | :--- | :---: |
| 3D 구릉 초원 지형 + 3단 잔디 제방 | 정적 Vertex-Color 병합 메시 (청크 4~8개 Frustum Culling) | 1 ~ 4 |
| 아스팔트 도로 + 체크선 + 중앙선 + 입체 연석 + 레일 바 | 정적 Vertex-Color 병합 메시 | 1 ~ 2 |
| 경계 레일 포스트 + 호박 장식 + 둥근 나무 + 게이트 2개 | 정적 병합 / `InstancedMesh` (종류별 1회) | 3 ~ 4 |
| **5종 3D 치비 아바타 (스피키/코미/버터/에르핀/키디언)** | **아바타 타입별 `InstancedMesh` (통합 유색 파츠 + UV 머리)** | **5 ~ 10** |
| 참가자 바닥 그림자 | 단일 `InstancedMesh` (타원/원형 디스크, 알파 블렌드) | 1 |
| 역주행 3D 자동차 (차체 + 바퀴 + 경광등 + 헤드라이트 콘) | 소수 `InstancedMesh` (최대 16대 풀) | 2 ~ 3 |
| 충돌/승리/실격 파티클 | 단일 `InstancedMesh` (큐브/스파크, 최대 2,048개 링 버퍼) | 1 |
| **3D 빌보드 한글 이름표** | **단일 동적 텍스처 아틀라스 + `InstancedMesh` 빌보드 쿼드** | **1** |
| **합계** | **100명 ~ 500명+ 참가자 기준 총합** | **15 ~ 26 Draw Calls** |

---

### 3.2 5종 아바타 프로시저럴 GPU 스키닝 & 인스턴싱 설계 (핵심)

원본의 5종 아바타(`speaki`, `komi`, `butter`, `erpin`, `kidian`)는 모두 구체(`sphere`), 원뿔대(`frustum`), 직육면체(`box`), 파라메트릭 커브 그리드(베일/장발/망토/날개막)로 절차적 생성된다. 이를 웹 초기화 시 **Rigid-Part Skinned Geometry**로 베이킹한다.

#### 1) 정점 포맷 (Static Geometry per Avatar Type)
아바타 타입별로 모든 서브 파츠를 하나의 `BufferGeometry`로 병합하되, 각 정점에 다음 속성을 포함한다:
- `position (vec3)`: 파츠 로컬 원점 또는 아바타 로컬 좌표
- `normal (vec3)`: 부드러운 정점 법선
- `uv (vec2)`: 얼굴 머리 메시 전용 UV (바디 파츠는 `(0, 0)`)
- `color (vec3)`: 원본 파츠 고유 색상 (선형 색공간 변환)
- `aPartId (float / uint)`: 소속 관절 파츠 ID (`0 ~ 15`)
- `aPivot (vec3)`: 해당 파츠의 회전 피벗(관절 축) 위치
- `aColorMask (float)`: `0.0`=정점 고유색, `1.0`=참가자 `accent_color` 치환(리본/머리핀/보석), `2.0`=얼굴 텍스처 샘플링

#### 2) 관절 파츠 ID 매핑 (아바타당 최대 14개)
| Part ID | 역할 (사족보행 `speaki`) | 역할 (이족보행 `komi`/`butter`/`erpin`/`kidian`) |
| :---: | :--- | :--- |
| `0` | 루트 몸통 + 치마 + 프릴 + 리본 (Torso/Hip) | 몸통 튜닉/드레스 + 속치마 + 벨트 |
| `1` | 볼따구 머리 본체 + 앞머리 + 귀 + 액세서리 | 볼따구 머리 본체 + 앞머리 + 왕관/머리띠/뿔 |
| `2` | 앞왼팔 (소매 + 커프스 + 손) | 왼팔 (+ 코미 핑크 베개) |
| `3` | 앞오른팔 (소매 + 커프스 + 손) | 오른팔 (+ 버터 새총 / 에르핀 마법 지팡이) |
| `4` | 뒤왼다리 (흰 양말 + 구두) | 왼다리 (줄무늬 양말/부츠/붕대) |
| `5` | 뒤오른다리 | 오른다리 |
| `6` | 뒷머리 + 수녀 베일 (속도 기반 펄럭임) | 긴 뒷머리 / 에르핀 왕족 망토 (펄럭임) |
| `7` | 양옆 옆머리 2가닥 (찰랑임) | 좌측 귀 / 좌측 요정·드래곤 날개 / 좌 트윈테일 |
| `8` | 허리 좌/우 해골 가면 (흔들림) | 우측 귀 / 우측 요정·드래곤 날개 / 우 트윈테일 |
| `9` | *(미사용)* | 꼬리 (코미/버터/키디언 살랑임) |
| `10` | *(미사용)* | 허리 소품 (버터 강아지 가방 / 키디언 파우치) |
| `11` | *(미사용)* | 정수리 바보털(아호게) |

#### 3) 인스턴스 버퍼 레이아웃 (CPU → GPU 매 프레임 업로드)
매 프레임 CPU에서 계산하여 GPU Storage/Instance Buffer에 복사하는 데이터는 **참가자 1명당 80 bytes (20 floats)**에 불과하다.

```ts
// 참가자 1명당 GPU 인스턴스 패킹 구조 (총 20 floats = 80 bytes)
// 100명 = 8 KB / frame, 500명 = 40 KB / frame -> 전송 시간 < 0.05 ms
struct RacerInstanceData {
  // mat4 또는 Compact Transform (position + quaternion + scale)
  posX, posY, posZ, squash;          // vec4 (16B): 월드 위치 + 스쿼시 탄성
  quatX, quatY, quatZ, quatW;        // vec4 (16B): 트랙 기저(basis) + 공중회전/요각 통합 쿼터니언
  runPhase, speedRatio, animMode, exprIdx; // vec4 (16B): 애니메이션 위상, 속도비, 모드(0..5), 표정(0..3)
  accentR, accentG, accentB, flags;  // vec4 (16B): 고유 컬러 + 가시성/실격 플래그
  shadowY, shadowScale, shadowAlpha, avatarIdx; // vec4 (16B): 바닥 그림자 파라미터
}
```

#### 4) GPU 버텍스 셰이더(TSL / WGSL) 애니메이션 처리
- 버텍스 셰이더 내부에서 `runPhase`, `speedRatio`, `animMode`로부터 `_compute_biped_anim` / `render_speaki` / `_compute_wing_flap`의 삼각함수 관절 각도를 **GPU에서 직접 연산**한다.
- 변환 순서:
  1. `aPartId`에 해당하는 로컬 피벗(`aPivot`) 기준 회전 적용 (팔/다리/날개/꼬리/머리/베일)
  2. 계층 종속 파츠 처리 (예: 머리 하위 파츠인 베일/귀/트윈테일은 `headPivot` 회전 추가 적용)
  3. 루트 `bob_y`, `squash` 스케일, `body_roll`, `body_pitch` 적용
  4. 인스턴스 쿼터니언(`quat`) 회전 및 월드 위치(`pos`) 이동
- **효과**: CPU는 참가자별 4×4 행렬 60개를 곱하거나 Three.js `Object3D` 트리를 갱신할 필요가 전혀 없다! 500명이 달려도 CPU 렌더링 준비 시간은 **0.3ms 이하**로 유지된다.

#### 5) 프래그먼트 셰이더 및 조명 (파스텔 톤 100% 재현)
- 원본 OpenGL 조명(`GL_LIGHT0` 태양광 + `GL_LIGHT1` 파란 채움광 + `GL_LIGHT_MODEL_AMBIENT` + `GL_FOG` 선형 파스텔 하늘 안개)을 경량 **Custom Half-Lambert / Blinn-Phong TSL 셰이더**로 1:1 재현한다.
- 불필요한 PBR IBL/ShadowMap 고비용 연산 대신 원본과 동일한 **따뜻하고 화사한 트릭컬 파스텔 셰이딩 + 바닥 투영 디스크 그림자**를 사용하여 GPU 프래그먼트 부하를 최소화한다.
- **백페이스 컬링 최적화**: 닫힌 메시(머리, 몸통, 팔다리, 소품)는 `FrontSide` 컬링, 얇은 시트형 메시(베일, 장발, 망토, 드래곤 날개막)만 별도 `DoubleSide` 플래그 또는 양면 정점으로 처리하여 오버드로우를 줄인다.

#### 6) 얼굴 텍스처 아틀라스 (5종 × 4표정 = 20장)
- 초기화 시 OffscreenCanvas(2D Canvas API)로 원본의 `_create_*_face_surface(expr)` 20종을 그대로 프로시저럴 렌더링한다.
- 이를 **2048×1024 단일 텍스처 아틀라스 (4열 × 5행, 각 셀 512×256)** 또는 WebGPU `Texture2DArray` (20 layers, 512×256)로 1회 업로드한다.
- 셰이더에서 `aColorMask > 1.5`인 머리 정점에만 `avatarIdx`와 `exprIdx`에 대응하는 셀 UV를 샘플링하여 **표정 변경 시 드로우콜 증가 0건**을 보장한다.

---

### 3.3 100명+ 3D 빌보드 한글 이름표 최적화

#### 1) 단일 동적 아틀라스 패킹
- 레이스 시작 시 모든 참가자의 한글 이름표(둥근 다크 배경 + `accent_color` 테두리 + 흰색 Bold 한글 텍스트)를 **1~2장의 2048×2048 Canvas 아틀라스**에 Shelf-Packing 알고리즘으로 일괄 렌더링 후 GPU 텍스처로 1회 업로드한다.
  - 예: 이름표 평균 160×36px 기준, 2048×2048 아틀라스 1장에 **최대 ~650명** 수용 가능!
- 각 참가자의 `(u0, v0, uWidth, vHeight)` 및 월드 기준 폭/높이를 인스턴스 버퍼에 저장하고, 버텍스 셰이더에서 카메라의 `right`/`up` 벡터로 빌보드 확장하여 **단 1회의 Draw Call**로 전체 이름표를 렌더링한다.

#### 2) 100명+ 화면 혼잡 방지(Smart Nameplate LOD)
100명 이상의 이름표가 동시에 표시되면 화면이 가려지고 알파 블렌딩 오버드로우가 증가하므로, **3단계 표시 모드 (`[N]` 키 전환)**를 제공한다:
- **스마트 모드 (기본값, 30명 이상 자동 권장)**:
  - 카메라 절두체(Frustum) 내 참가자 중 우선순위 스코어 부여:
    1. 포커스 대상 / 골인 직전 주자 / 최근 2초 내 충돌·비행·당첨 이벤트 발생자 (항상 표시)
    2. 현재 상위권(Top `min(15, winner_count + 5)`) 및 카메라 근거리 주자 (우선 표시)
  - 동시 풀사이즈 이름표 상한선 적용(기본 최대 32~40개), 그 외 후미/원거리 참가자는 거리 기반 부드러운 알파 페이드아웃.
- **전체 표시 모드**: 모든 참가자 이름표 표시(거리 260m 이내, 원거리 자동 축소). 아틀라스 1 Draw Call이므로 성능 저하는 거의 없으며 필요 시 선택 가능.
- **숨김 모드**: 이름표 비표시 (캐릭터만 감상).

---

## 4. 100명~500명+ Zero-GC 물리 & 충돌 시뮬레이션 아키텍처

### 4.1 SoA (Structure of Arrays) 메모리 레이아웃
JavaScript 엔진(V8)에서 100~500명 대상 60Hz~240Hz(4배속 서브스텝) 시뮬레이션 시 **GC Pause(가비지 컬렉션 렉)를 0ms로 억제**하기 위해, 모든 시뮬레이션 데이터를 고정 길이 `TypedArray`로 관리한다.

```ts
export class RacerPool {
  readonly capacity: number;
  // 트랙 좌표 및 속도
  readonly s: Float32Array;
  readonly d: Float32Array;
  readonly h: Float32Array;
  readonly vs: Float32Array;
  readonly vd: Float32Array;
  readonly vh: Float32Array;

  // AI & 상태 타이머
  readonly baseSpeed: Float32Array;
  readonly speedMult: Float32Array;
  readonly multTimer: Float32Array;
  readonly targetD: Float32Array;
  readonly laneTimer: Float32Array;
  readonly runPhase: Float32Array;
  readonly bonkTimer: Float32Array;
  readonly recoverTimer: Float32Array;
  readonly carHitCooldown: Float32Array;
  readonly squash: Float32Array;

  // 상태 플래그 (Bitmask / Enum)
  readonly state: Uint8Array;        // 0:RUNNING, 1:FLYING, 2:RECOVERING, 3:FINISHED, 4:ELIMINATED
  readonly flags: Uint8Array;        // bit0: launchedByCar, bit1: boundaryChecked
  readonly avatarType: Uint8Array;   // 0..4

  // 공중 회전 & 월드 자유 물리 (x, y, z 인터리브)
  readonly rot: Float32Array;        // length = capacity * 3
  readonly spin: Float32Array;       // length = capacity * 3
  readonly worldPos: Float32Array;   // length = capacity * 3
  readonly worldVel: Float32Array;   // length = capacity * 3

  // 컬러 & 결과
  readonly accentColor: Float32Array; // length = capacity * 3
  readonly finishRank: Int32Array;
  readonly finishTime: Float32Array;
  readonly eliminatedTime: Float32Array;
}
```
- **Hot Loop 원칙**: `step(dt)` 내부에서 `new Array()`, `new Float32Array()`, `new THREE.Vector3()`, `.filter()`, `.map()`, `.sort()` 등 **힙 객체 생성 연산을 일절 금지**한다. 정렬용 인덱스 버퍼(`sortedIndices: Int32Array`)를 사전 할당해 재사용한다.

### 4.2 $O(N^2) \rightarrow O(N)$ 충돌 감지 (1D Sweep-and-Prune on `s`)
참가자들은 600m+ 길이의 1차원 트랙 진행축(`s`)을 따라 길게 분포한다.
1. `activeIndices: Int32Array`에 현재 `RUNNING`/`RECOVERING` 참가자 인덱스를 채운다.
2. 이전 프레임 순서를 유지한 상태에서 **Insertion Sort**로 `s` 기준 오름차순 정렬한다. (프레임 간 순위 역전이 국소적이므로 **거의 $O(N)$**)
3. 충돌 쌍 탐색:
   ```ts
   const maxDiameter = 2 * RACER_RADIUS; // 1.48m
   for (let i = 0; i < activeCount; i++) {
     const a = activeIndices[i];
     const sa = pool.s[a];
     for (let j = i + 1; j < activeCount; j++) {
       const b = activeIndices[j];
       const ds = pool.s[b] - sa;
       if (ds >= maxDiameter) break; // s축 기준 조기 탈출!
       // h, d 거리 검사 및 횡방향 탄성 충돌 해소 (원본 물리 수식 100% 동일)
     }
   }
   ```
4. **역주행 자동차 충돌 및 회피(Dodge) 가속**:
   - 자동차(`car.s`)와 참가자 비교 시에도 이미 `s`로 정렬된 `activeIndices`에서 이진 탐색(Binary Search)으로 `[car.s - 18, car.s + 4]` 구간만 스캔 → 자동차 1대당 검사 대상을 수백 명에서 **5~15명**으로 축소!

### 4.3 트랙 및 지형 고속 샘플링 ($O(1)$ Allocation-Free)
- `Track`의 `points`, `tangents`, `rights`, `ups`, `curvatures`를 연속 `Float32Array`로 저장한다.
- `track.sample(s, outPos, outTan, outRight, outUp)` 형태로 미리 할당된 스크래치 배열에 기록한다.
- 100명+ 참가자 시 매 프레임 중복 호출을 피하기 위해, 시뮬레이션 완료 시점의 `(pos, tangent, right, up)`을 캐시하여 GPU 인스턴스 패킹 시 재활용한다.

### 4.4 고정 타임스텝(Fixed Timestep) & 배속 안정성
- 모니터 주사율(60Hz / 120Hz / 144Hz / 240Hz)에 무관한 동일한 물리 거동을 위해 `FIXED_DT = 1 / 60` 누적기(Accumulator) 방식 적용.
- `1x / 2x / 4x` 배속 지원, 프레임당 최대 시뮬레이션 서브스텝은 8회로 제한(Spiral of Death 방지).
- 500명~1,000명+ 초고밀도 시나리오 대비: `SimulationEngine`을 DOM/Three.js와 완전히 분리된 순수 TypeScript 모듈로 설계하여, 필요 시 즉시 **Web Worker (`postMessage` Transferable `ArrayBuffer` 더블 버퍼링)**로 오프로드할 수 있는 구조로 유지한다.

---

## 5. 100명+ 대규모 레이스 대응 게임플레이 & 밸런스 보완

원본 코드의 물리/규칙(플레이어 충돌 옆 튕김, 역주행 차 피격 원거리 비행, 경계 50% 복귀/50% 이탈 실격, 1분 완주 트랙)을 100% 계승하되, **100명 이상에서 드러나는 원본의 구조적 한계**를 아래처럼 보완한다.

### 5.1 출발 그리드 겹침 방지 및 동적 트랙 폭
- **출발선 후방 런업(Run-up) 연장**:
  - 원본은 `s = max(0.5, 4.5 - row * 1.9)` 때문에 22명부터 `s = 0.5`에 겹쳐 스폰됨.
  - 개선: 트랙 시작점 앞쪽(`-gridLength ~ 0`)에 직선 평탄 출발 그리드 구간을 참가자 수에 맞춰 자동 연장한다.
  - 열 수(`cols`)는 트랙 폭에 따라 자동 계산: `cols = Math.max(4, Math.floor((halfWidth * 2 - 2.2) / 1.85))`.
  - 예: 100명 + `halfWidth = 10.5m` → 10열 × 10행(간격 1.85m), 그리드 총 길이 약 18.5m로 **0% 겹침** 보장!
- **트랙 폭 자동 스케일링 옵션** (설정 UI 제공):
  - `자동(권장)`: ≤24명 `7.6m`(원본 동일), 25~60명 `9.2m`, 61~150명 `11.0m`, 151명+ `13.0m`.
  - 수동 선택: `표준 (7.6m)` / `넓음 (10.5m)` / `광폭 (13.0m)`.
  - 트랙 폭 변경 시 `_smooth_track_points`의 최소 곡률 반경 `min_radius = half_width + curb_width + 3.2`가 자동 연동되어 급커브 안쪽 겹침을 원천 차단한다.

### 5.2 대규모 파티클 & 사운드 스로틀링
- **파티클 고정 링 버퍼 (Ring Buffer)**:
  - 최대 2,048개 고정 `Float32Array` 풀 운영. 100명이 한꺼번에 부딪혀도 메모리 할당 0회, 오래된 파티클부터 덮어쓰기(O(1)).
- **오디오 보이스 풀링 & 클리핑 방지 (Web Audio API)**:
  - `DynamicsCompressorNode`를 마스터 버스에 연결하여 다중 효과음 중첩 시 피크 왜곡 방지.
  - `ppyong` 충돌음: 최소 재생 간격 **45ms 쿨다운** + 최대 동시 재생 **6보이스** 제한(100명 군집이 자동차에 쓸릴 때 귀가 아픈 사운드 폭탄 방지).
  - `honk` 경적음: 자동차 스폰 시 1회 재생 (최소 300ms 쿨다운).
  - `bgm.mp3`: `public/assets/bgm.mp3` 로드, 루프 재생, 볼륨 22% 기본값, 일시정지/음소거 연동.

---

## 6. 기능 포팅 체크리스트 (원본 100% 패리티 + 웹 특화 기능)

### 6.1 트랙 & 배경
- [x] 시드 기반 랜덤 19제어점 + 급커브 3구간 Centripetal Catmull-Rom($\alpha=0.5$) 스플라인
- [x] 호길이 균일 리샘플링($ds=0.70$), 고도 가우시안 스무딩, 곡률 제한 반복 스무딩($R_{\min}$ 보장)
- [x] 구릉 초원 높이맵 그리드 + 트랙 직하 안전 클램프(-1.25m) + 3단 곡선 잔디 제방 + 시작/끝 단면 마감
- [x] 체크무늬 출발/결승선, 중앙 노란 점선, 주황/흰 입체 연석, 경계 레일 포스트 & 연속 레일 바, 출발/결승 아치 게이트
- [x] 지형 높이에 정확히 안착하는 3D 호박 & 둥근 나무 장식 (Instanced 렌더링)

### 6.2 5종 아바타 & 애니메이션
- [x] 5종 3D 치비 모델 100% 원형 고증 (`speaki`, `komi`, `butter`, `erpin`, `kidian`)
- [x] 각 4종 프로시저럴 512×256 얼굴 표정 (`normal`, `bonk`, `flying`, `winner`)
- [x] 각 6종 상태 애니메이션 (`countdown`, `running`, `bonk`, `flying`, `recovering`, `winner`) + `squash` 탄성
- [x] 참가자 고유 `accent_color` 포인트 + 바닥 높이 연동 그림자

### 6.3 카메라 & 자동 중계 디렉터
- [x] 5가지 카메라 모드: `auto`(자동 중계), `follow`(선두 추적), `broadcast`(중계 사선), `racer`(참가자 집중), `overview`(전체 조감도)
- [x] 자동 중계 시퀀스: 출발 그리드 인트로 → 스타트 대열 → 중반 헬리캠 → 5.5초 교차 샷(추격자/전면 무리/측면 배틀) → 역주행 대치 액션 샷 → 골인 직전(48m/20m) 포커스 → 우승 세리머니
- [x] 마우스 좌드래그 오빗(`orbit_yaw`, `orbit_pitch`), 마우스 휠 줌(`zoom_dist`), 충돌 `camera_shake`

### 6.4 UI / UX & 단축키 (웹 환경 강화)
- [x] **설정 런처 (HTML 모달/페이지)**:
  - 참가자 명단 입력(줄바꿈/쉼표 구분, 실시간 인원 카운트)
  - `.txt` / `.csv` 파일 불러오기 + **드래그 앤 드롭** 지원
  - 빠른 샘플 버튼: `12명` / `24명` / **`100명`** / **`250명`** / **`500명`** / `비우기`
  - 선착순 당첨 인원 `n` (1 ~ 참가자 수, 원본 100 상한 해제), 예상 완주 시간(30~120초), 역주행 빈도(`적음`/`보통`/`많음`), 아바타 모드(`랜덤 혼합`/5종 개별)
  - **웹 성능/대규모 옵션**: 트랙 폭(`자동`/`표준`/`광폭`), 이름표 표시(`스마트`/`전체`/`숨김`), 그래픽 품질(`최고`/`균형`/`성능`), FPS & DrawCall 모니터 토글
- [x] **실시간 2D HUD (DOM + 미니 진행 바 Canvas)**:
  - 좌상단: 경과 시간, 당첨/생존/실격 카운트, 카메라 상태, 배속, 미니 트랙 진행 바(100명+ 고성능 캔버스 렌더)
  - 우상단: 실시간 순위표 (Top 10 + 스크롤/검색으로 특정 참가자 클릭 시 즉시 `racer` 카메라 포커싱!)
  - 중앙 상단: 카운트다운(`3, 2, 1, GO!!`), 역주행 경고 점멸 배너, 골인 직전 포커스 배너, 당첨 축하 배너
  - 우하단: 실시간 이벤트 로그 (최근 5건)
  - 하단: 단축키 안내 바 + 클릭 가능한 퀵 컨트롤 버튼(모바일/마우스 사용자 대응)
- [x] **최종 결과 모달**:
  - 당첨자 전체 스크롤 리스트 + 실격자 요약 + **결과 클립보드 복사 / CSV 다운로드** + `[R] 바로 재추첨` / `[ESC] 설정 화면`
- [x] **원본 단축키 100% 호환**:
  - `C`(카메라 전환), `Tab`/`←`/`→`(참가자 전환), `Space`(일시정지), `1`/`2`/`3`(1x/2x/4x 배속), `H`(HUD 토글), `N`(이름표 LOD 토글), `M`(음소거), `-`/`+`/`[`/`]`(BGM 볼륨), `R`(재추첨), `ESC`(설정), `Enter`(종료 후 설정)

---

## 7. 타겟 프로젝트 디렉토리 구조 (`C:\Users\pache\Desktop\raceraffleweb`)

```text
C:\Users\pache\Desktop\raceraffleweb\
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── SPEC.md                          # 본 명세서
├── public/
│   └── assets/
│       └── bgm.mp3                  # 원본 raceraffle/bgm.mp3 복사
└── src/
    ├── main.ts                      # 엔트리 포인트, WebGPU 초기화 & 앱 수명주기
    ├── types.ts                     # RaceConfig, 카메라 모드, 상태 Enum 정의
    ├── core/
    │   ├── math.ts                  # 결정론적 PRNG(Mulberry32), 벡터/쿼터니언 유틸 (Zero-GC)
    │   ├── track.ts                 # Catmull-Rom 스플라인, 곡률 스무딩, 높이맵, 장식 생성
    │   ├── racerPool.ts             # SoA TypedArray 참가자 풀 & 출발 그리드 배치
    │   ├── particlePool.ts          # 링 버퍼 파티클 풀 (2,048개)
    │   └── simulation.ts            # 고정 타임스텝 물리, 1D Sweep-and-Prune 충돌, 역주행 차, 50% 실격
    ├── avatars/
    │   ├── primitives.ts            # 구/원뿔대/박스/파라메트릭 서피스 지오메트리 빌더 (PartID 태깅)
    │   ├── faceAtlas.ts             # 5종×4표정 프로시저럴 2D Canvas 텍스처 아틀라스 생성기
    │   ├── geometries.ts            # speaki/komi/butter/erpin/kidian 5종 통합 메시 베이커
    │   └── avatarShader.ts          # TSL(WGSL) GPU 프로시저럴 관절 리깅 & 파스텔 셰이더
    ├── render/
    │   ├── webgpuApp.ts             # Three.js WebGPURenderer 셋업, WebGL2 폴백, Device Lost 복구
    │   ├── trackRenderer.ts         # 정적 트랙/초원/제방/게이트 + Instanced 장식/포스트 렌더러
    │   ├── avatarRenderer.ts        # 5종 InstancedMesh + 인스턴스 버퍼 업로더 + 통합 그림자
    │   ├── carRenderer.ts           # 역주행 자동차 Instanced 렌더러 (바퀴/경광등/헤드라이트 콘)
    │   ├── nameplateRenderer.ts     # 동적 한글 이름표 아틀라스 패커 + 1-DrawCall 빌보드 + 스마트 LOD
    │   ├── particleRenderer.ts      # Instanced 파티클 렌더러
    │   └── cameraDirector.ts        # 5모드 카메라 & 자동 중계 디렉터
    ├── audio/
    │   └── soundManager.ts          # Web Audio API BGM + 절차적 효과음 합성(ppyong/honk/buzzer) + 보이스 풀링
    └── ui/
        ├── SetupModal.ts            # 추첨 설정 UI (파일 드롭, 샘플 12~500명, 옵션)
        ├── HudOverlay.ts            # DOM HUD + 15Hz 스로틀링 브릿지 + 미니 진행 바 Canvas
        ├── FinishModal.ts           # 최종 결과 스크롤 모달 + 복사/CSV 내보내기
        └── styles.css               # 트릭컬 다크퍼플/호박골드 테마 스타일
```

---

## 8. 성능 목표(KPI) 및 벤치마크 검증 계획

### 8.1 목표 성능 지표 (Chromium WebGPU, 중급 내장/외장 GPU @ 1080p~1440p 기준)

| 참가자 수 | 목표 FPS | CPU Sim (1x) | CPU Render Prep | GPU Frame Time | Draw Calls | JS GC 스파이크 |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **100명** | **60 ~ 120 FPS** | < 0.3 ms | < 0.4 ms | < 4.0 ms | ≤ 25 | 0 ms |
| **250명** | **60 FPS 고정** | < 0.7 ms | < 0.8 ms | < 6.5 ms | ≤ 25 | 0 ms |
| **500명** | **60 FPS 안정** | < 1.5 ms | < 1.5 ms | < 10.0 ms | ≤ 25 | 0 ms |

### 8.2 검증 체크리스트 (구현 후 필수 테스트)
1. **Chromium WebGPU 활성 확인**: `chrome://gpu` 및 앱 내 HUD 배지에서 `WebGPU` 백엔드 정상 활성화 확인 (및 강제 WebGL2 폴백 동작 확인).
2. **스트레스 벤치마크**: 샘플 `100명` / `250명` / `500명` + `역주행 많음` + `4x 배속` + `전체 조감도(overview)` 최악 시야 조건에서 1% Low FPS ≥ 55fps 유지 확인.
3. **메모리 프로파일링**: Chrome DevTools `Performance` & `Memory` 탭에서 60초 완주 동안 Sawtooth GC 스파이크 부재 및 재추첨(`[R]`) 10회 반복 시 GPU 텍스처/버퍼 메모리 누수(`dispose()` 누락) 0건 확인.
4. **기능 패리티 확인**:
   - 5종 아바타 외형 및 4종 표정/6종 애니메이션이 원본 피규어 고증과 일치하는지 확인.
   - 역주행 차 피격 시 50% 트랙 복귀 / 50% 트랙 이탈 실격 통계 검증(100명 테스트 시 ~50:50 수렴).
   - 출발선 100명 그리드 비겹침 및 한글 이름표/BGM/효과음 정상 동작 확인.

---

## 9. 단계별 구현 마일스톤

1. **Phase 1 — 프로젝트 스캐폴딩 & 시뮬레이션 코어**: Vite + TS + Three.js WebGPU 셋업, `Track`, `RacerPool`(SoA), `Simulation`(1D SAP 충돌 + 런업 그리드 + 50% 실격) 이식 및 단위 테스트.
2. **Phase 2 — 정적 월드 & 카메라/오디오**: 트랙/초원/제방/게이트/Instanced 장식 렌더링, `CameraDirector`(5모드 + 자동 중계), `SoundManager`(Web Audio + `bgm.mp3`).
3. **Phase 3 — 5종 아바타 GPU 인스턴싱 & TSL 리깅**: 5종 아바타 정적 메시 베이킹 + 20종 얼굴 아틀라스 + TSL GPU 관절 애니메이션 셰이더 + 역주행 자동차 & 파티클.
4. **Phase 4 — 3D 이름표 아틀라스 & 웹 UI**: 동적 한글 이름표 아틀라스(1 DrawCall + 스마트 LOD), 설정 런처 UI, DOM HUD + 미니 진행 바, 결과 모달(복사/CSV).
5. **Phase 5 — 100명~500명 Chromium WebGPU 프로파일링 & 튜닝**: 프레임 타임/드로우콜/GC 측정, 셰이더 워밍업 및 품질 프리셋 최종 조율.
