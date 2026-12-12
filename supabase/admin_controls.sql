-- Admin approval workflow, auditable case retention, and private complaint evidence.

alter table public.admin_requests
  drop constraint if exists admin_requests_request_type_check;
alter table public.admin_requests
  add constraint admin_requests_request_type_check
  check (request_type in ('appeal', 'road_closure', 'vehicle_ban', 'licence_ban', 'backup'));

-- Keep case history when a user account is removed; anonymize the actor reference.
alter table public.admin_requests alter column requester_id drop not null;
alter table public.admin_requests drop constraint if exists admin_requests_requester_id_fkey;
alter table public.admin_requests add constraint admin_requests_requester_id_fkey
  foreign key (requester_id) references auth.users (id) on delete set null;

alter table public.appeals alter column driver_id drop not null;
alter table public.appeals drop constraint if exists appeals_driver_id_fkey;
alter table public.appeals add constraint appeals_driver_id_fkey
  foreign key (driver_id) references auth.users (id) on delete set null;

alter table public.complaints alter column complainant_id drop not null;
alter table public.complaints drop constraint if exists complaints_complainant_id_fkey;
alter table public.complaints add constraint complaints_complainant_id_fkey
  foreign key (complainant_id) references auth.users (id) on delete set null;

alter table public.red_notices alter column officer_id drop not null;
alter table public.red_notices drop constraint if exists red_notices_officer_id_fkey;
alter table public.red_notices add constraint red_notices_officer_id_fkey
  foreign key (officer_id) references auth.users (id) on delete set null;

alter table public.activity_logs alter column user_id drop not null;
alter table public.activity_logs drop constraint if exists activity_logs_user_id_fkey;
alter table public.activity_logs add constraint activity_logs_user_id_fkey
  foreign key (user_id) references auth.users (id) on delete set null;

alter table public.vehicles alter column owner_id drop not null;
alter table public.vehicles drop constraint if exists vehicles_owner_id_fkey;
alter table public.vehicles add constraint vehicles_owner_id_fkey
  foreign key (owner_id) references auth.users (id) on delete set null;

create index if not exists admin_requests_request_type_status_created_idx
  on public.admin_requests (request_type, status, created_at desc);
create index if not exists complaints_status_created_idx
  on public.complaints (status, created_at desc);
create index if not exists red_notices_type_target_idx
  on public.red_notices (notice_type, target);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('complaint-evidence', 'complaint-evidence', false, 52428800,
  array['image/jpeg','image/png','image/heic','video/mp4','video/quicktime']::text[])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "tfms_complaint_evidence_upload_own" on storage.objects;
create policy "tfms_complaint_evidence_upload_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'complaint-evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "tfms_complaint_evidence_read_case_staff_or_owner" on storage.objects;
create policy "tfms_complaint_evidence_read_case_staff_or_owner" on storage.objects for select to authenticated
  using (bucket_id = 'complaint-evidence' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.has_app_role('officer'))
    or (select private.has_app_role('admin'))
  ));
drop policy if exists "tfms_complaint_evidence_delete_owner_or_admin" on storage.objects;
create policy "tfms_complaint_evidence_delete_owner_or_admin" on storage.objects for delete to authenticated
  using (bucket_id = 'complaint-evidence' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.has_app_role('admin'))
  ));

create or replace function public.admin_decide_request(request_id uuid, approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_row public.admin_requests%rowtype;
begin
  if not private.has_app_role('admin') then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select * into request_row
  from public.admin_requests
  where id = request_id and status = 'pending'
  for update;
  if not found then
    raise exception 'Request not found or already reviewed' using errcode = 'P0002';
  end if;

  if approve and request_row.request_type in ('vehicle_ban', 'licence_ban') then
    insert into public.red_notices (notice_type, target, reason, officer_id)
    values (
      case when request_row.request_type = 'vehicle_ban' then 'vehicle' else 'driver' end,
      request_row.subject,
      request_row.detail,
      request_row.requester_id
    );
  end if;

  update public.admin_requests
  set status = case when approve then 'approved' else 'rejected' end
  where id = request_row.id;
end;
$$;
revoke all on function public.admin_decide_request(uuid, boolean) from public, anon;
grant execute on function public.admin_decide_request(uuid, boolean) to authenticated;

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

create or replace function public.admin_delete_user(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare target_role text;
begin
  if not private.has_app_role('admin') then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if target_user_id = (select auth.uid()) then
    raise exception 'You cannot delete your own signed-in account' using errcode = '42501';
  end if;

  select role into target_role from public.profiles where id = target_user_id for update;
  if target_role is null then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;
  if target_role = 'admin' and (select count(*) from public.profiles where role = 'admin') <= 1 then
    raise exception 'The last administrator account cannot be deleted' using errcode = '42501';
  end if;

  delete from auth.users where id = target_user_id;
end;
$$;
revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

create or replace function private.prevent_last_admin_demote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'admin' and new.role <> 'admin'
     and not exists (select 1 from public.profiles where role = 'admin' and id <> old.id) then
    raise exception 'The last administrator role cannot be removed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.prevent_last_admin_demote() from public, anon, authenticated;
drop trigger if exists tfms_prevent_last_admin_demote on public.profiles;
create trigger tfms_prevent_last_admin_demote before update of role on public.profiles
  for each row execute function private.prevent_last_admin_demote();
