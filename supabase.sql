-- À coller dans Supabase > SQL Editor > Run
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  uid uuid not null,
  mode text not null,
  role text not null,
  content text not null,
  ts timestamptz not null default now()
);
create index if not exists messages_uid_idx on public.messages (uid, id);
alter table public.messages enable row level security;  -- aucun accès public ; seul le serveur (clé service) écrit
