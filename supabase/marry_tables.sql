-- 매리살롱 (메리지 로테이션) 고객 앱 — Supabase SQL Editor 에서 한 번 실행
-- 고객은 표에 직접 접근하지 못하고, Edge Function 'marry'(서버 비밀키)만 읽고 써요.
-- 어드민(로그인한 운영자)은 표와 서류 저장소를 직접 읽고 심사 결과를 써요.

-- 1) 결제 명단 + 고객 작성 내용 (휴대폰 번호 하나 = 한 줄)
create table if not exists public.mr_members (
  phone text primary key,                   -- 숫자만 (01012345678)
  name text not null default '',            -- 결제 명단 이름
  gender text not null default '',          -- 남 | 여
  age text not null default '',             -- 주문의 나이 칸 그대로
  session date,                             -- 참가 회차 (토요일)
  order_id text,                            -- orders.id (주문관리 주문)
  src text not null default 'order',        -- order | manual
  cancelled boolean not null default false, -- 주문 취소
  signed_at timestamptz,                    -- 고객 앱 가입
  consent jsonb,
  answers jsonb not null default '{}'::jsonb,
  photos jsonb not null default '[]'::jsonb,   -- [{ path, at }]
  docs jsonb not null default '{}'::jsonb,     -- { work: { files:[{ path, name, size, type, at }], state, reason, at } }
  status text,                              -- null(작성 중) | submitted | rejected | approved
  dirty boolean not null default false,
  submitted_at timestamptz,
  resubmitted_at timestamptz,
  rejected_at timestamptz,
  approved_at timestamptz,
  photo_state text,
  photo_reason text,
  event jsonb,                              -- 승인할 때 어드민이 넣는 일시 · 장소 { when, place, way }
  msgs jsonb not null default '[]'::jsonb,  -- 알림톡 기록
  withdrawn_at timestamptz,
  purge_at timestamptz,
  files_purged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mr_members_session on public.mr_members (session);

create or replace function public.mr_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists mr_members_touch on public.mr_members;
create trigger mr_members_touch before update on public.mr_members for each row execute function public.mr_touch();

-- 2) 인증번호 · 로그인 (서버 전용)
create table if not exists public.mr_otp (
  phone text primary key,
  code_hash text,
  expires_at timestamptz,
  tries int not null default 0,
  sends int not null default 0,
  window_at timestamptz not null default now()
);
create table if not exists public.mr_sessions (
  token_hash text primary key,
  phone text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists mr_sessions_phone on public.mr_sessions (phone);

alter table public.mr_members enable row level security;
alter table public.mr_otp enable row level security;
alter table public.mr_sessions enable row level security;
drop policy if exists "admin all" on public.mr_members;
create policy "admin all" on public.mr_members for all to authenticated using (true) with check (true);
-- mr_otp · mr_sessions 는 정책 없음 = 서버(service role)만 사용

do $$ begin
  begin alter publication supabase_realtime add table public.mr_members; exception when others then null; end;
end $$;

-- 3) 서류 · 사진 저장소 (비공개)
insert into storage.buckets (id, name, public, file_size_limit)
values ('mr-files', 'mr-files', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

drop policy if exists "mr-files admin read" on storage.objects;
create policy "mr-files admin read" on storage.objects for select to authenticated using (bucket_id = 'mr-files');
drop policy if exists "mr-files admin delete" on storage.objects;
create policy "mr-files admin delete" on storage.objects for delete to authenticated using (bucket_id = 'mr-files');

alter table public.mr_members add column if not exists files_purged_at timestamptz;

-- 4) 자동 삭제 (매시간 정각 5분)
--   · 환불(주문 취소) · 탈퇴 · 회차가 지났는데 승인 안 된 사람 → 정보 · 파일 모두 삭제
--   · 승인(서류 모두 통과)된 날부터 6개월(183일)이 지나면 → 서류 · 사진 파일 삭제
--   <MARRY_CRON_KEY> 자리에 Supabase Secrets 의 MARRY_CRON_KEY 와 같은 값을 넣고 실행하세요.
create extension if not exists pg_cron;
create extension if not exists pg_net;
do $$ begin perform cron.unschedule('marry-purge'); exception when others then null; end $$;
select cron.schedule('marry-purge', '5 * * * *', $cron$
  select net.http_post(
    url := 'https://jhgtzkckrejluxfpausw.supabase.co/functions/v1/marry',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"action":"purge","key":"<MARRY_CRON_KEY>"}'::jsonb
  );
$cron$);
