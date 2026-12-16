export type ArcaUserKind = 'fixed' | 'semi' | 'guest';
export type CommentSourceSite = 'arca' | 'dc';

export interface ArcaCommentAuthor {
  name: string;
  kind: ArcaUserKind;
  uniqueKey?: string;
}

export interface ArcaParseOptions {
  dedupe: boolean;
  excludeArticleAuthor: boolean;
  excludeGuests: boolean;
}

export interface ArcaParseResult {
  site: CommentSourceSite;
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
  site?: CommentSourceSite;
  title?: string;
  articleAuthor?: string | null;
  articleAuthorKey?: string | null;
  authors: Array<[string, 'f' | 's' | 'g', string?]>;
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
  site: CommentSourceSite = 'arca',
  articleAuthorKey?: string | null,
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
    const dedupeKey = item.uniqueKey || item.name;
    if (opts.excludeArticleAuthor) {
      if (articleAuthorKey && item.uniqueKey && item.uniqueKey === articleAuthorKey) {
        excludedAuthorCount++;
        continue;
      }
      if (!articleAuthorKey && articleAuthor && item.name === articleAuthor) {
        excludedAuthorCount++;
        continue;
      }
    }
    if (opts.excludeGuests && item.kind === 'guest') {
      continue;
    }
    if (opts.dedupe) {
      if (seen.has(dedupeKey)) {
        duplicateCount++;
        continue;
      }
      seen.add(dedupeKey);
    }
    authors.push(item);
    if (item.kind === 'fixed') fixedCount++;
    else if (item.kind === 'semi') semiCount++;
    else guestCount++;
  }

  return {
    site,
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
 * - #import= 및 기존 #arca= 해시 모두 지원
 */
export function decodeArcaHashPayload(hash: string): ArcaHashPayload | null {
  let b64url = '';
  if (hash.startsWith('#import=')) {
    b64url = hash.slice('#import='.length);
  } else if (hash.startsWith('#arca=')) {
    b64url = hash.slice('#arca='.length);
  } else {
    return null;
  }
  try {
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
    const uniqueKey = typeof entry[2] === 'string' && entry[2].trim() ? entry[2].trim() : undefined;
    res.push({ name, kind, uniqueKey });
  }
  return res;
}

/**
 * 아카라이브(arca.live) + 디시인사이드(gall.dcinside.com) 통합 원클릭 북마클릿 URL 생성
 * - arca.live: 고정닉(닉네임) / 반고닉(닉네임#일련번호), 댓글 전체 페이지(cp=1..N) 수집
 * - gall.dcinside.com: 닉네임(고유식별코드) 형식 추출, 고유식별코드(data-uid / data-ip) 기준 중복 제거,
 *   댓글돌이(dory/comment_li_0)·삭제댓글·글쓴이 제외, 다중 댓글 페이지 자동 수집
 */
export function buildArcaBookmarkletCode(targetAppUrl: string): string {
  const safeTarget = targetAppUrl.split('#')[0].split('?')[0];
  const fnBody = `(async()=>{
const H=location.hostname,isArca=H.includes('arca.live'),isDc=H.includes('dcinside.com');
if(!isArca&&!isDc){alert('arca.live 또는 gall.dcinside.com 게시글에서 실행하세요');return;}
const D=s=>{try{return decodeURIComponent(s)}catch{return s}};
let site=isDc?'dc':'arca',aa=null,aak=null,all=[];
if(isArca){
  const ex=u=>{
    const a=u.querySelector('a[href*="/u/@"],a[data-filter]'),f=(a||u.querySelector('[data-filter]'))?.getAttribute('data-filter')?.trim()||'',h=a?.getAttribute('href')||'',F=!!u.querySelector('.bi-check-circle-fill,.user-fixed,[title="고정닉"],[title="매니저"]'),S=!!u.querySelector('.bi-person-fill,[title="계정"]'),sm=h.match(/\\/u\\/@([^/?#]+)\\/(\\d+)/);
    if(sm){const nm=D(sm[1]).trim()+'#'+sm[2];return[nm,'s',nm]}
    if((S||/^.+#\\d+$/.test(f))&&f)return[f,'s',f];
    if(F){if(f)return[f,'f',f];const fm=h.match(/\\/u\\/@([^/?#]+)/);if(fm){const nm=D(fm[1]).trim();return[nm,'f',nm]}}
    if(f){const gm=f.match(/^(.+),(\\d{1,3}\\.\\d{1,3}(?:\\.\\d{1,3}\\.\\d{1,3})?)$/);const nm=gm?gm[1].trim()+'('+gm[2]+')':f;return[nm,F?'f':S?'s':'g',nm]}
    const c=u.cloneNode(true);c.querySelectorAll('.memo,.user-icon,.zero-at-one-space').forEach(e=>e.remove());const t=(c.textContent||'').replace(/\\s+/g,' ').trim();return t?[t,F?'f':S?'s':'g',t]:null
  };
  const cd=d=>{
    const r=d.querySelector('#comment .list-area,.article-comment .list-area,#comment,.article-comment'),o=[];if(!r)return o;
    r.querySelectorAll('.comment-item').forEach(it=>{if(it.classList.contains('deleted'))return;const ui=it.querySelector('.info-row .user-info')||it.querySelector('.user-info'),v=ui&&ex(ui);if(v&&v[0])o.push(v)});
    return o
  };
  const hu=document.querySelector('.article-head .member-info .user-info'),ar=hu&&ex(hu);
  if(ar){aa=ar[0];aak=ar[2]}
  const cu=new URL(location.href),cc=Number(cu.searchParams.get('cp')||'1')||1;let mc=cc;
  document.querySelectorAll('#comment .pagination a[href],.article-comment .pagination a[href]').forEach(a=>{try{const cp=Number(new URL(a.getAttribute('href'),location.origin).searchParams.get('cp')||'1');if(cp>mc&&cp<=30)mc=cp}catch{}});
  for(let cp=1;cp<=mc;cp++){
    if(cp===cc)all.push(...cd(document));
    else{const u=new URL(location.href);u.searchParams.set('cp',String(cp));u.hash='';try{const r=await fetch(u.toString(),{credentials:'include'});if(r.ok)all.push(...cd(new DOMParser().parseFromString(await r.text(),'text/html')))}catch{}}
  }
}else{
  const mk=(nick,uid,ip)=>{
    const n=(nick||'').trim(),u=(uid||'').trim(),p=(ip||'').trim();
    if(!n||n==='댓글돌이')return null;
    if(u)return[n+'('+u+')','f','u:'+u];
    if(p)return[n+'('+p+')','g','i:'+p];
    return[n,'g','n:'+n]
  };
  const hw=document.querySelector('.gallview_head .gall_writer.ub-writer,.gallview_head .gall_writer');
  if(hw){const ar=mk(hw.getAttribute('data-nick')||hw.querySelector('.nickname')?.textContent,hw.getAttribute('data-uid'),hw.getAttribute('data-ip'));if(ar){aa=ar[0];aak=ar[2]}}
  const domAll=[];
  const cRoot=document.querySelector('#focus_cmt .comment_box,.view_comment .comment_box,#focus_cmt,.view_comment');
  if(cRoot){
    cRoot.querySelectorAll('.cmt_info,.reply_info').forEach(box=>{
      const li=box.closest('li');
      if(li&&(li.classList.contains('dory')||li.id==='comment_li_0'))return;
      const w=box.querySelector('.cmt_nickbox .gall_writer.ub-writer,.gall_writer.ub-writer');
      if(!w)return;
      const v=mk(w.getAttribute('data-nick')||w.querySelector('.nickname')?.textContent,w.getAttribute('data-uid'),w.getAttribute('data-ip'));
      if(v)domAll.push(v)
    });
  }
  const gid=document.getElementById('id')?.value||new URL(location.href).searchParams.get('id')||'';
  const gno=document.getElementById('no')?.value||new URL(location.href).searchParams.get('no')||'';
  const esno=document.getElementById('e_s_n_o')?.value||'';
  const gtype=document.getElementById('_GALLTYPE_')?.value||'G';
  const ccnt=Number(document.getElementById('comment_cnt')?.value||'0')||0;
  let maxP=Math.max(1,Math.ceil(ccnt/100));
  document.querySelectorAll('#focus_cmt .cmt_paging a,.view_comment .cmt_paging a').forEach(a=>{const m=(a.getAttribute('href')||a.getAttribute('onclick')||'').match(/viewComments\\(\\s*(\\d+)/);if(m){const p=Number(m[1]);if(p>maxP&&p<=30)maxP=p}});
  if(maxP>1&&gid&&gno&&esno){
    const apiAll=[];
    for(let p=1;p<=maxP;p++){
      try{
        const body=new URLSearchParams({id:gid,no:gno,cmt_id:gid,cmt_no:gno,e_s_n_o:esno,comment_page:String(p),sort:'D',_GALLTYPE_:gtype});
        const r=await fetch('/board/comment/',{method:'POST',credentials:'include',headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','X-Requested-With':'XMLHttpRequest'},body});
        if(r.ok){
          const j=await r.json();
          if(j&&Array.isArray(j.comments)){
            for(const c of j.comments){
              if(!c||String(c.no)==='0'||c.del_yn==='Y'||c.nicktype==='90'||c.name==='댓글돌이')continue;
              const v=mk(c.name,c.user_id,c.ip);
              if(v)apiAll.push(v);
            }
          }
        }
      }catch{}
    }
    all=apiAll.length?apiAll:domAll;
  }else{
    all=domAll;
  }
}
if(!all.length){alert('댓글 작성자를 찾지 못했습니다');return;}
const uq=[],sn=new Set();
for(const it of all){
  const k=it[2]||it[0];
  if(aak&&k===aak)continue;
  if(!sn.has(k)){sn.add(k);uq.push(it[0])}
}
try{await navigator.clipboard.writeText(uq.join('\\n'))}catch{}
const bs=new TextEncoder().encode(JSON.stringify({site,articleAuthor:aa,articleAuthorKey:aak,authors:all}));
let bi='';for(let i=0;i<bs.length;i++)bi+=String.fromCharCode(bs[i]);
const dest=${JSON.stringify(safeTarget)}+'#import='+btoa(bi).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
const w=window.open(dest,'_blank');
if(!w&&confirm(uq.length+'명 추출 완료! 버거주작기로 이동할까요?'))location.href=dest;
})();`.replace(/\n\s*/g, '');

  return `javascript:${encodeURI(fnBody).replace(/#/g, '%23')}`;
}
