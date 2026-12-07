// @ts-nocheck
// Supabase Edge Function: sched-auto — 진행일정 명단 자동작업을 서버 한 곳에서 실행
//  · 확정 인원 넣기(프립·자사몰), 결제취소·입금대기, 문토 반영, 당일 인원체크, 날짜변경 복구, 중복 정리
//  · 어드민 화면에 있던 자동작업 코드를 그대로 잘라 와서 실행함 (tools/sched/make.py 로 생성 · 직접 고치지 말 것)
//  · 줄(블록) 단위로 저장: 바뀐 줄만, 서버 버전(modified)이 그대로일 때만 저장 → 다른 사람이 방금 고친 줄은 덮어쓰지 않고 다음 실행에서 다시 판단
//  · body { dry:true } 이면 저장하지 않고 바꿀 내용만 돌려줌
import { createClient } from "jsr:@supabase/supabase-js@2";

// ===== 자동 생성 (tools/sched/slice.js) — 직접 고치지 마세요: index.html 의 진행일정 코드에서 잘라 옴 =====
function makeCore(G){
  'use strict';
  const { localStorage, parent, window, document, setTimeout, setInterval, console } = G;
  // 서버 시계는 UTC → '오늘'·'지금'을 한국 시간으로 보이게 (인자 없는 new Date() 만 9시간 당김 · Date.now() 타임스탬프는 그대로)
  const __RD = globalThis.Date, __SH = G.tzShift || 0;
  class __KDate extends __RD { constructor(...a){ if (a.length) super(...a); else super(__RD.now() + __SH); } static now(){ return __RD.now(); } }
  const Date = __KDate;
  // ---- 화면 관련 함수는 서버에서 할 일이 없음 ----
  const __touched = new Set();
  const $ = () => ({ textContent:'', value:'', hidden:true, style:{}, classList:{ add(){}, remove(){}, toggle(){} }, querySelector(){ return null; }, querySelectorAll(){ return []; } });
  function toast(){} function freshNotify(){} function renderAll(){} function save(){} function saveNow(){ return Promise.resolve(); } function redrawTable(){} function renderPage(){} function openPage(){} function chkShow(){}
  function undoPush(){} function remember(){} function curEv(){ return null; }
  function touch(ev){ ev.updatedAt = Date.now(); delete ev.example; __touched.add(ev.id); blackCache = null; stIndex = null; }
  function ordersForCheck(){ return ordersCache; }
  let __booked = null; async function loadBooked(){ return __booked; }
  async function pullOrders(){}
const WD = '일월화수목금토';
const uid = () => Math.random().toString(36).slice(2, 10);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const TWO_KEY = 'mannam_two_numbers_v1';
let twoMap = null;
function twoLoad(){ twoMap = new Map(); try { (JSON.parse(localStorage.getItem(TWO_KEY) || '[]') || []).forEach(g => { const ps = (g || []).map(x => String(x || '').replace(/\D/g, '')).filter(x => x.length >= 8); if (ps.length < 2) return; const c = ps.slice().sort()[0]; ps.forEach(x => twoMap.set(x, c)); }); } catch(e){} return twoMap; }
const canonPh = (v) => { const d = String(v || '').replace(/\D/g, ''); return (twoMap || twoLoad()).get(d) || d; };
function defaultCols(){
  return [
    { id:'plat', name:'플랫폼', type:'select' }, { id:'no', name:'번호', type:'text' }, { id:'age', name:'나이', type:'text' },
    { id:'nick', name:'닉네임', type:'text' }, { id:'name', name:'이름', type:'text' },
    { id:'info', name:'정보(연령/직업/키)', type:'text' }, { id:'st', name:'상태', type:'text' }, { id:'phone', name:'연락처', type:'text' },
    { id:'sms', name:'중복,요청', type:'text' }, { id:'memo', name:'회사명', type:'text' }
  ];
}
let db, legacy = null;
const undoStack = [], redoStack = [], snapMap = {};
const evJSON = (ev) => { const o = { ...ev }; delete o.updatedAt; return JSON.stringify(o); };
let autoDepth = 0;
function autoRun(fn){ autoDepth++; try { return fn.apply(this, [].slice.call(arguments, 1)); } finally { autoDepth--; } }
const optsFor = (key) => (db.options[key] = db.options[key] || []);
let view = 'cal', cur = new Date();
const isPerson = (r) => ['name','nick','phone'].some(k => String(r.c[k] || '').trim());
const HEART_M = /💜/, HEART_F = /❤|♥|💗|💖|💕|🩷/;
function rowG(r){ const i = String(r.c.info || ''); if (HEART_M.test(i)) return 'M'; if (HEART_F.test(i)) return 'F'; const v = String(r.c.sex || ''); return /여|F/i.test(v) ? 'F' : /남|M/i.test(v) ? 'M' : ''; }
const evDate = (ev) => { const d = new Date(ev.props.date); return isNaN(d) ? null : d; };
function branchOf(ev){ if (isMarriage(ev)) return '메리지'; const br = (x) => /강남/.test(x) ? '강남점' : /홍대/.test(x) ? '홍대점' : ''; return br(String(ev.props.guide || '')) || br(String(ev.title || '')); }
let cloudReady = parent === window, bootDone = false, firstReady = true;
const isMunto = (ev) => /문토/.test(String(ev.props.guide || ''));
function isMarriage(ev){ return /메리지/.test(String(((ev && ev.props) || {}).guide || '')) || !!(ev && ev.mrSes); }
const muntoUidOf = (r) => { const u = String(r.c.plat || '').trim(); return /^\d{5,}$/.test(u) ? u : ''; };
const nkKey = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
function muntoKeys(r){ const k = []; const u = muntoUidOf(r); if (u) k.push('u:' + u);
  const ag = String(r.c.age || '').replace(/\D/g, '').slice(-2); if (!ag) return k;
  const g = rowG(r), p4 = digitsOf(r.c.phone).slice(-4), nk = nkKey(r.c.nick);
  if (p4.length === 4 && nk) k.push('p:' + (g || '?') + '|' + ag + '|' + p4 + '|' + nk);
  // 실명까지 같으면 닉네임이 달라도 같은 사람 (나이 + 연락처 뒷4자리 + 이름) → 확인요망 없이 확정
  const nmK = String(r.c.name || '').replace(/\s+/g, '');
  if (p4.length === 4 && nmK.length >= 2) k.push('n:' + (g || '?') + '|' + ag + '|' + p4 + '|' + nmK);
  return k; }
let stIndex = null;
const personKey = (r) => { const p = digitsOf(r.c.phone); return p.length >= 8 ? canonPh(p) : (r.c.name ? 'n:' + String(r.c.name).trim() + '|' + (r.c.age || '') : ''); };
function buildStIndex(){
  const m = new Map();
  const mk = new Map();   // 문토용: 나이+연락처4자리 / 나이+이름
  for (const e of db.events){ if (isMarriage(e)) continue;   // 메리지 회차의 상태(ㅇ 승인·ㅅ 심사대기·반려)는 다른 일정 상태 자동표기에 쓰지 않음
    const d = String(e.props.date || ''); for (const r of e.rows){ const st = String(r.c.st || '').trim(); if (!st || r.stAuto) continue;
    const nm = String(r.c.name || '').trim();
    const nk = String(r.c.nick || '').replace(/\s+/g, '').toLowerCase(), mu = isMunto(e);
    muntoKeys(r).forEach(k2 => (mk.get(k2) || mk.set(k2, []).get(k2)).push({ d, st, ev:e.id, nm, nk, mu, g:rowG(r) }));
    const k = personKey(r); if (!k) continue; (m.get(k) || m.set(k, []).get(k)).push({ d, st, ev:e.id }); } }
  m.forEach(l => l.sort((a, b) => b.d.localeCompare(a.d))); mk.forEach(l => l.sort((a, b) => b.d.localeCompare(a.d)));
  m.mk = mk;
  // 문토 고유번호별 참가 날짜 (참가자 표에 있던 기록만)
  const ud = new Map();
  for (const e of db.events){ const d = String(e.props.date || ''); for (const r of e.rows){ const u = String(r.c.plat || '').trim(); if (!/^\d{5,}$/.test(u)) continue; (ud.get(u) || ud.set(u, []).get(u)).push({ d, ev:e.id }); } }
  m.uid = ud;
  return (stIndex = m);
}
function muntoStHit(idx, r, evId, d){
  // ① 고유번호 ② 나이+뒷4자리+아이디가 모두 같은 기록 · 성별이 다르면 같은 사람 아님
  const g = rowG(r);
  for (const k of muntoKeys(r)){ const l = ((idx.mk && idx.mk.get(k)) || []).filter(x => x.ev !== evId && x.d < d && !(g && x.g && x.g !== g)); if (l.length) return l[0]; }
  return null;
}
const isMuntoRow = (ev, r) => isMunto(ev) && digitsOf(r.c.phone).length < 8;
function autoStatus(ev, onlyRow){
  if (isMarriage(ev)) return 0;   // 메리지 회차 상태는 심사 결과만 따름
  const idx = stIndex || buildStIndex(); const d = String(ev.props.date || ''); let n = 0;
  for (const r of (onlyRow ? [onlyRow] : ev.rows)){
    if (String(r.c.st || '').trim() && !r.stAuto) continue;
    let hit;
    if (isMuntoRow(ev, r)){ hit = muntoStHit(idx, r, ev.id, d); if (hit && hit.amb) hit = null; }
    else { const k = personKey(r); hit = k && (idx.get(k) || []).find(x => x.ev !== ev.id && x.d < d); }
    let v = hit ? hit.st : '';
    // 문토 고유번호 여성 재방문 → 'ㅇ'
    { const u = String(r.c.plat || '').trim(); if (isMunto(ev) && /^\d{5,}$/.test(u) && rowG(r) === 'F' && ((idx.uid && idx.uid.get(u)) || []).some(x => x.ev !== ev.id && x.d < d)) v = 'ㅇ'; }
    if (v && r.c.st !== v){ r.c.st = v; r.stAuto = true; n++; }
    else if (!v && r.stAuto){ delete r.c.st; delete r.stAuto; n++; }
  }
  if (n) save();
  return n;
}
const digitsOf = (v) => String(v || '').replace(/\D/g, '');
let blackCache = null;
const evWhen = (ev) => { const d = evDate(ev); return d ? `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]}) ${pad(d.getHours())}:${pad(d.getMinutes())}` : (ev.title || '날짜 없음'); };
function noteRow(ev, r, text){ const sms = ev.cols.find(c => c.id === 'sms') || ev.cols.find(c => /중복|요청|메모/.test(c.name));
  if (!sms) return; const v = String(r.c[sms.id] || '').replace(/^(날짜미정|날짜변경 → [^·]*|날짜미정 → [^·]*)( · )?/, '').trim(); r.c[sms.id] = text + (v ? ' · ' + v : ''); }
function toExcl(ev, r){ ev.excl = ev.excl || []; const k = ev.excl.findIndex(x => !isPerson(x)); k < 0 ? ev.excl.push(r) : ev.excl.splice(k, 0, r); }
function cleanCopy(c){ const o = { ...c }; delete o.no; return o; }
function parseOrderEvent(o){
  const t = String(o.event || '') + ' ' + String(o.product || '');
  let m = t.match(/(20\d{2})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})/), y = null, mo, d;
  if (m){ y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = t.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/)) || (m = t.match(/(?:^|[^\d:])(\d{1,2})[./](\d{1,2})(?![\d:])/))){ mo = +m[1]; d = +m[2]; }
  else return null;
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  if (!y){ const ot = String(o.time || ''); const oy = ot.length >= 4 ? 2000 + +ot.slice(0, 2) : new Date().getFullYear(); const om = ot.length >= 4 ? +ot.slice(2, 4) : new Date().getMonth() + 1; y = oy + (mo < om - 6 ? 1 : 0); }
  let hh = null, mm = 0, tm = t.match(/(\d{1,2}):(\d{2})/);
  if (tm){ hh = +tm[1]; mm = +tm[2]; }
  else if ((tm = t.match(/(오전|오후)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*반)?/))){ hh = +tm[2]; mm = tm[3] ? +tm[3] : /반/.test(tm[0]) ? 30 : 0; if (tm[1] === '오후' && hh < 12) hh += 12; }
  // 지점: 옵션의 [홍대]10/24 · [강남] 10/24 처럼 날짜 바로 앞 대괄호를 먼저 보고, 없으면 옵션 → 상품명 순서로 한쪽 지점만 적힌 곳을 봄
  const one = (x) => { x = String(x || ''); const g = /강남/.test(x), h = /홍대/.test(x); return g && !h ? '강남' : h && !g ? '홍대' : ''; };
  const bm = t.match(/\[\s*(강남|홍대)[^\]]*\]\s*\d/);
  const br = bm ? bm[1] : (one(o.event) || one(o.product) || (/강남/.test(t) ? '강남' : /홍대/.test(t) ? '홍대' : ''));
  return { y, mo, d, hh, mm, br };
}
function matchEvent(o, pe){
  const key = `${pe.y}-${pad(pe.mo)}-${pad(pe.d)}`;
  // 프립·자사몰 주문은 문토 일정에 넣지 않음 (같은 날 그 시간 일정이 아직 없을 때 문토 일정으로 잘못 들어가던 문제)
  let c = db.events.filter(ev => String(ev.props.date || '').slice(0, 10) === key && !isMarriage(ev) && (o.plat === '문토' || !isMunto(ev)));
  if (pe.br) c = c.filter(ev => { const b = branchOf(ev); return !b || b.startsWith(pe.br); });
  // 시간: 정확히 같은 시간 → 없으면 30분 안쪽 일정만 (그것도 없으면 맞는 일정 없음 → 그 시간 일정을 새로 만듦)
  if (pe.hh != null){ const want = pe.hh * 60 + pe.mm, mins = (ev) => { const x = String(ev.props.date || '').slice(11, 16).split(':'); return x.length === 2 ? +x[0] * 60 + +x[1] : NaN; };
    const ct = c.filter(ev => mins(ev) === want); c = ct.length ? ct : c.filter(ev => Math.abs(mins(ev) - want) <= 30).sort((a, b) => Math.abs(mins(a) - want) - Math.abs(mins(b) - want)); }
  if (c.length > 1){ const wantFrip = o.plat === '프립'; const c2 = c.filter(ev => /프립/.test(ev.props.guide || '') === wantFrip); if (c2.length) c = c2; }
  return c[0] || null;
}
function createEventFor(o, pe){
  const d = new Date(pe.y, pe.mo - 1, pe.d, pe.hh == null ? 19 : pe.hh, pe.hh == null ? 30 : pe.mm);
  const base = db.events[0];
  const ev = { id:uid(), icon:'🐻', title:`${pe.br || ''}⚡[${d.getMonth() + 1}/${d.getDate()} ${WD[d.getDay()]}요일] ${String(o.product || '직장인 솔로탈출 소개팅').trim()}`,
    props:{ status:'모집중', guide:pe.br ? (o.plat === '프립' ? '프립' : '통합') + pe.br : '', age:'', date:`${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}` },
    cols:(base ? base.cols : defaultCols()).map(c => ({ ...c })), rows:[], excl:[], updatedAt:Date.now(), autoMade:true };
  db.events.push(ev); undoPush({ kind:'created', id:ev.id }); snapMap[ev.id] = evJSON(ev);
  return ev;
}
const NOREV_RE = /후기[^⭕○❌✖✕×xX\s]{0,6}\s*[(\[]?\s*[❌✖✕×xX](?![a-z])/;
const NOREV_PLAT = '자사, 후기x';
function mallPlat(o){
  if (!NOREV_RE.test(String(o.event || '') + ' ' + String(o.product || ''))) return '자사몰';
  const op = optsFor('plat'); if (!op.some(x => x.v === NOREV_PLAT)) op.push({ v:NOREV_PLAT, c:'orange' });
  return NOREV_PLAT;
}
function nickOf(o, n){ n = String(n || '').trim(); const m = String(o.id || '').match(/^(?:FRIP|IMWEB)-\d+-(\d+)$/); return m && n && !n.endsWith(m[1]) ? n + m[1] : n; }
function fixAutoRows(list){
  const byId = new Map(list.map(o => [String(o.id || (o.time + o.phone)), o])); const hit = new Set();
  for (const ev of db.events){ for (const r of [...ev.rows, ...(ev.excl || [])]){
    const o = r.ord && byId.get(r.ord); if (!o) continue; let ch = false;
    if (o.plat === '자사몰' && String(r.c.plat || '') === '자사몰'){ const p = mallPlat(o); if (p !== '자사몰'){ remember(ev); r.c.plat = p; ch = true; } }
    const n0 = String(o.nick || '').trim(), n1 = nickOf(o, n0);
    if (n1 !== n0 && String(r.c.nick || '').trim() === n0){ if (!ch) remember(ev); r.c.nick = n1; ch = true; }
    if (ch) hit.add(ev);
  } }
  hit.forEach(ev => touch(ev)); return hit.size;
}
function orderRow(ev, o){
  const g = /여|F/i.test(o.gender) ? 'F' : 'M';
  const jm = String(o.job || '').match(/^([^()]*)\(([^)]*)\)\s*$/);
  let jobCat = (jm ? jm[1] : String(o.job || '')).trim(); const company = jm ? jm[2].trim() : '';
  // 직업군 통일: 1인샵운영 → 개인사업, ○○디자인·디자이너 → 디자이너
  if (/1\s*인\s*샵/.test(jobCat)) jobCat = '개인사업';
  else if (/디자인|디자이너/.test(jobCat)) jobCat = '디자이너';
  const yy = String(o.age || '').replace(/\D/g, '').slice(-2); let ag = '';
  if (yy){ const by = +yy <= 30 ? 2000 + +yy : 1900 + +yy; const age = new Date().getFullYear() - by; if (age > 15 && age < 70) ag = Math.floor(age / 10) * 10 + '대'; }
  const info = (g === 'M' ? '💜' : '❤️') + [ag, jobCat, String(o.height || '').replace(/\D/g, '')].filter(Boolean).join('/');
  const v = { plat:o.plat === '자사몰' ? mallPlat(o) : '', age:yy, nick:nickOf(o, o.nick || (o.plat === '자사몰' ? o.name || '' : '')), name:o.name || '', info, phone:String(o.phone || '').replace(/\D/g, ''), sms:o.memo || '', memo:company };
  const c = {}; ev.cols.forEach(col => { if (v[col.id]) c[col.id] = v[col.id]; });
  const n = new Date();
  const r = { id:uid(), c, ord:String(o.id || (o.time + o.phone)), fresh:{ order:o.id || (o.time + o.phone), when:`${n.getMonth() + 1}/${n.getDate()} ${pad(n.getHours())}:${pad(n.getMinutes())}` } };
  return placeRow(ev, r, g);
}
function placeRow(ev, r, g){
  const c = r.c;
  const no = ev.cols.find(col => col.id === 'no');
  const own = ev.rows.map((r, i) => ({ r, i })).filter(x => isPerson(x.r) && rowG(x.r) === g);
  if (no){ const mx = own.reduce((m, x) => Math.max(m, parseInt(x.r.c[no.id]) || 0), 0); if (mx || !own.length) c[no.id] = String(mx + 1); }   // 번호를 아직 안 매긴 일정이면 비워 둠
  let at;
  if (own.length) at = own[own.length - 1].i + 1;
  else { const ppl = ev.rows.map((x, i) => ({ x, i })).filter(z => isPerson(z.x)); at = g === 'M' ? (ppl.length ? ppl[0].i : 0) : (ppl.length ? ppl[ppl.length - 1].i + 1 : 0); }
  ev.rows.splice(at, 0, r);
  return r;
}
const MALL_GUIDES = [/통합\s*홍대/, /프립\s*강남/];
function mallTargets(pe){
  if (pe.hh == null) return [];
  const key = `${pe.y}-${pad(pe.mo)}-${pad(pe.d)}T${pad(pe.hh)}:${pad(pe.mm)}`;
  const slot = db.events.filter(ev => String(ev.props.date || '').slice(0, 16) === key && !isMunto(ev) && !isMarriage(ev));
  const out = []; MALL_GUIDES.forEach(re => { const ev = slot.find(x => re.test(String(x.props.guide || ''))); if (ev && !out.includes(ev)) out.push(ev); });
  return out;
}
function fixMallEvents(){
  let movedP = 0, removed = 0;
  for (const ev of db.events.slice()){
    if (!/통합\s*강남/.test(String(ev.props.guide || ''))) continue;
    const t = String(ev.props.date || ''); if (t.length < 16) continue;
    const pe = { y:+t.slice(0, 4), mo:+t.slice(5, 7), d:+t.slice(8, 10), hh:+t.slice(11, 13), mm:+t.slice(14, 16) };
    const targets = mallTargets(pe).filter(x => x !== ev); if (!targets.length) continue;
    const ppl = ev.rows.filter(isPerson); const auto = ppl.filter(r => r.ord);
    for (const r of auto){
      const ph = digitsOf(r.c.phone);
      for (const tg of targets){
        if ([...tg.rows, ...(tg.excl || [])].some(x => (ph && digitsOf(x.c.phone) === ph) || (!ph && r.c.name && x.c.name === r.c.name))) continue;
        remember(tg); const c = { ...r.c }; delete c.no;
        placeRow(tg, { id:uid(), c, ord:r.ord, fresh:r.fresh || { order:r.ord, when:'통합강남→이동' } }, rowG(r) || 'M'); touch(tg); movedP++;
      }
      if (db.syncedOrders) db.syncedOrders[r.ord] = targets.map(x => x.id).join(',');
    }
    if (auto.length && auto.length === ppl.length && ev.autoMade){
      undoPush({ kind:'deleted', id:ev.id, before:evJSON(ev) }); db.events = db.events.filter(x => x !== ev); removed++;
    }
  }
  if (movedP || removed){ save(); setTimeout(() => toast(`자사몰 인원 ${movedP}자리를 통합홍대·프립강남으로 옮겼어요${removed ? ` · 잘못 만들어진 통합강남 일정 ${removed}개 삭제` : ''}`), 800); }
}
function sameOrderPerson(ev, o, ph){
  const oid = String(o.id || (o.time + o.phone)); const nm = String(o.name || '').trim();
  if (/^(?:FRIP|IMWEB)-\d+-\d+$/.test(oid)){   // 같은 주문의 동반인 줄(프립·자사몰 여러 장 결제): 주문번호가 같거나, 연락처·이름이 모두 같거나, 닉네임(유가영2처럼)이 같을 때만 같은 사람
    const nkx = nickOf(o, o.nick || o.name || '');
    return [...ev.rows, ...(ev.excl || [])].some(r => (r.ord && r.ord === oid) || (nm && ph && String(r.c.phone || '').replace(/\D/g, '') === ph && String(r.c.name || '').trim() === nm) || (nkx && String(r.c.nick || '').trim() === nkx)); }
  return [...ev.rows, ...(ev.excl || [])].some(r => (r.ord && r.ord === oid) ||
    (ph && String(r.c.phone || '').replace(/\D/g, '') === ph && (!nm || !String(r.c.name || '').trim() || String(r.c.name).trim() === nm)) ||
    (!ph && nm && r.c.name === nm));
}
const SEG_RE = /\[\s*(?:강남|홍대)[^\]]*\]\s*\d{1,2}\s*[\/.]\s*\d{1,2}/g;
function expandOrders(list){
  const out = [];
  for (const o of list || []){
    const ev = String(o.event || ''); const ms = [...ev.matchAll(SEG_RE)];
    if (ms.length < 2 || /^FRIP-/.test(String(o.id || ''))){ out.push(o); continue; }
    const pre = ev.slice(0, ms[0].index).trim(), prod = String(o.product || '').split(/\s*,\s*/)[0];
    ms.forEach((m, i) => { const seg = ev.slice(m.index, i + 1 < ms.length ? ms[i + 1].index : ev.length).trim();
      out.push({ ...o, event:(pre ? pre + ' ' : '') + seg, product:prod, id:i ? String(o.id || (o.time + o.phone)) + '#' + (i + 1) : o.id, part:i + 1, parts:ms.length, baseId:String(o.id || (o.time + o.phone)) }); });
  }
  return out;
}
function orderAtMs(o){ const t = String(o.time || '').replace(/\D/g, ''); if (t.length < 10) return 0; return new Date(2000 + +t.slice(0, 2), +t.slice(2, 4) - 1, +t.slice(4, 6), +t.slice(6, 8), +t.slice(8, 10)).getTime(); }
function movedAwayTo(ev, o){
  const oid = String(o.id || (o.time + o.phone)), base = String(o.baseId || ''), ph = canonPh(o.phone), oat = orderAtMs(o);
  const same = (r, at) => (r.ord && (r.ord === oid || (base && r.ord === base))) || (ph.length >= 8 && canonPh(r.c.phone) === ph && (!at || !oat || oat <= at));
  const x = (ev.excl || []).find(r => r.movedTo && same(r, r.movedTo.at)); if (x) return db.events.find(e => e.id === x.movedTo.ev) || ev;
  for (const e2 of db.events){ if (e2 === ev) continue;
    if ([...e2.rows, ...(e2.excl || [])].some(r => r.moveFrom && r.moveFrom.ev === ev.id && !r.movedTo && same(r, r.moveFrom.at))) return e2; }
  return null;
}
function fixMovedMissing(){
  if (!db || !Array.isArray(db.events)) return 0;
  const today = ymdLocal(new Date()), hits = [], touchedEv = new Set();
  const nkm = (v) => String(v || '').trim();
  for (const ev of db.events){
    for (const r of (ev.excl || [])){
      if (!r.movedTo || !r.movedTo.ev || r.movedTo.ev === ev.id || !isPerson(r)) continue;
      let ev2 = db.events.find(e => e.id === r.movedTo.ev);
      if (!ev2 && r.movedTo.date){   // 옮긴 일정이 지워지고 새로 만들어졌으면 → 같은 날짜·시간(가능하면 같은 지점)의 일정으로
        const same = db.events.filter(e => e !== ev && String(e.props.date || '') === String(r.movedTo.date) && !isMunto(e));
        ev2 = same.find(e => e.props.guide && e.props.guide === ev.props.guide) || (same.length === 1 ? same[0] : null);
        if (ev2){ r.movedTo = { ...r.movedTo, ev:ev2.id }; touchedEv.add(ev); }
      }
      if (!ev2) continue;
      if (String(ev2.props.date || '').slice(0, 10) < today) continue;
      const p = canonPh(r.c.phone);
      const there = [...ev2.rows, ...(ev2.excl || [])].some(x => isPerson(x) && (
        (r.ord && x.ord && x.ord === r.ord) ||
        (p.length >= 8 && canonPh(x.c.phone) === p) ||
        (p.length < 8 && ((nkm(r.c.nick) && nkm(x.c.nick) === nkm(r.c.nick)) || (nkm(r.c.name) && nkm(x.c.name) === nkm(r.c.name))))));
      if (there) continue;
      remember(ev2);
      const n = new Date();
      const nr = { id:uid(), c:cleanCopy(r.c), moveFrom:{ ev:ev.id, date:ev.props.date || '', at:Date.now() }, moveFix:Date.now(),
        fresh:{ order:r.ord || ('MOVE-' + r.id), when:`${n.getMonth() + 1}/${n.getDate()} ${pad(n.getHours())}:${pad(n.getMinutes())}` } };
      if (r.ord) nr.ord = r.ord;
      const sms2 = ev2.cols.find(c => c.id === 'sms');
      if (sms2) nr.c[sms2.id] = (`누락인원(날짜변경 복구) · ${evWhen(ev)}에서 변경 ` + String(r.c[sms2.id] || '').replace(/^(날짜미정|날짜변경 → [^·]*)( · )?/, '').replace(/^날짜변경 → \S+\s*\S*/, '')).trim();
      placeRow(ev2, nr, rowG(r) || 'M'); touchedEv.add(ev2);
      hits.push(`${nkm(r.c.nick) || nkm(r.c.name) || '참가자'} → ${evWhen(ev2)}`);
    }
  }
  if (!hits.length) return 0;
  touchedEv.forEach(e => { touch(e); try { autoStatus(e); } catch(_){} });
  stIndex = null; blackCache = null;
  const cur = curEv(); if (cur && touchedEv.has(cur)){ const pg = $('page'), st = pg.scrollTop; renderPage(cur); pg.scrollTop = st; }
  try { renderAll(); } catch(_){} try { freshNotify(); } catch(_){}
  setTimeout(() => toast(`🟢 날짜변경 누락인원 ${hits.length}명을 옮긴 일정 본문에 다시 넣었어요: ${hits.slice(0, 5).join(', ')}${hits.length > 5 ? ' 외' : ''}`), 300);
  return hits.length;
}
function fixMovedBack(today){
  const touched = new Set(); let n = 0;
  for (const e2 of db.events){ for (const x of [...e2.rows, ...(e2.excl || [])]){
    if (!x.moveFrom || x.movedTo || !x.ord) continue;
    const ev = db.events.find(e => e.id === x.moveFrom.ev); if (!ev || ev === e2) continue;
    const d = evDate(ev); if (!d || d < today) continue;
    for (let i = ev.rows.length - 1; i >= 0; i--){ const r = ev.rows[i];
      if (r.ord !== x.ord || r.moveFrom || r.cxKeep) continue;
      remember(ev); ev.rows.splice(i, 1); delete r.fresh; delete r.chkMiss;
      r.movedTo = { ev:e2.id, date:e2.props.date || '', at:x.moveFrom.at || Date.now() };
      noteRow(ev, r, `날짜변경 → ${evWhen(e2)}`); toExcl(ev, r); touched.add(ev); n++; }
  } }
  touched.forEach(ev => touch(ev)); return n;
}
function syncConfirmed(list, quiet){
  list = expandOrders(list);
  if (!Array.isArray(list) || !db) return 0;
  ordersCache = list;
  try { if (fixAutoRows(list)) save(); } catch(e){ console.warn('자동 줄 보정 실패', e); }
  try { if (localStorage.getItem('mannam_sched_autosync') === 'off') return 0; } catch(e){}   // 어드민에서 '진행일정 자동반영 끄기'
  db.syncedOrders = db.syncedOrders || {};
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const touched = new Set(); let added = 0, made = 0, miss = 0, marked = 0;
  const movedBack = fixMovedBack(today), skipMoved = [];
  try { fixMovedMissing(); } catch(e){ console.warn('날짜변경 누락 복구 실패', e); }
  // 취소한 주문을 같은 회차로 다시 결제(확정)했는지: 같은 사람(연락처·닉네임) + 같은 회차의 확정 주문
  const rebookOf = (o, evId) => { const ph = canonPh(o.phone), nn = String(o.nick || '').trim(), pe0 = parseOrderEvent(o);
    const same = (x) => { const p = parseOrderEvent(x); return p && pe0 && p.mo === pe0.mo && p.d === pe0.d && p.hh === pe0.hh && (p.mm || 0) === (pe0.mm || 0) && (!p.br || !pe0.br || p.br === pe0.br); };
    return list.find(x => x !== o && x.plat !== '자사몰' && /확정/.test(x.stat || '') &&
      ((ph.length >= 8 && canonPh(x.phone) === ph) || (nn && String(x.nick || '').trim() === nn)) &&
      (db.syncedOrders[String(x.id || (x.time + x.phone))] === evId || same(x))) || null; };
  // 이미 '주문취소'로 데이터미포함에 내려간 줄인데 다시 결제해 확정됐으면 → 참가자 표로 되돌림
  let restored = 0;
  { const byOid = new Map(list.map(o => [String(o.id || (o.time + o.phone)), o]));
    for (const ev of db.events){ if (!ev.excl || !ev.excl.length) continue; const sms = ev.cols.find(c => c.id === 'sms');
      for (let j = ev.excl.length - 1; j >= 0; j--){ const r = ev.excl[j]; if (!r.ord || r.movedTo) continue;
        if (sms && !/^주문취소/.test(String(r.c[sms.id] || ''))) continue;
        const o = byOid.get(r.ord); if (!o || !/취소/.test(o.stat || '')) continue;
        const alt = rebookOf(o, ev.id); if (!alt) continue;
        remember(ev); ev.excl.splice(j, 1); const aid = String(alt.id || (alt.time + alt.phone)); r.ord = aid; db.syncedOrders[aid] = ev.id;
        if (sms){ const v = String(r.c[sms.id] || '').replace(/^주문취소( · |\s+)?/, '').trim(); if (v) r.c[sms.id] = v; else delete r.c[sms.id]; }
        if (r.fresh && r.fresh.when === '취소') delete r.fresh;
        placeRow(ev, r, rowG(r) || 'M'); touched.add(ev); restored++; } } }
  // 자동으로 넣었던 주문이 나중에 취소되면 → 데이터미포함으로 옮기고 '주문취소' 표시
  let moved = 0;
  for (const o of list){
    if (!/취소/.test(o.stat || '') || o.plat === '자사몰') continue;   // 자사몰 취소는 진행일정에 반영하지 않음
    const oid = String(o.id || (o.time + o.phone)), evId = db.syncedOrders[oid]; if (!evId) continue;
    const ev = db.events.find(e => e.id === evId); if (!ev) continue;
    const i = ev.rows.findIndex(r => r.ord === oid); if (i < 0) continue;
    // 직접 '참석변경'으로 되돌린 줄은 다시 내리지 않음
    if (ev.rows[i].cxKeep === oid) continue;
    // 취소 후 같은 회차를 다시 결제(확정)한 경우 → 그대로 두고 새 주문에 연결
    { const alt = rebookOf(o, evId); if (alt){ const aid = String(alt.id || (alt.time + alt.phone)); ev.rows[i].ord = aid; db.syncedOrders[aid] = evId; touched.add(ev); continue; } }
    remember(ev); const [r] = ev.rows.splice(i, 1); ev.excl = ev.excl || [];
    const smsCol = ev.cols.find(c => c.id === 'sms'); if (smsCol) r.c[smsCol.id] = ('주문취소 ' + (r.c[smsCol.id] || '')).trim();
    r.fresh = r.fresh || { order:oid, when:'취소' }; ev.excl.push(r); touched.add(ev); moved++;
  }
  // 자사몰 결제취소: 취소 완료된 자사몰 주문 → 그 회차 명단에서 데이터미포함으로 옮기고 '결제취소' 표시
  //  · 주문번호로 이어진 줄, 없으면 같은 연락처(이름이 다르면 다른 사람) 줄 · 오늘 이후 일정만
  //  · 같은 사람이 그 회차에 다른 살아 있는 주문(재결제·프립)이 있으면 그대로 · 직접 '참석변경'한 줄은 그대로
  let mallCx = 0;
  for (const o of list){
    if (o.plat !== '자사몰' || !/취소/.test(o.stat || '')) continue;
    const oid = String(o.id || (o.time + o.phone)), ph = digitsOf(o.phone), nm = String(o.name || '').trim();
    let evs = String(db.syncedOrders[oid] || '').split(',').map(id => db.events.find(e => e.id === id)).filter(Boolean);
    db.events.forEach(e => { if (!evs.includes(e) && e.rows.some(r => r.ord === oid)) evs.push(e); });
    if (!evs.length){ const pe = parseOrderEvent(o); if (pe) evs = mallTargets(pe); }
    for (const ev of evs){
      const d = evDate(ev); if (!d || d < today) continue;
      for (let i = ev.rows.length - 1; i >= 0; i--){ const r = ev.rows[i]; if (!isPerson(r)) continue;
        const hit = r.ord ? r.ord === oid : (ph.length >= 8 && digitsOf(r.c.phone) === ph && (!nm || !String(r.c.name || '').trim() || String(r.c.name).trim() === nm));
        if (!hit || r.cxKeep) continue;
        // 같은 사람의 살아 있는 다른 주문(재결제 등)이 이 회차로 오면 그대로 두고, 줄의 주문번호를 새 주문으로 바꿈
        //  · 새 주문이 아직 자동반영 전이어도 알아보게: 자사몰은 '같은 시간대 다른 지점 일정(프립강남 등)'으로 들어가는 경우까지 봄
        const live = list.find(x => x !== o && !/취소|입금대기/.test(x.stat || '') && ph.length >= 8 && digitsOf(x.phone) === ph && (!nm || !String(x.name || '').trim() || String(x.name).trim() === nm) && (orderHitsEv(x, ev) || mallFallbackHit(x, ev)));
        if (live){ const lid = String(live.id || (live.time + live.phone)); if (r.ord === oid && lid !== oid){ remember(ev); r.ord = lid; delete r.mallCx; touched.add(ev); } continue; }
        remember(ev); ev.rows.splice(i, 1);
        const smsCol = ev.cols.find(c => c.id === 'sms') || ev.cols.find(c => /중복|요청|메모/.test(c.name));
        if (smsCol) r.c[smsCol.id] = ('결제취소 ' + String(r.c[smsCol.id] || '').replace(/^결제취소\s*/, '')).trim();
        r.mallCx = oid; toExcl(ev, r); touched.add(ev); mallCx++; }
    }
  }
  // 자사몰 입금대기(무통장·가상계좌 입금 전): 이미 명단에 들어간 줄은 데이터미포함으로 옮기고 '입금대기' 표시
  //  · 입금되면(주문이 다시 '확정') 데이터미포함의 그 줄을 본문으로 되돌림 · 오늘 이후 일정만 · 직접 '참석변경'한 줄은 그대로
  let mallWait = 0, mallPaid = 0;
  for (const o of list){
    if (o.plat !== '자사몰') continue;
    const oid = String(o.id || (o.time + o.phone));
    if (/입금대기/.test(o.stat || '')){
      for (const ev of db.events){ const d = evDate(ev); if (!d || d < today) continue;
        for (let i = ev.rows.length - 1; i >= 0; i--){ const r = ev.rows[i]; if (!isPerson(r) || r.ord !== oid || r.cxKeep) continue;
          remember(ev); ev.rows.splice(i, 1);
          const smsCol = ev.cols.find(c => c.id === 'sms') || ev.cols.find(c => /중복|요청|메모/.test(c.name));
          if (smsCol) r.c[smsCol.id] = ('입금대기 ' + String(r.c[smsCol.id] || '').replace(/^입금대기\s*/, '')).trim();
          r.mallWait = oid; toExcl(ev, r); touched.add(ev); mallWait++; } }
    } else if (/확정/.test(o.stat || '')){
      for (const ev of db.events){ const d = evDate(ev); if (!d || d < today) continue;
        for (let i = (ev.excl || []).length - 1; i >= 0; i--){ const r = ev.excl[i]; if (!r || r.mallWait !== oid) continue;
          remember(ev); ev.excl.splice(i, 1); delete r.mallWait;
          const smsCol = ev.cols.find(c => c.id === 'sms') || ev.cols.find(c => /중복|요청|메모/.test(c.name));
          if (smsCol){ const v = String(r.c[smsCol.id] || '').replace(/^입금대기\s*/, '').trim(); if (v) r.c[smsCol.id] = v; else delete r.c[smsCol.id]; }
          placeRow(ev, r, rowG(r) || (/여|F/i.test(o.gender) ? 'F' : 'M')); touched.add(ev); mallPaid++; } }
    }
  }
  // 자사몰: 마지막으로 가져온 시점(주문시간 기준) 이후에 들어온 주문만 새로 넣음
  //  → 자사몰에서 날짜를 바꿔도 이미 가져온 주문은 다시 채워 넣지 않음
  db.mallPend = db.mallPend || {};
  const mallList = list.filter(o => o.plat === '자사몰');
  const mallMax = mallList.reduce((m, o) => { const t = String(o.time || ''); return t > m ? t : m; }, '');
  const firstMall = db.mallMark == null;      // 처음 한 번은 기준점만 잡고 아무것도 다시 넣지 않음
  const mark = firstMall ? mallMax : db.mallMark;
  // 연결된 일정이 모두 지워진 주문(예: 일정을 지우고 새로 만든 경우) → 연결을 풀고 다시 넣을 대상으로 봄 (오늘 이후 회차만)
  const deadSync = (oid) => { const v = db.syncedOrders[oid]; if (!v) return false;
    if (String(v).split(',').some(id => db.events.some(e => e.id === id))) return false; delete db.syncedOrders[oid]; return true; };
  let mallSkip = 0;
  for (const o of mallList){
    if (firstMall) break;
    const oid = String(o.id || (o.time + o.phone)), t = String(o.time || '');
    { const pe0 = /확정/.test(o.stat || '') && parseOrderEvent(o); if (pe0 && new Date(pe0.y, pe0.mo - 1, pe0.d) >= today) deadSync(oid); }
    // 여러 회차 주문의 2번째 이후 회차: 첫 회차가 이미 들어갔는데 이 회차가 아직이면 새로 넣음
    const futureUnsynced = !db.syncedOrders[oid] && (() => { const p = parseOrderEvent(o); return !!p && new Date(p.y, p.mo - 1, p.d) >= today; })();
    const isNew = t > mark || db.mallPend[oid] || futureUnsynced || (o.part > 1 && !db.syncedOrders[oid] && !!db.syncedOrders[o.baseId]);
    if (!/확정/.test(o.stat || '')){ if (t > mark) db.mallPend[oid] = 1; continue; }
    if (!isNew){ continue; }
    delete db.mallPend[oid];
    if (db.syncedOrders[oid]) continue;
    const pe = parseOrderEvent(o); if (!pe){ miss++; continue; }
    if (new Date(pe.y, pe.mo - 1, pe.d) < today) continue;
    let targets = mallTargets(pe);
    if (!targets.length){ const ev0 = matchEvent(o, pe); if (ev0) targets = [ev0]; }   // 같은 시간대 다른 지점 일정(프립홍대 등)이 있으면 거기로
    if (!targets.length){ mallSkip++; db.mallPend[oid] = 1; continue; }   // 그 시간대 일정이 아직 없으면 다음에 다시 시도
    db.syncedOrders[oid] = targets.map(x => x.id).join(','); marked++;
    const ph = String(o.phone || '').replace(/\D/g, '');
    for (const ev of targets){
      const exists = sameOrderPerson(ev, o, ph);
      if (exists) continue;
      if (movedAwayTo(ev, o)){ skipMoved.push(o); continue; }   // 날짜변경으로 다른 일정에 옮긴 사람 → 원래 날짜에 다시 넣지 않음
      remember(ev); orderRow(ev, o); touched.add(ev); added++;
    }
  }
  if (mallMax && (db.mallMark == null || mallMax > db.mallMark)) db.mallMark = mallMax;
  if (mallSkip && !quiet) toast(`같은 시간대 통합홍대·프립강남 일정이 없어 자사몰 주문 ${mallSkip}건은 대기 중이에요`);
  for (const o of list){
    if (o.plat === '자사몰') continue;          // 자사몰은 위에서 처리
    if (!/확정/.test(o.stat || '')) continue;
    const oid = String(o.id || (o.time + o.phone));
    const pe = parseOrderEvent(o); if (!pe){ if (!db.syncedOrders[oid]) miss++; continue; }
    if (new Date(pe.y, pe.mo - 1, pe.d) < today) continue;            // 지난 일정은 건드리지 않음
    deadSync(oid); if (db.syncedOrders[oid]) continue;
    let ev = matchEvent(o, pe);
    if (!ev){ if (pe.hh == null || !pe.br){ miss++; continue; } ev = createEventFor(o, pe); made++; }
    const ph = String(o.phone || '').replace(/\D/g, '');
    const exists = sameOrderPerson(ev, o, ph);
    db.syncedOrders[oid] = ev.id; marked++;
    if (exists) continue;
    if (movedAwayTo(ev, o)){ skipMoved.push(o); continue; }   // 날짜변경으로 다른 일정에 옮긴 사람 → 원래 날짜에 다시 넣지 않음
    remember(ev); orderRow(ev, o); touched.add(ev); added++;
  }
  touched.forEach(ev => touch(ev));
  if (moved) toast(`취소된 주문 ${moved}명을 데이터미포함으로 옮겼어요`);
  if (mallCx) toast(`자사몰 결제취소 ${mallCx}자리를 데이터미포함으로 옮겼어요`);
  if (mallWait) toast(`자사몰 입금대기 ${mallWait}자리를 데이터미포함으로 옮겼어요 · 입금되면 다시 명단으로 들어가요`);
  if (mallPaid) toast(`입금 확인된 자사몰 ${mallPaid}자리를 명단으로 되돌렸어요`);
  if (movedBack) toast(`다른 날짜로 옮긴 ${movedBack}명이 원래 일정에 다시 들어가 있어 데이터미포함(날짜변경)으로 내렸어요`);
  if (restored) toast(`취소 후 다시 결제한 ${restored}명을 참가자 표로 되돌렸어요`);
  if (added || made || moved || restored || mallCx || movedBack){ save(); const cur = curEv(); if (cur && touched.has(cur)) openPage(cur.id); renderAll(); freshNotify();
    toast(`🟢 확정 인원 ${added}명을 일정에 자동 추가했어요${made ? ` (새 일정 ${made}개 생성)` : ''}`); }
  else if (!quiet) toast('새로 추가할 확정 인원이 없어요');
  if (miss && !quiet) toast(`행사 날짜를 읽지 못한 확정 주문 ${miss}건은 건너뛰었어요`);
  if (!added && !made) save();
  return added;
}
let ordersCache = null;
const headChk = new Set();
function phoneDupIds(ev){
  const seen = new Map(), out = new Set();
  ev.rows.filter(isPerson).forEach(r => { const p = canonPh(r.c.phone); if (p.length < 8) return; if (seen.has(p)){ out.add(seen.get(p)); out.add(r.id); } else seen.set(p, r.id); });
  return out;
}
let chkDupCache = { ev:null, at:0, set:new Set() };
function mallFallbackHit(o, ev){
  if (o.plat !== '자사몰') return false;
  const pe = parseOrderEvent(o); if (!pe) return false;
  const t = mallTargets(pe); if (t.length) return t.includes(ev);
  return matchEvent(o, pe) === ev;
}
function orderHitsEv(o, ev){
  const b = String(o.booked || '').trim();
  const pe = parseOrderEvent(b ? { ...o, event:b, product:'' } : o); if (!pe) return false;
  if (!b){ const oid = String(o.id || (o.time + o.phone)), s = (db.syncedOrders || {})[oid]; if (s && String(s).split(',').includes(ev.id)) return true; }
  if (o.plat === '자사몰') return mallTargets(pe).includes(ev);
  return matchEvent(o, pe) === ev;
}
const BOOKED_OK = /CONFIRM|USED|ABSENT/i;
function bookedEv(b){
  const d = new Date(+b.at); if (isNaN(d)) return null;
  const br = /\[\s*강남/.test(b.opt || '') ? '강남' : /\[\s*홍대/.test(b.opt || '') ? '홍대' : '';
  const pe = { y:d.getFullYear(), mo:d.getMonth() + 1, d:d.getDate(), hh:d.getHours(), mm:d.getMinutes(), br };
  return matchEvent({ plat:'프립' }, pe) || (br ? matchEvent({ plat:'프립' }, { ...pe, br:'' }) : null);
}
const fmtMD = (ms) => { const d = new Date(+ms); return isNaN(d) || !ms ? '' : `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
async function runHeadCheck(ev, reset, auto){
  if (isMunto(ev)) return auto ? null : runMuntoHeadCheck(ev);
  let list = ordersForCheck();
  if (!list && parent === window){ await pullOrders(true); list = ordersForCheck(); }
  // 어드민 안: 주문 데이터를 아직 못 받았으면 어드민에 달라고 하고 잠깐(최대 8초) 기다림 → 자사몰 확정 0명으로 잘못 나오지 않게
  if ((!list || !list.length) && parent !== window){ try { parent.postMessage({ type:'need-orders' }, '*'); } catch(e){}
    for (let i = 0; i < 32 && !(ordersCache && ordersCache.length); i++) await new Promise(r => setTimeout(r, 250)); list = ordersForCheck(); }
  const noOrders = !list || !list.length;
  // 프립: 프립 호스트의 실제 확정 회차 기준 (연결돼 있으면)
  let bk = null, bkErr = '';
  try { bk = await loadBooked(reset); } catch(err){ bkErr = err && err.message || '오류'; }
  if (auto && !bk && noOrders) return null;   // 당일 자동: 주문·프립 확정 데이터를 못 받았으면 아무것도 바꾸지 않음
  if (!list && !bk) return chkShow(['주문관리 데이터를 아직 받지 못했어요. 주문관리를 한 번 열었다가 다시 눌러 주세요' + (bkErr ? ' · 프립확정 연결 오류: ' + bkErr : '')], true);
  list = list || [];
  // 사람 구분: 연락처(8자리 이상) → 없으면 닉네임 (프립이 연락처를 숨긴 고객은 주문·예약 모두 연락처가 비어 있음)
  const nk = (v) => String(v || '').trim();
  const pKey = (phone, nick) => { const p = canonPh(phone); return p.length >= 8 ? p : (nk(nick) ? 'n:' + nk(nick) : ''); };
  const byPhone = new Map(), byNick = new Map();
  list.filter(o => o.plat !== '자사몰').forEach(o => { const p = canonPh(o.phone); if (p.length >= 8) (byPhone.get(p) || byPhone.set(p, []).get(p)).push(o); const n = nk(o.nick); if (n) (byNick.get(n) || byNick.set(n, []).get(n)).push(o); });
  let fripExp = [], bookedPh = null;
  if (bk){
    const mineB = bk.rows.filter(b => BOOKED_OK.test(b.status || '') && bookedEv(b) === ev);
    bookedPh = new Set(mineB.flatMap(b => [pKey(b.phone, b.nick), nk(b.nick) ? 'n:' + nk(b.nick) : '']).filter(Boolean));
    fripExp = mineB.map(b => {
      const p = canonPh(b.phone);
      const optHit = (x) => String(x.event || '').trim() && String(b.opt || '').includes(String(x.event).trim());
      let o = null;
      if (p.length >= 8){ const os = byPhone.get(p) || []; o = os.find(optHit) || os.find(x => /확정/.test(x.stat || '')) || os[0]; }
      else {
        // 프립이 연락처를 숨긴 예약: 닉네임이 같은 다른 사람(예: '혜원' 노혜원 ↔ 손혜원) 주문을 잘못 고르지 않게, 옵션까지 맞는 주문이 하나일 때만 연결
        const hit = (byNick.get(nk(b.nick)) || []).filter(optHit); o = hit.length === 1 ? hit[0] : null;
      }
      return o ? { ...o, plat:'프립', stat:'확정' } : { id:'FRIPT-' + b.tid, plat:'프립', stat:'확정', nick:b.nick || '', name:'', phone:b.phone, gender:/F|여/i.test(b.gender || '') ? '여' : '남', time:'' };
    });
  } else {
    fripExp = list.filter(o => o.plat !== '자사몰' && /확정/.test(o.stat || '') && orderHitsEv(o, ev));
  }
  let mallExp = list.filter(o => o.plat === '자사몰' && /확정/.test(o.stat || '') && orderHitsEv(o, ev));
  // 날짜변경 반영 (결제 옵션 기준인 자사몰·프립확정 연결 전 프립):
  //  이 일정에서 다른 날짜로 옮긴 사람(데이터미포함 · 날짜변경 →)은 이 회차 확정에서 빼고, 다른 날짜에서 이 일정으로 옮겨 온 사람은 넣음
  const oKey = (o) => String(o.id || (o.time + o.phone)), baseKey = (k) => String(k || '').replace(/#\d+$/, '');
  const sameNm = (r, o) => { const a = String(r.c.name || '').trim(), b = String(o.name || '').trim(); return !a || !b || a === b; };
  const outRows = (ev.excl || []).filter(r => r.movedTo && r.movedTo.ev !== ev.id);
  const movedOut = (o) => outRows.some(r => (r.ord && (r.ord === oKey(o) || r.ord === baseKey(oKey(o)))) || (!r.ord && canonPh(r.c.phone).length >= 8 && canonPh(r.c.phone) === canonPh(o.phone) && sameNm(r, o)));
  let nOut = 0, nIn = 0;
  const dropOut = (arr) => arr.filter(o => { if (movedOut(o)){ nOut++; return false; } return true; });
  mallExp = dropOut(mallExp); if (!bk) fripExp = dropOut(fripExp);
  for (const r of ev.rows.filter(r => r.moveFrom && isPerson(r))){
    const o = list.find(x => /확정/.test(x.stat || '') && r.ord && (oKey(x) === r.ord || baseKey(oKey(x)) === r.ord) && (x.plat === '자사몰' || !bk));
    if (!o) continue;
    const arr = o.plat === '자사몰' ? mallExp : fripExp;
    if (!arr.some(x => oKey(x) === oKey(o) || canonPh(x.phone) === canonPh(o.phone) && canonPh(o.phone).length >= 8)){ arr.push(o); nIn++; }
  }
  remember(ev); ev.excl = ev.excl || [];
  // (결제 옵션 기준일 때만) 날짜를 바꿔 다른 회차에서 확정된 사람: 결제일 이후 · 이 일정 앞뒤 60일 안의 다른 일정 참가자 표에 같은 연락처가 있으면 그 회차로 확정된 것으로 봄
  const evAt = evDate(ev);
  const paidAt = (o) => { const s = String(o.time || ''); return s.length >= 6 ? new Date(2000 + +s.slice(0, 2), +s.slice(2, 4) - 1, +s.slice(4, 6)) : null; };
  const elsewhere = (o) => { const p = canonPh(o.phone); if (p.length < 8) return null; const pa = paidAt(o);
    for (const e2 of db.events){ if (e2 === ev || isMunto(e2)) continue; const d2 = evDate(e2); if (!d2) continue;
      if (pa && d2 < pa) continue;
      if (evAt && Math.abs(d2 - evAt) > 60 * 864e5) continue;
      if (e2.rows.some(r => isPerson(r) && canonPh(r.c.phone) === p)) return e2; }
    return null; };
  let added = 0, moved = 0, cleaned = 0; const addedRows = [], filledRows = [];
  // 표에 있는데 닉네임·이름·나이·정보가 비어 있는 줄 → 주문(없으면 프립 예약) 정보로 빈 칸만 채움
  const HEART_ONLY = /^[\s💜❤️♥💗💖💕🩷️]*$/u;
  const fillBlank = (o, ph, noPh) => {
    const p = canonPh(ph), n = nk(o.nick);
    const r = [...ev.rows, ...ev.excl.filter(x => !x.chkMiss)].find(x => isPerson(x) && (noPh ? (n && nk(x.c.nick) === n) : canonPh(x.c.phone) === p)); if (!r) return;
    const v = orderRow({ ...ev, rows:[], excl:[] }, o).c; let n2 = 0;
    for (const k of ['nick', 'name', 'age', 'info', 'memo']){ if (!ev.cols.some(c => c.id === k) || !v[k]) continue;
      const cur = String(r.c[k] || '').trim(); if (cur && !(k === 'info' && HEART_ONLY.test(cur))) continue;
      r.c[k] = v[k]; n2++; }
    if (n2){ filledRows.push(r); }
  };
  const dropMissRow = (row) => { const before = ev.excl.length; ev.excl = ev.excl.filter(r => r !== row); cleaned += before - ev.excl.length; };
  const dropMiss = (ph, nick) => { const k = pKey(ph, nick); ev.excl.filter(r => r.chkMiss && k && pKey(r.c.phone, r.c.nick) === k).forEach(dropMissRow); };
  // 프립 확정 기준으로 바뀐 경우: 예전에 회색으로 넣었던 프립 줄 중 이 회차 확정이 아닌 사람(또는 연락처·닉네임이 비어 잘못 들어간 줄)은 정리
  if (bookedPh) ev.excl.filter(r => r.chkMiss && !/자사/.test(String(r.c.plat || '')) && !bookedPh.has(pKey(r.c.phone, r.c.nick)) && !bookedPh.has('n:' + nk(r.c.nick))).forEach(dropMissRow);
  const seenByNick = (o, withMiss) => { const n = nk(o.nick), nm = nk(o.name); if (!n && !nm) return false;
    return [...ev.rows, ...ev.excl.filter(r => withMiss || !r.chkMiss)].some(r => isPerson(r) && ((n && nk(r.c.nick) === n) || (nm && nk(r.c.name) === nm && !(canonPh(r.c.phone).length >= 8)))); };
  const useHeur = (o) => o.plat === '자사몰' || !bk;
  for (const o of [...fripExp, ...mallExp]){
    const ph = String(o.phone || '').replace(/\D/g, '');
    const noPh = canonPh(ph).length < 8;
    if (noPh ? seenByNick(o, false) : sameOrderPerson({ ...ev, excl:ev.excl.filter(r => !r.chkMiss) }, o, ph)){ fillBlank(o, ph, noPh); continue; }   // 표(또는 직접 넣은 데이터미포함)에 있음 → 비어 있는 칸만 주문 정보로 채움
    if (useHeur(o) && !noPh && elsewhere(o)){ moved++; dropMiss(ph, o.nick); continue; }
    if (auto){   // 참가 당일 자동 인원체크: 빠진 사람은 회색(데이터미포함)이 아니라 본문에 바로 넣음
      if (noPh) continue;   // 연락처 없이 닉네임으로만 찾은 사람은 자동으로 넣지 않음 (닉네임이 같은 다른 사람일 수 있음 · 수동 인원체크에서 회색으로 확인)
      const day0 = String(ev.props.date || '').slice(0, 10), oid0 = String(o.id || '');
      const elsewhereToday = db.events.some(e2 => e2 !== ev && String(e2.props.date || '').slice(0, 10) === day0 && [...e2.rows, ...(e2.excl || [])].some(x => isPerson(x) &&
        ((oid0 && x.ord && String(x.ord).split('-').slice(0, 2).join('-') === oid0.split('-').slice(0, 2).join('-')) || (!noPh && canonPh(x.c.phone) === canonPh(ph)))));
      if (elsewhereToday){ moved++; continue; }   // 같은 날 다른 일정에 이미 있음 → 중복으로 넣지 않음
      const DAY = '당일 자동추가(인원체크 누락)', smsC = ev.cols.find(c => c.id === 'sms'), n0 = new Date();
      const gray = ev.excl.find(x => x.chkMiss && isPerson(x) && (noPh ? (nk(o.nick) && nk(x.c.nick) === nk(o.nick)) : sameOrderPerson({ ...ev, rows:[], excl:[x] }, o, ph)));
      let r;
      if (gray){ ev.excl = ev.excl.filter(x => x !== gray); delete gray.chkMiss; r = gray; if (smsC) r.c[smsC.id] = String(r.c[smsC.id] || '').replace(/^인원체크: 표에 없음\s*/, ''); r.fresh = { order:String(o.id || (o.time + o.phone)), when:`${n0.getMonth() + 1}/${n0.getDate()} ${pad(n0.getHours())}:${pad(n0.getMinutes())}` }; placeRow(ev, r, rowG(r) || (/여|F/i.test(o.gender) ? 'F' : 'M')); }
      else r = orderRow(ev, o);
      if (smsC) r.c[smsC.id] = (DAY + ' ' + String(r.c[smsC.id] || '')).trim();
      added++; addedRows.push(r); continue;
    }
    if (noPh ? seenByNick(o, true) : sameOrderPerson(ev, o, ph)) continue;   // 이미 회색 줄로 추가돼 있음
    const r = orderRow(ev, o); const i = ev.rows.indexOf(r); if (i >= 0) ev.rows.splice(i, 1);
    delete r.fresh; const no = ev.cols.find(c => c.id === 'no'); if (no) delete r.c[no.id];
    const sms = ev.cols.find(c => c.id === 'sms'); if (sms) r.c[sms.id] = ('인원체크: 표에 없음 ' + (r.c[sms.id] || '')).trim();
    r.chkMiss = true;
    const k = ev.excl.findIndex(x => !isPerson(x)); if (k < 0) ev.excl.push(r); else ev.excl.splice(k, 0, r);
    added++; addedRows.push(r);
  }
  if (auto){ if (added || cleaned || filledRows.length){ autoRun(() => touch(ev)); try { autoStatus(ev); } catch(_){} redrawTable(ev); } return { added, names:addedRows.map(r => nk(r.c.nick) || nk(r.c.name) || '이름없음') }; }
  headChk.add(ev.id);
  const dups = phoneDupIds(ev);
  const fripRows = ev.rows.filter(r => isPerson(r) && (!r.c.plat || /프립/.test(r.c.plat)));
  const mallRows = ev.rows.filter(r => isPerson(r) && /자사/.test(r.c.plat || ''));
  const onlyRows = bookedPh ? fripRows.filter(r => { if (r.moveFrom) return false; const k = pKey(r.c.phone, r.c.nick); return k && !bookedPh.has(k) && !bookedPh.has('n:' + nk(r.c.nick)); }) : [];
  const onlySheet = onlyRows.length;
  const who = (rs) => rs.slice(0, 8).map(r => nk(r.c.nick) || nk(r.c.name) || '이름없음').join(', ') + (rs.length > 8 ? ` 외 ${rs.length - 8}명` : '');
  if (added || cleaned || filledRows.length) touch(ev);
  chkDupCache = { ev:null, at:0, set:new Set() };
  redrawTable(ev);
  const msg = [bk ? `프립 확정 ${fripExp.length}명(프립 예약 기준 · ${fmtMD(bk.updatedAt) || '업데이트 시각 없음'}) · 표 ${fripRows.length}명` : `프립 확정 ${fripExp.length}명(결제 옵션 기준${bkErr ? ' · 프립확정 연결 오류: ' + bkErr : ''}) · 표 ${fripRows.length}명`];
  msg.push(noOrders ? `자사몰 · 표 ${mallRows.length}명 (⚠️ 주문관리 데이터를 아직 받지 못해 확정 인원을 확인하지 못했어요 · 주문관리를 한 번 열었다가 다시 눌러 주세요)` : `자사몰 확정 ${mallExp.length}명 · 표 ${mallRows.length}명${nOut || nIn ? ` (날짜변경 반영: 다른 날로 옮긴 ${nOut}명 빼고 · 옮겨 온 ${nIn}명 넣음)` : ''}`);
  msg.push(added ? `표에 없는 ${added}명을 데이터미포함에 회색으로 추가: ${who(addedRows)}` : '✅ 확정 인원은 모두 표에 있어요');
  if (filledRows.length) msg.push(`표에 있지만 정보가 비어 있던 ${filledRows.length}명 채움: ${who(filledRows)}`);
  if (cleaned && !moved) msg.push(`회색 줄 ${cleaned}개 정리`);
  if (moved) msg.push(`다른 날짜로 확정된 ${moved}명 제외${cleaned ? ` (회색 줄 ${cleaned}개 정리)` : ''}`);
  if (onlySheet) msg.push(`프립 확정에 없는데 표에만 있는 프립 ${onlySheet}명: ${who(onlyRows)}`);
  msg.push(dups.size ? `같은 연락처 ${dups.size}줄 회색 표시` : '연락처 중복 없음');
  if (bk && bk.updatedAt && Date.now() - bk.updatedAt > 3 * 3600e3) msg.push(bk.cloud ? '⚠️ 프립 확정 회차가 3시간 넘게 갱신되지 않았어요 (서버 동기화 오류 · 주문관리의 최신 동기화를 눌러 확인해 주세요)' : '⚠️ 프립확정 데이터가 3시간 넘게 갱신되지 않았어요 (프립 호스트 화면을 열어 두세요)');
  chkShow(msg, !!(added || dups.size || onlySheet || bkErr || filledRows.length));
}
function fixOrdDups(){
  const today = new Date(); today.setHours(0, 0, 0, 0); let n = 0;
  const key = (r) => r && r.ord && r.c ? [r.ord, String(r.c.phone || '').replace(/\D/g, ''), String(r.c.name || '').trim(), String(r.c.nick || '').trim()].join('|') : '';
  for (const ev of db.events){
    const d = new Date(String(ev.props && ev.props.date || '').slice(0, 10)); if (!(d >= today)) continue;
    const seen = new Map(); let hit = false;
    for (const sec of ['rows', 'excl']){ const arr = ev[sec] || [];
      for (let i = 0; i < arr.length; i++){ const k = key(arr[i]); if (!k) continue;
        const keep = seen.get(k); if (!keep){ seen.set(k, arr[i]); continue; }
        Object.keys(arr[i].c || {}).forEach(c => { if (keep.c[c] == null || keep.c[c] === '') keep.c[c] = arr[i].c[c]; });
        arr.splice(i, 1); i--; hit = true; n++; } }
    if (hit) touch(ev);
  }
  return n;
}
const MID_RE = /^\d{5,}$/;
const isMid = (v) => MID_RE.test(String(v || '').trim());
function muntoEventFor(s, noMake){
  const day = s.at.slice(0, 10), t = (+s.at.slice(11, 13)) * 60 + (+s.at.slice(14, 16));
  let best = null, bd = 1e9;
  for (const ev of db.events){
    if (!isMunto(ev)) continue; const ds = String(ev.props.date || ''); if (ds.slice(0, 10) !== day) continue;
    if (s.br && !String(ev.props.guide || '').includes(s.br)) continue;
    const et = ds.length >= 16 ? (+ds.slice(11, 13)) * 60 + (+ds.slice(14, 16)) : t;
    const dd = Math.abs(et - t); if (dd <= 120 && dd < bd){ best = ev; bd = dd; }
  }
  if (best) return best;
  if (noMake) return null;
  const d = new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10));
  const tpl = db.events.filter(isMunto).sort((a, b) => String(b.props.date || '').localeCompare(String(a.props.date || '')))[0] || db.events[0];
  const ev = { id:uid(), icon:'🐻', title:`[${d.getMonth() + 1}/${d.getDate()} ${WD[d.getDay()]}요일] ${String(s.title || '').trim()}`,
    props:{ status:'모집중', guide:'문토' + (s.br || ''), age:'', date:s.at }, cols:(tpl ? tpl.cols : defaultCols()).map(c => ({ ...c })), rows:[], excl:[], updatedAt:Date.now(), autoMade:true };
  db.events.push(ev); undoPush({ kind:'created', id:ev.id }); snapMap[ev.id] = evJSON(ev);
  return ev;
}
function muntoRowC(ev, m){
  let ag = ''; if (m.by){ const age = new Date().getFullYear() - m.by; if (age > 15 && age < 70) ag = Math.floor(age / 10) * 10 + '대'; }
  const info = (m.g === 'F' ? '❤️' : '💜') + [ag, m.job, m.height, m.extra].filter(Boolean).join('/');
  const v = { plat:m.uid, age:m.yy, nick:m.nick, name:m.name || '', info, phone:m.phone };
  const c = {}; ev.cols.forEach(col => { if (v[col.id]) c[col.id] = v[col.id]; }); if (!c.plat) c.plat = m.uid;
  return c;
}
function muntoColors(){
  if (!db || db.muntoColorV === 1) return; let n = 0;
  (db.options.guide || []).forEach(o => { if (/^문토/.test(String(o.v || '')) && o.c !== 'munto'){ o.c = 'munto'; n++; } });
  if (!db.options.guide) db.options.guide = [];
  ['문토홍대', '문토강남'].forEach(v => { if (!db.options.guide.some(o => o.v === v)){ db.options.guide.push({ v, c:'munto' }); n++; } });
  db.muntoColorV = 1; save(); if (n) renderAll();
}
function muntoFind(ev, m){
  const all = [...ev.rows, ...(ev.excl || [])].filter(isPerson);
  const nkx = (v) => String(v || '').trim().toLowerCase();
  let r = all.find(x => String(x.c.plat || '').trim() === m.uid) || all.find(x => x.mid === m.mid);
  if (!r && m.phone && m.yy && m.nick) r = all.find(x => !isMid(x.c.plat) && digitsOf(x.c.phone).slice(-4) === m.phone && String(x.c.age || '').replace(/\D/g, '').slice(-2) === m.yy
    && nkx(x.c.nick) === nkx(m.nick) && !(m.g && rowG(x) && rowG(x) !== m.g));
  return r || null;
}
let lastMunto = null, lastMuntoAt = 0;
const ymdLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function muntoSync(p){
  if (!db || !p || !Array.isArray(p.socs)) return;
  if (!Array.isArray(p.members) || !p.members.length) return;   // 멤버를 아직 못 받은 상태 → 아무것도 바꾸지 않음
  lastMunto = p; lastMuntoAt = Date.now();
  try { muntoColors(); } catch(e){}
  try { if (localStorage.getItem('mannam_sched_autosync') === 'off') return; } catch(e){}
  db.muntoDone = db.muntoDone || {}; db.muntoDayAdd = db.muntoDayAdd || {};
  const today = ymdLocal(new Date()); let dayAdded = 0, waitAdd = 0, waitGone = 0, waitOk = 0;
  // 승인 대기자: 어드민이 대기자 표(munto_pending)를 읽었을 때만 처리 (못 읽었으면 대기 관련은 아무것도 안 바꿈)
  const pendOk = !!p.pendingOk && Array.isArray(p.pending);
  const pendBySoc = new Map(); if (pendOk) p.pending.forEach(w => { (pendBySoc.get(w.sid) || pendBySoc.set(w.sid, []).get(w.sid)).push(w); });
  const WAIT_RE = /^(대기중|대기취소)(\s*\([^)]*\))?\s*/;
  const bySoc = new Map(); (p.members || []).forEach(m => { (bySoc.get(m.sid) || bySoc.set(m.sid, []).get(m.sid)).push(m); });
  const touched = new Set(); let added = 0, linked = 0, cx = 0, made = 0, back = 0;
  const nkx = (v) => String(v || '').trim().toLowerCase();
  for (const s of p.socs){
    if (!s.at || s.at.slice(0, 10) < (p.from || '9999')) continue;
    const mem = bySoc.get(s.sid) || [];
    const before = db.events.length; const ev = muntoEventFor(s); if (db.events.length > before){ made++; touched.add(ev); }
    ev.excl = ev.excl || [];
    for (const m of mem){
      // 고유번호가 없는 줄: 나이 + 연락처 뒷4자리 + 아이디가 모두 같고 성별이 다르지 않을 때만 같은 사람
      let r = muntoFind(ev, m);
      if (r){
        let ch = false;
        // 대기중이던 사람이 문토에서 수락됨(추가모집 등) → 데이터미포함에서 명단으로 옮기고 '대기중' 표시 지움
        if (r.muntoWait){ const sm = ev.cols.find(c => c.id === 'sms'); const v = sm ? String(r.c[sm.id] || '') : '';
          if (!sm || WAIT_RE.test(v)){ remember(ev); delete r.muntoWait;
            if (sm){ const nv = v.replace(WAIT_RE, '').trim(); if (nv) r.c[sm.id] = nv; else delete r.c[sm.id]; }
            const xw = ev.excl.indexOf(r); if (xw >= 0){ ev.excl.splice(xw, 1); const n = new Date(); r.fresh = { order:'MUNTO-' + m.mid, when:`${n.getMonth() + 1}/${n.getDate()} ${pad(n.getHours())}:${pad(n.getMinutes())}` }; placeRow(ev, r, rowG(r) || (m.g === 'F' ? 'F' : 'M')); }
            ch = true; waitOk++; } }
        // 자동으로 '문토취소' 처리돼 데이터미포함에 있던 사람이 지금 문토 명단에 있으면 → 참가자 표로 되돌림 (직접 '불참' 처리한 줄은 그대로)
        const xi = ev.excl.indexOf(r);
        if (xi >= 0){ const sm = ev.cols.find(c => c.id === 'sms'); const v = sm ? String(r.c[sm.id] || '') : '';
          if (r.muntoCx || /^문토취소/.test(v)){ remember(ev); ev.excl.splice(xi, 1); if (sm){ const nv = v.replace(/^문토취소\s*/, '').trim(); if (nv) r.c[sm.id] = nv; else delete r.c[sm.id]; }
            delete r.muntoCx; placeRow(ev, r, rowG(r) || (m.g === 'F' ? 'F' : 'M')); ch = true; back++; } }
        if (!isMid(r.c.plat)){ remember(ev); r.c.plat = m.uid; ch = true; }
        if (!r.mid){ r.mid = m.mid; ch = true; }
        const c0 = muntoRowC(ev, m); ['age', 'nick', 'name', 'phone', 'info'].forEach(k => { if (c0[k] && !String(r.c[k] || '').trim()){ remember(ev); r.c[k] = c0[k]; ch = true; } });
        db.muntoDone[m.mid] = ev.id; if (ch){ touched.add(ev); linked++; }
        continue;
      }
      // 자동으로 넣었다가 직접 지운 사람은 다시 넣지 않음
      //  단, 참가 당일(0시부터)에는 명단·데이터미포함 어디에도 없으면 무조건 명단에 넣음 (회차마다 한 번 · 불참은 데이터미포함으로 옮기면 그대로 둠)
      const dayOf = s.at.slice(0, 10) === today && db.muntoDayAdd[m.mid] !== s.at.slice(0, 10);
      if (db.muntoDone[m.mid] && !dayOf) continue;
      remember(ev);
      const n = new Date();
      const row = { id:uid(), c:muntoRowC(ev, m), mid:m.mid, ord:'MUNTO-' + m.mid, fresh:{ order:'MUNTO-' + m.mid, when:`${n.getMonth() + 1}/${n.getDate()} ${pad(n.getHours())}:${pad(n.getMinutes())}` } };
      if (db.muntoDone[m.mid]){ const sm = ev.cols.find(c => c.id === 'sms'); if (sm) row.c[sm.id] = ('당일 자동추가(명단 누락) ' + (row.c[sm.id] || '')).trim(); dayAdded++; }
      if (s.at.slice(0, 10) === today) db.muntoDayAdd[m.mid] = today;
      placeRow(ev, row, m.g === 'F' ? 'F' : 'M');
      db.muntoDone[m.mid] = ev.id; touched.add(ev); added++;
    }
    // 승인 대기자 → 데이터미포함에 '대기중'으로 (이미 명단·데이터미포함에 있는 사람은 그대로)
    if (pendOk){
      const pend = pendBySoc.get(s.sid) || [], pu = new Set(pend.map(w => w.uid)), appr = new Set(mem.map(x => x.uid));
      const sm = ev.cols.find(c => c.id === 'sms');
      for (const w of pend){
        if (appr.has(w.uid)) continue;
        const r = muntoFind(ev, w);
        if (r){ if (r.muntoWait && sm && /^대기취소/.test(String(r.c[sm.id] || ''))){ remember(ev); r.c[sm.id] = String(r.c[sm.id]).replace(/^대기취소/, '대기중'); touched.add(ev); } continue; }
        remember(ev);
        const row = { id:uid(), c:muntoRowC(ev, w), mid:w.mid, ord:'MUNTO-' + w.mid, muntoWait:true };
        if (sm) row.c[sm.id] = '대기중' + (w.expTxt ? ` (${w.expTxt} 대기취소 예정)` : '');
        const k = ev.excl.findIndex(x => !isPerson(x)); if (k < 0) ev.excl.push(row); else ev.excl.splice(k, 0, row);
        touched.add(ev); waitAdd++;
      }
      // 대기에서 빠졌는데 수락도 안 된 사람(거절·대기취소) → '대기취소'로 표시만 바꿈
      for (const r of [...ev.rows, ...ev.excl]){
        if (!r.muntoWait || !String(r.mid || '').startsWith(s.sid + '-')) continue;
        const u = String(r.mid).slice(s.sid.length + 1); if (pu.has(u) || appr.has(u)) continue;
        if (sm && !/^대기취소/.test(String(r.c[sm.id] || ''))){ remember(ev); r.c[sm.id] = ('대기취소 ' + String(r.c[sm.id] || '').replace(WAIT_RE, '')).trim(); touched.add(ev); waitGone++; }
      }
    }
    // 문토에서 빠진 사람 → 데이터미포함 '문토취소'
    //  (이 회차 멤버가 한 명도 안 왔으면 데이터를 덜 받은 것으로 보고 취소 처리하지 않음 → 켤 때마다 순서가 섞이던 문제 방지)
    if (!mem.length) continue;
    const uids = new Set(mem.map(m => m.uid));
    for (let i = ev.rows.length - 1; i >= 0; i--){
      const r = ev.rows[i]; if (!r.mid || r.muntoWait || !String(r.mid).startsWith(s.sid + '-') || (r.cxKeep && (r.cxKeep === r.mid || r.cxKeep === r.ord))) continue;
      if (uids.has(String(r.mid).slice(s.sid.length + 1))) continue;
      remember(ev); ev.rows.splice(i, 1);
      const sms = ev.cols.find(c => c.id === 'sms'); if (sms) r.c[sms.id] = ('문토취소 ' + (r.c[sms.id] || '')).trim();
      r.muntoCx = true; toExcl(ev, r); touched.add(ev); cx++;
    }
  }
  const nf = fillNamesByUid(touched);
  if (!touched.size) return;
  touched.forEach(ev => touch(ev)); blackCache = null; stIndex = null; touched.forEach(ev => autoStatus(ev));
  save(); const cur = curEv(); if (cur && touched.has(cur)){ const pg = $('page'), st = pg.scrollTop; renderPage(cur); pg.scrollTop = st; } renderAll(); freshNotify();
  const msg = [added && `새로 ${added}명`, dayAdded && `당일 누락 자동추가 ${dayAdded}명`, waitAdd && `대기중 ${waitAdd}명`, waitOk && `대기→수락 ${waitOk}명`, waitGone && `대기취소 ${waitGone}명`, linked && `고유번호 연결 ${linked}명`, cx && `문토취소 ${cx}명`, back && `취소 해제(다시 참가) ${back}명`, made && `새 일정 ${made}개`, nf && `이름 채움 ${nf}명`].filter(Boolean).join(' · ');
  if (msg) toast('🟢 문토 참가자 정리: ' + msg);
}
let dayChkBusy = false;
async function dayHeadCheck(){
  if (!cloudReady || dayChkBusy || !db || !Array.isArray(db.events)) return; dayChkBusy = true;
  try {
    try { fixMovedMissing(); } catch(e){ console.warn('날짜변경 누락 복구 실패', e); }
    const today = ymdLocal(new Date()), out = [];
    const evs = db.events.filter(ev => String(ev.props.date || '').slice(0, 10) === today && !isMunto(ev) && !(typeof isMarriage === 'function' && isMarriage(ev))
      && String(ev.props.guide || '').trim() && [...ev.rows, ...(ev.excl || [])].some(isPerson));   // 지점(가이드) 없는 빈 일정은 건드리지 않음
    for (const ev of evs){
      try { const r = await runHeadCheck(ev, false, true); if (r && r.added) out.push(`${evWhen(ev)} ${ev.props.guide || ''}: ${r.names.slice(0, 4).join(', ')}${r.names.length > 4 ? ` 외 ${r.names.length - 4}명` : ''}`); }
      catch(e){ console.warn('당일 인원체크 실패', ev.title, e); }
    }
    if (out.length){ save(); try { renderAll(); } catch(_){} try { freshNotify(); } catch(_){} toast('🟢 당일 인원체크: 빠진 인원을 본문에 넣었어요 · ' + out.join(' / ')); }
  } finally { dayChkBusy = false; }
}
function muntoSocsFor(ev){
  if (!lastMunto || !Array.isArray(lastMunto.socs)) return [];
  return lastMunto.socs.filter(s => s.at && s.at.slice(0, 10) >= (lastMunto.from || '9999') && muntoEventFor(s, true) === ev);
}
async function runMuntoHeadCheck(ev){
  const asked = Date.now();
  try { if (parent !== window) parent.postMessage({ type:'need-munto' }, '*'); } catch(e){}
  for (let i = 0; i < 40 && lastMuntoAt < asked; i++) await new Promise(r => setTimeout(r, 250));   // 최신 데이터 최대 10초 기다림
  if (!lastMunto) return chkShow(['문토 데이터를 아직 받지 못했어요. 잠시 뒤 다시 눌러 주세요'], true);
  const socs = muntoSocsFor(ev);
  if (!socs.length) return chkShow([`이 일정과 연결된 문토 소셜링을 찾지 못했어요 (${lastMunto.from || ''} 이후 문토 일정만 비교할 수 있어요)`], true);
  const sids = new Set(socs.map(s => s.sid));
  const mem = (lastMunto.members || []).filter(m => sids.has(m.sid));
  const inRows = [], inExcl = [], missing = [];
  mem.forEach(m => { const r = muntoFind(ev, m); if (!r) missing.push(m); else if (ev.rows.includes(r)) inRows.push(m); else inExcl.push(m); });
  const memU = new Set(mem.map(m => m.uid));
  const onlyTbl = ev.rows.filter(r => isPerson(r) && isMid(r.c.plat) && !memU.has(String(r.c.plat).trim()));
  const tblN = ev.rows.filter(isPerson).length, exN = (ev.excl || []).filter(isPerson).length;
  const gl = (g) => g === 'F' ? '여' : g === 'M' ? '남' : '';
  const nm = (m) => `${m.nick || m.name || m.uid}(${[gl(m.g), m.yy, m.phone].filter(Boolean).join('/')})`;
  const day = String(ev.props.date || '').slice(0, 10), isToday = day === ymdLocal(new Date());
  const fresh = new Date(lastMuntoAt);
  const pendL = (lastMunto.pendingOk && Array.isArray(lastMunto.pending)) ? lastMunto.pending.filter(w => sids.has(w.sid) && !memU.has(w.uid)) : null;
  const lines = [
    `문토 참가 ${mem.length}명 (취소 제외 · 소셜링 ${socs.map(s => s.at.slice(11, 16)).join(', ')} · ${pad(fresh.getHours())}:${pad(fresh.getMinutes())} 기준)`,
    `명단 ${tblN}명 · 데이터미포함 ${exN}명`,
    `문토 참가자 중 명단에 있음 ${inRows.length}명 · 데이터미포함에 있음 ${inExcl.length}명`,
    missing.length ? `⚠️ 명단·데이터미포함 어디에도 없음 ${missing.length}명: ${missing.map(nm).join(', ')}` : '✅ 명단·데이터미포함에서 빠진 문토 참가자 없음',
    missing.length ? (isToday ? '→ 오늘 일정이라 지금 명단에 자동으로 넣었어요 (녹색 줄)' : `→ 참가 당일(${day.slice(5).replace('-', '/')}) 0시에 명단에 자동으로 들어가요`) : '',
    pendL ? (pendL.length ? `승인 대기 ${pendL.length}명 (데이터미포함 '대기중'): ${pendL.map(w => nm(w) + (w.expTxt ? ' ~' + w.expTxt : '')).join(', ')}` : '승인 대기 0명') : '승인 대기자: 아직 받지 못했어요 (문토 동기화 서버 업데이트 필요)',
    onlyTbl.length ? `참고: 문토 번호가 있는데 이 회차 문토 참가자가 아닌 줄 ${onlyTbl.length}명: ${onlyTbl.slice(0, 8).map(r => r.c.nick || r.c.name || r.c.plat).join(', ')}` : ''
  ].filter(Boolean);
  if (missing.length && isToday){ try { muntoSync(lastMunto); } catch(e){} }
  chkShow(lines, missing.length > 0);
}
const nkNorm = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
const PAST_V = 4;
const DEL_NICK = /탈퇴|알\s*수\s*없|삭제된|삭제\s*계정|unknown|deleted|^\s*$/i;
function muntoPastLink(p){
  if (!db || !p || !Array.isArray(p.socs)) return;
  // 문토 회차 수가 달라지면(다른 호스트 계정 기록이 들어오면) 다시 계산
  if (db.muntoPastV === PAST_V && db.muntoPastN === p.socs.length && !p.force) return;
  const firstV4 = (db.muntoPastV || 0) < PAST_V;
  db.muntoPastEv = db.muntoPastEv || {};
  const delUid = new Set(), bySoc = new Map();
  (p.members || []).forEach(m => { if (m.del || DEL_NICK.test(String(m.nick || ''))){ delUid.add(m.uid); return; }
    (bySoc.get(m.sid) || bySoc.set(m.sid, []).get(m.sid)).push(m); });
  const socs = p.socs.map(s => ({ ...s, t:new Date(s.at).getTime() }));
  const md = (s) => `${+s.at.slice(5, 7)}/${+s.at.slice(8, 10)} ${s.at.slice(11, 16)}`;
  const touched = new Set(); let linked = 0, flagged = 0, multi = 0, nodata = 0;
  const yyOf = (r) => String(r.c.age || '').replace(/\D/g, '').slice(-2);
  const p4Of = (r) => digitsOf(r.c.phone).slice(-4);
  // 이름 + 나이(출생연도)로 찾음 · 이름이 없으면 닉네임 + 나이 · 연락처 뒷4자리가 양쪽에 있으면 같아야 함
  const hitIn = (s, r) => { const mem = bySoc.get(s.sid) || []; const nm = nkNorm(r.c.name), nk = nkNorm(r.c.nick), yy = yyOf(r), p4 = p4Of(r);
    if (yy.length !== 2) return { h:[], how:'' };
    const okP = (m) => !(p4.length === 4 && m.phone && m.phone !== p4);
    const g = rowG(r); const sameY = (m) => m.yy === yy && !(g && m.g && m.g !== g);
    let h = nm ? mem.filter(m => m.name && nkNorm(m.name) === nm && sameY(m) && okP(m)) : [], how = 'name';
    if (!h.length && nk){ h = mem.filter(m => nkNorm(m.nick) === nk && sameY(m) && okP(m)); how = 'nick'; }
    if (!h.length && nk){ h = mem.filter(m => m.name && nkNorm(m.name) === nk && sameY(m) && okP(m)); how = 'name'; }   // 닉네임 칸에 이름을 적은 경우
    return { h, how }; };
  for (const ev of db.events){
    if (!isMunto(ev)) continue; const ds = String(ev.props.date || ''); if (ds.length < 10 || ds.slice(0, 10) >= (p.from || '9999')) continue;
    const br = /강남/.test(String(ev.props.guide || '')) ? '강남' : /홍대/.test(String(ev.props.guide || '')) ? '홍대' : '';
    const et = new Date(ds.length >= 16 ? ds.slice(0, 16) : ds.slice(0, 10) + 'T19:00').getTime();
    const sms = ev.cols.find(c => c.id === 'sms') || ev.cols.find(c => c.id === 'memo');
    const all = [...ev.rows, ...(ev.excl || [])];
    if (db.muntoPastEv[ev.id] && !p.force) continue;                // 이미 정리한 일정 → 직접 고친 내용 그대로
    // v3까지 정리됐던 일정(고유번호·날짜상이가 이미 있음)은 표시만 하고 건드리지 않음
    if (firstV4 && all.some(r => isMid(r.c.plat) || (sms && /날짜상이/.test(String(r.c[sms.id] || ''))))){ db.muntoPastEv[ev.id] = 1; continue; }
    const day = socs.filter(s => s.at.slice(0, 10) === ds.slice(0, 10) && !(br && s.br && s.br !== br)).sort((a, b) => Math.abs(a.t - et) - Math.abs(b.t - et));
    if (day.length) db.muntoPastEv[ev.id] = 1;
    for (const r of all){
      if (!isPerson(r) || isMid(r.c.plat)) continue;
      if (!nkNorm(r.c.nick) && !nkNorm(r.c.name)) continue;
      if (!day.length){ nodata++; continue; }                 // 문토 기록이 없는 날 → 손대지 않음 (기록이 들어오면 그때 정리)
      if (sms && /날짜상이/.test(String(r.c[sms.id] || ''))) continue;
      let done = false, amb = false;
      for (const s of day){ const u = [...new Set(hitIn(s, r).h.map(m => m.uid))];
        if (u.length === 1){ remember(ev); r.c.plat = u[0]; r.mid = s.sid + '-' + u[0]; touched.add(ev); linked++; done = true; break; }
        if (u.length > 1){ amb = true; break; } }
      if (done) continue; if (amb){ multi++; continue; }
      // 그날 회차에 없음 → 앞뒤 7일 안의 다른 문토 회차에서 이름+나이로 한 명만 찾으면 날짜상이
      if (!sms) continue;
      const near = socs.filter(s => !day.includes(s) && Math.abs(s.t - et) <= 7 * 864e5).map(s => ({ s, h:hitIn(s, r).h })).filter(x => x.h.length);
      const uids = [...new Set(near.flatMap(x => x.h.map(m => m.uid)))];
      if (near.length && uids.length === 1){
        near.sort((a, b) => Math.abs(a.s.t - et) - Math.abs(b.s.t - et));
        remember(ev); r.c[sms.id] = (`날짜상이(문토 ${md(near[0].s)}${near[0].s.br ? ' ' + near[0].s.br : ''} · ${uids[0]}) ` + (r.c[sms.id] || '')).trim();
        touched.add(ev); flagged++;
      }
    }
  }
  db.muntoPastV = PAST_V; db.muntoPastN = p.socs.length; db.muntoPastAt = Date.now();
  const nf = fillNamesByUid(touched);
  touched.forEach(ev => touch(ev)); blackCache = null; stIndex = null; save(); if (touched.size) renderAll();
  console.info('[문토 예전 일정 v4]', { linked, flagged, multi, nodata, nf });
  if (linked || flagged || nf) toast(`문토 예전 일정: 새로 고유번호 ${linked}명 · 날짜상이 ${flagged}명${nf ? ` · 이름 채움 ${nf}명` : ''} (이미 정리한 일정은 건드리지 않아요)`, 3500);
}
function muntoUidDedupe(){
  const by = new Map();
  for (const ev of db.events) for (const r of [...ev.rows, ...(ev.excl || [])]){ const u = String(r.c.plat || '').trim(), nm = String(r.c.name || '').replace(/\s+/g, '');
    if (!isMid(u) || !nm) continue; const x = by.get(u) || by.set(u, new Map()).get(u); x.set(nm, (x.get(nm) || 0) + 1); }
  const keep = new Map(); let tie = 0;
  by.forEach((names, u) => { if (names.size < 2) return; const l = [...names].sort((a, b) => b[1] - a[1]); if (l[0][1] === l[1][1]){ tie++; return; } keep.set(u, l[0][0]); });
  const touched = new Set(); let n = 0;
  for (const ev of db.events) for (const r of [...ev.rows, ...(ev.excl || [])]){ const u = String(r.c.plat || '').trim(); if (!keep.has(u)) continue;
    const nm = String(r.c.name || '').replace(/\s+/g, ''); if (!nm || nm === keep.get(u)) continue;
    remember(ev); r.c.plat = ''; delete r.mid; touched.add(ev); n++; }
  db.muntoDedupV = 1;
  if (touched.size){ touched.forEach(ev => touch(ev)); blackCache = null; stIndex = null; save(); renderAll(); }
  if (n || tie) toast(`같은 문토 고유번호 정리: 다른 이름 ${n}줄의 번호 삭제 (${keep.size}개 번호)${tie ? ` · 이름 개수가 같아 그대로 둔 번호 ${tie}개` : ''}`, 4500);
  return n;
}
function fillNamesByUid(touched){
  const byUid = new Map();
  for (const ev of db.events){ const d = String(ev.props.date || ''); for (const r of [...ev.rows, ...(ev.excl || [])]){ const pl = String(r.c.plat || '').trim(), nm = String(r.c.name || '').trim();
    if (!isMid(pl) || !nm) continue; const x = byUid.get(pl); if (!x || d > x.d) byUid.set(pl, { nm, d }); } }
  let n = 0;
  for (const ev of db.events) for (const r of [...ev.rows, ...(ev.excl || [])]){ const pl = String(r.c.plat || '').trim(); if (!isMid(pl) || String(r.c.name || '').trim()) continue;
    const x = byUid.get(pl); if (!x) continue; if (!ev.cols.some(c => c.id === 'name')) continue; remember(ev); r.c.name = x.nm; touched && touched.add(ev); n++; }
  return n;
}
const pKey = (r) => { const p = digitsOf(r.c.phone); return p.length >= 8 ? 'p' + canonPh(p) : (r.c.name || r.c.nick) ? 'n' + (r.c.name || '') + '/' + (r.c.nick || '') : ''; };
function fixAutoDups(){
  let moved = 0, removed = 0;
  for (const ev of db.events.slice()){
    if (!ev.autoMade || isMarriage(ev)) continue;
    const k = String(ev.props.date || '').slice(0, 16); if (k.length < 16) continue;
    const br = branchOf(ev);
    const tg = db.events.find(x => x !== ev && !x.autoMade && String(x.props.date || '').slice(0, 16) === k && !isMunto(x) && !isMarriage(x) && (!br || !branchOf(x) || branchOf(x) === br));
    if (!tg) continue;
    const ppl = [...ev.rows, ...(ev.excl || [])].filter(isPerson);
    if (ppl.some(r => !r.ord)) continue;          // 직접 적은 사람이 있으면 건드리지 않음
    remember(tg);
    for (const r of ppl){ const ph = digitsOf(r.c.phone);
      if ([...tg.rows, ...(tg.excl || [])].some(x => (ph && digitsOf(x.c.phone) === ph) || (!ph && r.c.name && x.c.name === r.c.name))) continue;
      const c = { ...r.c }; delete c.no; placeRow(tg, { id:uid(), c, ord:r.ord, fresh:r.fresh || { order:r.ord, when:'중복일정→이동' } }, rowG(r) || 'M'); moved++; }
    ppl.forEach(r => { if (db.syncedOrders && r.ord) db.syncedOrders[r.ord] = tg.id; });
    touch(tg);
    undoPush({ kind:'deleted', id:ev.id, before:evJSON(ev) }); db.events = db.events.filter(x => x !== ev); removed++;
  }
  if (moved || removed) setTimeout(() => toast(`중복으로 생긴 일정 ${removed}개를 정리했어요 · ${moved}명을 기존 일정으로 옮김`), 800);
  return removed;
}
  return {
    get db(){ return db; }, setDb(v){ db = v; stIndex = null; blackCache = null; }, setOrders(l){ ordersCache = l; }, setBooked(b){ __booked = b; }, touched:__touched,
    syncConfirmed, muntoSync, muntoPastLink, fixMovedMissing, fixMovedBack, fixAutoRows, fixMallEvents, fixAutoDups, muntoColors, fillNamesByUid, fixOrdDups, dayHeadCheck, muntoUidDedupe, autoRun, expandOrders
  };
}
// ===== 문토 → 진행일정 보낼 내용 (어드민 문토 스크립트에서 잘라 옴) =====
function makeMunto(){
  'use strict';
  let socMap = new Map(), members = [], pending = null, nameByUid = new Map();
  const nameOf = (m, p) => nameByUid.get(String(m.user_id)) || p.name || '';
const MUNTO_FROM = '2026-11-16';
const WD = '일월화수목금토';
const pad = (n) => String(n).padStart(2, '0');
const kst = (iso) => { const d = new Date(new Date(iso).getTime() + 9 * 36e5); return { y:d.getUTCFullYear(), mo:d.getUTCMonth() + 1, d:d.getUTCDate(), wd:d.getUTCDay(), hh:d.getUTCHours(), mm:d.getUTCMinutes() }; };
const brOf = (s) => { const t = String(s.location || '') + ' ' + String(s.title || '');
    return /강남|서초/.test(String(s.title || '')) ? '강남' : /홍대|합정|마포/.test(String(s.title || '')) ? '홍대' : /서초|강남/.test(t) ? '강남' : /마포|홍대|합정|서대문/.test(t) ? '홍대' : ''; };
function parseAnswer(ans, by){
    const raw = String(ans || '');
    let phone = ''; const full = raw.match(/01[016789][\s.-]?\d{3,4}[\s.-]?(\d{4})/); if (full) phone = full[1];
    const lab = (re) => { const m = raw.match(re); return m ? m[1].trim() : ''; };
    let job = lab(/직업\s*[:：]\s*([^\/\n,]+)/), height = (lab(/키\s*[:：]\s*(\d{3})/) || '');
    // 이름: 예전 신청 답변에는 이름을 적었음 ("이름 : 김민지" 또는 맨 앞 "김민지/여/95/…")
    let name = (lab(/(?:이름|성함)\s*[:：]\s*([가-힣]{2,4})/) || '');
    if (!phone) phone = (lab(/(?:전화|연락처|번호)[^:：\n]*[:：]\s*(\d{4})/) || '');
    let toks = raw.replace(/\b01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}\b/g, ' ').split(/[\/,\n·|]+|\s{2,}/).map(t => t.replace(/^[^:：]{1,12}[:：]\s*/, '').trim()).filter(Boolean);
    // 구분자 없이 띄어쓰기로만 쓴 답변("여성 07 대학생 166 4049 큰키")은 띄어쓰기로 나눔
    if (toks.length <= 2) toks = raw.replace(/\b01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}\b/g, ' ').split(/\s+/).map(t => t.trim()).filter(Boolean);
    const extra = []; const byS = by ? String(by) : '', by2 = byS.slice(-2);
    let seenH = false;
    for (let t of toks){
      if (/^(남|여|남자|여자|남성|여성)$/.test(t)) continue;
      if (/^(재방문|첫방문|처음|o|x|0)\b/i.test(t) || /재방문|첫\s*방문|방문\s*(유무|여부)/.test(t)) continue;
      const n = t.replace(/(년생|년|생|cm)$/i, '');
      if (/^\d{3}$/.test(n) && +n >= 140 && +n <= 199){ if (!height) height = n; seenH = true; continue; }
      if (/^\d{4}$/.test(n)){
        if (n === byS) continue;                                                        // 출생연도
        if (!byS && !seenH && /^(19[7-9]\d|200\d|201[0-2])$/.test(n)) continue;          // 출생연도로 보이는 숫자
        if (!phone) phone = n; continue; }                                              // 연락처 뒷 4자리
      if (/^\d{2}$/.test(n) && (n === by2 || !by)) continue;
      if (/^\d+$/.test(n)) continue;
      if (/^(안녕하세요|감사합니다|감사합니당)/.test(t)) continue;
      if (job && t === job) continue;
      if (!name && !job && isName(t)) { name = t; continue; }
      if (name && t === name) continue;
      if (!job && t.length <= 30) { job = t; continue; }
      if (t.length <= 40) extra.push(t);
    }
    return { job, height, phone, name, extra:extra.slice(0, 4).join(',') };
  }
const SURN = '김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예경봉사부';
const JOBS = /^(금융권|공기업|대기업|중견기업|중소기업|전문직|사무직|연구원|연구직|공무원|회사원|직장인|대학생|대학원생|프리랜서|개발자|디자이너|마케터|은행원|승무원|의사|약사|간호사|교사|강사|학생|자영업|사업가|개인사업|군인|경찰|소방관|해경|캐디|의료직|공공기관|기획자|엔지니어|영업직|생산직|서비스직|주부|교육직|보육교사|물리치료사|치위생사|변호사|회계사|세무사|공기관|공사|외국계|스타트업|무직|취준생)$/;
function isName(t){
    if (!/^[가-힣]{2,4}$/.test(t) || !SURN.includes(t[0]) || JOBS.test(t)) return false;
    if (t.length <= 3 && /[원생사직업무자인가부권관]$/.test(t)) return false;
    return true;
  }
function payload(){
    const socs = [], mem = [];
    socMap.forEach(s => { if (/CANCEL/.test(String(s.status || ''))) return; const e = kst(s.event_at);
      const day = `${e.y}-${pad(e.mo)}-${pad(e.d)}`; if (day < MUNTO_FROM) return;
      socs.push({ sid:String(s.id), title:String(s.title || ''), br:brOf(s), at:`${day}T${pad(e.hh)}:${pad(e.mm)}` }); });
    const ids = new Set(socs.map(s => s.sid));
    for (const m of members){ if (m._cx || !ids.has(String(m.socialing_id))) continue; const p = parseAnswer(m.recruit_answer, m.birth_year);
      mem.push({ mid:m.socialing_id + '-' + m.user_id, sid:String(m.socialing_id), uid:String(m.user_id), nick:String(m.nickname || '').trim(),
        g:/여/.test(m.gender || '') ? 'F' : /남/.test(m.gender || '') ? 'M' : '', yy:m.birth_year ? String(m.birth_year).slice(2) : '', by:m.birth_year || null,
        job:p.job, height:p.height, phone:p.phone, extra:p.extra, name:nameOf(m, p) }); }
    const expTxt = (iso) => { if (!iso) return ''; const t = kst(iso); return `${t.mo}/${t.d} ${pad(t.hh)}:${pad(t.mm)}`; };
    const pend = Array.isArray(pending) ? pending.filter(w => ids.has(String(w.socialing_id))).map(w => { const p = parseAnswer(w.recruit_answer, w.birth_year);
      return { mid:w.socialing_id + '-' + w.user_id, sid:String(w.socialing_id), uid:String(w.user_id), nick:String(w.nickname || '').trim(),
        g:/여/.test(w.gender || '') ? 'F' : /남/.test(w.gender || '') ? 'M' : '', yy:w.birth_year ? String(w.birth_year).slice(2) : '', by:w.birth_year || null,
        job:p.job, height:p.height, phone:p.phone, extra:p.extra, name:nameOf(w, p), expTxt:expTxt(w.expires_at) }; }) : [];
    return { type:'munto', from:MUNTO_FROM, socs, members:mem, pending:pend, pendingOk:Array.isArray(pending) };
  }
function pastReady(){ const now = Date.now(); let left = 0, n = 0;
    socMap.forEach(s => { if (/CANCEL/.test(String(s.status || ''))) return; const ongoing = String(s.status) === 'RECRUITING' || (s.finish_at && new Date(s.finish_at).getTime() > now); if (ongoing) return; n++; if (!s.members_done) left++; });
    return { ok:n > 0 && left === 0, left, n }; }
function pastPayload(force){
    const socs = [], mem = [];
    socMap.forEach(s => { if (/CANCEL/.test(String(s.status || ''))) return; const e = kst(s.event_at); const day = `${e.y}-${pad(e.mo)}-${pad(e.d)}`;
      if (day >= MUNTO_FROM) return; socs.push({ sid:String(s.id), br:brOf(s), at:`${day}T${pad(e.hh)}:${pad(e.mm)}` }); });
    const ids = new Set(socs.map(s => s.sid));
    for (const m of members){ if (m._cx || !ids.has(String(m.socialing_id))) continue; const p = parseAnswer(m.recruit_answer, m.birth_year);
      mem.push({ sid:String(m.socialing_id), uid:String(m.user_id), nick:String(m.nickname || '').trim(), name:p.name || '', yy:m.birth_year ? String(m.birth_year).slice(2) : '', phone:p.phone,
        g:/여/.test(m.gender || '') ? 'F' : /남/.test(m.gender || '') ? 'M' : '' }); }
    return { type:'muntoPast', from:MUNTO_FROM, force:!!force, socs, members:mem };
  }
  return { set(s, m, p, n){ socMap = s; members = m; pending = p; nameByUid = n; }, payload, pastPayload, pastReady, MUNTO_FROM };
}


const URL_ = Deno.env.get("SUPABASE_URL");
const KEY_ = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const TB = { ev:"blk_events", row:"blk_rows", kv:"blk_kv" };
const KST = 9 * 3600e3;
const BY = "sched-auto";

// ---------- 공통 ----------
const sortK = (v) => Array.isArray(v) ? v.map(sortK) : (v && typeof v === "object") ? Object.keys(v).sort().reduce((o, k) => { o[k] = sortK(v[k]); return o; }, {}) : v;
const J = (v) => JSON.stringify(sortK(v === undefined ? null : v));
const evMeta = (ev) => { const m = {}; Object.keys(ev).forEach((k) => { if (!["rows", "excl", "updatedAt"].includes(k)) m[k] = ev[k]; }); return m; };
const metaOf = (db) => { const m = {}; Object.keys(db).forEach((k) => { if (!["events", "savedBy", "savedAt"].includes(k)) m[k] = db[k]; }); return m; };
const clone = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

const ORDER_COL = { frip_tickets:"tid", munto_members:"socialing_id", munto_pending:"socialing_id", blk_kv:"key", kv:"key" };
async function fetchAll(sb, table, cols, q){
  const out = [], oc = ORDER_COL[table] || "id";
  for (let f = 0; ; f += 1000){
    let qq = sb.from(table).select(cols).order(oc).range(f, f + 999);
    if (oc === "socialing_id") qq = qq.order("user_id");
    if (q) qq = q(qq);
    const { data, error } = await qq; if (error) throw new Error(`${table} 읽기 실패: ${error.message}`);
    out.push(...data); if (data.length < 1000) break;
  }
  return out;
}

// ---------- 데이터 읽기 ----------
//  서버 CPU 한도(요청당 2초) 때문에 '지금 손볼 범위'만 읽음:
//   · 진행일정: 오늘 기준 WIN_DAYS 일 전 이후 회차 (자동작업은 모두 오늘 이후 회차만 바꿈 · 지난 회차는 날짜변경 기록 확인용)
//   · 주문: 최근 ORD_DAYS 일 주문 · 문토: 같은 범위의 소셜링
//   · 문토 이름 채우기(같은 고유번호 → 이름)는 전체 회차에서 고유번호·이름 두 칸만 가볍게 읽음
const WIN_DAYS = 45, ORD_DAYS = 150;
const winFrom = () => new Date(Date.now() + KST - WIN_DAYS * 864e5).toISOString().slice(0, 10);
const C = { ev:new Map(), row:new Map(), meta:null, orders:new Map(), from:"" };
async function rowsOf(sb, table, ids){
  const out = [];
  for (let i = 0; i < ids.length; i += 100){ const part = ids.slice(i, i + 100);
    out.push(...await fetchAll(sb, table, "id,event_id,sec,pos,data,deleted,modified", (q) => q.eq("deleted", false).in("event_id", part))); }
  return out;
}
async function loadBlocks(sb){
  C.ev.clear(); C.row.clear(); C.from = winFrom();
  const evs = await fetchAll(sb, TB.ev, "id,data,deleted,modified", (q) => q.eq("deleted", false).gte("data->props->>date", C.from));
  evs.forEach((r) => C.ev.set(r.id, r));
  (await rowsOf(sb, TB.row, [...C.ev.keys()])).forEach((r) => C.row.set(r.id, r));
  const { data:km, error } = await sb.from(TB.kv).select("key,value,modified").eq("key", "events_meta").maybeSingle();
  if (error) throw new Error("메타 읽기 실패: " + error.message);
  C.meta = km || null;
}
// 시험용: 지금 운영 중인 회차 단위 표(events·kv)를 블록 모양으로 읽음 (저장하지 않는 비교 시험에만 씀)
async function loadProdAsBlocks(sb){
  C.ev.clear(); C.row.clear(); C.from = winFrom();
  const evs = await fetchAll(sb, "events", "id,data,deleted,modified", (q) => q.eq("deleted", false).gte("data->props->>date", C.from));
  evs.forEach((e) => { if (!e.data) return; const d = e.data;
    C.ev.set(e.id, { id:e.id, data:evMeta(d), modified:e.modified });
    ["rows", "excl"].forEach((sec) => (d[sec] || []).forEach((r, i) => { if (r && r.id && !C.row.has(r.id)) C.row.set(r.id, { id:r.id, event_id:e.id, sec, pos:i * 1024, data:r, modified:e.modified }); })); });
  const { data:km } = await sb.from("kv").select("key,value,modified").eq("key", "events_meta").maybeSingle();
  C.meta = km || null;
}
// 문토 고유번호 → 진행일정에 적힌 이름 (전체 회차 · 가장 최근 회차의 이름) — 어드민 readNames 와 같음
async function loadNames(sb, prod){
  const out = new Map(), byUid = new Map();
  const add = (pl, nm, d) => { pl = String(pl || "").trim(); nm = String(nm || "").trim(); if (!/^\d{5,}$/.test(pl) || !nm) return; (byUid.get(pl) || byUid.set(pl, []).get(pl)).push({ nm, d }); };
  if (prod) return null;   // 운영 비교 시험에서는 읽어 둔 회차로만 (아래 namesByUid)
  const evs = await fetchAll(sb, TB.ev, "id,date:data->props->>date", (q) => q.eq("deleted", false));
  const dOf = new Map(evs.map((e) => [e.id, String(e.date || "")]));
  const rows = await fetchAll(sb, TB.row, "event_id,plat:data->c->>plat,name:data->c->>name", (q) => q.eq("deleted", false).filter("data->c->>plat", "match", "^[0-9]{5,}$"));
  rows.forEach((r) => { if (dOf.has(r.event_id)) add(r.plat, r.name, dOf.get(r.event_id)); });
  byUid.forEach((l, uid) => { l.sort((a, b) => b.d.localeCompare(a.d)); out.set(uid, l[0].nm); });
  return out;
}
async function loadOrders(sb){
  const from = new Date(Date.now() + KST - ORD_DAYS * 864e5).toISOString();
  const yymmdd = from.slice(2, 4) + from.slice(5, 7) + from.slice(8, 10);   // 주문시간은 'YYMMDDhhmm'
  C.orders.clear();
  const rows = await fetchAll(sb, "orders", "id,time,plat,gender,age,nick,name,job,stat,phone,black,height,event,product,amount,memo,modified", (q) => q.gte("time", yymmdd));
  rows.forEach((o) => C.orders.set(o.id, o));
  const toOrder = (o) => ({ id:o.id, time:o.time || "", plat:o.plat || "", gender:o.gender || "", age:o.age || "", nick:o.nick || "", name:o.name || "", job:o.job || "", stat:o.stat || "",
    phone:o.phone || "", black:o.black || "NO", height:o.height || "", event:o.event || "", product:o.product || "", amount:o.amount || "", memo:o.memo || "" });
  // 자사몰 입금대기(무통장·가상계좌 입금 전): auto-jobs 가 찾아 둔 주문번호 → '입금대기'
  const { data:un } = await sb.from("auto_settings").select("value").eq("key", "imweb_unpaid").maybeSingle();
  const unpaid = new Set(((un && un.value && un.value.ids) || []).map(String));
  const isUnpaid = (o) => { const m = String(o.id || "").match(/^IMWEB-(\d+)/); return !!(m && unpaid.has(m[1])); };
  return [...C.orders.values()].sort((a, b) => String(b.time).localeCompare(String(a.time))).map(toOrder)
    .map((o) => (isUnpaid(o) && !/취소/.test(o.stat || "")) ? { ...o, stat:"입금대기" } : o);
}
async function loadBooked(sb){
  const from = Date.now() - 150 * 864e5;
  const rows = await fetchAll(sb, "frip_tickets", "tid,at,bid,status,phone,nick,gender,opt,pid,confirmed_at", (q) => q.gte("at", from));
  const { data:st } = await sb.from("frip_status").select("key,value").eq("key", "tickets").maybeSingle();
  const upd = st && st.value && st.value.at || 0;
  return { rows:rows.map((r) => ({ at:+r.at, tid:r.tid, bid:r.bid, status:r.status, phone:r.phone, nick:r.nick, gender:r.gender, opt:r.opt, pid:r.pid, confirmedAt:r.confirmed_at })), updatedAt:+upd || Date.now(), got:Date.now(), cloud:true };
}
async function loadMunto(sb, M){
  const socs = await fetchAll(sb, "munto_socialings", "id,title,status,event_at,finish_at,location,price,members_done");
  const dayOf = (s) => new Date(new Date(s.event_at).getTime() + KST).toISOString().slice(0, 10);
  const sm = new Map(socs.filter((s) => dayOf(s) >= C.from).map((s) => [String(s.id), s]));   // 진행일정을 읽은 범위의 소셜링만
  // 진행일정 자동 정리 대상(MUNTO_FROM 이후) 소셜링의 멤버·대기자만 읽음
  const ids = socs.filter((s) => { const d = new Date(new Date(s.event_at).getTime() + KST).toISOString().slice(0, 10); return d >= M.MUNTO_FROM && d >= C.from && !/CANCEL/.test(String(s.status || "")); }).map((s) => s.id);
  const mem = [], pend = [];
  for (let i = 0; i < ids.length; i += 50){
    const part = ids.slice(i, i + 50);
    mem.push(...await fetchAll(sb, "munto_members", "socialing_id,user_id,nickname,recruit_answer,grade,status,gender,birth_year,applied_at,approved_at,synced_at", (q) => q.in("socialing_id", part)));
  }
  const now = Date.now();
  const ongoing = new Set(socs.filter((s) => !/CANCEL/.test(String(s.status || "")) && (String(s.status) === "RECRUITING" || (s.finish_at && new Date(s.finish_at).getTime() > now))).map((s) => String(s.id)));
  const present = new Set(mem.map((m) => m.socialing_id + "-" + m.user_id));
  let pendOk = true;
  try { const all = await fetchAll(sb, "munto_pending", "socialing_id,user_id,nickname,recruit_answer,gender,birth_year,applied_at,expires_at,status");
    pend.push(...all.filter((w) => ongoing.has(String(w.socialing_id)) && !present.has(w.socialing_id + "-" + w.user_id))); } catch (e){ pendOk = false; }
  return { sm, members:mem.filter((m) => m.grade !== "STAFF"), pending:pendOk ? pend : null };
}
// 진행일정에 적힌 이름 → 같은 문토 고유번호 (어드민 readNames 와 같음)
function namesByUid(db){
  const byUid = new Map();
  for (const ev of db.events){ const d = String((ev.props || {}).date || "");
    for (const r of [...(ev.rows || []), ...(ev.excl || [])]){ const c = r.c || {}; const pl = String(c.plat || "").trim(), nm = String(c.name || "").trim();
      if (!/^\d{5,}$/.test(pl) || !nm) continue; (byUid.get(pl) || byUid.set(pl, []).get(pl)).push({ nm, d }); } }
  const out = new Map(); byUid.forEach((l, uid) => { l.sort((a, b) => b.d.localeCompare(a.d)); out.set(uid, l[0].nm); });
  return out;
}

// ---------- 서버용 진행일정 데이터 만들기 ----------
function buildDb(){
  let meta = {}; try { meta = C.meta && C.meta.value ? JSON.parse(C.meta.value) : {}; } catch (e){ meta = {}; }
  const byEv = new Map();
  C.row.forEach((r) => { (byEv.get(r.event_id) || byEv.set(r.event_id, { rows:[], excl:[] }).get(r.event_id))[r.sec === "excl" ? "excl" : "rows"].push(r); });
  const events = [];
  C.ev.forEach((e) => { const g = byEv.get(e.id) || { rows:[], excl:[] };
    const srt = (l) => l.sort((a, b) => a.pos - b.pos || String(a.id).localeCompare(String(b.id))).map((r) => clone(r.data));
    events.push(Object.assign(clone(e.data) || {}, { id:e.id, rows:srt(g.rows), excl:srt(g.excl), updatedAt:new Date(e.modified).getTime() })); });
  return Object.assign(clone(meta), { events });
}

// ---------- 바뀐 것 찾기 · 저장 ----------
function plan(db0j, db){
  const ops = { evNew:[], evUpd:[], evDel:[], rowNew:[], rowUpd:[], rowDel:[], meta:null };
  const seenEv = new Set(), seenRow = new Set();
  const moved = new Set();   // 다른 회차로 옮겨 간 줄이 있으면 원래 회차도 다시 봄
  for (const ev of db.events){ if (!ev || !ev.id) continue; const was = db0j.get(ev.id); if (was && was === JSON.stringify(ev)) continue;
    for (const r of [...(ev.rows || []), ...(ev.excl || [])]){ const br = r && C.row.get(r.id); if (br && br.event_id !== ev.id) moved.add(br.event_id); } }
  for (const ev of db.events){
    if (!ev || !ev.id || ev.example) continue; seenEv.add(ev.id);
    const was = db0j.get(ev.id);
    if (was && !moved.has(ev.id) && was === JSON.stringify(ev)){ [...(ev.rows || []), ...(ev.excl || [])].forEach((r) => r && r.id && seenRow.add(r.id)); continue; }   // 안 바뀐 회차
    const old = C.ev.get(ev.id), m = evMeta(ev);
    if (!old) ops.evNew.push({ id:ev.id, data:m });
    else if (J(m) !== J(old.data)) ops.evUpd.push({ id:ev.id, data:m, m:old.modified });
    for (const sec of ["rows", "excl"]){
      const arr = ev[sec] || []; let last = -Infinity;
      for (let i = 0; i < arr.length; i++){
        const r = arr[i]; if (!r || !r.id || seenRow.has(r.id)) continue; seenRow.add(r.id);
        const br = C.row.get(r.id); let pos;
        if (br && br.event_id === ev.id && (br.sec === "excl" ? "excl" : "rows") === sec && typeof br.pos === "number" && br.pos > last) pos = br.pos;
        else { let next = null; for (let k = i + 1; k < arr.length; k++){ const bk = arr[k] && C.row.get(arr[k].id); if (bk && bk.event_id === ev.id && (bk.sec === "excl" ? "excl" : "rows") === sec && typeof bk.pos === "number" && bk.pos > last){ next = bk.pos; break; } }
          pos = next == null ? (last === -Infinity ? 0 : last + 1024) : (last === -Infinity ? next - 1024 : (last + next) / 2); }
        last = pos;
        if (!br) ops.rowNew.push({ id:r.id, event_id:ev.id, sec, pos, data:r });
        else if (br.event_id !== ev.id || (br.sec === "excl" ? "excl" : "rows") !== sec || br.pos !== pos || J(br.data) !== J(r)) ops.rowUpd.push({ id:r.id, event_id:ev.id, sec, pos, data:r, m:br.modified });
      }
    }
  }
  C.ev.forEach((e, id) => { if (!seenEv.has(id)) ops.evDel.push({ id, m:e.modified }); });
  C.row.forEach((r, id) => { if (!seenRow.has(id) && (seenEv.has(r.event_id) || ops.evDel.some((x) => x.id === r.event_id))) ops.rowDel.push({ id, m:r.modified, event_id:r.event_id }); });
  let meta0 = {}; try { meta0 = C.meta && C.meta.value ? JSON.parse(C.meta.value) : {}; } catch (e){}
  const m1 = metaOf(db); if (J(m1) !== J(metaOf(meta0))) ops.meta = { value:JSON.stringify(m1), m:C.meta && C.meta.modified };
  return ops;
}
async function apply(sb, ops){
  const res = { saved:0, conflict:0, errors:[] };
  const cond = async (table, idCol, id, m, patch) => {
    const { data, error } = await sb.from(table).update({ ...patch, deleted:patch.deleted ?? false }).eq(idCol, id).eq("modified", m).select(idCol);
    if (error){ res.errors.push(`${table} ${id}: ${error.message}`); return; }
    if (data && data.length) res.saved++; else res.conflict++;   // 그사이 다른 사람이 바꿈 → 이번엔 건너뛰고 다음 실행에서 다시 판단
  };
  if (ops.evNew.length){ const { error } = await sb.from(TB.ev).insert(ops.evNew.map((e) => ({ id:e.id, data:e.data, deleted:false }))); if (error) res.errors.push("새 회차: " + error.message); else res.saved += ops.evNew.length; }
  for (const e of ops.evUpd) await cond(TB.ev, "id", e.id, e.m, { data:e.data });
  if (ops.rowNew.length){ for (let i = 0; i < ops.rowNew.length; i += 200){ const part = ops.rowNew.slice(i, i + 200);
    const { error } = await sb.from(TB.row).insert(part.map((r) => ({ id:r.id, event_id:r.event_id, sec:r.sec, pos:r.pos, data:r.data, deleted:false, updated_by:BY })));
    if (error) res.errors.push("새 줄: " + error.message); else res.saved += part.length; } }
  for (const r of ops.rowUpd) await cond(TB.row, "id", r.id, r.m, { event_id:r.event_id, sec:r.sec, pos:r.pos, data:r.data, updated_by:BY });
  for (const r of ops.rowDel) await cond(TB.row, "id", r.id, r.m, { deleted:true, updated_by:BY });
  for (const e of ops.evDel) await cond(TB.ev, "id", e.id, e.m, { deleted:true });
  if (ops.meta){ if (ops.meta.m) await cond(TB.kv, "key", "events_meta", ops.meta.m, { value:ops.meta.value });
    else { const { error } = await sb.from(TB.kv).insert({ key:"events_meta", value:ops.meta.value, deleted:false }); if (error) res.errors.push("메타: " + error.message); else res.saved++; } }
  return res;
}
const brief = (ops, db) => {
  const name = (r) => (r.data && r.data.c && (r.data.c.name || r.data.c.nick)) || "";
  const evName = (id) => { const e = db.events.find((x) => x.id === id) || (C.ev.get(id) || {}).data || {}; return `${String((e.props || {}).date || "").slice(5, 16)} ${(e.props || {}).guide || ""}`; };
  return {
    newEvents:ops.evNew.map((e) => evName(e.id)), updEvents:ops.evUpd.map((e) => evName(e.id)), delEvents:ops.evDel.map((e) => evName(e.id)),
    newRows:ops.rowNew.map((r) => `${evName(r.event_id)} · ${r.sec === "excl" ? "데이터미포함" : "본문"} · ${name(r)}`),
    updRows:ops.rowUpd.map((r) => { const b = C.row.get(r.id); const d = []; if (b.event_id !== r.event_id) d.push("회차 이동"); if ((b.sec === "excl" ? "excl" : "rows") !== r.sec) d.push(r.sec === "excl" ? "→데이터미포함" : "→본문"); if (b.pos !== r.pos) d.push("순서");
      if (J(b.data) !== J(r.data)){ const ks = new Set([...Object.keys(b.data.c || {}), ...Object.keys(r.data.c || {})]); const ch = [...ks].filter((k) => J((b.data.c || {})[k]) !== J((r.data.c || {})[k])); if (ch.length) d.push("칸:" + ch.join(","));
        const fk = new Set([...Object.keys(b.data), ...Object.keys(r.data)].filter((k) => k !== "c" && J(b.data[k]) !== J(r.data[k]))); if (fk.size) d.push("표시:" + [...fk].join(",")); }
      return `${evName(r.event_id)} · ${name(r)} · ${d.join(" ")}`; }),
    delRows:ops.rowDel.map((r) => `${evName(r.event_id)} · ${name(C.row.get(r.id) || {})}`), meta:!!ops.meta,
  };
};

// ---------- 한 번 실행 ----------
let busy = false;
async function runOnce(opts){
  const t0 = Date.now(), sb = createClient(URL_, KEY_, { auth:{ persistSession:false } });
  await (opts.prod ? loadProdAsBlocks(sb) : loadBlocks(sb));
  const [orders, booked, names] = await Promise.all([loadOrders(sb), loadBooked(sb), loadNames(sb, opts.prod)]);
  const tl = Date.now();
  const M = makeMunto();
  const mu = await loadMunto(sb, M);
  const { data:two } = await sb.from("kv").select("value").eq("key", "ls:mannam_two_numbers_v1").maybeSingle();
  const store = { mannam_two_numbers_v1:two && two.value ? String(two.value) : null };
  const db = buildDb();
  // 회차별 원래 상태(문자열) — 나중에 바뀐 회차만 골라 줄 단위로 비교 (서버 CPU 시간 절약)
  const db0j = new Map(db.events.map((e) => [e.id, JSON.stringify(e)]));
  if (!db.events.length) throw new Error("진행일정 데이터가 비어 있어요 (멈춤)");
  const G = { localStorage:{ getItem:(k) => store[k] ?? null, setItem(){}, removeItem(){} }, document:{ createElement:() => ({}), body:{ appendChild(){} }, addEventListener(){} },
    setTimeout:() => 0, setInterval:() => 0, console, tzShift:KST };
  G.window = G; G.parent = G; G.window.postMessage = () => {}; G.window.addEventListener = () => {};
  const core = makeCore(G); core.setDb(db); core.setBooked(booked);
  const log = [], tc = Date.now();
  const step = async (name, fn) => { try { const r = await fn(); log.push(`${name}: ${typeof r === "number" ? r : r ? "ok" : "-"}`); } catch (e){ log.push(`${name} 오류: ${e && e.message || e}`); } };
  await step("중복 회차 정리", () => { core.fixMallEvents(); return core.fixAutoDups(); });
  await step("같은 주문 중복 줄", () => core.autoRun(core.fixOrdDups));
  await step("주문 자동반영", () => core.syncConfirmed(orders, true));
  M.set(mu.sm, mu.members, mu.pending, names || namesByUid(db));
  await step("문토 반영", () => core.muntoSync(M.payload()));
  if (db.muntoDedupV !== 1) await step("문토 같은 번호 정리", () => core.muntoUidDedupe());
  await step("당일 인원체크", () => core.dayHeadCheck());
  const coreMs = Date.now() - tc;
  const ops = plan(db0j, core.db);
  const b = brief(ops, core.db);
  const n = ops.evNew.length + ops.evUpd.length + ops.evDel.length + ops.rowNew.length + ops.rowUpd.length + ops.rowDel.length + (ops.meta ? 1 : 0);
  // 안전장치: 한 번에 너무 많이 지우거나 옮기면 저장하지 않고 멈춤 (사람이 확인)
  const guard = ops.rowDel.length > 15 || ops.evDel.length > 2 || ops.rowUpd.length > 300;
  let res = null;
  if (!opts.dry && n && !guard) res = await apply(sb, ops);
  const out = { ok:true, dry:!!opts.dry, guard, changes:n, result:res, steps:log, ms:Date.now() - t0, loadMs:tl - t0, coreMs, from:C.from, events:db.events.length, rows:C.row.size, orders:orders.length, munto:mu.members.length, plan:b, ops:opts.dry ? { ...ops, rowUpd:ops.rowUpd.map((r) => ({ ...r, was:(() => { const x = C.row.get(r.id); return x && { event_id:x.event_id, sec:x.sec, pos:x.pos }; })() })) } : undefined };
  if (!opts.dry && (n || guard)){ const id = "sched:" + new Date().toISOString();
    const msg = (guard ? `너무 많이 바뀌어 저장하지 않음 (지움 ${ops.rowDel.length} · 옮김/고침 ${ops.rowUpd.length})` : `${n}건 · 저장 ${res ? res.saved : 0} · 충돌 ${res ? res.conflict : 0}${res && res.errors.length ? " · 오류 " + res.errors.slice(0, 2).join(" / ") : ""}`)
      + " | " + [...b.newRows.map((x) => "+" + x), ...b.updRows.map((x) => "~" + x), ...b.delRows.map((x) => "-" + x)].slice(0, 30).join(" | ");
    await sb.from("auto_log").insert({ id, kind:"sched", oid:"-", ok:!guard && !(res && res.errors.length), msg:msg.slice(0, 4000) }).then(() => {}, () => {}); }
  return out;
}

Deno.serve(async (req) => {
  let body = {}; try { body = await req.json(); } catch (e){}
  if (busy) return new Response(JSON.stringify({ ok:false, message:"이미 실행 중" }), { headers:{ "Content-Type":"application/json" } });
  busy = true;
  try { const out = await runOnce({ dry:!!body.dry }); return new Response(JSON.stringify(out), { headers:{ "Content-Type":"application/json" } }); }
  catch (e){ return new Response(JSON.stringify({ ok:false, message:String(e && e.message || e) }), { status:500, headers:{ "Content-Type":"application/json" } }); }
  finally { busy = false; }
});
