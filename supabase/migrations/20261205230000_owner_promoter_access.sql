-- Grant permanent Owner / Promoter Premium access and clear test_access_until.
-- Apply in the Supabase SQL Editor as the database administrator.
insert into public.billing_accounts (user_id, status, access_until, test_access_until, updated_at)
select
  u.id,
  case
    when lower(u.email) in ('jagofq@gmail.com', 'wvffles@gmail.com') then 'owner'
    else 'promoter'
  end,
  null,
  null,
  now()
from auth.users u
where lower(u.email) in (
  'jagofq@gmail.com',
  'wvffles@gmail.com',
  'zimi3421@hotmail.com',
  'jolajones66@googlemail.com',
  'preston_walthall@yahoo.com'
)
on conflict (user_id) do update set
  status = excluded.status,
  access_until = null,
  test_access_until = null,
  updated_at = now();
