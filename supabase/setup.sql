-- Traffic Fine System database schema and access policies.
-- Applied to the existing "mps service" project by the Supabase migration.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  role text not null default 'driver' check (role in ('driver', 'officer', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function private.has_app_role(required_role text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = required_role
  );
$$;
revoke all on function private.has_app_role(text) from public, anon;
grant execute on function private.has_app_role(text) to authenticated;

create or replace function private.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, lower(new.email), coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.create_profile_for_new_user() from public, anon, authenticated;
drop trigger if exists tfms_on_auth_user_created on auth.users;
create trigger tfms_on_auth_user_created
  after insert on auth.users
  for each row execute procedure private.create_profile_for_new_user();

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  plate text not null unique,
  make text,
  model text,
  created_at timestamptz not null default now()
);

-- Upgrade the existing fine table without replacing it.
alter table public.fines
  add column if not exists driver_id uuid references auth.users (id) on delete set null,
  add column if not exists officer_id uuid references auth.users (id) on delete set null,
  add column if not exists location text not null default '',
  add column if not exists updated_at timestamptz not null default now();

-- Remove the two matching hard-coded sample fines found in this project.
delete from public.fines
where id in ('FN-1264', 'FN-4052') and plate = 'LL 2140'
  and offence = 'Speeding' and amount = 25000 and status = 'unpaid' and paid_at is null;

create table if not exists public.appeals (
  id uuid primary key default gen_random_uuid(),
  fine_id text not null references public.fines (id) on delete cascade,
  driver_id uuid not null references auth.users (id) on delete cascade,
  reason text not null,
  status text not null default 'submitted' check (status in ('submitted', 'reviewing', 'resolved', 'rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.admin_requests (
  id uuid primary key default gen_random_uuid(),
  request_type text not null check (request_type in ('appeal', 'road_closure', 'licence_ban', 'backup')),
  subject text not null,
  detail text not null,
  requester_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);

create table if not exists public.red_notices (
  id uuid primary key default gen_random_uuid(),
  notice_type text not null check (notice_type in ('vehicle', 'driver')),
  target text not null,
  reason text not null,
  evidence_path text,
  officer_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  complainant_id uuid not null references auth.users (id) on delete cascade,
  subject text not null,
  detail text not null,
  location text,
  evidence_paths text[] not null default '{}',
  media_review_status text not null default 'pending' check (media_review_status in ('pending', 'review_required', 'cleared')),
  status text not null default 'submitted' check (status in ('submitted', 'reviewing', 'resolved', 'rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  detail text,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.vehicles enable row level security;
alter table public.fines enable row level security;
alter table public.appeals enable row level security;
alter table public.admin_requests enable row level security;
alter table public.red_notices enable row level security;
alter table public.complaints enable row level security;
alter table public.activity_logs enable row level security;
alter table public.notifications enable row level security;

revoke all on public.profiles, public.vehicles, public.fines, public.appeals,
  public.admin_requests, public.red_notices, public.complaints,
  public.activity_logs, public.notifications from anon, authenticated;
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.vehicles to authenticated;
grant select, insert, update on public.fines to authenticated;
grant select, insert, update on public.appeals to authenticated;
grant select, insert, update on public.admin_requests to authenticated;
grant select, insert, update, delete on public.red_notices to authenticated;
grant select, insert, update on public.complaints to authenticated;
grant select, insert on public.activity_logs to authenticated;
grant select, insert, update on public.notifications to authenticated;

drop policy if exists "tfms_profiles_read" on public.profiles;
create policy "tfms_profiles_read" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.has_app_role('admin')));
drop policy if exists "tfms_profiles_admin_update" on public.profiles;
create policy "tfms_profiles_admin_update" on public.profiles for update to authenticated
  using ((select private.has_app_role('admin')))
  with check (role in ('driver', 'officer', 'admin') and (select private.has_app_role('admin')));

drop policy if exists "allow all (demo)" on public.fines;
drop policy if exists "tfms_fines_read" on public.fines;
create policy "tfms_fines_read" on public.fines for select to authenticated
  using (driver_id = (select auth.uid()) or officer_id = (select auth.uid()) or (select private.has_app_role('admin')));
drop policy if exists "tfms_fines_issue" on public.fines;
create policy "tfms_fines_issue" on public.fines for insert to authenticated
  with check ((officer_id = (select auth.uid()) and (select private.has_app_role('officer'))) or (select private.has_app_role('admin')));
drop policy if exists "tfms_fines_admin_update" on public.fines;
create policy "tfms_fines_admin_update" on public.fines for update to authenticated
  using ((select private.has_app_role('admin'))) with check ((select private.has_app_role('admin')));

drop policy if exists "tfms_vehicles_read" on public.vehicles;
create policy "tfms_vehicles_read" on public.vehicles for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.has_app_role('officer')) or (select private.has_app_role('admin')));
drop policy if exists "tfms_vehicles_insert_own" on public.vehicles;
create policy "tfms_vehicles_insert_own" on public.vehicles for insert to authenticated
  with check (owner_id = (select auth.uid()));
drop policy if exists "tfms_vehicles_update_own" on public.vehicles;
create policy "tfms_vehicles_update_own" on public.vehicles for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "tfms_vehicles_delete_own" on public.vehicles;
create policy "tfms_vehicles_delete_own" on public.vehicles for delete to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "tfms_appeals_read" on public.appeals;
create policy "tfms_appeals_read" on public.appeals for select to authenticated
  using (driver_id = (select auth.uid()) or (select private.has_app_role('officer')) or (select private.has_app_role('admin')));
drop policy if exists "tfms_appeals_insert_own" on public.appeals;
create policy "tfms_appeals_insert_own" on public.appeals for insert to authenticated
  with check (driver_id = (select auth.uid()));
drop policy if exists "tfms_appeals_admin_update" on public.appeals;
create policy "tfms_appeals_admin_update" on public.appeals for update to authenticated
  using ((select private.has_app_role('admin'))) with check ((select private.has_app_role('admin')));

drop policy if exists "tfms_admin_requests_read" on public.admin_requests;
create policy "tfms_admin_requests_read" on public.admin_requests for select to authenticated
  using (requester_id = (select auth.uid()) or (select private.has_app_role('admin')));
drop policy if exists "tfms_admin_requests_insert" on public.admin_requests;
create policy "tfms_admin_requests_insert" on public.admin_requests for insert to authenticated
  with check (requester_id = (select auth.uid()) and (select private.has_app_role('officer')));
drop policy if exists "tfms_admin_requests_update" on public.admin_requests;
create policy "tfms_admin_requests_update" on public.admin_requests for update to authenticated
  using ((select private.has_app_role('admin'))) with check ((select private.has_app_role('admin')));

drop policy if exists "tfms_red_notices_read" on public.red_notices;
create policy "tfms_red_notices_read" on public.red_notices for select to authenticated
  using (officer_id = (select auth.uid()) or (select private.has_app_role('admin')));
drop policy if exists "tfms_red_notices_insert" on public.red_notices;
create policy "tfms_red_notices_insert" on public.red_notices for insert to authenticated
  with check (officer_id = (select auth.uid()) and (select private.has_app_role('officer')));
drop policy if exists "tfms_red_notices_admin_delete" on public.red_notices;
create policy "tfms_red_notices_admin_delete" on public.red_notices for delete to authenticated
  using ((select private.has_app_role('admin')));

drop policy if exists "tfms_complaints_read" on public.complaints;
create policy "tfms_complaints_read" on public.complaints for select to authenticated
  using (complainant_id = (select auth.uid()) or (select private.has_app_role('officer')) or (select private.has_app_role('admin')));
drop policy if exists "tfms_complaints_insert_own" on public.complaints;
create policy "tfms_complaints_insert_own" on public.complaints for insert to authenticated
  with check (complainant_id = (select auth.uid()));
drop policy if exists "tfms_complaints_update_staff" on public.complaints;
create policy "tfms_complaints_update_staff" on public.complaints for update to authenticated
  using ((select private.has_app_role('officer')) or (select private.has_app_role('admin')))
  with check ((select private.has_app_role('officer')) or (select private.has_app_role('admin')));

drop policy if exists "tfms_activity_logs_read" on public.activity_logs;
create policy "tfms_activity_logs_read" on public.activity_logs for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_app_role('admin')));
drop policy if exists "tfms_activity_logs_insert" on public.activity_logs;
create policy "tfms_activity_logs_insert" on public.activity_logs for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "tfms_notifications_read" on public.notifications;
create policy "tfms_notifications_read" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "tfms_notifications_insert_admin" on public.notifications;
create policy "tfms_notifications_insert_admin" on public.notifications for insert to authenticated
  with check ((select private.has_app_role('admin')));
drop policy if exists "tfms_notifications_mark_read" on public.notifications;
create policy "tfms_notifications_mark_read" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create index if not exists fines_driver_id_issued_at_idx on public.fines (driver_id, issued_at desc);
create index if not exists fines_officer_id_issued_at_idx on public.fines (officer_id, issued_at desc);
create index if not exists vehicles_owner_id_idx on public.vehicles (owner_id);
create index if not exists appeals_driver_id_created_at_idx on public.appeals (driver_id, created_at desc);
create index if not exists admin_requests_status_created_at_idx on public.admin_requests (status, created_at desc);
create index if not exists activity_logs_user_created_at_idx on public.activity_logs (user_id, created_at desc);
create index if not exists admin_requests_requester_created_at_idx on public.admin_requests (requester_id, created_at desc);
create index if not exists appeals_fine_id_idx on public.appeals (fine_id);
create index if not exists complaints_complainant_created_at_idx on public.complaints (complainant_id, created_at desc);
create index if not exists notifications_user_created_at_idx on public.notifications (user_id, created_at desc);
create index if not exists red_notices_officer_created_at_idx on public.red_notices (officer_id, created_at desc);

-- A legacy SECURITY DEFINER helper may exist in a linked project; it is not used by this app.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;

-- New accounts default to Driver. Promote a trusted initial administrator here.
-- update public.profiles p set role = 'admin'
-- from auth.users u where p.id = u.id and lower(u.email) = lower('admin@example.com');
