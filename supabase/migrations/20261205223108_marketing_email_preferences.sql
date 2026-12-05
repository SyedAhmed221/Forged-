create table public.marketing_email_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  opted_in_at timestamptz not null default now(),
  opted_out_at timestamptz
);
alter table public.marketing_email_preferences enable row level security;
revoke all on public.marketing_email_preferences from public, anon, authenticated;
grant select, insert, update on public.marketing_email_preferences to forged_web;
create policy marketing_preferences_owner
  on public.marketing_email_preferences for all to forged_web
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create table public.marketing_campaign_deliveries (
  campaign text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  claimed_at timestamptz not null default now(),
  resend_id text,
  primary key (campaign, user_id)
);
alter table public.marketing_campaign_deliveries enable row level security;
revoke all on public.marketing_campaign_deliveries from public, anon, authenticated, forged_web;
