
  /* ================= 블록(줄) 단위 동기화 (시험본) =================
     서버: blk_events(회차 정보 1회차=1칸) · blk_rows(참가자 1줄=1칸, 회차·구역·순서 포함) · blk_kv(공통값)
     기준본(bb) = 이 기기가 마지막으로 서버와 맞춘 상태. 바뀐 줄만 '내가 본 버전일 때만' 저장(아니면 칸 단위로 합쳐서 다시) */
  const BB_KEY = '__blk_base';
  let bb = null;
  async function loadBB(){ if (bb) return bb; try { bb = await kvGet(BB_KEY); } catch(e){} if (!bb || !bb.row) bb = { v:0, ev:{}, row:{}, u:{}, meta:null }; return bb; }
  let bbT = null; function saveBB(){ clearTimeout(bbT); bbT = setTimeout(() => { kvPut(BB_KEY, bb).catch(() => {}); }, 300); }
  const evMeta = (ev) => { const m = {}; Object.keys(ev).forEach(k => { if (!['rows', 'excl', 'updatedAt'].includes(k)) m[k] = ev[k]; }); return m; };
  const rowJ = (r) => J(r);
  const mK = (s) => { const m = /(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)(?:\.(\d+))?/.exec(s || ''); return m ? m[1] + 'T' + m[2] + '.' + (m[3] || '').padEnd(6, '0').slice(0, 6) : ''; };
  function mergeRow3(b, l, r){ const row = merge3Obj(b, l, r, false); row.c = merge3Obj(b && b.c, l && l.c, r && r.c, false); row.id = (l && l.id) || (r && r.id); return row; }
  // 서버 순서값(pos)으로 줄을 제자리에 끼워 넣기 (pos 를 아는 줄끼리 비교)
  function placeByPos(arr, row, pos){
    let at = arr.length;
    for (let i = 0; i < arr.length; i++){ const b = bb.row[arr[i].id]; if (b && typeof b.pos === 'number' && b.pos > pos){ at = i; break; } }
    arr.splice(at, 0, row);
  }
  function findRow(db, id, hintEv){
    const evs = hintEv ? [db.events.find(e => e.id === hintEv)].concat(db.events) : db.events;
    for (const ev of evs){ if (!ev) continue; for (const sec of ['rows', 'excl']){ const arr = ev[sec] || []; const i = arr.findIndex(x => x && x.id === id); if (i >= 0) return { ev, sec, i, r:arr[i] }; } }
    return null;
  }

  // 처음 한 번(또는 기준본이 없을 때): 서버 전체를 받아 이 기기 데이터를 서버 최신본으로 맞춤
  async function blkInit(force){
    await loadBB(); if (bb.v === 1 && !force) return false;
    status('최신 데이터 맞추는 중… (블록)', 'busy');
    const [evs, rws, metaQ] = await Promise.all([fetchAll('blk_events', ''), fetchAll('blk_rows', ''), sb.from('blk_kv').select('key,value,modified,deleted').eq('key', 'events_meta')]);
    let db = await kvGet('db'); if (!db || !Array.isArray(db.events)) db = { events:[] };
    const nb = { v:1, ev:{}, row:{}, u:{}, meta:null }, map = new Map(), out = [];
    evs.forEach(r => { if (r.deleted || !r.data) return; const ev = Object.assign({}, r.data, { rows:[], excl:[], updatedAt:Date.now() }); map.set(r.id, ev); out.push(ev); nb.ev[r.id] = { m:r.modified, d:clone(r.data) }; });
    rws.filter(r => !r.deleted && r.data && map.has(r.event_id)).sort((a, b) => a.pos - b.pos).forEach(r => {
      const ev = map.get(r.event_id); (ev[r.sec === 'excl' ? 'excl' : 'rows']).push(clone(r.data));
      nb.row[r.id] = { m:r.modified, ev:r.event_id, sec:r.sec === 'excl' ? 'excl' : 'rows', pos:r.pos, d:clone(r.data) }; });
    out.forEach(ev => { nb.u[ev.id] = ev.updatedAt; });
    const mr = metaQ.data && metaQ.data[0];
    if (mr && !mr.deleted && mr.value){ try { const m = JSON.parse(mr.value); Object.keys(m).forEach(k => { if (k !== 'events') db[k] = m[k]; }); nb.meta = { m:mr.modified, d:m }; } catch(e){} }
    db.events = out; db.savedBy = 'cloud'; db.savedAt = Date.now();
    await kvPut('db', db); bb = nb; await kvPut(BB_KEY, bb);
    try { bc && bc.postMessage({ type:'saved', by:'cloud', at:db.savedAt }); } catch(e){}
    return true;
  }

  // 받기: 바뀐 회차 정보·줄만 반영
  async function blkApply(evRows, rowRows, metaRow){
    await loadBB(); if (bb.v !== 1) return 0;
    if (!evRows.length && !rowRows.length && !metaRow) return 0;
    let db = await kvGet('db'); if (!db || !Array.isArray(db.events)) db = { events:[] };
    const byId = new Map(db.events.map(e => [e.id, e])), touched = new Set(); let n = 0;
    for (const r of evRows){
      const b = bb.ev[r.id]; if (b && mK(b.m) === mK(r.modified)) continue;
      if (r.deleted){ if (byId.has(r.id)){ db.events = db.events.filter(e => e.id !== r.id); byId.delete(r.id); n++; } delete bb.ev[r.id]; continue; }
      if (!r.data) continue;
      let ev = byId.get(r.id);
      if (!ev){ ev = Object.assign({}, r.data, { rows:[], excl:[] }); db.events.push(ev); byId.set(r.id, ev); }
      else { const lm = evMeta(ev), nm = (!b || J(lm) === J(b.d)) ? r.data : merge3Obj(b.d, lm, r.data, false);
        Object.keys(lm).forEach(k => { if (!(k in nm)) delete ev[k]; }); Object.assign(ev, clone(nm)); if (b && J(nm) !== J(r.data)) dirtyEv = true; }
      bb.ev[r.id] = { m:r.modified, d:clone(r.data) }; touched.add(ev); n++;
    }
    for (const r of rowRows.slice().sort((a, b) => a.pos - b.pos)){
      const b = bb.row[r.id]; if (b && mK(b.m) === mK(r.modified)) continue;
      const loc = findRow(db, r.id, (b && b.ev) || r.event_id);
      const sec = r.sec === 'excl' ? 'excl' : 'rows';
      if (r.deleted || !r.data){
        if (loc && (!b || rowJ(loc.r) === rowJ(b.d))){ loc.ev[loc.sec].splice(loc.i, 1); touched.add(loc.ev); n++; }
        else if (loc) dirtyEv = true;                                   // 내가 고친 줄을 남이 지움 → 내 것을 다시 올림
        delete bb.row[r.id]; continue;
      }
      const tgt = byId.get(r.event_id); if (!tgt){ bb.row[r.id] = { m:r.modified, ev:r.event_id, sec, pos:r.pos, d:clone(r.data) }; continue; }
      let row, keepPlace = false;
      if (loc && b && rowJ(loc.r) !== rowJ(b.d)){ row = mergeRow3(b.d, loc.r, r.data); dirtyEv = true; }   // 같은 줄을 둘 다 고침 → 칸 단위로 합침
      else row = clone(r.data);
      if (loc && b && (loc.ev.id !== b.ev || loc.sec !== b.sec)){ keepPlace = true; }                    // 내가 옮긴 줄은 내 자리 유지
      if (loc && keepPlace){ loc.ev[loc.sec][loc.i] = row; touched.add(loc.ev); }
      else {
        if (loc){ loc.ev[loc.sec].splice(loc.i, 1); touched.add(loc.ev); }
        tgt[sec] = tgt[sec] || []; bb.row[r.id] = { m:r.modified, ev:r.event_id, sec, pos:r.pos, d:clone(r.data) };
        placeByPos(tgt[sec], row, r.pos); touched.add(tgt);
      }
      bb.row[r.id] = { m:r.modified, ev:r.event_id, sec, pos:r.pos, d:clone(r.data) }; n++;
    }
    if (metaRow && metaRow.value && (!bb.meta || mK(bb.meta.m) !== mK(metaRow.modified))){
      try { const rm = JSON.parse(metaRow.value), bm = bb.meta && bb.meta.d, lm = metaOf(db, bm);
        const mm = !bm || J(lm) === J(bm) ? rm : merge3Obj(bm, lm, rm, true);
        Object.keys(mm).forEach(k => { if (k !== 'events') db[k] = mm[k]; }); if (bm && J(mm) !== J(rm)) dirtyEv = true;
        bb.meta = { m:metaRow.modified, d:rm }; n++; } catch(e){}
    }
    if (!n){ saveBB(); return 0; }
    const now = Date.now(); touched.forEach(ev => { ev.updatedAt = now; if (!dirtyEv) bb.u[ev.id] = now; });
    db.savedBy = 'cloud'; db.savedAt = now; await kvPut('db', db); saveBB();
    try { bc && bc.postMessage({ type:'saved', by:'cloud', at:db.savedAt }); } catch(e){}
    if (dirtyEv) schedule(300);
    return n;
  }

  // 보내기: 바뀐 회차 정보·줄만, 내가 본 버전일 때만
  async function blkPush(){
    await loadBB(); if (bb.v !== 1) return;
    let db = await kvGet('db'); if (!db || !Array.isArray(db.events)) return;
    if (blkLive() && (db.savedAt || 0) < lastApplyAt){ dirtyEv = true; schedule(2500); return; }   // 화면이 방금 받은 내용을 아직 저장 전 → 예전 저장본으로 비교하지 않음
    const seenEv = new Set(), seenRow = new Set(), evUp = [], rowUp = [], noisy = new Set();
    const backEv = [], backRow = []; let backMeta = null;
    for (const ev of db.events){
      if (ev.example) continue; seenEv.add(ev.id);
      const quiet = bb.u[ev.id] && (ev.updatedAt || 0) <= bb.u[ev.id];
      ['rows', 'excl'].forEach(sec => (ev[sec] || []).forEach(r => { if (r && r.id) seenRow.add(r.id); }));
      if (quiet) continue; noisy.add(ev.id);
      const meta = evMeta(ev), be = bb.ev[ev.id];
      if (!be || J(meta) !== J(be.d)) evUp.push({ id:ev.id, meta });
      for (const sec of ['rows', 'excl']){
        const arr = ev[sec] || []; let last = -Infinity;
        for (let i = 0; i < arr.length; i++){
          const r = arr[i]; if (!r || !r.id) continue; const br = bb.row[r.id];
          let pos;
          if (br && br.ev === ev.id && br.sec === sec && typeof br.pos === 'number' && br.pos > last) pos = br.pos;
          else { let next = null; for (let k = i + 1; k < arr.length; k++){ const bk = bb.row[arr[k] && arr[k].id]; if (bk && bk.ev === ev.id && bk.sec === sec && typeof bk.pos === 'number' && bk.pos > last){ next = bk.pos; break; } }
            pos = next == null ? (last === -Infinity ? 0 : last + 1024) : (last === -Infinity ? next - 1024 : (last + next) / 2); }
          last = pos;
          if (!br || br.ev !== ev.id || br.sec !== sec || br.pos !== pos || rowJ(br.d) !== rowJ(r)) rowUp.push({ id:r.id, ev:ev.id, sec, pos, d:r });
        }
      }
    }
    let evDel = Object.keys(bb.ev).filter(id => !seenEv.has(id));
    let rowDel = Object.keys(bb.row).filter(id => !seenRow.has(id) && !evDel.includes(bb.row[id].ev) && noisy.has(bb.row[id].ev));
    // 안전장치: 회차 삭제는 하나씩 하는 일 · 줄도 한 번에 많이 사라지면 이 기기 데이터가 덜 들어온 것 → 지우지 않고 서버에서 다시 맞춤
    if (evDel.length > 3 || rowDel.length > 60){ console.warn('[blk] 한꺼번에 사라짐(회차 ' + evDel.length + ' · 줄 ' + rowDel.length + ') — 지우지 않고 다시 받아요'); evDel = []; rowDel = []; bb.v = 0; saveBB(); setTimeout(() => blkInit(true).catch(() => {}), 300); return; }
    const total = evUp.length + rowUp.length + evDel.length + rowDel.length;
    if (total) status('올리는 중… (' + total + '줄)', 'busy');
    let changedLocal = false;
    const one = async (tb, id) => { const { data, error } = await sb.from(tb).select('*').eq('id', id).maybeSingle(); if (error) throw error; return data; };
    // 회차 정보
    for (const u of evUp){
      let cur = u.meta;
      for (let tries = 0; tries < 4; tries++){
        const b = bb.ev[u.id];
        if (!b){ const { data, error } = await sb.from('blk_events').upsert({ id:u.id, data:cur, deleted:false }).select('id,modified'); if (error) throw error; bb.ev[u.id] = { m:data[0].modified, d:clone(cur) }; break; }
        const { data, error } = await sb.from('blk_events').update({ data:cur, deleted:false }).eq('id', u.id).eq('modified', b.m).select('id,modified'); if (error) throw error;
        if (data && data.length){ bb.ev[u.id] = { m:data[0].modified, d:clone(cur) }; break; }
        const sv = await one('blk_events', u.id); if (!sv || sv.deleted){ delete bb.ev[u.id]; continue; }
        cur = merge3Obj(b.d, cur, sv.data, false); bb.ev[u.id] = { m:sv.modified, d:clone(sv.data) };
        const ev = db.events.find(e => e.id === u.id); if (ev){ Object.assign(ev, clone(cur)); changedLocal = true; }
      }
      if (J(cur) !== J(u.meta)) backEv.push({ id:u.id, data:clone(cur), base:u.meta });
    }
    // 새 줄은 한꺼번에, 바뀐 줄은 하나씩 조건부로
    const fresh = rowUp.filter(u => !bb.row[u.id]), upd = rowUp.filter(u => bb.row[u.id]);
    for (let i = 0; i < fresh.length; i += 300){
      const part = fresh.slice(i, i + 300);
      const { data, error } = await sb.from('blk_rows').upsert(part.map(u => ({ id:u.id, event_id:u.ev, sec:u.sec, pos:u.pos, data:u.d, deleted:false }))).select('id,modified'); if (error) throw error;
      const mm = new Map((data || []).map(x => [x.id, x.modified])); part.forEach(u => { if (mm.has(u.id)) bb.row[u.id] = { m:mm.get(u.id), ev:u.ev, sec:u.sec, pos:u.pos, d:clone(u.d) }; });
    }
    for (const u of upd){
      let cur = u.d, place = { ev:u.ev, sec:u.sec, pos:u.pos };
      for (let tries = 0; tries < 4; tries++){
        const b = bb.row[u.id];
        if (!b){ const { data, error } = await sb.from('blk_rows').upsert({ id:u.id, event_id:place.ev, sec:place.sec, pos:place.pos, data:cur, deleted:false }).select('id,modified'); if (error) throw error; bb.row[u.id] = { m:data[0].modified, ...place, d:clone(cur) }; break; }
        const { data, error } = await sb.from('blk_rows').update({ event_id:place.ev, sec:place.sec, pos:place.pos, data:cur, deleted:false }).eq('id', u.id).eq('modified', b.m).select('id,modified'); if (error) throw error;
        if (data && data.length){ bb.row[u.id] = { m:data[0].modified, ...place, d:clone(cur) }; break; }
        // 그 사이 다른 기기가 같은 줄을 고침 → 칸 단위로 합쳐서 다시
        const sv = await one('blk_rows', u.id); if (!sv || sv.deleted){ delete bb.row[u.id]; continue; }
        const merged = mergeRow3(b.d, cur, sv.data);
        const iMoved = b.ev !== u.ev || b.sec !== u.sec || b.pos !== u.pos;
        if (!iMoved) place = { ev:sv.event_id, sec:sv.sec, pos:sv.pos };
        bb.row[u.id] = { m:sv.modified, ev:sv.event_id, sec:sv.sec, pos:sv.pos, d:clone(sv.data) };
        cur = merged; const loc = findRow(db, u.id, u.ev); if (loc){ loc.ev[loc.sec][loc.i] = merged; changedLocal = true; }
      }
      if (rowJ(cur) !== rowJ(u.d)) backRow.push({ id:u.id, keep:true, data:clone(cur), base:u.d });
    }
    // 지운 줄·회차
    for (const id of rowDel){
      const b = bb.row[id]; if (!b) continue;
      const { data, error } = await sb.from('blk_rows').update({ deleted:true }).eq('id', id).eq('modified', b.m).select('id'); if (error) throw error;
      if (data && data.length){ delete bb.row[id]; continue; }
      const sv = await one('blk_rows', id);
      if (!sv || sv.deleted){ delete bb.row[id]; continue; }
      if (rowJ(sv.data) !== rowJ(b.d)){   // 남이 그 사이 고친 줄 → 지우지 않고 되살림
        const ev = db.events.find(e => e.id === sv.event_id); if (ev){ placeByPos(ev[sv.sec] = ev[sv.sec] || [], clone(sv.data), sv.pos); changedLocal = true; }
        bb.row[id] = { m:sv.modified, ev:sv.event_id, sec:sv.sec, pos:sv.pos, d:clone(sv.data) };
        backRow.push({ id, ev:sv.event_id, sec:sv.sec === 'excl' ? 'excl' : 'rows', pos:sv.pos, data:clone(sv.data), base:null });
      } else { await sb.from('blk_rows').update({ deleted:true }).eq('id', id); delete bb.row[id]; }
    }
    for (const id of evDel){
      const b = bb.ev[id]; if (!b) continue;
      const { error } = await sb.from('blk_events').update({ deleted:true }).eq('id', id); if (error) throw error;
      delete bb.ev[id];
      const ids = Object.keys(bb.row).filter(rid => bb.row[rid].ev === id);
      for (let i = 0; i < ids.length; i += 200){ await sb.from('blk_rows').update({ deleted:true }).in('id', ids.slice(i, i + 200)); }
      ids.forEach(rid => delete bb.row[rid]);
    }
    // 공통값
    const lm = metaOf(db, bb.meta && bb.meta.d);
    if (!bb.meta || J(lm) !== J(bb.meta.d)){
      for (let tries = 0; tries < 4; tries++){
        const cur = metaOf(db, bb.meta && bb.meta.d), mj = JSON.stringify(cur);
        if (!bb.meta){ const { data:ex } = await sb.from('blk_kv').select('key,value,modified').eq('key', 'events_meta').maybeSingle();
          if (!ex){ const { data, error } = await sb.from('blk_kv').upsert({ key:'events_meta', value:mj, deleted:false }).select('key,modified'); if (error) throw error; bb.meta = { m:data[0].modified, d:clone(cur) }; break; }
          let rm = {}; try { rm = JSON.parse(ex.value || '{}'); } catch(e){} bb.meta = { m:ex.modified, d:rm }; continue; }
        const { data, error } = await sb.from('blk_kv').update({ value:mj, deleted:false }).eq('key', 'events_meta').eq('modified', bb.meta.m).select('key,modified'); if (error) throw error;
        if (data && data.length){ bb.meta = { m:data[0].modified, d:clone(cur) }; break; }
        const { data:ex } = await sb.from('blk_kv').select('key,value,modified').eq('key', 'events_meta').maybeSingle(); if (!ex){ bb.meta = null; continue; }
        let rm = {}; try { rm = JSON.parse(ex.value || '{}'); } catch(e){}
        const mm = merge3Obj(bb.meta.d, cur, rm, true); Object.keys(mm).forEach(k => { db[k] = mm[k]; }); bb.meta = { m:ex.modified, d:rm }; changedLocal = true; backMeta = { data:clone(mm), base:clone(cur) };
      }
    }
    db.events.forEach(ev => { if (!ev.example) bb.u[ev.id] = Math.max(bb.u[ev.id] || 0, ev.updatedAt || 0); });
    if (changedLocal && blkLive()){ changedLocal = false; computeAfter(backRow); sendApply(backEv, backRow, [], backMeta, null); }   // 화면이 열려 있으면 합친 줄만 바로 보냄
    if (changedLocal){ const now = Date.now(); db.events.forEach(ev => { ev.updatedAt = now; bb.u[ev.id] = now; }); db.savedBy = 'cloud'; db.savedAt = now; await kvPut('db', db); try { bc && bc.postMessage({ type:'saved', by:'cloud', at:db.savedAt }); } catch(e){} }
    saveBB(); dirtyEv = false;
  }

  // 운영 데이터를 시험용 표로 복사 (시험본 화면에서 window.__blkCopy() 로 실행)
  window.__blkCopy = async function(){
    status('운영 데이터를 시험용 표로 복사 중…', 'busy');
    const evs = (await fetchAll('events', '')).filter(r => !r.deleted && r.data);
    const { data:km } = await sb.from('kv').select('value').eq('key', 'events_meta').maybeSingle();
    // 기존 시험 데이터 지우기
    for (const tb of ['blk_rows', 'blk_events']){ const { error } = await sb.from(tb).delete().neq('id', ''); if (error) throw error; }
    await sb.from('blk_kv').delete().neq('key', '');
    const evRows = [], rowRows = [];
    evs.forEach(r => { const ev = r.data; const meta = evMeta(ev); evRows.push({ id:r.id, data:meta, deleted:false });
      ['rows', 'excl'].forEach(sec => (ev[sec] || []).forEach((row, i) => { if (row && row.id) rowRows.push({ id:row.id, event_id:r.id, sec, pos:i * 1024, data:row, deleted:false }); })); });
    // 줄 id 가 회차끼리 겹치면 뒤의 것은 새 id 로
    const seen = new Set(); rowRows.forEach(x => { if (seen.has(x.id)){ x.id = x.id + '_' + Math.random().toString(36).slice(2, 7); x.data = Object.assign({}, x.data, { id:x.id }); } seen.add(x.id); });
    for (let i = 0; i < evRows.length; i += 300){ const { error } = await sb.from('blk_events').insert(evRows.slice(i, i + 300)); if (error) throw error; status('복사 중… 회차 ' + Math.min(i + 300, evRows.length) + '/' + evRows.length, 'busy'); }
    for (let i = 0; i < rowRows.length; i += 500){ const { error } = await sb.from('blk_rows').insert(rowRows.slice(i, i + 500)); if (error) throw error; status('복사 중… 줄 ' + Math.min(i + 500, rowRows.length) + '/' + rowRows.length, 'busy'); }
    if (km && km.value) await sb.from('blk_kv').insert({ key:'events_meta', value:km.value, deleted:false });
    st.lastPull = ''; saveSt(); bb = null; await kvPut(BB_KEY, { v:0, ev:{}, row:{}, u:{}, meta:null });
    await blkInit(true); st.lastPull = new Date().toISOString(); saveSt();
    status('복사 완료 · 회차 ' + evRows.length + ' · 줄 ' + rowRows.length, 'ok');
    return { events:evRows.length, rows:rowRows.length };
  };

  /* ================= 2차: 회차 하나씩 바로 주고받기 (전체 데이터를 다시 읽지 않음) =================
     · 진행일정 화면이 고친 회차만 바로 보내 줌(blk-ev) → 그 회차만 기준본과 비교해서 바뀐 줄만 올림
     · 서버 실시간 알림에 담긴 줄 내용을 그대로 화면에 보냄(blk-apply) → 화면이 그 줄만 고침
     · 화면이 받았다는 답(blk-applied)이 없으면 예전 방식(저장소 다시 읽기)으로 다시 받음 */
  let blkChain = Promise.resolve();
  function blkLocked(fn){ const p = blkChain.then(() => fn()); blkChain = p.catch(() => {}); return p; }
  let blkWin = null, blkHello = false, blkSeq = 0, lastApplyAt = 0, fastBusy = false, pendDelT = null;
  const evSeq = {}, fastEv = new Map(), pendDel = new Map(), unacked = new Map();
  const blkLive = () => !!(blkHello && blkWin && !blkWin.closed);
  const blkOne = async (tb, id) => { const { data, error } = await sb.from(tb).select('*').eq('id', id).maybeSingle(); if (error) throw error; return data; };

  function computeAfter(ops){
    const need = new Set(ops.filter(o => !o.deleted && !o.keep && o.ev).map(o => o.ev)); if (!need.size) return;
    const idx = new Map(); need.forEach(e => idx.set(e, []));
    for (const id in bb.row){ const b = bb.row[id], l = idx.get(b.ev); if (l) l.push([b.sec, b.pos, id]); }
    ops.sort((a, b) => (typeof a.pos === 'number' ? a.pos : -Infinity) - (typeof b.pos === 'number' ? b.pos : -Infinity));
    ops.forEach(o => { if (o.deleted || o.keep || !o.ev) return; let best = null, bp = -Infinity;
      idx.get(o.ev).forEach(([s, p, id]) => { if (s === o.sec && id !== o.id && p < o.pos && p > bp){ bp = p; best = id; } }); o.after = best; });
  }
  function sendApply(evs, rows, resend, meta, prev){
    if (!evs.length && !rows.length && !(resend && resend.length) && !meta) return;
    const seq = ++blkSeq; lastApplyAt = Date.now();
    evs.forEach(x => { evSeq[x.id] = seq; }); rows.forEach(x => { if (x.ev) evSeq[x.ev] = seq; if (x.from) evSeq[x.from] = seq; });
    if (prev) unacked.set(seq, { prev, t:setTimeout(() => lostApply(seq), 6000) });
    try { blkWin.postMessage({ type:'blk-apply', seq, evs, rows, resend:resend || [], meta:meta || null }, '*'); } catch(e){ if (prev) lostApply(seq); }
  }
  // 화면이 반영하지 못함 → 기준본을 반영 전으로 되돌리고 예전 방식으로 다시 받음
  function lostApply(seq){
    const u = unacked.get(seq); if (!u) return; unacked.delete(seq); clearTimeout(u.t); blkHello = false;
    console.warn('[blk] 화면이 반영을 못 받음 → 저장소 방식으로 다시 받아요');
    blkLocked(async () => {
      u.prev.ev.forEach(([id, b]) => { if (b) bb.ev[id] = b; else delete bb.ev[id]; });
      u.prev.row.forEach(([id, b]) => { if (b) bb.row[id] = b; else delete bb.row[id]; });
      if (u.prev.meta !== undefined) bb.meta = u.prev.meta;
      saveBB(); if (u.prev.minM && (!st.lastPull || u.prev.minM < st.lastPull)){ st.lastPull = u.prev.minM; saveSt(); }
    }).then(() => pullDelta(false)).catch(() => {});
  }

  // 서버에서 바뀐 회차·줄 → 화면으로 바로 (실시간 알림·1분 확인 둘 다 여기로)
  function blkRemote(evRows, rowRows, metaRow){
    if (!bb || bb.v !== 1) return 0;
    const evOps = [], rowOps = [], resend = new Set(), prev = { ev:[], row:[], meta:undefined, minM:'' };
    const note = (m) => { if (m && (!prev.minM || m < prev.minM)) prev.minM = m; };
    const busy = (e) => { if (e && fastEv.has(e)){ fastEv.delete(e); resend.add(e); } };   // 아직 안 올린 그 회차 내용은 화면에서 다시 받음
    for (const r of evRows){
      const b = bb.ev[r.id]; if (b && mK(b.m) >= mK(r.modified)) continue;
      prev.ev.push([r.id, b]); note(r.modified); busy(r.id);
      if (r.deleted){ if (b){ delete bb.ev[r.id]; evOps.push({ id:r.id, deleted:true }); } continue; }
      if (!r.data) continue;
      evOps.push({ id:r.id, data:r.data, base:b ? b.d : null }); bb.ev[r.id] = { m:r.modified, d:clone(r.data) };
    }
    for (const r of rowRows.slice().sort((a, b) => a.pos - b.pos)){
      const b = bb.row[r.id]; if (b && mK(b.m) >= mK(r.modified)) continue;
      const sec = r.sec === 'excl' ? 'excl' : 'rows';
      if (r.deleted || !r.data){ if (b){ prev.row.push([r.id, b]); note(r.modified); busy(b.ev); rowOps.push({ id:r.id, deleted:true, ev:b.ev, base:b.d }); delete bb.row[r.id]; pendDel.delete(r.id); } continue; }
      if (b && b.ev === r.event_id && b.sec === sec && b.pos === r.pos && rowJ(b.d) === rowJ(r.data)){ b.m = r.modified; continue; }   // 내가 올린 것의 메아리
      prev.row.push([r.id, b]); note(r.modified); busy(r.event_id); busy(b && b.ev);
      const op = { id:r.id, ev:r.event_id, sec, pos:r.pos, data:r.data, base:b ? b.d : null }; if (b && b.ev !== r.event_id) op.from = b.ev;
      rowOps.push(op); bb.row[r.id] = { m:r.modified, ev:r.event_id, sec, pos:r.pos, d:clone(r.data) };
    }
    let metaOp = null;
    if (metaRow && metaRow.value && (!bb.meta || mK(bb.meta.m) < mK(metaRow.modified))){
      try { const rm = JSON.parse(metaRow.value); metaOp = { data:rm, base:bb.meta ? bb.meta.d : null }; prev.meta = bb.meta; note(metaRow.modified); bb.meta = { m:metaRow.modified, d:rm }; } catch(e){}
    }
    const n = evOps.length + rowOps.length + (metaOp ? 1 : 0);
    if (!n && !resend.size){ saveBB(); return 0; }
    computeAfter(rowOps); saveBB();
    sendApply(evOps, rowOps, [...resend], metaOp, n ? prev : null);
    return n;
  }
  const rtQ = { ev:[], row:[], meta:null }; let rtT2 = null;
  function blkRt(kind, p){
    const n = p && p.new; if (!blkLive() || !n || !bb || bb.v !== 1) return false;
    if (kind === 'kv'){ if (n.key !== 'events_meta') return false; rtQ.meta = n; }
    else { if (!n.id || (!n.deleted && n.data === undefined)) return false; rtQ[kind].push(n); }
    clearTimeout(rtT2); rtT2 = setTimeout(() => {
      const q = { ev:rtQ.ev.splice(0), row:rtQ.row.splice(0), meta:rtQ.meta }; rtQ.meta = null;
      blkLocked(() => blkRemote(q.ev, q.row, q.meta)).catch(e => { console.warn('[blk] 실시간 반영 실패', e); pullDelta(false).catch(() => {}); });
    }, 10);
    return true;
  }

  // 화면이 보낸 회차 하나 → 바뀐 줄만 올림
  async function fastPushEv(ev){
    await loadBB(); if (bb.v !== 1 || !ev || !ev.id || ev.example) return;
    const id = ev.id, backEv = [], backRow = [];
    const meta = evMeta(ev), be = bb.ev[id];
    if (!be || J(meta) !== J(be.d)){
      let cur = meta;
      for (let t = 0; t < 4; t++){
        const b = bb.ev[id];
        if (!b){ const { data, error } = await sb.from('blk_events').upsert({ id, data:cur, deleted:false }).select('id,modified'); if (error) throw error; bb.ev[id] = { m:data[0].modified, d:clone(cur) }; break; }
        const { data, error } = await sb.from('blk_events').update({ data:cur, deleted:false }).eq('id', id).eq('modified', b.m).select('id,modified'); if (error) throw error;
        if (data && data.length){ bb.ev[id] = { m:data[0].modified, d:clone(cur) }; break; }
        const sv = await blkOne('blk_events', id); if (!sv || sv.deleted){ delete bb.ev[id]; continue; }
        cur = merge3Obj(b.d, cur, sv.data, false); bb.ev[id] = { m:sv.modified, d:clone(sv.data) };
      }
      if (J(cur) !== J(meta)) backEv.push({ id, data:clone(cur), base:meta });
    }
    const present = new Set(), fresh = [], upd = [];
    for (const sec of ['rows', 'excl']){
      const arr = ev[sec] || []; let last = -Infinity;
      for (let i = 0; i < arr.length; i++){
        const r = arr[i]; if (!r || !r.id || present.has(r.id)) continue; present.add(r.id); pendDel.delete(r.id);
        const br = bb.row[r.id]; let pos;
        if (br && br.ev === id && br.sec === sec && typeof br.pos === 'number' && br.pos > last) pos = br.pos;
        else { let next = null; for (let k = i + 1; k < arr.length; k++){ const bk = bb.row[arr[k] && arr[k].id]; if (bk && bk.ev === id && bk.sec === sec && typeof bk.pos === 'number' && bk.pos > last){ next = bk.pos; break; } }
          pos = next == null ? (last === -Infinity ? 0 : last + 1024) : (last === -Infinity ? next - 1024 : (last + next) / 2); }
        last = pos;
        if (!br || br.ev !== id || br.sec !== sec || br.pos !== pos || rowJ(br.d) !== rowJ(r)) (br ? upd : fresh).push({ id:r.id, ev:id, sec, pos, d:r });
      }
    }
    if (fresh.length || upd.length) status('올리는 중… (' + (fresh.length + upd.length) + '줄)', 'busy');
    if (fresh.length){
      const { data, error } = await sb.from('blk_rows').upsert(fresh.map(u => ({ id:u.id, event_id:u.ev, sec:u.sec, pos:u.pos, data:u.d, deleted:false }))).select('id,modified'); if (error) throw error;
      const mm = new Map((data || []).map(x => [x.id, x.modified])); fresh.forEach(u => { if (mm.has(u.id)) bb.row[u.id] = { m:mm.get(u.id), ev:u.ev, sec:u.sec, pos:u.pos, d:clone(u.d) }; });
    }
    for (const u of upd){
      let cur = u.d, place = { ev:u.ev, sec:u.sec, pos:u.pos }, moved = false;
      for (let t = 0; t < 4; t++){
        const b = bb.row[u.id];
        if (!b){ const { data, error } = await sb.from('blk_rows').upsert({ id:u.id, event_id:place.ev, sec:place.sec, pos:place.pos, data:cur, deleted:false }).select('id,modified'); if (error) throw error; bb.row[u.id] = { m:data[0].modified, ...place, d:clone(cur) }; break; }
        const { data, error } = await sb.from('blk_rows').update({ event_id:place.ev, sec:place.sec, pos:place.pos, data:cur, deleted:false }).eq('id', u.id).eq('modified', b.m).select('id,modified'); if (error) throw error;
        if (data && data.length){ bb.row[u.id] = { m:data[0].modified, ...place, d:clone(cur) }; break; }
        const sv = await blkOne('blk_rows', u.id); if (!sv || sv.deleted){ delete bb.row[u.id]; continue; }   // 남이 지운 줄을 내가 고침 → 되살림
        const iMoved = b.ev !== u.ev || b.sec !== u.sec || b.pos !== u.pos;
        if (!iMoved){ place = { ev:sv.event_id, sec:sv.sec === 'excl' ? 'excl' : 'rows', pos:sv.pos }; moved = place.ev !== u.ev || place.sec !== u.sec; }
        cur = mergeRow3(b.d, cur, sv.data);
        bb.row[u.id] = { m:sv.modified, ev:sv.event_id, sec:sv.sec === 'excl' ? 'excl' : 'rows', pos:sv.pos, d:clone(sv.data) };
      }
      if (moved) backRow.push({ id:u.id, ev:place.ev, sec:place.sec, pos:place.pos, data:clone(cur), base:u.d, from:u.ev });
      else if (rowJ(cur) !== rowJ(u.d)) backRow.push({ id:u.id, keep:true, data:clone(cur), base:u.d });
    }
    // 이 회차에서 빠진 줄: 다른 회차로 옮긴 것일 수 있어 잠깐 기다렸다 지움
    const missing = []; for (const rid in bb.row){ if (bb.row[rid].ev === id && !present.has(rid)) missing.push(rid); }
    if (missing.length > 30){ console.warn('[blk] 한 회차에서 ' + missing.length + '줄이 한꺼번에 빠짐 — 바로 지우지 않고 전체 확인으로 넘김'); dirtyEv = true; schedule(2000); }
    else if (missing.length){ missing.forEach(rid => pendDel.set(rid, id)); clearTimeout(pendDelT); pendDelT = setTimeout(() => blkLocked(flushDel).catch(e => { status('동기화 오류 · ' + (e.message || e), 'err'); }), 1200); }
    bb.u[id] = Math.max(bb.u[id] || 0, ev.updatedAt || 0); saveBB();
    if (backEv.length || backRow.length){ computeAfter(backRow); sendApply(backEv, backRow, [], null, null); }
  }
  async function flushDel(){
    const items = [...pendDel.entries()]; pendDel.clear(); const back = [];
    for (const [rid, evId] of items){
      const b = bb.row[rid]; if (!b || b.ev !== evId) continue;
      const { data, error } = await sb.from('blk_rows').update({ deleted:true }).eq('id', rid).eq('modified', b.m).select('id'); if (error) throw error;
      if (data && data.length){ delete bb.row[rid]; continue; }
      const sv = await blkOne('blk_rows', rid); if (!sv || sv.deleted){ delete bb.row[rid]; continue; }
      if (rowJ(sv.data) !== rowJ(b.d)){   // 남이 그 사이 고친 줄 → 지우지 않고 되살림
        const sec = sv.sec === 'excl' ? 'excl' : 'rows';
        bb.row[rid] = { m:sv.modified, ev:sv.event_id, sec, pos:sv.pos, d:clone(sv.data) };
        back.push({ id:rid, ev:sv.event_id, sec, pos:sv.pos, data:clone(sv.data), base:null });
      } else { await sb.from('blk_rows').update({ deleted:true }).eq('id', rid); delete bb.row[rid]; }
    }
    saveBB(); if (back.length && blkLive()){ computeAfter(back); sendApply([], back, [], null, null); }
  }
  async function fastDelEv(id){
    await loadBB(); if (bb.v !== 1 || !bb.ev[id]) return;
    const { error } = await sb.from('blk_events').update({ deleted:true }).eq('id', id); if (error) throw error;
    delete bb.ev[id]; delete bb.u[id];
    const ids = Object.keys(bb.row).filter(r => bb.row[r].ev === id);
    for (let i = 0; i < ids.length; i += 200){ const { error:e2 } = await sb.from('blk_rows').update({ deleted:true }).in('id', ids.slice(i, i + 200)); if (e2) throw e2; }
    ids.forEach(r => { delete bb.row[r]; pendDel.delete(r); }); saveBB();
  }
  function runFast(){
    if (fastBusy) return; fastBusy = true;
    blkLocked(async () => { const items = [...fastEv.values()]; fastEv.clear(); for (const ev of items) await fastPushEv(ev); })
      .then(() => { if (ready && !fastEv.size) status('동기화됨 ' + hhmm(), 'ok'); })
      .catch(e => { status('동기화 오류 · ' + (e.message || e), 'err'); dirtyEv = true; schedule(3000); })
      .finally(() => { fastBusy = false; if (fastEv.size) runFast(); });
  }
  addEventListener('message', (e) => { const d = e.data || {}; if (typeof d.type !== 'string' || d.type.indexOf('blk-') !== 0) return;
    if (d.type === 'blk-hello'){ blkWin = e.source; blkHello = true; return; }
    if (d.type === 'blk-ev' && d.ev && d.ev.id){ blkWin = e.source; blkHello = true;
      if ((d.seen || 0) < (evSeq[d.ev.id] || 0)){ try { e.source.postMessage({ type:'blk-resend', ids:[d.ev.id] }, '*'); } catch(_){} return; }   // 내가 보낸 최신 내용을 반영하기 전 상태 → 반영 뒤 다시 받음
      fastEv.set(d.ev.id, d.ev); runFast(); return; }
    if (d.type === 'blk-evdel' && d.id){ fastEv.delete(d.id); blkLocked(() => fastDelEv(d.id)).catch(err => status('동기화 오류 · ' + (err.message || err), 'err')); return; }
    if (d.type === 'blk-applied'){ const u = unacked.get(d.seq); if (u){ clearTimeout(u.t); unacked.delete(d.seq); }
      if (d.u && bb){ Object.keys(d.u).forEach(id => { bb.u[id] = Math.max(bb.u[id] || 0, d.u[id] || 0); }); saveBB(); }
      if (Array.isArray(d.miss) && d.miss.length) blkLocked(() => repairEv(d.miss)).catch(() => {}); }
  });

  // 화면에 없는 회차에 줄이 왔을 때: 그 회차를 기준본 내용으로 통째로 다시 보내 줌
  function repairEv(ids){
    if (!blkLive()) return; const evs = [], rows = [];
    [...new Set(ids)].forEach(id => { const b = bb.ev[id]; if (!b) return; evs.push({ id, data:clone(b.d), base:null });
      for (const rid in bb.row){ const r = bb.row[rid]; if (r.ev === id) rows.push({ id:rid, ev:id, sec:r.sec, pos:r.pos, data:clone(r.d), base:null }); } });
    if (!evs.length) return; computeAfter(rows); sendApply(evs, rows, [], null, null);
  }
