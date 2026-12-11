// 매리살롱 고객 앱 서버 (Supabase Edge Function 이름: marry · Verify JWT 끔)
// 고객 앱(https://marrysalon.nana59688.workers.dev)이 부르는 유일한 서버예요.
// 표 · 저장소는 서버 비밀키로만 만지고, 고객은 인증번호로 받은 로그인 토큰으로만 자기 줄을 읽고 써요.
//
// Supabase → Edge Functions → Secrets
//   OTP_PROVIDER       nhn_sms | nhn_alimtalk | test   (없으면 인증번호를 보내지 않음)
//   NHN_SMS_APPKEY · NHN_SMS_SECRET · NHN_SMS_FROM          (nhn_sms) NHN Cloud SMS 앱키 · 시크릿 키 · 등록 발신번호
//   NHN_ATA_APPKEY · NHN_ATA_SECRET · NHN_ATA_SENDERKEY · NHN_ATA_TPL   (nhn_alimtalk) 알림톡 앱키 · 시크릿 키 · 발신 키 · 인증번호 템플릿 코드
//   NHN_ATA_PARAM      (선택) 템플릿 안 인증번호 변수 이름, 기본 '인증번호'
//   OTP_TEST_PHONES    (선택) 시험용 번호, 쉼표로 구분 — 문자를 보내지 않고, 결제 명단에 없어도 다음 토요일 회차로 들어가요
//   OTP_TEST_CODE      (선택) 시험용 번호의 고정 인증번호 (예: 12345678) — 없으면 화면에 그때그때 번호가 나와요
//   MARRY_CRON_KEY     자동 삭제(매시간) 호출용 비밀값 — marry_tables.sql 의 cron 과 같은 값
//
// 보관 · 삭제 규칙
//   · 서류는 고객 앱에서 압축(gzip)해서 올림
//   · 참가확정(서류 모두 통과) 6개월 뒤: 서류 · 사진 파일 삭제 (명단 줄은 이전 참가 확인용으로 남김)
//   · 환불(주문 취소) · 탈퇴 · 회차가 지났는데 참가확정이 안 된 사람(등록 실패): 줄과 파일 모두 바로 삭제
//   ALLOW_ORIGIN       (선택) 고객 앱 주소, 기본 https://marrysalon.nana59688.workers.dev
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) || '';
const ORIGINS = (env('ALLOW_ORIGIN') || 'https://marrysalon.nana59688.workers.dev').split(',').map(s => s.trim()).filter(Boolean);
const corsOf = (req: Request) => {
  const o = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) || /^http:\/\/localhost(:\d+)?$/.test(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
};
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const BUCKET = 'mr-files';
const DOC_KEYS: Record<string, { req: boolean; multi?: boolean }> = { work: { req: true }, marriage: { req: true }, income: { req: true }, edu: { req: true }, license: { req: false }, asset: { req: true, multi: true } };
const MR_RE = /메리지|매리살롱|메리살롱|매리지/;
const OTP_MIN = 3, SEND_MAX = 5, TRY_MAX = 5, SESSION_DAYS = 180, KEEP_DAYS = 183;

const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '');
const now = () => new Date();
async function sha(s: string) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
const pepper = () => env('OTP_PEPPER') || env('SUPABASE_SERVICE_ROLE_KEY').slice(-24);
const ymd = (d: Date) => new Date(d.getTime() + 9 * 36e5).toISOString().slice(0, 10);   // 한국 날짜
const nextSat = () => { const d = new Date(Date.now() + 9 * 36e5); d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7 || 7)); return d.toISOString().slice(0, 10); };
const testPhones = () => env('OTP_TEST_PHONES').split(',').map(digits).filter(Boolean);
class Fail extends Error { constructor(public code: string, msg: string) { super(msg); } }

/* ---------- 주문관리 주문 → 결제 명단 ---------- */
// 일정 이름의 '12/13' · '12.13' · '12월 13일'을 날짜로 (주문 시각 기준 연도)
function sessionOf(o: any): string | null {
  const t = String(o.event || '') + ' ' + String(o.product || '');
  const m = t.match(/(\d{1,2})\s*[./월]\s*(\d{1,2})(?!\d)/); if (!m) return null;
  const mo = +m[1], d = +m[2]; if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  const ot = String(o.time || ''); const od = ot.length >= 6 ? new Date(2000 + +ot.slice(0, 2), +ot.slice(2, 4) - 1, +ot.slice(4, 6)) : now();
  const y = od.getFullYear() + (mo < od.getMonth() + 1 - 6 ? 1 : 0);
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
async function memberFromOrders(phone: string) {
  const { data } = await db.from('orders').select('id,time,gender,age,name,phone,stat,event,product').eq('phone', phone).limit(50);
  const L = (data || []).filter((o: any) => MR_RE.test(String(o.event || '') + ' ' + String(o.product || '')) && o.stat !== '취소');
  const today = ymd(now());
  const live = L.filter((o: any) => (sessionOf(o) || '') >= today);   // 지난 회차 주문으로는 다시 만들지 않음
  if (!live.length) return null;
  const o = live.sort((a: any, b: any) => String(b.time).localeCompare(String(a.time)))[0];
  const row = { phone, name: String(o.name || ''), gender: o.gender === '여' ? '여' : '남', age: String(o.age || ''), session: sessionOf(o), order_id: String(o.id), src: 'order' };
  const { data: ins } = await db.from('mr_members').upsert(row, { onConflict: 'phone', ignoreDuplicates: true }).select('*');
  if (ins && ins[0]) return ins[0];
  const { data: ex } = await db.from('mr_members').select('*').eq('phone', phone).maybeSingle();
  return ex;
}
async function memberOf(phone: string) {
  const { data } = await db.from('mr_members').select('*').eq('phone', phone).maybeSingle();
  if (data) return data;
  if (testPhones().includes(phone)) {
    const { data: t } = await db.from('mr_members').upsert({ phone, name: '시험', gender: '남', age: '', session: nextSat(), src: 'test' }, { onConflict: 'phone', ignoreDuplicates: true }).select('*');
    if (t && t[0]) return t[0];
  }
  return await memberFromOrders(phone);
}

/* ---------- 삭제 ---------- */
function filesOf(m: any) {
  const out: string[] = [];
  (m.photos || []).forEach((p: any) => p && p.path && out.push(p.path));
  Object.values(m.docs || {}).forEach((d: any) => (d.files || []).forEach((f: any) => f.path && out.push(f.path)));
  return out;
}
async function removeFiles(paths: string[]) { for (let i = 0; i < paths.length; i += 100) await db.storage.from(BUCKET).remove(paths.slice(i, i + 100)); }
async function erase(m: any) {   // 줄 · 파일 · 로그인 · 인증번호 모두 지움
  const extra: string[] = [];
  for (const dir of ['photo', ...Object.keys(DOC_KEYS).map(k => 'doc-' + k)]) { const { data } = await db.storage.from(BUCKET).list(`${m.phone}/${dir}`, { limit: 100 }); (data || []).forEach((o: any) => extra.push(`${m.phone}/${dir}/${o.name}`)); }
  await removeFiles([...new Set([...filesOf(m), ...extra])]);
  await db.from('mr_sessions').delete().eq('phone', m.phone);
  await db.from('mr_otp').delete().eq('phone', m.phone);
  await db.from('mr_members').delete().eq('phone', m.phone);
}
async function purge() {
  const { data: rows } = await db.from('mr_members').select('*').limit(5000);
  const L = rows || []; const today = ymd(now()); const out = { erased: 0, expired: 0 };
  // 주문이 모두 취소됐는지 (환불)
  const phones = L.filter((m: any) => m.src === 'order').map((m: any) => m.phone);
  const liveOrder = new Set<string>();
  for (let i = 0; i < phones.length; i += 200) {
    const { data } = await db.from('orders').select('phone,stat,event,product').in('phone', phones.slice(i, i + 200));
    (data || []).forEach((o: any) => { if (o.stat !== '취소' && MR_RE.test(String(o.event || '') + ' ' + String(o.product || ''))) liveOrder.add(String(o.phone)); });
  }
  for (const m of L) {
    const refunded = m.cancelled || (m.src === 'order' && !liveOrder.has(m.phone));
    const failed = m.status !== 'approved' && m.session && m.session < today;
    if (refunded || m.withdrawn_at || failed) { await erase(m); out.erased++; continue; }
    if (m.status === 'approved' && m.approved_at && Date.now() - new Date(m.approved_at).getTime() > KEEP_DAYS * 864e5 && (filesOf(m).length || Object.keys(m.docs || {}).length)) {
      await removeFiles(filesOf(m)); await db.from('mr_members').update({ docs: {}, photos: [], files_purged_at: now().toISOString() }).eq('phone', m.phone); out.expired++;
    }
  }
  await db.from('mr_otp').delete().lt('window_at', new Date(Date.now() - 864e5).toISOString());
  await db.from('mr_sessions').delete().lt('expires_at', now().toISOString());
  return out;
}

/* ---------- 인증번호 보내기 ---------- */
async function sendCode(phone: string, code: string) {
  const p = env('OTP_PROVIDER');
  if (p === 'nhn_sms') {
    const r = await fetch(`https://api-sms.cloud.toast.com/sms/v3.0/appKeys/${env('NHN_SMS_APPKEY')}/sender/auth/sms`, {
      method: 'POST', headers: { 'Content-Type': 'application/json;charset=UTF-8', 'X-Secret-Key': env('NHN_SMS_SECRET') },
      body: JSON.stringify({ body: `[매리살롱] 인증번호 [${code}]를 입력해 주세요. (${OTP_MIN}분 안에)`, sendNo: digits(env('NHN_SMS_FROM')), recipientList: [{ recipientNo: phone }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !(j.header && j.header.isSuccessful)) throw new Fail('send', 'NHN 문자 실패: ' + ((j.header && j.header.resultMessage) || r.status));
    return;
  }
  if (p === 'nhn_alimtalk') {
    const r = await fetch(`https://api-alimtalk.cloud.toast.com/alimtalk/v2.3/appkeys/${env('NHN_ATA_APPKEY')}/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json;charset=UTF-8', 'X-Secret-Key': env('NHN_ATA_SECRET') },
      body: JSON.stringify({ senderKey: env('NHN_ATA_SENDERKEY'), templateCode: env('NHN_ATA_TPL'), recipientList: [{ recipientNo: phone, templateParameter: { [env('NHN_ATA_PARAM') || '인증번호']: code } }] }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !(j.header && j.header.isSuccessful)) throw new Fail('send', 'NHN 알림톡 실패: ' + ((j.header && j.header.resultMessage) || r.status));
    return;
  }
  if (p === 'test') return;
  throw new Fail('not_ready', '인증번호 발송을 준비 중이에요. 잠시 뒤 다시 시도하거나 카카오톡으로 문의해 주세요.');
}

/* ---------- 로그인 토큰 ---------- */
async function auth(token: unknown) {
  const t = String(token || ''); if (t.length < 20) throw new Fail('auth', '다시 로그인해 주세요');
  const { data } = await db.from('mr_sessions').select('phone,expires_at').eq('token_hash', await sha(t)).maybeSingle();
  if (!data || new Date(data.expires_at) < now()) throw new Fail('auth', '로그인이 끝났어요. 다시 로그인해 주세요');
  const { data: m } = await db.from('mr_members').select('*').eq('phone', data.phone).maybeSingle();
  if (!m || m.withdrawn_at) throw new Fail('auth', '로그인할 수 없는 계정이에요');
  return m;
}
async function view(m: any) {
  const paths: string[] = [];
  (m.photos || []).forEach((p: any) => p && p.path && paths.push(p.path));
  Object.values(m.docs || {}).forEach((d: any) => (d.files || []).forEach((f: any) => f.path && paths.push(f.path)));
  const urls: Record<string, string> = {};
  if (paths.length) { const { data } = await db.storage.from(BUCKET).createSignedUrls(paths, 3600); (data || []).forEach((x: any) => { if (x.signedUrl) urls[x.path] = x.signedUrl; }); }
  return {
    phone: m.phone, pay: { name: m.name, gender: m.gender, age: m.age, session: m.session }, consent: m.consent, answers: m.answers || {},
    photos: (m.photos || []).map((p: any) => ({ path: p.path, url: urls[p.path] || '' })),
    docs: Object.fromEntries(Object.entries(m.docs || {}).map(([k, d]: any) => [k, { ...d, files: (d.files || []).map((f: any) => ({ name: f.name, size: f.size, at: f.at, path: f.path, gz: !!f.gz, type: f.type || '', url: urls[f.path] || '' })) }])),
    status: m.status, dirty: m.dirty, submittedAt: m.submitted_at, resubmittedAt: m.resubmitted_at, approvedAt: m.approved_at, photoReason: m.photo_reason, event: m.event || null,
  };
}
const editable = (m: any) => { if (m.status === 'approved') throw new Fail('locked', '참가확정 뒤에는 수정할 수 없어요. 카카오톡으로 문의해 주세요'); };
async function upd(phone: string, patch: Record<string, unknown>) {
  const { data, error } = await db.from('mr_members').update(patch).eq('phone', phone).select('*').single();
  if (error) throw new Fail('db', '저장하지 못했어요. 잠시 뒤 다시 해 주세요');
  return data;
}

/* ---------- 처리 ---------- */
async function handle(b: any) {
  const a = String(b.action || '');

  if (a === 'otp_send') {
    const phone = digits(b.phone); const mode = b.mode === 'login' ? 'login' : 'signup';
    if (!/^01[016789]\d{7,8}$/.test(phone)) throw new Fail('phone', '번호 형식을 확인해 주세요');
    const m = await memberOf(phone);
    if (!m || m.cancelled) throw new Fail('not_paid', '결제 명단에 없는 번호예요. 결제한 번호로 가입하거나 카톡으로 문의해 주세요');
    if (m.withdrawn_at) throw new Fail('gone', '탈퇴한 번호예요. 궁금한 점은 카카오톡으로 문의해 주세요');
    if (mode === 'signup' && m.signed_at) throw new Fail('signed', '이미 가입한 번호예요. 로그인해 주세요');
    if (mode === 'login' && !m.signed_at) throw new Fail('not_signed', '아직 가입하지 않은 번호예요. 가입하기를 눌러 주세요');
    const { data: o } = await db.from('mr_otp').select('*').eq('phone', phone).maybeSingle();
    const fresh = !o || now().getTime() - new Date(o.window_at).getTime() > 30 * 60e3;
    const sends = fresh ? 0 : o.sends;
    if (sends >= SEND_MAX) throw new Fail('rate', '인증번호는 30분에 5번까지 받을 수 있어요. 잠시 뒤 다시 해 주세요');
    const isTest = testPhones().includes(phone); const fixed = isTest ? digits(env('OTP_TEST_CODE')) : '';
    const code = fixed || String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
    if (!isTest) await sendCode(phone, code);
    await db.from('mr_otp').upsert({ phone, code_hash: await sha(pepper() + phone + code), expires_at: new Date(Date.now() + OTP_MIN * 60e3).toISOString(), tries: 0, sends: sends + 1, window_at: fresh ? now().toISOString() : o.window_at });
    return { ok: true, seconds: OTP_MIN * 60, name: m.name, len: code.length, ...(isTest && !fixed ? { testCode: code } : {}) };
  }

  if (a === 'otp_verify') {
    const phone = digits(b.phone); const code = digits(b.code); const mode = b.mode === 'login' ? 'login' : 'signup';
    const { data: o } = await db.from('mr_otp').select('*').eq('phone', phone).maybeSingle();
    if (!o || !o.code_hash || new Date(o.expires_at) < now()) throw new Fail('expired', '시간이 지났어요. 인증번호를 다시 받아 주세요');
    if (o.tries >= TRY_MAX) throw new Fail('tries', '5번 틀렸어요. 인증번호를 다시 받아 주세요');
    if (o.code_hash !== await sha(pepper() + phone + code)) {
      await db.from('mr_otp').update({ tries: o.tries + 1 }).eq('phone', phone);
      throw new Fail('wrong', `인증번호가 맞지 않아요 (${o.tries + 1} / ${TRY_MAX})`);
    }
    await db.from('mr_otp').update({ code_hash: null, tries: 0, sends: 0 }).eq('phone', phone);
    let m = await memberOf(phone);
    if (!m || m.cancelled || m.withdrawn_at) throw new Fail('not_paid', '로그인할 수 없는 번호예요');
    if (!m.signed_at) { if (mode === 'login') throw new Fail('not_signed', '아직 가입하지 않은 번호예요'); m = await upd(phone, { signed_at: now().toISOString() }); }
    const token = [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, '0')).join('');
    await db.from('mr_sessions').insert({ token_hash: await sha(token), phone, expires_at: new Date(Date.now() + SESSION_DAYS * 864e5).toISOString() });
    return { ok: true, token, me: await view(m) };
  }

  if (a === 'purge') {
    if (!env('MARRY_CRON_KEY') || b.key !== env('MARRY_CRON_KEY')) throw new Fail('auth', '권한이 없어요');
    return { ok: true, ...(await purge()) };
  }

  const m = await auth(b.token);
  const phone = m.phone;

  if (a === 'me') return { ok: true, me: await view(m) };

  if (a === 'save') {
    editable(m); const patch: Record<string, unknown> = {};
    if (b.answers && typeof b.answers === 'object') { const s = JSON.stringify(b.answers); if (s.length > 60000) throw new Fail('big', '답변이 너무 길어요'); patch.answers = b.answers; }
    if (b.consent && typeof b.consent === 'object') patch.consent = { ...b.consent, at: now().toISOString() };
    if (!Object.keys(patch).length) return { ok: true };
    await upd(phone, patch); return { ok: true };
  }

  if (a === 'upload') {   // 올릴 자리(서명된 주소)를 받음 → 고객 앱이 파일을 바로 저장소로 올림 → attach
    editable(m);
    const kind = b.kind === 'doc' ? 'doc' : 'photo'; const type = String(b.type || ''); const gz = kind === 'doc' && !!b.gz;
    if (kind === 'photo' ? !/^image\//.test(type) : !(/^image\//.test(type) || type === 'application/pdf')) throw new Fail('type', 'PDF나 사진 파일만 올릴 수 있어요');
    if (!(+b.size > 0 && +b.size <= 10 * 1024 * 1024)) throw new Fail('size', '파일 한 개는 10MB까지 올릴 수 있어요');
    if (kind === 'doc' && !DOC_KEYS[String(b.key)]) throw new Fail('key', '서류 종류를 확인해 주세요');
    const ext = (type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : 'jpg') + (gz ? '.gz' : '');
    const path = `${phone}/${kind === 'doc' ? 'doc-' + b.key : 'photo'}/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new Fail('storage', '올릴 준비를 하지 못했어요. 잠시 뒤 다시 해 주세요');
    return { ok: true, path, url: data.signedUrl };
  }

  if (a === 'attach') {
    editable(m);
    const kind = b.kind === 'doc' ? 'doc' : 'photo'; const path = String(b.path || '');
    if (!path.startsWith(phone + '/') || path.includes('..')) throw new Fail('path', '파일 경로가 맞지 않아요');
    const dirty = m.status ? { dirty: true } : {};
    if (kind === 'photo') {
      const photos = (m.photos || []).slice(); if (photos.length >= 3) throw new Fail('max', '사진은 3장까지예요');
      photos.push({ path, at: Date.now() });
      const patch: Record<string, unknown> = { photos, ...dirty }; if (m.photo_reason && photos.length >= 2) patch.photo_reason = null;
      return { ok: true, me: await view(await upd(phone, patch)) };
    }
    const key = String(b.key); const def = DOC_KEYS[key]; if (!def) throw new Fail('key', '서류 종류를 확인해 주세요');
    const docs = { ...(m.docs || {}) }; const file = { path, name: String(b.name || '파일').slice(0, 120), size: +b.size || 0, orig: +b.orig || 0, type: String(b.type || ''), gz: path.endsWith('.gz'), at: Date.now() };
    const old = docs[key] || { files: [] };
    let files;
    if (def.multi) { files = (old.files || []).concat([file]); if (files.length > 10) throw new Fail('max', '자산 서류는 10개까지 올릴 수 있어요'); }
    else { files = [file]; const gone = (old.files || []).map((f: any) => f.path).filter(Boolean); if (gone.length) await db.storage.from(BUCKET).remove(gone); }
    docs[key] = { files, state: 'up', at: Date.now(), changed: !!m.status };
    return { ok: true, me: await view(await upd(phone, { docs, ...dirty })) };
  }

  if (a === 'remove') {
    editable(m); const dirty = m.status ? { dirty: true } : {};
    if (b.kind === 'photo') {
      const photos = (m.photos || []).slice(); const [p] = photos.splice(+b.index, 1);
      if (p && p.path) await db.storage.from(BUCKET).remove([p.path]);
      return { ok: true, me: await view(await upd(phone, { photos, ...dirty })) };
    }
    const key = String(b.key); const docs = { ...(m.docs || {}) }; const d = docs[key]; if (!d) return { ok: true, me: await view(m) };
    const files = (d.files || []).slice(); const [f] = files.splice(+b.index || 0, 1);
    if (f && f.path) await db.storage.from(BUCKET).remove([f.path]);
    if (files.length) docs[key] = { ...d, files, state: 'up', reason: null }; else delete docs[key];
    return { ok: true, me: await view(await upd(phone, { docs, ...dirty })) };
  }

  if (a === 'submit' || a === 'resubmit') {
    editable(m);
    if ((m.photos || []).length < 2) throw new Fail('photos', '사진을 2장 이상 올려 주세요');
    const docs = { ...(m.docs || {}) };
    for (const [k, d] of Object.entries(DOC_KEYS)) if (d.req && !(docs[k] && (docs[k].files || []).length)) throw new Fail('docs', '필수 서류를 모두 올려 주세요');
    if ((m.answers || {}).marital === '재혼') throw new Fail('marital', '이번 행사는 초혼인 분만 참가할 수 있어요');
    for (const k of Object.keys(docs)) { const d = docs[k]; if (d.state === 'rej' || !d.state) docs[k] = { ...d, state: 'up', reason: null }; }
    const t = now().toISOString();
    const patch: Record<string, unknown> = { docs, status: 'submitted', dirty: false, photo_reason: null, photo_state: null };
    if (a === 'submit' && !m.submitted_at) patch.submitted_at = t; else patch.resubmitted_at = t;
    return { ok: true, me: await view(await upd(phone, patch)) };
  }

  if (a === 'logout') { if (b.token) await db.from('mr_sessions').delete().eq('token_hash', await sha(String(b.token))); return { ok: true }; }

  if (a === 'withdraw') {
    await erase(m);   // 탈퇴 = 바로 삭제
    return { ok: true };
  }

  throw new Fail('action', '알 수 없는 요청이에요');
}

Deno.serve(async (req) => {
  const cors = corsOf(req);
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ ok: false, error: 'POST만 받아요' }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    return json(await handle(b));
  } catch (e) {
    if (e instanceof Fail) return json({ ok: false, code: e.code, error: e.message });
    console.error(e);
    return json({ ok: false, code: 'server', error: '잠시 문제가 생겼어요. 잠시 뒤 다시 해 주세요' }, 500);
  }
});
