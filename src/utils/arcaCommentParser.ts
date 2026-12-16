export type ArcaUserKind = 'fixed' | 'semi' | 'guest';

export interface ArcaCommentAuthor {
  name: string;
  kind: ArcaUserKind;
}

export interface ArcaParseOptions {
  dedupe: boolean;
  excludeArticleAuthor: boolean;
  excludeGuests: boolean;
}

export interface ArcaParseResult {
  authors: ArcaCommentAuthor[];
  names: string[];
  articleAuthor: string | null;
  articleTitle: string | null;
  totalCommentCount: number;
  fixedCount: number;
  semiCount: number;
  guestCount: number;
  excludedAuthorCount: number;
  duplicateCount: number;
}

export interface ArcaHashPayload {
  title?: string;
  articleAuthor?: string | null;
  authors: Array<[string, 'f' | 's' | 'g']>;
}

const DEFAULT_PARSE_OPTIONS: ArcaParseOptions = {
  dedupe: true,
  excludeArticleAuthor: true,
  excludeGuests: false,
};

export function filterArcaAuthors(
  rawAuthors: ArcaCommentAuthor[],
  articleAuthor: string | null,
  articleTitle: string | null,
  options: Partial<ArcaParseOptions> = {},
): ArcaParseResult {
  const opts: ArcaParseOptions = { ...DEFAULT_PARSE_OPTIONS, ...options };
  const seen = new Set<string>();
  const authors: ArcaCommentAuthor[] = [];

  let fixedCount = 0;
  let semiCount = 0;
  let guestCount = 0;
  let excludedAuthorCount = 0;
  let duplicateCount = 0;

  for (const item of rawAuthors) {
    if (opts.excludeArticleAuthor && articleAuthor && item.name === articleAuthor) {
      excludedAuthorCount++;
      continue;
    }
    if (opts.excludeGuests && item.kind === 'guest') {
      continue;
    }
    if (opts.dedupe) {
      if (seen.has(item.name)) {
        duplicateCount++;
        continue;
      }
      seen.add(item.name);
    }
    authors.push(item);
    if (item.kind === 'fixed') fixedCount++;
    else if (item.kind === 'semi') semiCount++;
    else guestCount++;
  }

  return {
    authors,
    names: authors.map((a) => a.name),
    articleAuthor,
    articleTitle,
    totalCommentCount: rawAuthors.length,
    fixedCount,
    semiCount,
    guestCount,
    excludedAuthorCount,
    duplicateCount,
  };
}

/**
 * Base64URL UTF-8 디코딩 (북마클릿 -> 버거주작기 URL 해시 전달 수신용)
 */
export function decodeArcaHashPayload(hash: string): ArcaHashPayload | null {
  const prefix = '#arca=';
  if (!hash.startsWith(prefix)) return null;
  try {
    const b64url = hash.slice(prefix.length);
    const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const jsonStr = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(jsonStr) as ArcaHashPayload;
    if (!parsed || !Array.isArray(parsed.authors)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function payloadToAuthors(payload: ArcaHashPayload): ArcaCommentAuthor[] {
  const res: ArcaCommentAuthor[] = [];
  for (const entry of payload.authors) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
    const name = entry[0].trim();
    if (!name) continue;
    const code = entry[1];
    const kind: ArcaUserKind = code === 'f' ? 'fixed' : code === 's' ? 'semi' : 'guest';
    res.push({ name, kind });
  }
  return res;
}

/**
 * 아카라이브 게시글 페이지에서 실행할 원클릭 북마클릿 URL 생성
 * - 공백/한글을 표준 URI 인코딩(encodeURIComponent)하여 삼성 인터넷·모바일 브라우저에서도
 *   북마크 URL 저장 시 공백 오류가 발생하지 않도록 처리
 */
export function buildArcaBookmarkletCode(targetAppUrl: string): string {
  const safeTarget = targetAppUrl.split('#')[0].split('?')[0];
  const fnBody = `(async()=>{if(!location.hostname.includes('arca.live')){alert('arca.live 게시글에서 실행하세요');return;}const D=s=>{try{return decodeURIComponent(s)}catch{return s}};const ex=u=>{const a=u.querySelector('a[href*="/u/@"],a[data-filter]'),f=(a||u.querySelector('[data-filter]'))?.getAttribute('data-filter')?.trim()||'',h=a?.getAttribute('href')||'',F=!!u.querySelector('.bi-check-circle-fill,.user-fixed,[title="고정닉"],[title="매니저"]'),S=!!u.querySelector('.bi-person-fill,[title="계정"]'),sm=h.match(/\\/u\\/@([^/?#]+)\\/(\\d+)/);if(sm)return[D(sm[1]).trim()+'#'+sm[2],'s'];if((S||/^.+#\\d+$/.test(f))&&f)return[f,'s'];if(F){if(f)return[f,'f'];const fm=h.match(/\\/u\\/@([^/?#]+)/);if(fm)return[D(fm[1]).trim(),'f']}if(f){const gm=f.match(/^(.+),(\\d{1,3}\\.\\d{1,3}(?:\\.\\d{1,3}\\.\\d{1,3})?)$/);return[gm?gm[1].trim()+'('+gm[2]+')':f,F?'f':S?'s':'g']}const c=u.cloneNode(true);c.querySelectorAll('.memo,.user-icon,.zero-at-one-space').forEach(e=>e.remove());const t=(c.textContent||'').replace(/\\s+/g,' ').trim();return t?[t,F?'f':S?'s':'g']:null};const cd=d=>{const r=d.querySelector('#comment .list-area,.article-comment .list-area,#comment,.article-comment'),o=[];if(!r)return o;r.querySelectorAll('.comment-item').forEach(it=>{if(it.classList.contains('deleted'))return;const ui=it.querySelector('.info-row .user-info')||it.querySelector('.user-info'),v=ui&&ex(ui);if(v&&v[0])o.push(v)});return o};const hu=document.querySelector('.article-head .member-info .user-info'),aa=hu&&ex(hu)?.[0]||null,cu=new URL(location.href),cc=Number(cu.searchParams.get('cp')||'1')||1;let mc=cc;document.querySelectorAll('#comment .pagination a[href],.article-comment .pagination a[href]').forEach(a=>{try{const cp=Number(new URL(a.getAttribute('href'),location.origin).searchParams.get('cp')||'1');if(cp>mc&&cp<=30)mc=cp}catch{}});const all=[];for(let cp=1;cp<=mc;cp++){if(cp===cc)all.push(...cd(document));else{const u=new URL(location.href);u.searchParams.set('cp',String(cp));u.hash='';try{const r=await fetch(u.toString(),{credentials:'include'});if(r.ok)all.push(...cd(new DOMParser().parseFromString(await r.text(),'text/html')))}catch{}}}if(!all.length){alert('댓글 작성자를 찾지 못했습니다');return;}const uq=[],sn=new Set();for(const [n] of all){if(aa&&n===aa)continue;if(!sn.has(n)){sn.add(n);uq.push(n)}}try{await navigator.clipboard.writeText(uq.join('\\n'))}catch{}const bs=new TextEncoder().encode(JSON.stringify({articleAuthor:aa,authors:all}));let bi='';for(let i=0;i<bs.length;i++)bi+=String.fromCharCode(bs[i]);const dest=${JSON.stringify(safeTarget)}+'#arca='+btoa(bi).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');const w=window.open(dest,'_blank');if(!w&&confirm(uq.length+'명 추출 완료! 버거주작기로 이동할까요?'))location.href=dest;})();`;

  return `javascript:${encodeURI(fnBody).replace(/#/g, '%23')}`;
}
