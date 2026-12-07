// 진행일정 앱(아이프레임) 코드에서 자동작업에 필요한 선언만 잘라 서버용 코드로 만듦
// node slice.js <app.js> <munto_parent.js> > core.js
const fs = require('fs'), acorn = require('acorn'), walk = require('acorn-walk');
function topDecls(src){
  const ast = acorn.parse(src, { ecmaVersion:'latest', sourceType:'script', allowReturnOutsideFunction:true });
  let body = null;
  for (const st of ast.body){ if (st.type === 'ExpressionStatement' && st.expression.type === 'CallExpression' && st.expression.callee.type === 'FunctionExpression'){ body = st.expression.callee.body.body; break; } }
  const decls = [], nameOf = {};
  body.forEach((st, i) => { let names = [];
    if (st.type === 'FunctionDeclaration') names = [st.id.name];
    else if (st.type === 'VariableDeclaration') st.declarations.forEach(d => { if (d.id.type === 'Identifier') names.push(d.id.name); });
    const refs = new Set(); walk.full(st, n => { if (n.type === 'Identifier') refs.add(n.name); });
    decls.push({ i, names, start:st.start, end:st.end, refs:[...refs] }); names.forEach(n => { nameOf[n] = i; }); });
  return { decls, nameOf };
}
function closure(src, roots, stubs){
  const { decls, nameOf } = topDecls(src); const seen = new Set(), st = roots.map(n => nameOf[n]);
  for (const r of roots) if (nameOf[r] == null) throw new Error('없는 함수: ' + r);
  while (st.length){ const i = st.pop(); if (i == null || seen.has(i)) continue; seen.add(i);
    if (decls[i].names.some(n => stubs.has(n))) continue;
    decls[i].refs.forEach(r => { const j = nameOf[r]; if (j != null && !seen.has(j)) st.push(j); }); }
  return [...seen].sort((a, b) => a - b).map(i => decls[i]).filter(d => !d.names.some(n => stubs.has(n))).map(d => src.slice(d.start, d.end));
}
const [appFile, muntoFile] = process.argv.slice(2);
const app = fs.readFileSync(appFile, 'utf8'), mp = fs.readFileSync(muntoFile, 'utf8');
const APP_STUBS = new Set(('$ toast save saveNow touch remember undoRecord undoPush markAutoDiff renderSide renderHead renderCal renderTodayBar renderWeek renderList renderAll openPage ' +
  'renderPage redrawTable updateSum updUndCnt renderUnd renderBlack chkShow freshNotify verSchedule verAdd verBaseline verFlush loadThumbs paintSel paintSel0 selBadge stickHead ' +
  'tableBlock rowHtml renderHot curEv ordersForCheck loadBooked pullOrders bc mergeFrom kvPut kvGet idb idbP tx photoGet renderVerAll sortedEvents searchEvents sideEvItem renderYears').split(/\s+/));
const APP_ROOTS = ['syncConfirmed', 'muntoSync', 'muntoPastLink', 'fixMovedMissing', 'fixMovedBack', 'fixAutoRows', 'fixMallEvents', 'fixAutoDups', 'muntoColors', 'fillNamesByUid', 'fixOrdDups', 'dayHeadCheck', 'muntoUidDedupe'];
const appCode = closure(app, APP_ROOTS, APP_STUBS);
const M_STUBS = new Set(['socMap', 'members', 'pending', 'nameByUid', 'nameOf', 'loading', 'loadedOnce', 'nameConflicts', 'idb', 'idbP', 'kv', 'CACHE']);
// 문토 쪽은 필요한 선언만 이름으로 골라 씀 (화면·저장소 코드가 딸려 오지 않게)
const M_PICK = ['MUNTO_FROM', 'WD', 'pad', 'kst', 'brOf', 'parseAnswer', 'SURN', 'JOBS', 'isName', 'payload', 'pastReady', 'pastPayload'];
const mCode = (() => { const { decls } = topDecls(mp); const got = new Set(); const out = decls.filter(d => d.names.some(n => M_PICK.includes(n))).map(d => { d.names.forEach(n => got.add(n)); return mp.slice(d.start, d.end); });
  M_PICK.forEach(n => { if (!got.has(n)) throw new Error('문토 코드에 없음: ' + n); }); return out; })();
const out = `// ===== 자동 생성 (tools/sched/slice.js) — 직접 고치지 마세요: index.html 의 진행일정 코드에서 잘라 옴 =====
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
${appCode.join('\n')}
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
${mCode.join('\n')}
  return { set(s, m, p, n){ socMap = s; members = m; pending = p; nameByUid = n; }, payload, pastPayload, pastReady, MUNTO_FROM };
}
`;
process.stdout.write(out);
