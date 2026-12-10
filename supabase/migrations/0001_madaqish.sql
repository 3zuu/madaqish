-- مداقش: الجداول والأمان. الكتابة كلها عبر Edge Function (service role)، والعميل يقرأ فقط ما يحق له.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  nickname text, avatar text,
  games int not null default 0, wins int not null default 0, losses int not null default 0,
  created_at timestamptz not null default now()
);
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text,
  host_id uuid not null,
  max_players int not null default 6 check (max_players between 4 and 10),
  start_balance int not null default 10000 check (start_balance >= 1000),
  target_balance int,
  status text not null default 'lobby' check (status in ('lobby','playing','finished')),
  created_at timestamptz not null default now()
);
create table public.room_players (
  room_id uuid not null references public.rooms on delete cascade,
  user_id uuid not null,
  nickname text not null, avatar text,
  seat int not null check (seat between 0 and 9),
  connected boolean not null default true,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id),
  unique (room_id, seat)
);
-- الحالة العامة (بدون أي أوراق سرية)
create table public.game_state (
  room_id uuid primary key references public.rooms on delete cascade,
  public jsonb not null, seq int not null default 0, updated_at timestamptz not null default now()
);
-- ورقة كل لاعب: لا يقرؤها إلا صاحبها
create table public.game_hands (
  room_id uuid not null references public.rooms on delete cascade,
  user_id uuid not null, hand jsonb not null,
  primary key (room_id, user_id)
);
-- الحالة الكاملة للمحرك (فيها كل الأوراق): لا سياسة قراءة = لا يصلها أي عميل
create table public.game_snapshots (
  room_id uuid primary key references public.rooms on delete cascade,
  snapshot jsonb not null, version int not null default 1, updated_at timestamptz not null default now()
);
create table public.game_log (
  id bigserial primary key,
  room_id uuid not null references public.rooms on delete cascade,
  entry jsonb not null, created_at timestamptz not null default now()
);
create index on public.game_log (room_id, id);
create table public.match_history (
  id bigserial primary key,
  room_id uuid references public.rooms on delete set null,
  result jsonb not null, players jsonb not null, finished_at timestamptz not null default now()
);

create or replace function public.is_room_member(rid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.room_players where room_id = rid and user_id = auth.uid()) $$;

alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.room_players enable row level security;
alter table public.game_state enable row level security;
alter table public.game_hands enable row level security;
alter table public.game_snapshots enable row level security;
alter table public.game_log enable row level security;
alter table public.match_history enable row level security;

create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update_own on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy rooms_read on public.rooms for select to authenticated using (public.is_room_member(id));
create policy room_players_read on public.room_players for select to authenticated using (public.is_room_member(room_id));
create policy game_state_read on public.game_state for select to authenticated using (public.is_room_member(room_id));
create policy game_hands_read_own on public.game_hands for select to authenticated using (user_id = auth.uid());
create policy game_log_read on public.game_log for select to authenticated using (public.is_room_member(room_id));
create policy match_history_read on public.match_history for select to authenticated using (players ? auth.uid()::text);
-- game_snapshots: بدون أي سياسة عمدًا

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, nickname) values (new.id, coalesce(new.raw_user_meta_data->>'nickname', 'لاعب'))
  on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.bump_profile(uid uuid, won boolean) returns void
language sql security definer set search_path = public as
$$ update public.profiles set games = games + 1, wins = wins + (case when won then 1 else 0 end), losses = losses + (case when won then 0 else 1 end) where id = uid $$;
revoke execute on function public.bump_profile(uuid, boolean) from public, anon, authenticated;
grant execute on function public.bump_profile(uuid, boolean) to service_role;

alter publication supabase_realtime add table public.room_players, public.game_state, public.game_hands, public.game_log;
