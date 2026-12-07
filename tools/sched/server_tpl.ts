// @ts-nocheck
// Supabase Edge Function: sched-auto — 진행일정 명단 자동작업을 서버 한 곳에서 실행
//  · 확정 인원 넣기(프립·자사몰), 결제취소·입금대기, 문토 반영, 당일 인원체크, 날짜변경 복구, 중복 정리
//  · 어드민 화면에 있던 자동작업 코드를 그대로 잘라 와서 실행함 (tools/sched/make.py 로 생성 · 직접 고치지 말 것)
//  · 줄(블록) 단위로 저장: 바뀐 줄만, 서버 버전(modified)이 그대로일 때만 저장 → 다른 사람이 방금 고친 줄은 덮어쓰지 않고 다음 실행에서 다시 판단
//  · body { dry:true } 이면 저장하지 않고 바꿀 내용만 돌려줌
import { createClient } from "jsr:@supabase/supabase-js@2";

/*__CORE__*/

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
