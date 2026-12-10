alter table public.room_players add column if not exists is_bot boolean not null default false;
