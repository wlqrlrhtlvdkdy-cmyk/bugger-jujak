import { isRecordingSupported } from '../recording/raceRecorder';
import {
  AvatarMode,
  CarFrequency,
  DEFAULT_PARTICIPANTS,
  NameplateMode,
  QualityPreset,
  RaceConfig,
  TargetFps,
} from '../types';
import { ArcaImportModal } from './ArcaImportModal';

export function parseParticipantText(raw: string): string[] {
  const items: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    for (const part of line.split(',')) {
      const name = part.trim();
      if (name.length > 0) items.push(name);
    }
  }
  return items;
}

export class SetupModal {
  private readonly container: HTMLElement;
  private readonly arcaModal: ArcaImportModal;
  private overlay: HTMLDivElement | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.arcaModal = new ArcaImportModal(container);
  }

  show(
    prevConfig: RaceConfig | null,
    backendName: 'WebGPU' | 'WebGL2',
    onStart: (config: RaceConfig) => void,
    importNotice?: string | null,
    onOpenHistory?: () => void,
  ): void {
    this.hide();

    const initNames = prevConfig ? prevConfig.participants : DEFAULT_PARTICIPANTS;
    const initWinners = prevConfig ? prevConfig.winnerCount : 3;
    const initDuration = prevConfig ? Math.round(prevConfig.targetDuration) : 60;
    const initCar = prevConfig ? prevConfig.carFrequency : 'normal';
    const initAvatar = prevConfig ? prevConfig.avatarMode : 'mix';
    const initLabel = prevConfig ? prevConfig.nameplateMode : 'all';
    const initQuality = prevConfig ? prevConfig.qualityPreset : 'high';
    const initFps: TargetFps = prevConfig ? prevConfig.targetFps : 60;
    const recSupported = isRecordingSupported();
    const initRecord = recSupported && prevConfig ? prevConfig.recordVideo : false;

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="setup-card">
        <div class="setup-header">
          <div class="setup-header-spacer" aria-hidden="true"></div>
          <h1>버거주작기</h1>
          <button type="button" class="sub-btn history-header-btn" id="btn-open-history">📜 추첨 히스토리</button>
        </div>

        <div class="setup-body">
          <div class="setup-col-participants">
            <div class="field-head">
              <span>참가자 목록 (줄바꿈·쉼표 구분)</span>
              <span class="count-pill" id="setup-count">총 ${initNames.length}명</span>
            </div>
            <textarea id="setup-names" class="participants-textarea" spellcheck="false"></textarea>

            <div class="btn-strip">
              <div class="sample-fill-wrap">
                <input id="sample-n" class="num-input sample-num-input" type="number" inputmode="numeric" min="2" max="1000" value="100" />
                <button type="button" class="sub-btn highlight" id="btn-fill-n">명 채우기</button>
              </div>
              <button type="button" class="sub-btn" id="btn-clear">비우기</button>
              <button type="button" class="sub-btn arca-btn" id="btn-arca-import">💬 댓글 불러오기</button>
            </div>
          </div>

          <div class="setup-col-options">
            <div class="opt-grid">
              <div class="opt-pair">
                <div class="opt-row gold">
                  <label for="opt-winners">🏆 당첨 인원 (n명)</label>
                  <input id="opt-winners" class="num-input" type="number" inputmode="numeric" min="1" max="500" value="${initWinners}" />
                </div>

                <div class="opt-row">
                  <label for="opt-duration">⏱️ 완주 길이 (초)</label>
                  <input id="opt-duration" class="num-input" type="number" inputmode="numeric" min="30" max="120" step="5" value="${initDuration}" />
                </div>
              </div>

              <div class="opt-row">
                <label>🚗 역주행 자동차 빈도</label>
                <div class="radio-group">
                  ${(['low', 'normal', 'high'] as CarFrequency[]).map((v) => {
                    const lbl = v === 'low' ? '적음' : v === 'normal' ? '보통' : '많음';
                    return `<label class="radio-chip"><input type="radio" name="opt-car" value="${v}" ${initCar === v ? 'checked' : ''} />${lbl}</label>`;
                  }).join('')}
                </div>
              </div>

              <div class="opt-row opt-stack">
                <label>🎭 참가자 아바타</label>
                <div class="radio-group">
                  ${([
                    ['mix', '랜덤 혼합'],
                    ['speaki', '스피키'],
                    ['komi', '코미'],
                    ['butter', '버터'],
                    ['erpin', '에르핀'],
                    ['kidian', '키디언'],
                    ['doro', '도로롱'],
                  ] as Array<[AvatarMode, string]>).map(([v, lbl]) =>
                    `<label class="radio-chip"><input type="radio" name="opt-avatar" value="${v}" ${initAvatar === v ? 'checked' : ''} />${lbl}</label>`
                  ).join('')}
                </div>
              </div>

              <div class="opt-row">
                <label for="opt-labels">🏷️ 3D 이름표 표시 (LOD)</label>
                <select id="opt-labels" class="sel-input">
                  <option value="all" ${initLabel === 'all' ? 'selected' : ''}>전체 표시</option>
                  <option value="smart" ${initLabel === 'smart' ? 'selected' : ''}>스마트 LOD (100명+ 권장)</option>
                  <option value="hidden" ${initLabel === 'hidden' ? 'selected' : ''}>숨김</option>
                </select>
              </div>

              <div class="opt-row">
                <label for="opt-quality">⚙️ 그래픽 품질 · 목표 FPS</label>
                <div class="opt-select-pair">
                  <select id="opt-quality" class="sel-input">
                    <option value="high" ${initQuality === 'high' ? 'selected' : ''}>720p 선명 (1.25x)</option>
                    <option value="balanced" ${initQuality === 'balanced' ? 'selected' : ''}>720p 1:1</option>
                    <option value="performance" ${initQuality === 'performance' ? 'selected' : ''}>540p (초저부하)</option>
                  </select>
                  <select id="opt-fps" class="sel-input">
                    <option value="60" ${initFps === 60 ? 'selected' : ''}>60 FPS</option>
                    <option value="30" ${initFps === 30 ? 'selected' : ''}>30 FPS</option>
                  </select>
                </div>
              </div>

              <div class="opt-row">
                <label for="opt-record">🎥 추첨 화면 자동 녹화</label>
                <label class="toggle-chip${recSupported ? '' : ' disabled'}">
                  <input id="opt-record" type="checkbox" ${initRecord ? 'checked' : ''} ${recSupported ? '' : 'disabled'} />
                  <span>${recSupported ? '시작 ~ 종료 후 10초 자동 저장' : '이 브라우저 미지원'}</span>
                </label>
              </div>
            </div>
          </div>
        </div>

        <div class="setup-footer">
          <button type="button" class="start-btn" id="btn-start">버거주작 시작!</button>
          <div class="backend-note">
            <span>렌더링 백엔드: <span class="badge-gpu ${backendName === 'WebGPU' ? 'webgpu' : 'webgl2'}">${backendName}</span></span>
          </div>
        </div>
      </div>
    `;

    this.container.appendChild(backdrop);
    this.overlay = backdrop;

    const textarea = backdrop.querySelector<HTMLTextAreaElement>('#setup-names')!;
    const countEl = backdrop.querySelector<HTMLSpanElement>('#setup-count')!;
    const startBtn = backdrop.querySelector<HTMLButtonElement>('#btn-start')!;

    textarea.value = initNames.join('\n');

    const updateCount = (extraNote?: string) => {
      const n = parseParticipantText(textarea.value).length;
      countEl.textContent = extraNote ? `총 ${n}명 · ${extraNote}` : `총 ${n}명`;
    };
    if (importNotice) {
      updateCount(importNotice);
    }
    textarea.addEventListener('input', () => updateCount());

    backdrop.querySelector('#btn-arca-import')!.addEventListener('click', () => {
      this.arcaModal.show();
    });

    backdrop.querySelector('#btn-open-history')!.addEventListener('click', () => {
      onOpenHistory?.();
    });

    const sampleInput = backdrop.querySelector<HTMLInputElement>('#sample-n')!;
    const fillCustomSample = () => {
      const cnt = Math.max(2, Math.min(1000, Math.floor(Number(sampleInput.value) || 2)));
      sampleInput.value = String(cnt);
      const pad = cnt >= 100 ? 3 : 2;
      const arr: string[] = [];
      for (let i = 1; i <= cnt; i++) {
        arr.push(`참가자_${String(i).padStart(pad, '0')}`);
      }
      textarea.value = arr.join('\n');
      updateCount();
    };
    backdrop.querySelector('#btn-fill-n')!.addEventListener('click', fillCustomSample);
    sampleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        fillCustomSample();
      }
    });

    backdrop.querySelector('#btn-clear')!.addEventListener('click', () => {
      textarea.value = '';
      updateCount();
    });

    startBtn.addEventListener('click', () => {
      const names = parseParticipantText(textarea.value);
      if (names.length < 2) {
        alert('최소 2명 이상의 참가자를 입력해 주세요!');
        return;
      }
      const rawWin = Number(backdrop.querySelector<HTMLInputElement>('#opt-winners')!.value) || 1;
      const rawDur = Number(backdrop.querySelector<HTMLInputElement>('#opt-duration')!.value) || 60;
      const carFreq = (backdrop.querySelector<HTMLInputElement>('input[name="opt-car"]:checked')?.value || 'normal') as CarFrequency;
      const avMode = (backdrop.querySelector<HTMLInputElement>('input[name="opt-avatar"]:checked')?.value || 'mix') as AvatarMode;
      const nameplateMode = backdrop.querySelector<HTMLSelectElement>('#opt-labels')!.value as NameplateMode;
      const qualityPreset = backdrop.querySelector<HTMLSelectElement>('#opt-quality')!.value as QualityPreset;
      const targetFps: TargetFps = Number(backdrop.querySelector<HTMLSelectElement>('#opt-fps')!.value) === 60 ? 60 : 30;
      const recordVideo = Boolean(backdrop.querySelector<HTMLInputElement>('#opt-record')?.checked);

      const config: RaceConfig = {
        participants: names,
        winnerCount: Math.max(1, Math.min(rawWin, names.length)),
        targetDuration: Math.max(30, Math.min(120, rawDur)),
        carFrequency: carFreq,
        avatarMode: avMode,
        nameplateMode,
        qualityPreset,
        targetFps,
        recordVideo,
      };

      startBtn.disabled = true;
      startBtn.textContent = '⏳ 트랙 및 WebGPU 파이프라인 준비 중...';
      onStart(config);
    });
  }

  hide(): void {
    this.arcaModal.hide();
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
  }
}
