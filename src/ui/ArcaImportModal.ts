import { buildArcaBookmarkletCode } from '../utils/arcaCommentParser';

export class ArcaImportModal {
  private readonly container: HTMLElement;
  private overlay: HTMLDivElement | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  get isOpen(): boolean {
    return this.overlay !== null;
  }

  show(): void {
    this.hide();

    const appBaseUrl = `${window.location.origin}${window.location.pathname}`;
    const bookmarkletHref = buildArcaBookmarkletCode(appBaseUrl);

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop arca-modal-backdrop';
    backdrop.innerHTML = `
      <div class="arca-card">
        <div class="arca-header">
          <div class="arca-title">💬 아카라이브(arca.live) 댓글 작성자 불러오기</div>
          <button type="button" class="arca-close-btn" id="arca-close" aria-label="닫기">✕</button>
        </div>

        <div class="arca-body">
          <div class="arca-pane">
            <div class="arca-info-box">
              아래 <b>북마클릿</b>을 즐겨찾기에 한 번만 등록해 두면, 아카라이브 게시글에서 클릭 한 번으로
              <b>전체 댓글 페이지</b>의 작성자(<b>고정닉</b>은 닉네임, <b>반고닉</b>은 <code>닉네임#일련번호</code>, 중복·글쓴이 자동 제외)를 수집해 버거주작기 참가자 목록에 바로 채워줍니다.
            </div>

            <div class="bookmarklet-box">
              <a class="bookmarklet-pill" id="arca-bm-link" href="#">📌 아카 댓글 불러오기</a>
              <button type="button" class="sub-btn" id="arca-bm-copy">📋 코드 복사</button>
            </div>

            <ol class="arca-steps">
              <li><b>PC</b>: 위의 <b>📌 아카 댓글 불러오기</b> 버튼을 브라우저 북마크바로 드래그하세요.</li>
              <li><b>모바일</b>: <b>코드 복사</b> 후 브라우저 북마크를 아무 페이지나 저장 → 주소(URL)를 복사한 코드로 수정하세요.</li>
              <li>추첨할 <code>arca.live</code> 게시글을 열고 해당 북마크를 클릭하면 자동으로 참가자 목록에 채워집니다!</li>
            </ol>

            <div class="arca-url-helper">
              <label for="arca-open-url">🔗 게시글 바로 열기 (선택)</label>
              <div class="arca-url-row">
                <input id="arca-open-url" class="arca-text-input" type="url" placeholder="https://arca.live/b/채널/글번호" />
                <button type="button" class="sub-btn highlight" id="arca-btn-open">새 탭 열기</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.container.appendChild(backdrop);
    this.overlay = backdrop;

    const bmLink = backdrop.querySelector<HTMLAnchorElement>('#arca-bm-link')!;
    bmLink.setAttribute('href', bookmarkletHref);
    bmLink.addEventListener('click', (e) => {
      e.preventDefault();
      alert('이 버튼은 클릭하는 용도가 아니라 브라우저 북마크바로 드래그해서 등록한 뒤, arca.live 게시글에서 클릭해 사용하세요!');
    });

    const bmCopyBtn = backdrop.querySelector<HTMLButtonElement>('#arca-bm-copy')!;
    bmCopyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(bookmarkletHref);
        bmCopyBtn.textContent = '✅ 복사됨!';
        setTimeout(() => { bmCopyBtn.textContent = '📋 코드 복사'; }, 1600);
      } catch {
        prompt('아래 북마클릿 코드를 전체 복사해 북마크 URL로 저장하세요:', bookmarkletHref);
      }
    });

    const close = () => this.hide();
    backdrop.querySelector('#arca-close')!.addEventListener('click', close);
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });

    const urlInput = backdrop.querySelector<HTMLInputElement>('#arca-open-url')!;
    const openUrl = () => {
      const raw = urlInput.value.trim();
      if (!raw) {
        alert('열어볼 arca.live 게시글 주소를 입력해 주세요.');
        return;
      }
      try {
        const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        const parsed = new URL(normalized);
        if (!parsed.hostname.endsWith('arca.live')) {
          alert('arca.live 도메인 주소만 열 수 있습니다.');
          return;
        }
        window.open(parsed.toString(), '_blank', 'noopener,noreferrer');
      } catch {
        alert('올바른 URL 형식이 아닙니다.');
      }
    };
    backdrop.querySelector('#arca-btn-open')!.addEventListener('click', openUrl);
    urlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        openUrl();
      }
    });
  }

  hide(): void {
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
  }
}
