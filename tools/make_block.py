#!/usr/bin/env python3
"""운영 어드민(index.html)에서 블록(줄) 단위 동기화 시험본(index-block.html)을 만든다.

- 이 기기의 데이터 저장소(IndexedDB·BroadcastChannel·동기화 상태)를 운영본과 분리
- 진행일정 동기화를 Supabase 시험용 표(blk_events · blk_rows · blk_kv)로 줄 단위로 주고받음
- 운영 표(orders·events·kv 등)에는 쓰지 않음 (읽기만) · 서버 함수 호출 막음
사용: python3 tools/make_block.py
"""
import base64, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
BLK_JS = open(os.path.join(ROOT, 'tools', 'block_sync.js'), encoding='utf-8').read()
BLK_FRAME = open(os.path.join(ROOT, 'tools', 'block_frame.js'), encoding='utf-8').read()


def rep(s, old, new, cnt=1):
    n = s.count(old)
    if n != cnt:
        sys.exit(f'바꿀 곳을 찾지 못함 ({n}개): {old[:80]!r}')
    return s.replace(old, new)


def frame_inject(s):
    """진행일정 화면에 2차(회차 하나씩 바로 주고받기) 연결"""
    i = s.find("function touch(ev){ if (!cloudReady) return; undoRecord(ev);")
    if i < 0 or s.count("function touch(ev){ if (!cloudReady) return; undoRecord(ev);") != 1:
        sys.exit('touch 를 찾지 못함')
    j = s.find("\n", i)
    s = s[:j + 1] + BLK_FRAME + "\n" + s[j + 1:]
    s = rep(s, "db.events = db.events.filter(e => e.id !== openId); delArm = false;", "blkDel(openId); db.events = db.events.filter(e => e.id !== openId); delArm = false;")
    s = rep(s, "  firstReady = false;\n  showLock(false);\n", "  firstReady = false;\n  showLock(false);\n  if (BLK_ON) try { parent.postMessage({ type:'blk-hello' }, '*'); } catch(e){}\n")
    # 서버가 기준이라 화면 저장소 쓰기는 덜 자주
    s = rep(s, "      .catch(() => { $('saved').textContent = '저장 실패 · 백업을 내보내 주세요'; });\n  }, 300);", "      .catch(() => { $('saved').textContent = '저장 실패 · 백업을 내보내 주세요'; });\n  }, 1000);")
    return s


def isolate(s):
    s = s.replace("'ilsong_note_photos'", "'blkt_ilsong_note_photos'")
    s = s.replace("'ilsong_note_db'", "'blkt_ilsong_note_db'")
    return s


t = src
# 1) 진행일정·포스터 화면 소스도 분리
for sid in ('src-events', 'src-poster'):
    m = re.search(r'(<script type="text/plain" id="%s">)(.*?)(</script>)' % sid, t, re.S)
    inner = base64.b64decode(m.group(2).strip()).decode('utf-8')
    inner = isolate(inner)
    if sid == 'src-events':
        inner = frame_inject(inner)
    t = t[:m.start(2)] + base64.b64encode(inner.encode('utf-8')).decode() + t[m.end(2):]
t = isolate(t)

# 2) 동기화 상태 저장 키 분리
t = rep(t, "ST_KEY = 'mannam_cloud_state_v1'", "ST_KEY = 'blkt_cloud_state_v1'")

# 3) 동기화 받기/보내기를 블록 방식으로 교체
#    pullDelta 의 받기 부분, pushAll 의 1)~3) 부분, 시작 시 initBases 를 블록 버전으로
t = rep(t, "  let mergedN = 0;\n  let pulling = null;", BLK_JS + "\n  let mergedN = 0;\n  let pulling = null;")
t = rep(t, """    const [evs, kvs] = await Promise.all([fetchAll('events', since), fetchAll('kv', since)]);
    let maxM = st.lastPull || ''; [...evs, ...kvs].forEach(r => { if (r.modified > maxM) maxM = r.modified; });
    const nE = await applyEvents(evs, kvs.find(r => r.key === 'events_meta'));
    const nK = await applyKv(kvs.filter(r => r.key !== 'events_meta'));""",
"""    const [evs, rws, kvs] = await Promise.all([fetchAll('blk_events', since), fetchAll('blk_rows', since), fetchAll('blk_kv', since)]);
    let maxM = st.lastPull || ''; [...evs, ...rws, ...kvs].forEach(r => { if (r.modified > maxM) maxM = r.modified; });
    const nE = await blkLocked(() => blkLive() ? blkRemote(evs, rws, kvs.find(r => r.key === 'events_meta')) : blkApply(evs, rws, kvs.find(r => r.key === 'events_meta')));
    const nK = 0;""")
i = t.find("    // 1) 일정: 바뀐 회차만, '내가 마지막으로 본 서버 버전'일 때만 저장")
j = t.find("    dirtyIdb = false; saveSt();", i)
if i < 0 or j < 0:
    sys.exit('pushAll 구간을 찾지 못함')
t = t[:i] + "    await blkLocked(blkPush);\n" + t[j:]
t = rep(t, "      if (!first){ try { await initBases(); } catch(e){ console.warn('[cloud] 기준본 만들기 실패', e); throw e; } }\n",
        "      try { await blkInit(); } catch(e){ console.warn('[blk] 기준본 만들기 실패', e); throw e; }\n")
t = rep(t, "const retry = () => pullDelta(false).then(() => initBases())", "const retry = () => pullDelta(false).then(() => blkInit())")
# 처음 로그인 경로(first)도 새로고침 없이 그대로 진행
t = rep(t, "      if (first){ await pushAll(); st.firstDone = Date.now(); saveSt(); if (got){ status('처음 동기화 완료 · 새로고침해요', 'ok'); setTimeout(() => location.reload(), 700); return; } }\n",
        "      if (first){ st.firstDone = Date.now(); saveSt(); }\n")
# 실시간: 시험용 표만 구독, 내 변경도 다른 기기(같은 계정)일 수 있으니 거르지 않음
t = rep(t, """    const kick = (p) => { const n = p && p.new; if (n && me && n.updated_by === me.id) return; clearTimeout(rtT); rtT = setTimeout(() => pullDelta(false).catch(() => {}), 700); };
    chan = sb.channel('mannam-sync').on('postgres_changes', { event:'*', schema:'public', table:'events' }, kick)
      .on('postgres_changes', { event:'*', schema:'public', table:'kv' }, kick).subscribe();""",
"""    const kick = () => { clearTimeout(rtT); rtT = setTimeout(() => pullDelta(false).catch(() => {}), 250); };
    chan = sb.channel('blk-sync').on('postgres_changes', { event:'*', schema:'public', table:'blk_events' }, (p) => { if (!blkRt('ev', p)) kick(); })
      .on('postgres_changes', { event:'*', schema:'public', table:'blk_rows' }, (p) => { if (!blkRt('row', p)) kick(); })
      .on('postgres_changes', { event:'*', schema:'public', table:'blk_kv' }, (p) => { if (!blkRt('kv', p)) kick(); }).subscribe();""")
# 진행일정 저장 후 전체 확인은 늦게(바로 올리기는 회차 단위로 따로 함)
t = rep(t, "if (d.type === 'saved' && d.by !== 'cloud'){ dirtyEv = true; schedule(1200); }", "if (d.type === 'saved' && d.by !== 'cloud'){ dirtyEv = true; schedule(4000); }")

# 4) 운영 표에 쓰지 않게: 시험용 표(blk_*) 말고는 읽기만, 서버 함수 호출 막기
t = rep(t, "  window.__cloud = { pushAll:", """  // 시험본 보호: 운영 표에는 읽기만 허용
  (function guardClient(){
    const wrap = () => { if (!sb || sb.__blkGuard) return; sb.__blkGuard = true;
      const of = sb.from.bind(sb);
      sb.from = (tb) => { const q = of(tb); if (/^blk_/.test(tb)) return q;
        ['insert', 'update', 'upsert', 'delete'].forEach(k => { q[k] = () => { const e = { message:'시험본에서는 운영 데이터(' + tb + ')를 바꿀 수 없어요' }; const r = Promise.resolve({ data:null, error:e });
          const chain = new Proxy(r, { get:(o, p) => p === 'then' || p === 'catch' || p === 'finally' ? o[p].bind(o) : () => chain }); return chain; }; });
        return q; };
      if (sb.functions) sb.functions.invoke = async () => ({ data:null, error:{ message:'시험본에서는 서버 함수를 부르지 않아요' } });
      try { const st0 = sb.storage.from.bind(sb.storage); sb.storage.from = (b) => { const s = st0(b); s.remove = async () => ({ data:null, error:{ message:'시험본' } }); return s; }; } catch(e){}
    };
    const iv = setInterval(() => { if (sb){ wrap(); } }, 50);
    setTimeout(() => clearInterval(iv), 60000);
  })();
  window.__cloud = { pushAll:""")

# 5) 시험본 표시
i_b = t.rfind("</body>"); t = t[:i_b] + """<div id="blkBanner" style="position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:2147483647;background:#7c3aed;color:#fff;font:600 12px/1.4 system-ui,sans-serif;padding:6px 14px;border-radius:999px;box-shadow:0 2px 10px rgba(0,0,0,.2);pointer-events:none">🧪 블록(줄) 단위 시험본 · 운영 데이터와 분리 · 진행일정만 시험해 주세요</div>
""" + t[i_b:]
t = t.replace("<title>", "<title>🧪시험본 · ", 1)

open(os.path.join(ROOT, 'index-block.html'), 'w', encoding='utf-8').write(t)
print('index-block.html 만듦', len(t))
