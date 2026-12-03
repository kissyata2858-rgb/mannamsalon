/* ===== 블록 시험본 2차 (진행일정 화면 쪽) =====
   · 고친 회차만 바로 부모(동기화)로 보냄 — 저장소 전체를 다시 읽고 쓰지 않음
   · 부모가 보낸 서버 변경(줄 단위)을 화면 데이터에 바로 끼워 넣고 그 부분만 다시 그림
   · 내가 아직 안 올린 같은 줄 변경은 칸 단위로 합침 · 자동 반영은 Ctrl+Z 대상이 아님 */
const BLK_ON = parent !== window;
let blkSeen = 0, blkApplying = 0;
const blkT = {};
const bJ = (() => { const s = (v) => Array.isArray(v) ? v.map(s) : (v && typeof v === 'object') ? Object.keys(v).sort().reduce((o, k) => { o[k] = s(v[k]); return o; }, {}) : v; return (v) => JSON.stringify(s(v === undefined ? null : v)); })();
const bCl = (v) => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
function bM3(b, l, r, depth){
  if (bJ(l) === bJ(b)) return bCl(r);
  if (bJ(r) === bJ(b) || bJ(r) === bJ(l)) return l;
  if (depth > 0 && l && r && typeof l === 'object' && typeof r === 'object' && !Array.isArray(l) && !Array.isArray(r)){
    const o = {}, b0 = (b && typeof b === 'object') ? b : {};
    new Set([...Object.keys(l), ...Object.keys(r)]).forEach(k => { const v = bM3(b0[k], l[k], r[k], depth - 1); if (v !== undefined) o[k] = v; });
    return o;
  }
  return l;   // 같은 칸을 둘 다 다르게 고침 → 내 것 유지(곧 서버에 올라감)
}
function blkFlush(id){
  clearTimeout(blkT[id]); delete blkT[id];
  const ev = db && db.events.find(e => e.id === id); if (!ev || ev.example) return;
  try { parent.postMessage({ type:'blk-ev', seen:blkSeen, ev:JSON.parse(JSON.stringify(ev)) }, '*'); } catch(e){}
}
function blkSend(ev){ if (!BLK_ON || blkApplying || !cloudReady || !ev || !ev.id) return; clearTimeout(blkT[ev.id]); blkT[ev.id] = setTimeout(() => blkFlush(ev.id), 120); }
function blkDel(id){ if (!BLK_ON || !id || !cloudReady) return; clearTimeout(blkT[id]); delete blkT[id]; try { parent.postMessage({ type:'blk-evdel', id }, '*'); } catch(e){} }
touch = (function(o){ return function(ev){ const r = o.apply(this, arguments); blkSend(ev); return r; }; })(touch);
applyState = (function(o){ return function(id, json){ const r = o.apply(this, arguments); if (json == null) blkDel(id); else blkSend(db.events.find(e => e.id === id)); return r; }; })(applyState);
const bFind = (id, hint) => {
  const evs = hint ? [db.events.find(e => e.id === hint)].concat(db.events) : db.events;
  for (const ev of evs){ if (!ev) continue; for (const sec of ['rows', 'excl']){ const a = ev[sec] || [], i = a.findIndex(x => x && x.id === id); if (i >= 0) return { ev, sec, i, r:a[i] }; } }
  return null;
};
let blkDrawT = null; const blkDrawIds = new Set();
function blkRedraw(){
  clearTimeout(blkDrawT);
  blkDrawT = setTimeout(() => {
    const a = document.activeElement, typing = a && (a.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(a.tagName));
    if (typing){ blkDrawT = setTimeout(blkRedraw, 400); return; }   // 입력 중이면 끝난 뒤 다시 그림
    blackCache = null; stIndex = null; strikeCache = { key:'', map:null };
    if (openId){ const ev = curEv(); if (!ev) closePage(); else if (blkDrawIds.has(ev.id)){ const pg = $('page'), st = pg.scrollTop; renderPage(ev); pg.scrollTop = st; } }
    blkDrawIds.clear(); renderAll();
  }, 30);
}
window.addEventListener('message', (e) => { const d = e.data || {};
  if (d.type === 'blk-resend'){ (d.ids || []).forEach(id => blkFlush(id)); return; }
  if (d.type !== 'blk-apply' || !db || !cloudReady) return;   // 답이 없으면 부모가 예전 방식으로 다시 보냄
  const before = new Map(), again = new Set(), miss = [];
  const snap = (ev) => { if (ev && !before.has(ev.id)) before.set(ev.id, evJSON(ev)); };
  let metaChanged = false, gone = 0;
  blkApplying++;
  try {
    blkSeen = Math.max(blkSeen, d.seq || 0);
    for (const x of d.evs || []){
      const i = db.events.findIndex(ev => ev.id === x.id);
      if (x.deleted){ if (i >= 0){ db.events.splice(i, 1); delete snapMap[x.id]; gone++; } continue; }
      let ev = db.events[i];
      if (!ev){ ev = Object.assign(bCl(x.data), { rows:[], excl:[] }); db.events.push(ev); before.set(ev.id, null); knownIds.add(ev.id); continue; }
      snap(ev);
      const lm = {}; Object.keys(ev).forEach(k => { if (!['rows', 'excl', 'updatedAt'].includes(k)) lm[k] = ev[k]; });
      const nm = x.base ? bM3(x.base, lm, x.data, 2) : bCl(x.data);
      if (x.base && bJ(nm) !== bJ(x.data)) again.add(ev.id);
      Object.keys(lm).forEach(k => { if (!(k in nm)) delete ev[k]; }); Object.assign(ev, bCl(nm));
    }
    for (const x of d.rows || []){
      const loc = bFind(x.id, x.from || x.ev);
      if (x.deleted){
        if (!loc) continue;
        if (x.base && bJ(loc.r) !== bJ(x.base)){ again.add(loc.ev.id); continue; }   // 내가 고친 줄을 남이 지움 → 내 것을 남기고 다시 올림
        snap(loc.ev); loc.ev[loc.sec].splice(loc.i, 1); continue;
      }
      let data = bCl(x.data);
      if (loc && x.base && bJ(loc.r) !== bJ(x.base)){ data = bM3(x.base, loc.r, x.data, 2); data.id = x.id; if (bJ(data) !== bJ(x.data)) again.add(loc.ev.id); }
      if (x.keep){ if (loc){ snap(loc.ev); loc.ev[loc.sec][loc.i] = data; } continue; }
      const tgt = db.events.find(ev => ev.id === x.ev); if (!tgt){ miss.push(x.ev); continue; }
      if (loc){ snap(loc.ev); loc.ev[loc.sec].splice(loc.i, 1); }
      snap(tgt); const arr = tgt[x.sec] || (tgt[x.sec] = []);
      let at = 0; if (x.after){ const j = arr.findIndex(r => r && r.id === x.after); at = j >= 0 ? j + 1 : arr.length; }
      arr.splice(at, 0, data);
    }
    if (d.meta && d.meta.data){
      const rm = d.meta.data, bm = d.meta.base;
      Object.keys(rm).forEach(k => { if (k === 'events' || k === 'savedBy' || k === 'savedAt') return; if (!bm || bJ(db[k]) === bJ(bm[k])){ if (bJ(db[k]) !== bJ(rm[k])){ db[k] = bCl(rm[k]); metaChanged = true; } } });
    }
  } finally { blkApplying--; }
  const now = Date.now(), u = {};
  before.forEach((pj, id) => { const ev = db.events.find(x => x.id === id); if (!ev) return; ev.updatedAt = now; if (pj) markAutoDiff(id, pj, ev); snapMap[id] = evJSON(ev); blkDrawIds.add(id); if (!again.has(id)) u[id] = now; });
  try { parent.postMessage({ type:'blk-applied', seq:d.seq, u, miss }, '*'); } catch(_){}
  again.forEach(id => blkFlush(id));
  (d.resend || []).forEach(id => blkFlush(id));
  if (before.size || gone || metaChanged){ save(); blkRedraw(); }
});
