create table public.discord_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  discord_user_id text unique,
  discord_username text,
  revoke_discord_user_id text,
  link_code text unique,
  link_code_expires_at timestamptz,
  linked_at timestamptz,
  role_synced_at timestamptz,
  role_status text not null default 'unlinked'
    check (role_status in ('unlinked', 'pending', 'active', 'inactive', 'not_in_server', 'error')),
  updated_at timestamptz not null default now()
);

create index discord_links_pending_code_idx
  on public.discord_links (link_code)
  where link_code is not null;

create index discord_links_linked_idx
  on public.discord_links (discord_user_id)
  where discord_user_id is not null;

create index discord_links_revoke_idx
  on public.discord_links (revoke_discord_user_id)
  where revoke_discord_user_id is not null;

alter table public.discord_links enable row level security;
revoke all on public.discord_links from public, anon, authenticated;
grant select, insert, update on public.discord_links to forged_web;
grant select, update on public.discord_links to forged_worker;

create policy discord_links_owner
  on public.discord_links for all to forged_web
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy discord_links_worker
  on public.discord_links for all to forged_worker
  using (true)
  with check (true);
