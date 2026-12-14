-- Grant permanent Promoter Premium access to popeyezwz@gmail.com and clear test_access_until.
-- Apply in the Supabase SQL Editor as the database administrator.
insert into public.billing_accounts (user_id, status, access_until, test_access_until, updated_at)
select
  u.id,
  'promoter',
  null,
  null,
  now()
from auth.users u
where lower(u.email) = 'popeyezwz@gmail.com'
on conflict (user_id) do update set
  status = excluded.status,
  access_until = null,
  test_access_until = null,
  updated_at = now();
