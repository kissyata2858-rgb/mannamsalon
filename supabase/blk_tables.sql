-- 블록(줄) 단위 동기화 시험용 표 — 운영 표(events, kv)는 건드리지 않음
create table if not exists public.blk_events (
  id text primary key,
  data jsonb,                       -- 회차 정보(제목·날짜·지점·열 설정 등, 참가자 줄 제외)
  deleted boolean not null default false,
  modified timestamptz not null default clock_timestamp(),
  updated_by uuid default auth.uid()
);
create table if not exists public.blk_rows (
  id text primary key,              -- 참가자 줄 id
  event_id text not null,
  sec text not null default 'rows', -- rows(본문) | excl(데이터미포함)
  pos double precision not null default 0,   -- 순서 (사이에 끼워 넣기 쉬운 소수)
  data jsonb,                       -- 줄 내용
  deleted boolean not null default false,
  modified timestamptz not null default clock_timestamp(),
  updated_by uuid default auth.uid()
);
create table if not exists public.blk_kv (
  key text primary key,
  value text,
  deleted boolean not null default false,
  modified timestamptz not null default clock_timestamp(),
  updated_by uuid default auth.uid()
);
create index if not exists blk_rows_modified on public.blk_rows (modified);
create index if not exists blk_rows_event on public.blk_rows (event_id);
create index if not exists blk_events_modified on public.blk_events (modified);

-- 저장할 때마다 서버 시각으로 modified 갱신 (기기 시계를 쓰지 않음)
create or replace function public.blk_touch() returns trigger language plpgsql as $$
begin new.modified := clock_timestamp(); new.updated_by := coalesce(auth.uid(), new.updated_by); return new; end $$;
drop trigger if exists blk_events_touch on public.blk_events;
create trigger blk_events_touch before insert or update on public.blk_events for each row execute function public.blk_touch();
drop trigger if exists blk_rows_touch on public.blk_rows;
create trigger blk_rows_touch before insert or update on public.blk_rows for each row execute function public.blk_touch();
drop trigger if exists blk_kv_touch on public.blk_kv;
create trigger blk_kv_touch before insert or update on public.blk_kv for each row execute function public.blk_touch();

alter table public.blk_events enable row level security;
alter table public.blk_rows enable row level security;
alter table public.blk_kv enable row level security;
drop policy if exists "admin all" on public.blk_events;
create policy "admin all" on public.blk_events for all to authenticated using (true) with check (true);
drop policy if exists "admin all" on public.blk_rows;
create policy "admin all" on public.blk_rows for all to authenticated using (true) with check (true);
drop policy if exists "admin all" on public.blk_kv;
create policy "admin all" on public.blk_kv for all to authenticated using (true) with check (true);

do $$ begin
  begin alter publication supabase_realtime add table public.blk_events; exception when others then null; end;
  begin alter publication supabase_realtime add table public.blk_rows; exception when others then null; end;
  begin alter publication supabase_realtime add table public.blk_kv; exception when others then null; end;
end $$;
