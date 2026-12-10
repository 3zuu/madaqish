create table public.client_errors (
  id bigserial primary key,
  user_id uuid default auth.uid(),
  message text not null, stack text, url text,
  created_at timestamptz not null default now()
);
alter table public.client_errors enable row level security;
create policy client_errors_insert on public.client_errors for insert to authenticated with check (user_id = auth.uid());
