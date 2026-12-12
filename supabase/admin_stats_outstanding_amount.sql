-- Keep the dashboard's displayed outstanding balance in sync with the live stats RPC.
create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare result jsonb;
begin
  if not private.has_app_role('admin') then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'vehicles', (select count(*) from public.vehicles),
    'fines', (select count(*) from public.fines),
    'unpaid_fines', (select count(*) from public.fines where status = 'unpaid'),
    'paid_fines', (select count(*) from public.fines where status = 'paid'),
    'paid_amount', (select coalesce(sum(amount), 0) from public.fines where status = 'paid'),
    'unpaid_amount', (select coalesce(sum(amount), 0) from public.fines where status = 'unpaid'),
    'open_appeals', (select count(*) from public.appeals where status in ('submitted','reviewing')),
    'appeals', (select count(*) from public.appeals),
    'open_requests', (select count(*) from public.admin_requests where status = 'pending'),
    'open_complaints', (select count(*) from public.complaints where status in ('submitted','reviewing')),
    'complaints', (select count(*) from public.complaints),
    'vehicle_bans', (select count(*) from public.red_notices where notice_type = 'vehicle'),
    'driver_bans', (select count(*) from public.red_notices where notice_type = 'driver'),
    'fines_30d', (select count(*) from public.fines where issued_at >= now() - interval '30 days'),
    'complaints_30d', (select count(*) from public.complaints where created_at >= now() - interval '30 days')
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_dashboard_stats() from public, anon;
grant execute on function public.admin_dashboard_stats() to authenticated;
