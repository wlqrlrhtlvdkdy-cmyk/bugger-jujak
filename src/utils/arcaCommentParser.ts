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
 * - 사용자가 이미 로그인/접속한 arca.live 페이지(Same-Origin)에서 실행되므로 CORS/차단 없이
 *   전체 댓글 페이지(cp=1..N)를 자동 수집해 버거주작기로 바로 전송 + 클립보드 복사
 */
export function buildArcaBookmarkletCode(targetAppUrl: string): string {
  const safeTarget = targetAppUrl.split('#')[0].split('?')[0];
  const fnBody = `
(async()=>{
  if(!location.hostname.includes('arca.live')){
    alert('아카라이브(arca.live) 게시글 페이지에서 실행해 주세요!');
    return;
  }
  const ex=(u)=>{
    const a=u.querySelector('a[href*="/u/@"],a[data-filter]');
    const f=(a||u.querySelector('[data-filter]'))?.getAttribute('data-filter')?.trim()||'';
    const h=a?.getAttribute('href')||'';
    const isF=!!u.querySelector('.bi-check-circle-fill,.user-fixed,[title="고정닉"],[title="매니저"]');
    const isS=!!u.querySelector('.bi-person-fill,[title="계정"]');
    const sm=h.match(/\\/u\\/@([^/?#]+)\\/(\\d+)/);
    if(sm){try{return[decodeURIComponent(sm[1]).trim()+'#'+sm[2],'s']}catch{return[sm[1]+'#'+sm[2],'s']}}
    if(isS||/^.+#\\d+$/.test(f)){if(f)return[f,'s']}
    if(isF){
      if(f)return[f,'f'];
      const fm=h.match(/\\/u\\/@([^/?#]+)/);
      if(fm){try{return[decodeURIComponent(fm[1]).trim(),'f']}catch{return[fm[1],'f']}}
    }
    if(f){
      const gm=f.match(/^(.+),(\\d{1,3}\\.\\d{1,3}(?:\\.\\d{1,3}\\.\\d{1,3})?)$/);
      if(gm)return[gm[1].trim()+'('+gm[2]+')','g'];
      return[f,isF?'f':isS?'s':'g'];
    }
    const c=u.cloneNode(true);
    c.querySelectorAll('.memo,.user-icon,.zero-at-one-space').forEach(e=>e.remove());
    const t=(c.textContent||'').replace(/\\s+/g,' ').trim();
    return t?[t,isF?'f':isS?'s':'g']:null;
  };
  const collectDoc=(d)=>{
    const root=d.querySelector('#comment .list-area,.article-comment .list-area,#comment,.article-comment');
    if(!root)return[];
    const out=[];
    root.querySelectorAll('.comment-item').forEach(it=>{
      if(it.classList.contains('deleted'))return;
      const ui=it.querySelector('.info-row .user-info')||it.querySelector('.user-info');
      if(!ui)return;
      const r=ex(ui);
      if(r&&r[0])out.push(r);
    });
    return out;
  };
  const headUi=document.querySelector('.article-head .member-info .user-info');
  const authorRes=headUi?ex(headUi):null;
  const articleAuthor=authorRes?authorRes[0]:null;
  const tEl=document.querySelector('.article-head .title-row .title');
  let title='';
  if(tEl){const c=tEl.cloneNode(true);c.querySelectorAll('.badge').forEach(e=>e.remove());title=(c.textContent||'').replace(/\\s+/g,' ').trim();}

  const curUrl=new URL(location.href);
  const curCp=Number(curUrl.searchParams.get('cp')||'1')||1;
  let maxCp=curCp;
  document.querySelectorAll('#comment .pagination a[href],.article-comment .pagination a[href]').forEach(a=>{
    try{
      const u=new URL(a.getAttribute('href'),location.origin);
      const cp=Number(u.searchParams.get('cp')||'1');
      if(cp>maxCp&&cp<=30)maxCp=cp;
    }catch{}
  });
  const all=[];
  for(let cp=1;cp<=maxCp;cp++){
    if(cp===curCp){
      all.push(...collectDoc(document));
    }else{
      const u=new URL(location.href);
      u.searchParams.set('cp',String(cp));
      u.hash='';
      try{
        const res=await fetch(u.toString(),{credentials:'include'});
        if(res.ok){
          const txt=await res.text();
          const dp=new DOMParser().parseFromString(txt,'text/html');
          all.push(...collectDoc(dp));
        }
      }catch{}
    }
  }
  if(!all.length){
    alert('이 페이지에서 댓글 작성자를 찾지 못했습니다.');
    return;
  }
  const uniqNames=[];
  const seen=new Set();
  for(const [nm] of all){
    if(articleAuthor&&nm===articleAuthor)continue;
    if(!seen.has(nm)){seen.add(nm);uniqNames.push(nm);}
  }
  try{await navigator.clipboard.writeText(uniqNames.join('\\n'));}catch{}
  const payload=JSON.stringify({title,articleAuthor,authors:all});
  const bytes=new TextEncoder().encode(payload);
  let bin='';
  for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i]);
  const b64=btoa(bin).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
  const dest=${JSON.stringify(safeTarget)}+'#arca='+b64;
  const w=window.open(dest,'_blank');
  if(!w){
    if(confirm('댓글 작성자 '+uniqNames.length+'명 추출 완료(클립보드 복사됨)!\\n버거주작기로 바로 이동할까요?')){
      location.href=dest;
    }
  }
})();
`.replace(/\n\s*/g, '');

  return `javascript:${fnBody}`;
}
