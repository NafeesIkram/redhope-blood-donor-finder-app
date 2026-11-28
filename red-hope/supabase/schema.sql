-- RED HOPE: run this entire script in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text not null default '',
  blood_group text check (blood_group in ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  address text default '', city text default '',
  latitude double precision, longitude double precision,
  available boolean not null default true,
  last_donation_date date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.blood_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  patient_name text not null,
  blood_group text not null check (blood_group in ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  units integer not null check (units between 1 and 10),
  hospital_name text not null,
  address text not null,
  city text not null,
  required_at timestamptz,
  contact_phone text not null,
  is_emergency boolean not null default false,
  notes text default '',
  status text not null default 'pending' check (status in ('pending','accepted','partially_fulfilled','completed','cancelled','expired')),
  accepted_by uuid references public.profiles(id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table if not exists public.donations (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.blood_requests(id) on delete restrict,
  donor_id uuid not null references public.profiles(id),
  receiver_id uuid not null references public.profiles(id),
  blood_group text not null,
  units integer not null,
  confirmed_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id uuid references public.blood_requests(id) on delete cascade,
  title text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_key text not null,
  title text not null,
  earned_at timestamptz not null default now(),
  unique(user_id, achievement_key)
);

create index if not exists blood_requests_status_idx on public.blood_requests(status, is_emergency, created_at desc);
create index if not exists blood_requests_requester_idx on public.blood_requests(requester_id);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);

-- Automatically create a profile for every newly registered account.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''))
  on conflict (id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Emergency notification: notify available donors with matching blood group.
-- If both parties have coordinates, only notify donors within 30 km; otherwise
-- notify matching donors in the same city. This is an alert, not a medical eligibility check.
create or replace function public.notify_nearby_donors() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_emergency then
    insert into public.notifications(user_id, request_id, title, message)
    select p.id, new.id, 'Emergency blood request',
      new.blood_group || ' blood needed at ' || new.hospital_name || ', ' || new.city
    from public.profiles p
    where p.id <> new.requester_id
      and p.available = true
      and p.blood_group = new.blood_group
      and (
        exists (
          select 1 from public.profiles requester
          where requester.id = new.requester_id
            and (
              (requester.latitude is not null and requester.longitude is not null
               and p.latitude is not null and p.longitude is not null
               and 6371 * acos(least(1, greatest(-1,
                 cos(radians(requester.latitude)) * cos(radians(p.latitude)) *
                 cos(radians(p.longitude) - radians(requester.longitude)) +
                 sin(radians(requester.latitude)) * sin(radians(p.latitude))
               ))) <= 30)
              or ((requester.latitude is null or requester.longitude is null or p.latitude is null or p.longitude is null)
                  and p.city <> '' and lower(p.city) = lower(new.city))
            )
        )
      );
  end if;
  return new;
end; $$;
drop trigger if exists emergency_request_notifications on public.blood_requests;
create trigger emergency_request_notifications after insert on public.blood_requests
for each row execute procedure public.notify_nearby_donors();

-- Accept a request atomically; prevents accepting your own request or accepting twice.
create or replace function public.accept_blood_request(request_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.blood_requests;
begin
  if auth.uid() is null then raise exception 'You must be logged in.'; end if;
  select * into r from public.blood_requests where id = request_id for update;
  if not found then raise exception 'Blood request not found.'; end if;
  if r.requester_id = auth.uid() then raise exception 'You cannot accept your own request.'; end if;
  if r.status <> 'pending' then raise exception 'This request is no longer available.'; end if;
  update public.blood_requests set status='accepted', accepted_by=auth.uid(), accepted_at=now(), updated_at=now() where id=request_id;
  insert into public.notifications(user_id, request_id, title, message)
  values (r.requester_id, request_id, 'Your request was accepted', 'A donor has accepted your ' || r.blood_group || ' blood request. Open My Requests to view donor contact details.');
end; $$;

-- Only the requester can confirm that donation actually happened.
create or replace function public.confirm_blood_donation(request_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r public.blood_requests; n integer;
begin
  if auth.uid() is null then raise exception 'You must be logged in.'; end if;
  select * into r from public.blood_requests where id=request_id for update;
  if not found then raise exception 'Blood request not found.'; end if;
  if r.requester_id <> auth.uid() then raise exception 'Only the requester can confirm this donation.'; end if;
  if r.status <> 'accepted' or r.accepted_by is null then raise exception 'This request has no accepted donor.'; end if;
  insert into public.donations(request_id, donor_id, receiver_id, blood_group, units)
  values (r.id, r.accepted_by, r.requester_id, r.blood_group, r.units)
  on conflict (request_id) do nothing;
  update public.blood_requests set status='completed', updated_at=now() where id=request_id;
  insert into public.notifications(user_id, request_id, title, message)
  values (r.accepted_by, request_id, 'Donation confirmed', 'The requester confirmed that your blood donation was completed.');
  select count(*) into n from public.donations where donor_id=r.accepted_by;
  if n >= 1 then insert into public.achievements(user_id,achievement_key,title) values (r.accepted_by,'first_hero','First Hero') on conflict (user_id,achievement_key) do nothing; end if;
  if n >= 5 then insert into public.achievements(user_id,achievement_key,title) values (r.accepted_by,'silver_hero','Silver Hero') on conflict (user_id,achievement_key) do nothing; end if;
  if n >= 10 then insert into public.achievements(user_id,achievement_key,title) values (r.accepted_by,'golden_hero','Golden Hero') on conflict (user_id,achievement_key) do nothing; end if;
  if n >= 20 then insert into public.achievements(user_id,achievement_key,title) values (r.accepted_by,'life_saver','Life Saver') on conflict (user_id,achievement_key) do nothing; end if;
  if n >= 50 then insert into public.achievements(user_id,achievement_key,title) values (r.accepted_by,'red_hope_legend','Red Hope Legend') on conflict (user_id,achievement_key) do nothing; end if;
end; $$;

grant execute on function public.accept_blood_request(uuid) to authenticated;
grant execute on function public.confirm_blood_donation(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.blood_requests enable row level security;
alter table public.donations enable row level security;
alter table public.notifications enable row level security;
alter table public.achievements enable row level security;

-- Prototype policy: authenticated members can read profiles to identify donors/requesters.
-- Before public launch, consider separating public profile fields from private contact details.
drop policy if exists "Authenticated users can read profiles" on public.profiles;
create policy "Authenticated users can read profiles" on public.profiles for select to authenticated using (true);
drop policy if exists "Users manage own profile" on public.profiles;
create policy "Users manage own profile" on public.profiles for all to authenticated using (auth.uid()=id) with check (auth.uid()=id);

drop policy if exists "Authenticated users read requests" on public.blood_requests;
create policy "Authenticated users read requests" on public.blood_requests for select to authenticated using (true);
drop policy if exists "Users create own requests" on public.blood_requests;
create policy "Users create own requests" on public.blood_requests for insert to authenticated with check (auth.uid()=requester_id);
drop policy if exists "Requesters update own requests" on public.blood_requests;
create policy "Requesters update own requests" on public.blood_requests for update to authenticated using (auth.uid()=requester_id) with check (auth.uid()=requester_id);

drop policy if exists "Users read related donations" on public.donations;
create policy "Users read related donations" on public.donations for select to authenticated using (auth.uid()=donor_id or auth.uid()=receiver_id);
drop policy if exists "Users read own notifications" on public.notifications;
create policy "Users read own notifications" on public.notifications for select to authenticated using (auth.uid()=user_id);
drop policy if exists "Users update own notifications" on public.notifications;
create policy "Users update own notifications" on public.notifications for update to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);
drop policy if exists "Users read own achievements" on public.achievements;
create policy "Users read own achievements" on public.achievements for select to authenticated using (auth.uid()=user_id);
