-- One table holds everything: profiles, dashboard contacts, draft history, Hayden's profile.
-- Run this once in Supabase: SQL Editor > New query > paste > Run.
create table if not exists public.records (
  collection text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);

create index if not exists records_collection_updated on public.records (collection, updated_at desc);

-- Only the server (with the service role key) can read or write. No public access.
alter table public.records enable row level security;
