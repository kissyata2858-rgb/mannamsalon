#!/usr/bin/env python3
"""진행일정 자동작업 서버 기능(sched-auto) 만들기
 index.html 의 진행일정·문토 코드에서 자동작업 부분을 잘라 와서
  · supabase/functions/sched-auto/index.ts (서버)
  · tools/sched/harness.js (어드민 화면에서 같은 코드를 '저장하지 않고' 돌려 보는 시험용)
 을 만듦"""
import re, base64, subprocess, os, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
t = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
ev = base64.b64decode(re.search(r'id="src-events">(.*?)</script>', t, re.S).group(1).strip()).decode()
app = [x for x in re.findall(r'<script(?![^>]*src=)[^>]*>(.*?)</script>', ev, re.S) if 'function syncConfirmed' in x][0]
mp = [x for x in re.findall(r'<script(?![^>]*src=)[^>]*>(.*?)</script>', t, re.S) if 'const MUNTO_FROM' in x][0]
os.makedirs('/tmp/sched', exist_ok=True)
open('/tmp/sched/app.js', 'w').write(app); open('/tmp/sched/munto.js', 'w').write(mp)
here = os.path.dirname(os.path.abspath(__file__))
core = subprocess.run(['node', os.path.join(here, 'slice.js'), '/tmp/sched/app.js', '/tmp/sched/munto.js'], capture_output=True, text=True, check=True).stdout
tpl = open(os.path.join(here, 'server_tpl.ts'), encoding='utf-8').read()
server = tpl.replace('/*__CORE__*/', core)
od = os.path.join(ROOT, 'supabase', 'functions', 'sched-auto'); os.makedirs(od, exist_ok=True)
open(os.path.join(od, 'index.ts'), 'w', encoding='utf-8').write(server)
# 시험용: 어드민 화면의 로그인된 Supabase 연결로, 항상 저장하지 않고(dry) 실행
h = server.replace('import { createClient } from "jsr:@supabase/supabase-js@2";', '')
h = h.replace('createClient(URL_, KEY_, { auth:{ persistSession:false } })', 'window.__cloud.client()')
h = re.sub(r'\nDeno\.serve\(.*', '\n', h, flags=re.S)
h = h.replace('const URL_ = Deno.env.get("SUPABASE_URL");', '').replace('const KEY_ = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");', '')
h = h.replace('tzShift:KST', 'tzShift:0')   # 브라우저는 이미 한국 시간
h = '// @ts-nocheck\n(function(){\n' + h.replace('// @ts-nocheck', '') + '\nwindow.__schedTest = (o) => runOnce({ ...(o || {}), dry:true });\n})();\n'
open(os.path.join(here, 'harness.js'), 'w', encoding='utf-8').write(h)
print('ok', len(server), len(h))
