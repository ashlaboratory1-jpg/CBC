-- =====================================================================
--  Aurora Duty Roster — Supabase schema, security and seed data
--  Run this whole file once in Supabase → SQL Editor → New query → Run.
--  It is safe to re-run: tables/policies are created if missing and the
--  seed rows are skipped when they already exist.
--  The existing `reports` table is not touched.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tables ----------------------------------------------------
create table if not exists roster_departments (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  title       text,                                -- heading printed on the roster
  sort        int  not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists roster_shifts (
  id            uuid primary key default gen_random_uuid(),
  department_id uuid not null references roster_departments(id) on delete cascade,
  name          text not null,                     -- Morning / Evening / Night …
  time_label    text,                              -- "7 am – 3 pm"
  color         text not null default '#F1F5F9',
  sort          int  not null default 0
);

create table if not exists roster_posts (
  id         uuid primary key default gen_random_uuid(),
  shift_id   uuid not null references roster_shifts(id) on delete cascade,
  name       text not null,                        -- "Outdoor (Female)", "Blood Bank" …
  min_staff  int  not null default 1 check (min_staff >= 0),
  max_staff  int  not null default 3 check (max_staff >= 0),
  sort       int  not null default 0
);

create table if not exists roster_staff (
  id             uuid primary key default gen_random_uuid(),
  display_name   text not null,
  full_name      text,
  emp_id         text,
  mobile         text,
  blood_group    text,
  joining_date   date,
  default_timing text,                             -- e.g. "3 pm – 11 pm", pre-filled on assignment
  duty_target    int  not null default 6 check (duty_target between 0 and 14),
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create table if not exists roster_staff_departments (
  staff_id      uuid not null references roster_staff(id) on delete cascade,
  department_id uuid not null references roster_departments(id) on delete cascade,
  primary key (staff_id, department_id)
);

create table if not exists roster_versions (
  id             uuid primary key default gen_random_uuid(),
  department_id  uuid not null references roster_departments(id) on delete cascade,
  effective_from date not null,
  status         text not null default 'draft' check (status in ('draft','published')),
  note           text,
  publish_reason text,                              -- required by the app when warnings exist
  published_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists roster_one_draft_per_dept
  on roster_versions(department_id) where status = 'draft';
create index if not exists roster_versions_dept_idx on roster_versions(department_id, effective_from desc);

-- weekday: 0 = Saturday … 6 = Friday.  post_id NULL = "Day off" column.
create table if not exists roster_assignments (
  id          uuid primary key default gen_random_uuid(),
  version_id  uuid not null references roster_versions(id) on delete cascade,
  weekday     smallint not null check (weekday between 0 and 6),
  post_id     uuid references roster_posts(id) on delete cascade,
  staff_id    uuid not null references roster_staff(id) on delete cascade,
  timing_note text,
  sort        int not null default 0
);
create index if not exists roster_assignments_version_idx on roster_assignments(version_id);

-- Temporarily benched people (leave, training, sick …) for a weekday of a version.
create table if not exists roster_bench (
  id         uuid primary key default gen_random_uuid(),
  version_id uuid not null references roster_versions(id) on delete cascade,
  weekday    smallint not null check (weekday between 0 and 6),
  staff_id   uuid not null references roster_staff(id) on delete cascade,
  reason     text
);
create index if not exists roster_bench_version_idx on roster_bench(version_id);

create table if not exists roster_signatories (
  id            uuid primary key default gen_random_uuid(),
  department_id uuid not null references roster_departments(id) on delete cascade,
  name          text not null,
  designation   text,
  sort          int not null default 0
);

create table if not exists roster_admins (
  email text primary key
);

create table if not exists roster_audit (
  id            bigserial primary key,
  department_id uuid,
  version_id    uuid,
  action        text not null,
  detail        jsonb,
  actor         text default (auth.jwt() ->> 'email'),
  at            timestamptz not null default now()
);

-- ---------- Admin check -----------------------------------------------
create or replace function roster_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from roster_admins
                 where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
grant execute on function roster_is_admin() to anon, authenticated;

-- ---------- Row Level Security: everyone reads, only admins write -----
do $$
declare t text;
begin
  foreach t in array array['roster_departments','roster_shifts','roster_posts','roster_staff',
                           'roster_staff_departments','roster_versions','roster_assignments',
                           'roster_bench','roster_signatories','roster_audit']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "%s read" on %I', t, t);
    execute format('create policy "%s read" on %I for select using (true)', t, t);
    execute format('drop policy if exists "%s admin write" on %I', t, t);
    execute format('create policy "%s admin write" on %I for all to authenticated
                    using (roster_is_admin()) with check (roster_is_admin())', t, t);
    execute format('grant select on %I to anon, authenticated', t);
    execute format('grant insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
alter table roster_admins enable row level security;   -- no policies: not readable from the app
grant usage, select on sequence roster_audit_id_seq to authenticated;

-- ---------- Save a draft atomically (replace its rows) ----------------
create or replace function roster_save_draft(p_version uuid, p_assignments jsonb, p_bench jsonb,
                                             p_effective date default null, p_note text default null)
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare v roster_versions;
begin
  if not roster_is_admin() then raise exception 'Only roster admins can edit'; end if;
  select * into v from roster_versions where id = p_version for update;
  if not found then raise exception 'Draft not found'; end if;
  if v.status <> 'draft' then raise exception 'Only drafts can be edited'; end if;

  delete from roster_assignments where version_id = p_version;
  insert into roster_assignments (version_id, weekday, post_id, staff_id, timing_note, sort)
  select p_version, (a->>'weekday')::smallint, nullif(a->>'post_id','')::uuid,
         (a->>'staff_id')::uuid, nullif(a->>'timing_note',''), coalesce((a->>'sort')::int, 0)
  from jsonb_array_elements(coalesce(p_assignments, '[]'::jsonb)) a;

  delete from roster_bench where version_id = p_version;
  insert into roster_bench (version_id, weekday, staff_id, reason)
  select p_version, (b->>'weekday')::smallint, (b->>'staff_id')::uuid, nullif(b->>'reason','')
  from jsonb_array_elements(coalesce(p_bench, '[]'::jsonb)) b;

  update roster_versions
     set updated_at = now(),
         effective_from = coalesce(p_effective, effective_from),
         note = coalesce(p_note, note)
   where id = p_version;
  return now();
end $$;

-- ---------- Publish a draft + delete versions older than 6 months -----
create or replace function roster_publish(p_version uuid, p_effective date, p_reason text default null,
                                          p_warnings int default 0, p_note text default null)
returns int
language plpgsql security definer set search_path = public as $$
declare v roster_versions; in_force uuid; removed int;
begin
  if not roster_is_admin() then raise exception 'Only roster admins can publish'; end if;
  select * into v from roster_versions where id = p_version for update;
  if not found or v.status <> 'draft' then raise exception 'Draft not found'; end if;
  if coalesce(p_warnings,0) > 0 and coalesce(trim(p_reason),'') = '' then
    raise exception 'A reason is required to publish with % warning(s)', p_warnings;
  end if;

  update roster_versions
     set status = 'published', effective_from = p_effective, publish_reason = nullif(trim(p_reason),''),
         note = coalesce(p_note, note), published_at = now(), updated_at = now()
   where id = p_version;

  -- keep the version currently in force even if it is older than 6 months
  select id into in_force from roster_versions
   where department_id = v.department_id and status = 'published' and effective_from <= current_date
   order by effective_from desc, published_at desc limit 1;

  delete from roster_versions
   where department_id = v.department_id and status = 'published'
     and effective_from < (current_date - interval '6 months')
     and id is distinct from in_force;
  get diagnostics removed = row_count;

  insert into roster_audit (department_id, version_id, action, detail)
  values (v.department_id, p_version, 'publish',
          jsonb_build_object('effective_from', p_effective, 'warnings', p_warnings,
                             'reason', p_reason, 'old_versions_deleted', removed));
  return removed;
end $$;

revoke all on function roster_save_draft(uuid, jsonb, jsonb, date, text) from public, anon;
revoke all on function roster_publish(uuid, date, text, int, text) from public, anon;
grant execute on function roster_save_draft(uuid, jsonb, jsonb, date, text) to authenticated;
grant execute on function roster_publish(uuid, date, text, int, text) to authenticated;

-- ---------- Admin account ---------------------------------------------
-- The login itself is created in Supabase → Authentication → Users → "Add user"
-- (tick "Auto Confirm User"). Only emails listed here can edit the roster.
insert into roster_admins (email) values ('ash.laboratory1@gmail.com') on conflict do nothing;

-- =====================================================================
--  Seed: departments, shifts, posts, staff and the current rosters,
--  imported from Aurora_Roster.xlsx (Coll. December 26 p, Final Collection, Final Lab).
-- =====================================================================

-- roster_departments (2)
insert into roster_departments (id, name, title, sort) values
  ('0212f835-a851-546b-b33a-764eb924fa08', 'Sample Collection', 'Roster Of Sample Collection', 0),
  ('f7cc24e1-271b-53d9-9697-351179041afa', 'Laboratory', 'Department of Laboratory Services', 1)
on conflict do nothing;

-- roster_shifts (8)
insert into roster_shifts (id, department_id, name, time_label, color, sort) values
  ('c4bfe1d5-9fbe-57a4-81e2-42711cfe3e20', '0212f835-a851-546b-b33a-764eb924fa08', 'Morning', '7 am – 3 pm', '#E2FFED', 0),
  ('cd07c68b-7e46-5a11-a44a-a3b58bbc27f2', '0212f835-a851-546b-b33a-764eb924fa08', 'Evening', '3 pm – 11 pm', '#FCFFD4', 1),
  ('677bec9d-42fc-543f-a622-a02140eba5d5', '0212f835-a851-546b-b33a-764eb924fa08', 'Night', '10 pm – 8 am', '#E8CDFF', 2),
  ('9aaa8ef0-35ea-5d2c-a188-3c5b33d7884b', '0212f835-a851-546b-b33a-764eb924fa08', 'Evening', '2 pm – 10 pm', '#FFEFD9', 3),
  ('5f206cc3-02e2-517d-b8b9-63ca35a2a368', 'f7cc24e1-271b-53d9-9697-351179041afa', 'Morning', '8 am – 3 pm', '#E2FFED', 0),
  ('ef334898-404a-5dac-be45-fd3cdca22ce0', 'f7cc24e1-271b-53d9-9697-351179041afa', 'Evening', '3 pm – 10 pm', '#FCFFD4', 1),
  ('edae25eb-dc70-5324-bd05-8c1bc782812b', 'f7cc24e1-271b-53d9-9697-351179041afa', 'Night', '10 pm – 8 am', '#E8CDFF', 2),
  ('91b470c3-5e24-58a4-9f27-f167cd4c11c6', 'f7cc24e1-271b-53d9-9697-351179041afa', 'QC & ISO Monitoring', 'QC + Requisition + SOP', '#EEF2FF', 3)
on conflict do nothing;

-- roster_posts (18)
insert into roster_posts (id, shift_id, name, min_staff, max_staff, sort) values
  ('a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'c4bfe1d5-9fbe-57a4-81e2-42711cfe3e20', 'Indoor + Outdoor (Male)', 1, 3, 0),
  ('c94e75df-83fe-5b5d-8085-ad50000910ba', 'c4bfe1d5-9fbe-57a4-81e2-42711cfe3e20', 'Outdoor + Indoor (Female)', 1, 3, 1),
  ('697fa878-2534-5dbe-a69c-957093058abd', 'cd07c68b-7e46-5a11-a44a-a3b58bbc27f2', 'Indoor (Male/Female)', 1, 3, 0),
  ('d591cd32-0cef-5891-b85e-bd79af8e40b3', 'cd07c68b-7e46-5a11-a44a-a3b58bbc27f2', 'Outdoor (Male)', 1, 3, 1),
  ('4ae50e41-560c-5130-86f7-e77514013ff3', 'cd07c68b-7e46-5a11-a44a-a3b58bbc27f2', 'Outdoor (Female)', 1, 3, 2),
  ('d56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', '677bec9d-42fc-543f-a622-a02140eba5d5', 'Indoor', 1, 2, 0),
  ('1b3d83e4-0ac0-5087-86db-bae2f1f37761', '677bec9d-42fc-543f-a622-a02140eba5d5', 'Outdoor (Com. mor)', 1, 2, 1),
  ('3d8d1fd9-af66-52e3-90d1-df85227358fb', '9aaa8ef0-35ea-5d2c-a188-3c5b33d7884b', 'Histopathology', 0, 1, 0),
  ('38d1cecf-1ecc-51c7-b193-44f0e345816f', '5f206cc3-02e2-517d-b8b9-63ca35a2a368', 'Cl.Path + Haem + Micro', 1, 2, 0),
  ('342d02e1-e56c-5621-916b-21cb27c39a69', '5f206cc3-02e2-517d-b8b9-63ca35a2a368', 'Blood Bank', 1, 2, 1),
  ('13134236-7467-5322-8139-8c756a86de6a', '5f206cc3-02e2-517d-b8b9-63ca35a2a368', 'Serology + Report (Night)', 1, 2, 2),
  ('f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '5f206cc3-02e2-517d-b8b9-63ca35a2a368', 'Bio + Immuno + QC', 1, 3, 3),
  ('87a78e18-4040-544f-bf86-643c3736aa45', 'ef334898-404a-5dac-be45-fd3cdca22ce0', 'Bio + Immuno + QC', 1, 3, 0),
  ('373ff558-1600-50d5-a69c-ad8da563aedb', 'ef334898-404a-5dac-be45-fd3cdca22ce0', 'Blood Bank', 1, 2, 1),
  ('7124733b-99a3-5ffa-90d7-b91b006b77e3', 'ef334898-404a-5dac-be45-fd3cdca22ce0', 'Serology + Report (Night)', 1, 2, 2),
  ('a28c1636-31a2-58a7-b11d-7ccf3da4e000', 'ef334898-404a-5dac-be45-fd3cdca22ce0', 'Cl.Path + Haem + Micro + Report (Evening)', 1, 2, 3),
  ('200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', 'edae25eb-dc70-5324-bd05-8c1bc782812b', 'All Department', 2, 3, 0),
  ('146dd74f-01a8-5fbb-9c6b-fed57d2c2da9', '91b470c3-5e24-58a4-9f27-f167cd4c11c6', 'Overall ISO Monitoring', 0, 1, 0)
on conflict do nothing;

-- roster_staff (29)
insert into roster_staff (id, display_name, full_name, emp_id, mobile, blood_group, joining_date, default_timing, duty_target, active) values
  ('b067b43c-29be-5c30-8b15-76c65980f632', 'Tufazzal Hossain', null, null, null, null, null, null, 6, true),
  ('a31cadd7-4ee1-5df9-ac6f-55aab78e4243', 'Yousuf', null, null, null, null, null, '3 pm – 11 pm', 6, true),
  ('53161a2d-8a87-50e6-b70a-0c8176ee789e', 'Shishir', null, null, null, null, null, null, 6, true),
  ('c3f1ca84-c662-5da6-b2d2-80cc5bb28a9d', 'Hamidullah', null, null, null, null, null, null, 6, true),
  ('209fc2f9-7b12-5cb6-a220-dcccbba2efca', 'Rasel', null, null, null, null, null, null, 6, true),
  ('283edbcb-d20d-598d-a784-b00812ef2064', 'Rezaul', null, null, null, null, null, null, 6, true),
  ('454f3d14-5b37-5265-9568-42dbca7633cd', 'Nazrul', null, null, null, null, null, null, 6, true),
  ('5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', 'Sakin', null, null, null, null, null, null, 6, true),
  ('46c71176-bcd8-55b0-9162-9428ea16b961', 'Kamrul', null, null, null, null, null, null, 6, true),
  ('531a59b2-954f-5f5f-8711-ffb42e6a8bcf', 'Apon', null, null, null, null, null, null, 6, true),
  ('1967b97c-589c-59da-aeac-c387d2de6193', 'Arman', null, null, null, null, null, null, 6, true),
  ('1e53834c-3e9c-53e4-82c9-43141dc14f8b', 'Neyamot', null, null, null, null, null, null, 6, true),
  ('11a00b3d-fe60-50ba-94d9-b549e1b526d1', 'Motakabbir', null, null, null, null, null, null, 6, true),
  ('16fa869c-d972-55a1-9bd3-99695b3ad306', 'Sultan', null, null, null, null, null, null, 6, true),
  ('a9a3ef80-8a40-5445-98b6-357b02fef639', 'Emran', null, null, null, null, null, null, 6, true),
  ('c53534ad-8919-599e-a224-2cdca4f99216', 'Tahmina', null, null, null, null, null, null, 6, true),
  ('5586645f-2385-5ec1-99e8-4dfaf6878059', 'Mahfuza', null, null, null, null, null, null, 6, true),
  ('afa24369-2db5-517a-bf9d-9fe6fc85c470', 'Arif', null, null, null, null, null, null, 6, true),
  ('68c74db8-6564-53d3-9b76-46b4cf104df0', 'Hashi', null, null, null, null, null, null, 6, true),
  ('3ea35cd8-8a50-5714-80ae-5922f2bf7b07', 'Afsana', null, null, null, null, null, null, 6, true),
  ('421b00b7-0aa6-548f-b877-710bda793ede', 'Eshita', null, null, null, null, null, null, 6, true),
  ('63ed08a1-b9ea-5166-a74c-54304fad364b', 'Jamshed', null, null, null, null, null, null, 6, true),
  ('a5136d16-7fed-5d65-9b31-5bf7736cedd9', 'Tarikul', null, null, null, null, null, null, 6, true),
  ('f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', 'Ataur', null, null, null, null, null, null, 6, true),
  ('30078a04-ad99-5030-96af-73bf1cc0124c', 'Soleman', null, null, null, null, null, null, 6, true),
  ('8d6da487-8506-54b8-bdd1-2b77af844003', 'Kawsar', null, null, null, null, null, null, 6, true),
  ('c52d01b0-1521-52d8-a933-512acaabd3e6', 'Fahim', null, null, null, null, null, null, 6, true),
  ('7d00f805-95c1-5478-a87c-6e947c0bc0f6', 'Sujon', null, null, null, null, null, null, 6, true),
  ('86f9e575-80e4-574b-81e8-9c2e1bbed20f', 'Hossain', null, null, null, null, null, null, 6, true)
on conflict do nothing;

-- roster_staff_departments (29)
insert into roster_staff_departments (staff_id, department_id) values
  ('b067b43c-29be-5c30-8b15-76c65980f632', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('a31cadd7-4ee1-5df9-ac6f-55aab78e4243', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('53161a2d-8a87-50e6-b70a-0c8176ee789e', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('c3f1ca84-c662-5da6-b2d2-80cc5bb28a9d', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('209fc2f9-7b12-5cb6-a220-dcccbba2efca', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('283edbcb-d20d-598d-a784-b00812ef2064', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('454f3d14-5b37-5265-9568-42dbca7633cd', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('46c71176-bcd8-55b0-9162-9428ea16b961', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('531a59b2-954f-5f5f-8711-ffb42e6a8bcf', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('1967b97c-589c-59da-aeac-c387d2de6193', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('1e53834c-3e9c-53e4-82c9-43141dc14f8b', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('11a00b3d-fe60-50ba-94d9-b549e1b526d1', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('16fa869c-d972-55a1-9bd3-99695b3ad306', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('a9a3ef80-8a40-5445-98b6-357b02fef639', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('c53534ad-8919-599e-a224-2cdca4f99216', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('5586645f-2385-5ec1-99e8-4dfaf6878059', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('afa24369-2db5-517a-bf9d-9fe6fc85c470', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('68c74db8-6564-53d3-9b76-46b4cf104df0', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('3ea35cd8-8a50-5714-80ae-5922f2bf7b07', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('421b00b7-0aa6-548f-b877-710bda793ede', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('63ed08a1-b9ea-5166-a74c-54304fad364b', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('a5136d16-7fed-5d65-9b31-5bf7736cedd9', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', 'f7cc24e1-271b-53d9-9697-351179041afa'),
  ('30078a04-ad99-5030-96af-73bf1cc0124c', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('8d6da487-8506-54b8-bdd1-2b77af844003', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('c52d01b0-1521-52d8-a933-512acaabd3e6', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('7d00f805-95c1-5478-a87c-6e947c0bc0f6', '0212f835-a851-546b-b33a-764eb924fa08'),
  ('86f9e575-80e4-574b-81e8-9c2e1bbed20f', '0212f835-a851-546b-b33a-764eb924fa08')
on conflict do nothing;

-- roster_signatories (10)
insert into roster_signatories (id, department_id, name, designation, sort) values
  ('5affbace-e2e2-5d54-bbef-93f784642829', '0212f835-a851-546b-b33a-764eb924fa08', 'Md Tufazzal Hossain', 'Quality Control Manager & Lab In-charge, A.S.H', 0),
  ('89fa9111-e839-5b7d-878e-432398c9227b', '0212f835-a851-546b-b33a-764eb924fa08', 'Golam Raquib', 'Deputy General Manager, A.S.H', 1),
  ('54b73906-3010-5fd6-92e4-fb8769b7e031', '0212f835-a851-546b-b33a-764eb924fa08', 'Md Hafizur Rahman', 'Director (Hospital Supervision), A.S.H', 2),
  ('556aa26d-4b80-5bdc-84b6-456ef95b9dad', '0212f835-a851-546b-b33a-764eb924fa08', 'Prof. Dr. Md. Maruf-Ur-Rahman', 'Chief Co-Ordinator, Laboratory Services, A.S.H', 3),
  ('299c150b-40ea-5983-aaa4-ae67c9557861', '0212f835-a851-546b-b33a-764eb924fa08', 'Prof. Dr. Nahiduzzaman Shazzad', 'Supervised Director, Laboratory Services, A.S.H', 4),
  ('11e74251-a1ed-5523-9282-263f0fef7371', 'f7cc24e1-271b-53d9-9697-351179041afa', 'Md Tufazzal Hossain', 'Quality Control Manager & Lab In-charge, A.S.H', 0),
  ('d1976397-3fa8-5d3f-8777-0e740896b225', 'f7cc24e1-271b-53d9-9697-351179041afa', 'Golam Raquib', 'Deputy General Manager, A.S.H', 1),
  ('2e8a9ced-c6d6-5686-9143-21d84e29abf7', 'f7cc24e1-271b-53d9-9697-351179041afa', 'Md Hafizur Rahman', 'Director (Hospital Supervision), A.S.H', 2),
  ('8742adbc-324d-5506-b13b-c4e8c5e2e30b', 'f7cc24e1-271b-53d9-9697-351179041afa', 'Prof. Dr. Md. Maruf-Ur-Rahman', 'Chief Co-Ordinator, Laboratory Services, A.S.H', 3),
  ('66d43071-d227-53a7-a2cd-e508fffeb57c', 'f7cc24e1-271b-53d9-9697-351179041afa', 'Prof. Dr. Nahiduzzaman Shazzad', 'Supervised Director, Laboratory Services, A.S.H', 4)
on conflict do nothing;

-- roster_versions (3)
insert into roster_versions (id, department_id, effective_from, status, note, publish_reason, published_at) values
  ('abdac4e5-fbe9-5266-aa0a-516bcc854762', '0212f835-a851-546b-b33a-764eb924fa08', '2026-12-01', 'published', 'Imported from Aurora_Roster sheet "Coll. December 26 p"', null, '2026-12-01T08:00:00Z'),
  ('2c722471-64f7-5677-9e6b-f41aac83fa35', '0212f835-a851-546b-b33a-764eb924fa08', '2026-10-01', 'published', 'Imported from Aurora_Roster sheet "Final Collection"', null, '2026-10-01T08:00:00Z'),
  ('4e41c66b-e562-5fd1-901c-bc7321cd0e69', 'f7cc24e1-271b-53d9-9697-351179041afa', '2026-12-05', 'published', 'Imported from Aurora_Roster sheet "Final Lab"', null, '2026-12-05T08:00:00Z')
on conflict do nothing;

-- roster_assignments (310)
insert into roster_assignments (id, version_id, weekday, post_id, staff_id, timing_note, sort) values
  ('3bb3e7f2-8bb9-57f6-87e2-004c56f4f463', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, null, '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 99),
  ('5f288a74-1d92-5dc5-8325-9bfa929a3fab', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('68013b2b-f996-546b-bddf-7947f8c70001', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 1),
  ('21678805-a6a9-5b41-a3e7-56f87cd7533c', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('4cfc2346-108a-5132-8860-ecdb88e9950c', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 1),
  ('51090fd4-7703-5604-9be2-d1a517bfde13', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, '697fa878-2534-5dbe-a69c-957093058abd', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('4a84e0c7-ee46-5157-aefb-355827a3d545', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, '697fa878-2534-5dbe-a69c-957093058abd', '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 1),
  ('4390d1f4-2f57-5cee-96ec-1e62353a5842', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('831bd344-d350-5a30-af9a-ed7eb3d167cd', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 1),
  ('62839246-eafe-5d03-b7cc-13fd9c744d53', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, '4ae50e41-560c-5130-86f7-e77514013ff3', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('b6b95efe-2bd1-549c-acae-c273faed0b6c', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, '4ae50e41-560c-5130-86f7-e77514013ff3', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('21bd538f-d756-5829-a9ee-707dce6ea651', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', 'c52d01b0-1521-52d8-a933-512acaabd3e6', null, 0),
  ('8de84118-f4e8-59a0-bb52-7a7b2c21f801', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 0),
  ('a597dcff-04e3-5592-a44a-071ed00f2b1c', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('50e5c80e-d151-5c9d-8b5b-e6d82f22709d', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, null, 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('6e388edb-07e2-5b6b-8bf5-d5fcdc6383ce', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 0, null, '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 1),
  ('380378a4-b155-53de-a6bc-ce3b5fbfcac7', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('09956d0b-3316-52e5-970e-4f3d51e244ac', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'c52d01b0-1521-52d8-a933-512acaabd3e6', null, 1),
  ('0f65338f-d135-5be5-a217-9505322c3e34', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('622d11da-942d-52cc-b8e5-1ca8cd916eab', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('d868d191-b99d-5815-90c7-0d403f406e78', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, '697fa878-2534-5dbe-a69c-957093058abd', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('3ab5ad25-7ec4-5555-b349-47ea71dd2352', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, '697fa878-2534-5dbe-a69c-957093058abd', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('13ee8630-5c40-58d7-b5ac-50119b2c3d40', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('819b987c-c804-5fbe-9466-35c3b5ff13e1', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 1),
  ('0a041bd9-4715-5024-9e3b-f5cbed19a6b9', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, '4ae50e41-560c-5130-86f7-e77514013ff3', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('2322f3d4-d61f-58b6-ad5e-739731f98457', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, '4ae50e41-560c-5130-86f7-e77514013ff3', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 1),
  ('9042311f-6003-5e89-86f6-39fe43f8a7b2', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 0),
  ('f67124dc-879d-5347-9bfb-755d5607e749', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('7c1735dd-2dee-5080-ae40-b9e02e2719cf', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('fcd0a704-26b0-5ae1-a727-2d7ab55f09fd', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, null, '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('dfca14db-f92b-55c5-8e12-d54ef623cc99', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 1, null, 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 1),
  ('e5bd3f6d-a37d-52ea-90ea-d0e47edab680', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 0),
  ('60a68fa1-164b-51f5-9fbf-a98d44a231ff', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'c52d01b0-1521-52d8-a933-512acaabd3e6', null, 1),
  ('75616261-6d94-5051-b242-703a5387c80c', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('186d25d3-4cfb-56b8-b6e4-473ba911612f', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('77f7351c-4708-5b1c-b2ab-500677f5803e', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, '697fa878-2534-5dbe-a69c-957093058abd', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('7337ac05-3da1-5327-8560-5fbdcb486981', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, '697fa878-2534-5dbe-a69c-957093058abd', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 1),
  ('5da16b20-6a6d-562e-87bd-be25c4a10ffe', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('b72b437a-6e7c-526b-a6f7-e2b1972aa324', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 1),
  ('ed6c3723-a426-5267-af30-c170ecc60ee9', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, '4ae50e41-560c-5130-86f7-e77514013ff3', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('178b92c7-8e45-5fa4-9749-72fc6e19ad4a', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, '4ae50e41-560c-5130-86f7-e77514013ff3', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 1),
  ('dc9f3e8c-7d60-5eac-8d97-4b04ff41e647', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('69919ad1-1f4d-5711-b5be-ec1f01ed5ff8', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('9e71c631-6309-5fba-a0c2-6a6db54b9df6', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('a2de2f99-9037-519d-841d-080daadb961b', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, null, '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('e9323cc4-9192-587e-8db6-d542fee6332f', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 2, null, '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 1),
  ('88912397-dd31-5c8e-bf9e-2e636b4a8d50', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('fb3c87dc-07d2-5b19-8b50-0def13ce1825', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 1),
  ('7a5fbd53-6ab5-5ff6-934d-627804fdfcd4', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('2f238b26-0818-560f-9d8c-759856369089', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('314e588f-87e2-5d01-91a7-33ff8c40109c', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, '697fa878-2534-5dbe-a69c-957093058abd', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('1e133a70-0297-5782-b917-c5cb33349056', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, '697fa878-2534-5dbe-a69c-957093058abd', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 1),
  ('7ac98967-2263-5a5c-aa8a-f27151e2236f', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', 'c52d01b0-1521-52d8-a933-512acaabd3e6', null, 0),
  ('288f4b80-cdd8-5741-b522-4bb547d16a37', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 1),
  ('ce91a760-f9ce-5d79-8c40-c7a545424fc1', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, '4ae50e41-560c-5130-86f7-e77514013ff3', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('6fdf90ca-9ca8-5dd9-932b-5be9e91e6236', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, '4ae50e41-560c-5130-86f7-e77514013ff3', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 1),
  ('25307119-1caf-50dc-97dd-5a598400e84f', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('dfcdc840-fc04-5b52-a4ed-3be50005cf84', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('9d333f41-9a3e-5d1d-bd06-a40979ca9090', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('828c99a9-c617-5fea-ab7e-0c5abada1800', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, null, '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 0),
  ('5305d780-4e96-5d6a-a131-142e98799eb2', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, null, '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 1),
  ('d8f7dc20-5b9a-5afb-9251-676551825387', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 3, null, '30078a04-ad99-5030-96af-73bf1cc0124c', null, 2),
  ('9a6d2605-734e-5377-a72c-6fbcec9e5234', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('a5ec3b19-f417-5958-8855-92d00c37f002', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 1),
  ('35311823-d2b7-55a6-a316-024608de8431', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 0),
  ('d5979cb6-6736-50e1-9c9f-c480179d739c', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 1),
  ('06d612ff-8250-5833-a339-2369578b4458', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, '697fa878-2534-5dbe-a69c-957093058abd', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('abc0d209-2c96-56a1-8d5e-a17a4cc75eeb', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, '697fa878-2534-5dbe-a69c-957093058abd', '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 1),
  ('818fd83f-3413-5a63-bb87-ca5735cfb279', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 0),
  ('5bdc48c9-8555-5e34-a64f-2a52468f80ea', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', 'c52d01b0-1521-52d8-a933-512acaabd3e6', null, 1),
  ('417abd4c-6c24-5d09-a3d7-3f5827789ab1', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, '4ae50e41-560c-5130-86f7-e77514013ff3', '421b00b7-0aa6-548f-b877-710bda793ede', null, 0),
  ('8e872e94-1f6f-5308-b941-8a09ed4c7c56', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, '4ae50e41-560c-5130-86f7-e77514013ff3', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 1),
  ('c4ead4e3-e107-590b-8044-3754e6bf8774', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('8d4de209-9388-575c-8b20-aea075e80bdb', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('9204175c-f9eb-5bb7-97c4-991e0e0d80c0', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('495c6c3c-0b77-5392-8cc9-f0293db6f383', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, null, '7d00f805-95c1-5478-a87c-6e947c0bc0f6', null, 0),
  ('11ab745b-9b07-5fc8-a08c-a8ea351d4211', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 4, null, '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 1),
  ('5602c799-57c1-575f-b601-2659aebbf3f5', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('9e468922-d107-5798-9803-286032636ae6', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 1),
  ('14b4fa21-a843-5b27-854a-62cc3b2f7c36', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('461f2b10-b425-516a-a393-9c2df934468d', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('786a4f54-f4e1-5277-9d44-7d4ed6574365', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, '697fa878-2534-5dbe-a69c-957093058abd', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('2fe02574-af36-53b1-92da-f8d88ed54a2e', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, '697fa878-2534-5dbe-a69c-957093058abd', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 1),
  ('852c2a97-48dc-5468-b9b0-26eb98a40a27', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('0a87bb03-9d75-50d1-a478-9b971015cf4b', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 1),
  ('29b231f2-39b8-5b1a-843c-d623447634a6', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, '4ae50e41-560c-5130-86f7-e77514013ff3', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('8f38adec-9922-502a-90a1-48cd506420c4', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, '4ae50e41-560c-5130-86f7-e77514013ff3', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('5bcb0640-d374-5f63-9b92-5b3b9cb2de31', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('95eabd28-9452-5450-8543-216a08385c7d', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('a695fb39-5218-5ff9-80ec-5b855bcc8551', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('b924f381-d383-5b8f-adce-6bd15c038b36', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, null, '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 0),
  ('7c2ba052-4f8f-520c-9e05-a1c39f40d79a', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 5, null, 'c52d01b0-1521-52d8-a933-512acaabd3e6', null, 1),
  ('fee29927-9014-558c-a825-8623f8534b72', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('7bf01d8a-1002-5f73-a084-c355df018614', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 1),
  ('3f3b46ff-4193-5db4-b1d9-97f50d15db7b', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, 'c94e75df-83fe-5b5d-8085-ad50000910ba', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('77fe33a2-c13c-5cc5-a54d-498d4f560dd8', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 1),
  ('3a621b80-db0d-57f6-bea8-08a87cc12c52', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, '697fa878-2534-5dbe-a69c-957093058abd', '7d00f805-95c1-5478-a87c-6e947c0bc0f6', null, 0),
  ('3d4971b5-ba18-5edf-a9cb-4735c9a4ff1b', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, '697fa878-2534-5dbe-a69c-957093058abd', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 1),
  ('b9b7e8c7-9079-5c77-8436-0c9ead3329a6', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('c3fe8713-1d7b-5b44-84d9-e7de5a987c6f', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 1),
  ('4441d18c-0da0-55f4-9d9c-18c7b3b705bb', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, '4ae50e41-560c-5130-86f7-e77514013ff3', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('9d6b2932-d8f1-556a-a27c-d53fcbfb32a6', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, '4ae50e41-560c-5130-86f7-e77514013ff3', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 1),
  ('73382ce2-879f-5675-b78f-d4df38321939', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('cbfd57d6-8687-5b57-8c30-7e396c0aa033', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', 'c52d01b0-1521-52d8-a933-512acaabd3e6', null, 0),
  ('7d17cd1a-b462-5afc-b18f-523b79e37082', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, null, '421b00b7-0aa6-548f-b877-710bda793ede', null, 0),
  ('9df152f7-113c-56e5-8216-5477f02da733', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, null, '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 1),
  ('bae1d860-1c2f-5b0e-85c7-8b9a6856d952', 'abdac4e5-fbe9-5266-aa0a-516bcc854762', 6, null, 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 2),
  ('b391f28c-eee0-5eb3-a6d3-f2c921fa052d', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, null, '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 99),
  ('c5349672-11e0-5f7f-81d3-c7012c3174a8', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('cc7b9954-1c72-522d-9484-2f8eac1b990f', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 1),
  ('b0a2be44-037b-5b51-a2de-53fe8f027e78', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '7d00f805-95c1-5478-a87c-6e947c0bc0f6', null, 2),
  ('da83eac3-573e-5473-95eb-d9b3e353cf7f', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 0),
  ('d7e06ce4-42f4-5c6b-abe3-33088a502423', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 1),
  ('5322d709-7798-57d7-a4c6-7239bed25416', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, '697fa878-2534-5dbe-a69c-957093058abd', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('3aae5d7a-3913-529c-9176-ef4b366e692e', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, '697fa878-2534-5dbe-a69c-957093058abd', '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 1),
  ('7a5f4ad7-a75e-534e-8715-6d24fa9dbf86', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('7979640a-a60c-52c2-95da-666e1638b332', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, '4ae50e41-560c-5130-86f7-e77514013ff3', '421b00b7-0aa6-548f-b877-710bda793ede', null, 0),
  ('b2281091-258f-5312-8501-8610ee40ab02', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', '8d6da487-8506-54b8-bdd1-2b77af844003', null, 0),
  ('e55daa22-bc91-52e7-bf48-4934f497bb36', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 0),
  ('8cfdb14f-687f-5485-a058-3b3705ae274c', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('cddf7ab1-3fda-5a6b-9dfd-455045ec0e39', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, null, 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('ea917a2d-b3c5-5ff2-97ec-1e9c1e1991cf', '2c722471-64f7-5677-9e6b-f41aac83fa35', 0, null, 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 1),
  ('5da4cd62-0846-5b9a-9114-070cac050698', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 0),
  ('83e25e0e-6d7c-5fce-b87a-724ecd8de473', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 1),
  ('52688ca7-71b7-5e16-b7ae-ab9d538ad90b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 0),
  ('e3897078-0757-5e3d-804e-08fb4ef54a37', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 1),
  ('f2e3cafe-182e-55cc-b1fa-482f37db5bd2', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, '697fa878-2534-5dbe-a69c-957093058abd', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('f9bd4770-9204-5eff-8570-d290bd68ea76', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, '697fa878-2534-5dbe-a69c-957093058abd', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('53257a36-b268-5397-9347-1cc457909217', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('0e6719bf-7938-55fa-ab91-ed57c7fcad7c', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '8d6da487-8506-54b8-bdd1-2b77af844003', null, 1),
  ('91d98f05-d281-5df8-9c51-0a53440eb852', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, '4ae50e41-560c-5130-86f7-e77514013ff3', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('52db8e14-b10a-56af-878e-3b2be145bc7b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, '4ae50e41-560c-5130-86f7-e77514013ff3', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 1),
  ('c0f45069-01fe-5782-b4c1-42247062b8e7', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', '7d00f805-95c1-5478-a87c-6e947c0bc0f6', null, 0),
  ('7c8da341-8202-5dbe-b8ba-6fb53fedecf6', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('8b216466-b8ec-5dac-a982-f4341b9d77e1', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('37df497b-a912-5ff0-9812-e0d343591cc1', '2c722471-64f7-5677-9e6b-f41aac83fa35', 1, null, '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('f25cf6e1-b6cb-5b88-9cbd-9b365be4b427', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('0f395b93-549a-5098-90ee-a9952abef86b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '7d00f805-95c1-5478-a87c-6e947c0bc0f6', null, 1),
  ('f6f3b5d0-34bb-5fab-a8b4-53cda509a96b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 2),
  ('8dcc0102-bf95-56c6-b4ee-034644d61a0a', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 0),
  ('dc2fb04b-051c-5390-9e7a-436ff027d02d', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('9ef018c1-bf22-5861-96ea-821a1385c8b5', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, '697fa878-2534-5dbe-a69c-957093058abd', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('2ab15804-9b99-5f79-9b94-4dc76ddaee22', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, '697fa878-2534-5dbe-a69c-957093058abd', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 1),
  ('91be2069-2e6b-5aa2-b4b2-276e64ec0665', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('7dcce7ad-e026-525c-9de3-fbe4af45e0f4', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, '4ae50e41-560c-5130-86f7-e77514013ff3', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('2ae962b8-8c75-504f-8ca1-7c1d19dce4d9', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', '8d6da487-8506-54b8-bdd1-2b77af844003', null, 0),
  ('0b98dda1-c2f8-560b-970e-ba7878c50650', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('9c8a50f0-d8b6-55af-a9a0-93bb96ce3564', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('d8c60f2d-be3e-52bf-acf8-e662fec16e18', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, null, '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('4cc2e0bb-b0a0-5527-ae7d-26ab99927a6d', '2c722471-64f7-5677-9e6b-f41aac83fa35', 2, null, '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 1),
  ('edaa8aa4-cb95-54b4-a4c1-fb48f1738d72', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('8629e333-d680-5bfc-be1c-489ee08c8cd0', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 1),
  ('093290dc-1f1f-58f7-b174-a4b9ff45890a', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '421b00b7-0aa6-548f-b877-710bda793ede', null, 0),
  ('72756a31-3ef8-5219-93be-ad3599cdd511', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 1),
  ('a37cfa2e-9b22-5eec-8060-74ec0e8b072a', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, '697fa878-2534-5dbe-a69c-957093058abd', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('60750fb4-4a7a-5129-9030-3ac1db6ce414', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, '697fa878-2534-5dbe-a69c-957093058abd', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 1),
  ('34272967-334f-5cfb-8968-2babd5a885bb', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('385f7db8-b486-5601-a624-b820c28dd064', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '7d00f805-95c1-5478-a87c-6e947c0bc0f6', null, 1),
  ('d7c6f204-cda3-5228-a92e-348aeb1c6f91', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, '4ae50e41-560c-5130-86f7-e77514013ff3', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('902fba48-8df5-545c-a900-33eb7b1506e9', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('9eb1afb6-fc75-5d2e-b11d-96468d388725', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '8d6da487-8506-54b8-bdd1-2b77af844003', null, 0),
  ('3b6dba9e-404a-567c-af68-17d465f5fd24', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('6f5ccc16-05ce-548a-9521-82c6de760fa8', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, null, '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 0),
  ('6250d912-f6d3-55dd-8828-cd7c7e924cb2', '2c722471-64f7-5677-9e6b-f41aac83fa35', 3, null, '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 1),
  ('eb34d639-1328-5733-bd63-ab0114332a0c', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 0),
  ('a4a89d48-4018-5334-bb6a-ca1af68a71c9', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 1),
  ('beab4557-e457-5d93-910d-a2f09fdce7c7', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '8d6da487-8506-54b8-bdd1-2b77af844003', null, 2),
  ('c9b055fc-0494-585e-851a-9aec763b8c95', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, 'c94e75df-83fe-5b5d-8085-ad50000910ba', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('190a7fd6-5cb3-58c3-b22c-f1e486ef8840', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 1),
  ('6bb88988-e9cc-5f7a-8514-532e9a45707b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, '697fa878-2534-5dbe-a69c-957093058abd', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('36fb2ada-604a-5337-be54-e0ca2867eb81', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, '697fa878-2534-5dbe-a69c-957093058abd', '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 1),
  ('821d3c99-3cfd-57c4-9299-db29ee604d6a', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('e170cff4-e14a-5d08-9d0a-48da8045ff79', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, '4ae50e41-560c-5130-86f7-e77514013ff3', '421b00b7-0aa6-548f-b877-710bda793ede', null, 0),
  ('4862c5eb-c4e8-5a79-9e52-0f385576451f', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, '4ae50e41-560c-5130-86f7-e77514013ff3', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 1),
  ('52c95194-f4e1-5518-a2e2-57f65e9afa73', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('f4c5cd44-1b36-58db-9a44-0b4117b64215', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 0),
  ('69116bf6-c7a7-5db6-b07e-f3deb61affbb', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('eaf54409-64f7-5e6f-a82a-483d7366b11b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 4, null, '7d00f805-95c1-5478-a87c-6e947c0bc0f6', null, 0),
  ('5ec65019-c91b-5afd-af02-dec0c8b8c2aa', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 0),
  ('2b1309a7-8c19-5830-95bb-c7aaa7f03f1b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 1),
  ('50d36a13-9d9d-5c92-9375-9b4136301baf', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 0),
  ('bf4aeb32-0f7a-51e7-a948-b47489f4113e', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '421b00b7-0aa6-548f-b877-710bda793ede', null, 1),
  ('64e7f722-3054-52c3-9236-da6e7c83badb', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, '697fa878-2534-5dbe-a69c-957093058abd', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 0),
  ('7b983a82-da6f-5fec-8cc2-9dedb725c6f2', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, '697fa878-2534-5dbe-a69c-957093058abd', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 1),
  ('d7e3550b-1076-53a7-aec7-300325a28c9b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('22676e93-248a-5690-98d8-90f81f8f9561', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '7d00f805-95c1-5478-a87c-6e947c0bc0f6', null, 1),
  ('04a7b1ce-3602-5a51-9eae-4933a4af185d', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, '4ae50e41-560c-5130-86f7-e77514013ff3', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 0),
  ('90f38462-e6a0-56da-af9b-def020272a1a', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('8114aa55-91be-598b-94d1-b9e6d903c3d2', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('55b2f6b9-6baf-5758-ac9e-420fe940c66b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, '3d8d1fd9-af66-52e3-90d1-df85227358fb', '86f9e575-80e4-574b-81e8-9c2e1bbed20f', null, 0),
  ('03a1b829-a0c5-5141-8d7b-fa4a39db9b71', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, null, '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 0),
  ('53fd26a0-2bd6-543b-8415-a5a966b6c687', '2c722471-64f7-5677-9e6b-f41aac83fa35', 5, null, '8d6da487-8506-54b8-bdd1-2b77af844003', null, 1),
  ('cdcdd434-2065-5b65-8377-adf6b0f96237', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '63ed08a1-b9ea-5166-a74c-54304fad364b', null, 0),
  ('49a5681f-e4cf-5a91-9ebd-1b24dae32054', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, 'a991c294-c209-57f5-bbf7-c20b9a8d5fbc', '30078a04-ad99-5030-96af-73bf1cc0124c', null, 1),
  ('561a6290-01c8-5b01-a512-45ed0928afa4', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '68c74db8-6564-53d3-9b76-46b4cf104df0', null, 0),
  ('0845e93c-2f3a-53cc-9cbf-6a34f57fc099', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, 'c94e75df-83fe-5b5d-8085-ad50000910ba', '5586645f-2385-5ec1-99e8-4dfaf6878059', null, 1),
  ('8efe9008-476d-550d-96c6-b2272858f7c0', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, '697fa878-2534-5dbe-a69c-957093058abd', '7d00f805-95c1-5478-a87c-6e947c0bc0f6', null, 0),
  ('a73912b0-a853-5497-b0cc-cb5c6671b800', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, '697fa878-2534-5dbe-a69c-957093058abd', 'c53534ad-8919-599e-a224-2cdca4f99216', null, 1),
  ('5c65d693-62a5-5658-8e82-6ccebf06193f', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, 'd591cd32-0cef-5891-b85e-bd79af8e40b3', '8d6da487-8506-54b8-bdd1-2b77af844003', null, 0),
  ('35f749b5-3354-54fd-9b70-b70941f44b98', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, '4ae50e41-560c-5130-86f7-e77514013ff3', '3ea35cd8-8a50-5714-80ae-5922f2bf7b07', null, 0),
  ('e5c8ecfb-52c6-5005-82af-3c9b9146307a', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, 'd56f2b98-e2d4-59b9-a4e7-6a9be8195dd4', 'afa24369-2db5-517a-bf9d-9fe6fc85c470', null, 0),
  ('9d49d1ce-a1ce-5498-b12c-07c33e12ef7b', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, '1b3d83e4-0ac0-5087-86db-bae2f1f37761', '11a00b3d-fe60-50ba-94d9-b549e1b526d1', null, 0),
  ('74295d90-9fed-519a-ad63-cb144ae6ecc7', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, null, '421b00b7-0aa6-548f-b877-710bda793ede', null, 0),
  ('a5b32d9d-f5da-599a-a8d2-2f7ee1675aa7', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, null, '16fa869c-d972-55a1-9bd3-99695b3ad306', null, 1),
  ('2f7f3e83-13e2-528d-9173-aeddf62cd3ba', '2c722471-64f7-5677-9e6b-f41aac83fa35', 6, null, 'a9a3ef80-8a40-5445-98b6-357b02fef639', null, 2),
  ('6e1b8794-8463-5d82-b4f3-316336de67a3', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, null, 'b067b43c-29be-5c30-8b15-76c65980f632', null, 99),
  ('3ce9c7ab-4b75-50ee-9d58-1648d19b882f', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '38d1cecf-1ecc-51c7-b193-44f0e345816f', '46c71176-bcd8-55b0-9162-9428ea16b961', null, 0),
  ('2fac88d4-969e-51b9-a855-f6bd85cd6025', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '342d02e1-e56c-5621-916b-21cb27c39a69', 'f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', null, 0),
  ('43642e5c-5607-563a-87f8-15c5367c82f7', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '13134236-7467-5322-8139-8c756a86de6a', 'f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', null, 0),
  ('453dfebd-8328-51d2-91f6-782a66425c3d', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '1e53834c-3e9c-53e4-82c9-43141dc14f8b', null, 0),
  ('9666d304-ac50-5c1e-9fd6-a9acb4f8c9f4', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '531a59b2-954f-5f5f-8711-ffb42e6a8bcf', null, 1),
  ('7df851a2-78a3-593d-937d-ee06f1059a0b', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '87a78e18-4040-544f-bf86-643c3736aa45', 'a31cadd7-4ee1-5df9-ac6f-55aab78e4243', '3 pm – 11 pm', 0),
  ('db6dc3f7-e5fb-5e55-851b-c2490a5a71b0', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '373ff558-1600-50d5-a69c-ad8da563aedb', '283edbcb-d20d-598d-a784-b00812ef2064', null, 0),
  ('b68ffdb1-3595-58ce-96ae-c2d62b0f95ae', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '7124733b-99a3-5ffa-90d7-b91b006b77e3', '1967b97c-589c-59da-aeac-c387d2de6193', null, 0),
  ('ca8f0920-e369-57f1-a9c0-fa24b02a99ec', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, 'a28c1636-31a2-58a7-b11d-7ccf3da4e000', 'c3f1ca84-c662-5da6-b2d2-80cc5bb28a9d', null, 0),
  ('9262ed36-b72e-58df-9430-c14481ccab7f', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '209fc2f9-7b12-5cb6-a220-dcccbba2efca', null, 0),
  ('537b065a-5d5e-5641-905f-af55d7971037', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 1),
  ('6d2fc0b9-1308-51bd-a2ed-644416ec2a40', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', 'a5136d16-7fed-5d65-9b31-5bf7736cedd9', null, 2),
  ('44087057-c7d7-511c-bef4-aacd59415f43', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, '146dd74f-01a8-5fbb-9c6b-fed57d2c2da9', 'b067b43c-29be-5c30-8b15-76c65980f632', '7 am – 2 pm', 0),
  ('f849931d-7ae6-5c29-8ca3-191a851e8480', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, null, '454f3d14-5b37-5265-9568-42dbca7633cd', null, 0),
  ('9e5cac11-2922-5a9c-9b3d-cba09a85bc8e', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 0, null, '53161a2d-8a87-50e6-b70a-0c8176ee789e', null, 1),
  ('f11ee2fb-477a-5369-be35-0d7dc5cdb315', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '38d1cecf-1ecc-51c7-b193-44f0e345816f', 'c3f1ca84-c662-5da6-b2d2-80cc5bb28a9d', null, 0),
  ('72dc8e10-21a7-58ce-b9ff-1d1c0611d766', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '342d02e1-e56c-5621-916b-21cb27c39a69', '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 0),
  ('2b4dd1f3-d88c-5ba6-a5e0-771a4e06cf2c', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '13134236-7467-5322-8139-8c756a86de6a', '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 0),
  ('7ec2922f-0e79-5543-bd54-15829513b9af', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '53161a2d-8a87-50e6-b70a-0c8176ee789e', null, 0),
  ('c3aa2625-ca68-5cc1-a75a-9c6da0f6a045', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', 'f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', null, 1),
  ('02a771e3-b725-52b9-86d1-26c908deb902', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '87a78e18-4040-544f-bf86-643c3736aa45', 'a31cadd7-4ee1-5df9-ac6f-55aab78e4243', '3 pm – 11 pm', 0),
  ('60da5fd5-36a7-5352-a528-87911740bc80', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '87a78e18-4040-544f-bf86-643c3736aa45', '209fc2f9-7b12-5cb6-a220-dcccbba2efca', null, 1),
  ('577bac43-110e-54f6-8780-5a210ddea59b', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '373ff558-1600-50d5-a69c-ad8da563aedb', '283edbcb-d20d-598d-a784-b00812ef2064', null, 0),
  ('2a262eb6-1ca2-5c73-b10d-29063dee1483', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '7124733b-99a3-5ffa-90d7-b91b006b77e3', 'a5136d16-7fed-5d65-9b31-5bf7736cedd9', null, 0),
  ('8cfc098e-6f0b-5bf4-a6d8-233446a5736c', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, 'a28c1636-31a2-58a7-b11d-7ccf3da4e000', '531a59b2-954f-5f5f-8711-ffb42e6a8bcf', null, 0),
  ('9bf47c2c-d696-56ee-b762-7afe58c7a1b8', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '46c71176-bcd8-55b0-9162-9428ea16b961', null, 0),
  ('ba6c8684-1dcf-5b5f-9570-16cba3fb9f96', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '454f3d14-5b37-5265-9568-42dbca7633cd', null, 1),
  ('adae20c5-05d9-5d44-8240-2a3695a612e6', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, '146dd74f-01a8-5fbb-9c6b-fed57d2c2da9', 'b067b43c-29be-5c30-8b15-76c65980f632', '4 pm – 11 pm', 0),
  ('3e890149-40fc-542d-8fc2-3613d372736c', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, null, '1967b97c-589c-59da-aeac-c387d2de6193', null, 0),
  ('3044b805-2825-5dcd-9f42-2febd6c99541', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 1, null, '1e53834c-3e9c-53e4-82c9-43141dc14f8b', null, 1),
  ('e8fec54b-32f0-569f-9078-10684589b31d', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '38d1cecf-1ecc-51c7-b193-44f0e345816f', '454f3d14-5b37-5265-9568-42dbca7633cd', null, 0),
  ('97b54ac3-f533-5f47-a500-02cbc568d802', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '342d02e1-e56c-5621-916b-21cb27c39a69', '531a59b2-954f-5f5f-8711-ffb42e6a8bcf', null, 0),
  ('5cf1acc9-67f8-5111-8e86-5952521c4d77', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '13134236-7467-5322-8139-8c756a86de6a', 'f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', null, 0),
  ('b2e691ee-660b-5671-b8c5-0d3d4df8ba42', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '53161a2d-8a87-50e6-b70a-0c8176ee789e', null, 0),
  ('00f88db6-1cc8-5267-b772-ffa0a7994df7', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '46c71176-bcd8-55b0-9162-9428ea16b961', null, 1),
  ('03a44a0d-ae1b-5a1a-becb-00428255d045', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '87a78e18-4040-544f-bf86-643c3736aa45', 'a31cadd7-4ee1-5df9-ac6f-55aab78e4243', '3 pm – 11 pm', 0),
  ('acfdddd4-e7c4-5d60-af39-3a642e7a5f03', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '87a78e18-4040-544f-bf86-643c3736aa45', 'a5136d16-7fed-5d65-9b31-5bf7736cedd9', null, 1),
  ('a1235d1c-c00f-5ecc-9695-7749e72212a9', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '373ff558-1600-50d5-a69c-ad8da563aedb', '209fc2f9-7b12-5cb6-a220-dcccbba2efca', null, 0),
  ('dee6de6f-79a9-50d4-acad-81d63759e5f1', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '7124733b-99a3-5ffa-90d7-b91b006b77e3', '1e53834c-3e9c-53e4-82c9-43141dc14f8b', null, 0),
  ('5c3ecdf7-7ddb-53b5-b51c-f20287deaaf8', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, 'a28c1636-31a2-58a7-b11d-7ccf3da4e000', '283edbcb-d20d-598d-a784-b00812ef2064', null, 0),
  ('28d43680-680c-5dec-8244-85cd1438af22', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', 'c3f1ca84-c662-5da6-b2d2-80cc5bb28a9d', null, 0),
  ('64ce7835-74a7-5a12-a383-2bdb1f214244', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '1967b97c-589c-59da-aeac-c387d2de6193', null, 1),
  ('02a5df81-7b62-5f6a-8b25-7376cb06ac5a', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, '146dd74f-01a8-5fbb-9c6b-fed57d2c2da9', 'b067b43c-29be-5c30-8b15-76c65980f632', '4 pm – 11 pm', 0),
  ('3076ea61-cb31-5c2d-ad40-caa39f7c9f44', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 2, null, '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 0),
  ('4bfc69bf-3187-54e6-abb8-5812652df666', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '38d1cecf-1ecc-51c7-b193-44f0e345816f', 'c3f1ca84-c662-5da6-b2d2-80cc5bb28a9d', null, 0),
  ('e5be8294-4292-5c56-ae6a-c3f3cb49854b', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '38d1cecf-1ecc-51c7-b193-44f0e345816f', 'a5136d16-7fed-5d65-9b31-5bf7736cedd9', null, 1),
  ('a3af772e-e6cf-511c-8804-94d94a0df814', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '342d02e1-e56c-5621-916b-21cb27c39a69', '454f3d14-5b37-5265-9568-42dbca7633cd', null, 0),
  ('0f27a7f4-0712-560d-b09e-ce082a7af00d', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '13134236-7467-5322-8139-8c756a86de6a', '531a59b2-954f-5f5f-8711-ffb42e6a8bcf', null, 0),
  ('9946669a-7ce3-56c6-b9e7-92df0320ac6d', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '53161a2d-8a87-50e6-b70a-0c8176ee789e', null, 0),
  ('55dcfab8-5219-51d8-a413-dff2d37a76e3', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 1),
  ('e9436424-7860-53d1-9723-1d90ba83616a', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '87a78e18-4040-544f-bf86-643c3736aa45', 'a31cadd7-4ee1-5df9-ac6f-55aab78e4243', null, 0),
  ('0ad198a5-011b-5499-ac12-f4b27940d6eb', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '87a78e18-4040-544f-bf86-643c3736aa45', '46c71176-bcd8-55b0-9162-9428ea16b961', null, 1),
  ('5b326eba-2890-5cda-8215-9997d54e49df', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '373ff558-1600-50d5-a69c-ad8da563aedb', '209fc2f9-7b12-5cb6-a220-dcccbba2efca', null, 0),
  ('ec8cba34-6839-53b5-b6b7-ce0f8d771519', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '7124733b-99a3-5ffa-90d7-b91b006b77e3', '283edbcb-d20d-598d-a784-b00812ef2064', null, 0),
  ('e5a1f63e-f1ec-5baa-996c-51d7fa2762c2', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, 'a28c1636-31a2-58a7-b11d-7ccf3da4e000', 'f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', null, 0),
  ('d3b93c6c-a42a-519a-bf3e-34e750907e91', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '1967b97c-589c-59da-aeac-c387d2de6193', null, 0),
  ('dde43daa-f207-59aa-991b-2f2ea5571328', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '1e53834c-3e9c-53e4-82c9-43141dc14f8b', null, 1),
  ('36d18a0f-24af-56d7-adca-b641ced38ad8', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 3, '146dd74f-01a8-5fbb-9c6b-fed57d2c2da9', 'b067b43c-29be-5c30-8b15-76c65980f632', '7 am – 2 pm', 0),
  ('cb031d3c-d601-5597-bf1f-16bb205716f0', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '38d1cecf-1ecc-51c7-b193-44f0e345816f', 'c3f1ca84-c662-5da6-b2d2-80cc5bb28a9d', null, 0),
  ('224b21f1-d5bf-53ac-802d-6e3e88720fd1', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '342d02e1-e56c-5621-916b-21cb27c39a69', '454f3d14-5b37-5265-9568-42dbca7633cd', null, 0),
  ('0531339e-63be-5670-8127-22ff61ba8707', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '13134236-7467-5322-8139-8c756a86de6a', '454f3d14-5b37-5265-9568-42dbca7633cd', null, 0),
  ('c012d4c8-d8a6-5ae5-9676-f001f80953d3', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '53161a2d-8a87-50e6-b70a-0c8176ee789e', null, 0),
  ('6c2ec60d-dcb3-53cc-ada8-172b68f593f8', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', 'a5136d16-7fed-5d65-9b31-5bf7736cedd9', null, 1),
  ('912df044-57f9-5258-9476-b4feb75aa442', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '87a78e18-4040-544f-bf86-643c3736aa45', 'a31cadd7-4ee1-5df9-ac6f-55aab78e4243', '3 pm – 11 pm', 0),
  ('2bf97a73-8a14-50d3-bac7-56f8f9e139d6', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '87a78e18-4040-544f-bf86-643c3736aa45', '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 1),
  ('f1e2a915-7a94-5e5b-bf56-4ad39782f425', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '373ff558-1600-50d5-a69c-ad8da563aedb', '1967b97c-589c-59da-aeac-c387d2de6193', null, 0),
  ('f5ba998c-35c5-54fd-8152-04c3ba6acd3e', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '7124733b-99a3-5ffa-90d7-b91b006b77e3', '209fc2f9-7b12-5cb6-a220-dcccbba2efca', null, 0),
  ('61bd1517-4b5a-59af-94fd-c68446a69edb', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, 'a28c1636-31a2-58a7-b11d-7ccf3da4e000', '283edbcb-d20d-598d-a784-b00812ef2064', null, 0),
  ('7a982b11-e8a9-5e01-b088-5337bb82e10e', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '531a59b2-954f-5f5f-8711-ffb42e6a8bcf', null, 0),
  ('9eff39b1-3fe6-5b8d-9dfa-2c1bfe4f4581', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '1e53834c-3e9c-53e4-82c9-43141dc14f8b', null, 1),
  ('6008e810-8a37-59b2-87e1-1b532968d99d', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, '146dd74f-01a8-5fbb-9c6b-fed57d2c2da9', 'b067b43c-29be-5c30-8b15-76c65980f632', '7 am – 2 pm', 0),
  ('bef9ae6f-2b92-50d9-809c-c308fe1fd8f3', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, null, '46c71176-bcd8-55b0-9162-9428ea16b961', null, 0),
  ('015dda7c-0386-5888-99af-6ce80c0fc72c', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 4, null, 'f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', null, 1),
  ('5b4fd7e7-3032-5057-a415-f4cc18e48d78', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '38d1cecf-1ecc-51c7-b193-44f0e345816f', '46c71176-bcd8-55b0-9162-9428ea16b961', null, 0),
  ('0b0b5eea-a6e5-569d-b7dc-04d6c02e729f', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '342d02e1-e56c-5621-916b-21cb27c39a69', '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 0),
  ('ac26d306-d09d-50e8-b01c-e54e9b6cd9aa', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '13134236-7467-5322-8139-8c756a86de6a', '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 0),
  ('3954ca6b-c6e5-578b-ad15-211941558267', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '53161a2d-8a87-50e6-b70a-0c8176ee789e', null, 0),
  ('e2706e35-5253-5715-b184-677d33112b3d', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '209fc2f9-7b12-5cb6-a220-dcccbba2efca', null, 1),
  ('484d694d-1a03-57b1-a1ef-6f7722b1e18c', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '87a78e18-4040-544f-bf86-643c3736aa45', '1967b97c-589c-59da-aeac-c387d2de6193', null, 0),
  ('be82d68f-e572-5ae1-a495-015cf99d3076', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '87a78e18-4040-544f-bf86-643c3736aa45', '1e53834c-3e9c-53e4-82c9-43141dc14f8b', null, 1),
  ('18389852-2b57-5212-9e04-8543e8f428f7', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '373ff558-1600-50d5-a69c-ad8da563aedb', 'f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', null, 0),
  ('5fee4baf-0946-5219-bb07-ddad01fa0abf', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '7124733b-99a3-5ffa-90d7-b91b006b77e3', 'f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', null, 0),
  ('96175e90-fee5-55e1-9012-3b2d27550f37', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, 'a28c1636-31a2-58a7-b11d-7ccf3da4e000', '454f3d14-5b37-5265-9568-42dbca7633cd', null, 0),
  ('bded6e94-282c-58da-a5a3-61e6126fcb20', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '531a59b2-954f-5f5f-8711-ffb42e6a8bcf', null, 0),
  ('0480ec30-eb2d-5b3f-8c1a-feb9df3c2766', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', 'a5136d16-7fed-5d65-9b31-5bf7736cedd9', null, 1),
  ('c5d14eac-5b87-59e8-a155-d1a0ce6a8c79', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, '146dd74f-01a8-5fbb-9c6b-fed57d2c2da9', 'b067b43c-29be-5c30-8b15-76c65980f632', '4 pm – 11 pm', 0),
  ('78a24f64-0cec-5e7b-ae35-f1b105dfde3a', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, null, '283edbcb-d20d-598d-a784-b00812ef2064', null, 0),
  ('bbdabbc1-19bf-5be3-ae49-202c03bed37c', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, null, 'a31cadd7-4ee1-5df9-ac6f-55aab78e4243', null, 1),
  ('3169ea7c-291a-5985-9f9e-7a2ec854f483', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 5, null, 'c3f1ca84-c662-5da6-b2d2-80cc5bb28a9d', null, 2),
  ('0c92867b-a717-585e-9165-35c64514cfe0', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, '38d1cecf-1ecc-51c7-b193-44f0e345816f', 'c3f1ca84-c662-5da6-b2d2-80cc5bb28a9d', null, 0),
  ('1237e13f-54cc-5475-8760-d6cc09c01760', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, '342d02e1-e56c-5621-916b-21cb27c39a69', '454f3d14-5b37-5265-9568-42dbca7633cd', null, 0),
  ('5f357145-1d9a-508e-b496-f79fd857dadd', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, '13134236-7467-5322-8139-8c756a86de6a', '454f3d14-5b37-5265-9568-42dbca7633cd', null, 0),
  ('1aa51af8-898d-56d0-8e22-8ac9eaea603c', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', '46c71176-bcd8-55b0-9162-9428ea16b961', null, 0),
  ('c45bb546-b9a7-5097-bfe9-ef3510f67651', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, 'f7196b64-95a7-55c0-8ab6-2450ab73a3e7', 'a31cadd7-4ee1-5df9-ac6f-55aab78e4243', null, 1),
  ('8f70da68-c631-5154-81fa-1459f4a17684', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, '87a78e18-4040-544f-bf86-643c3736aa45', '53161a2d-8a87-50e6-b70a-0c8176ee789e', null, 0),
  ('733aaa37-c048-5d36-b8ee-89d691bdca76', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, '87a78e18-4040-544f-bf86-643c3736aa45', '1967b97c-589c-59da-aeac-c387d2de6193', null, 1),
  ('bdb16cc6-c6df-5d77-8ed5-ee5edc9b2e2b', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, '373ff558-1600-50d5-a69c-ad8da563aedb', '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 0),
  ('9a63e9b0-4171-5271-b577-06968391b045', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, '7124733b-99a3-5ffa-90d7-b91b006b77e3', '5bf55f2b-3fbf-5a7a-9ab2-30ffac3efe24', null, 0),
  ('f15baa58-2c9f-5cc5-8412-d6e6fbdc7c63', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, 'a28c1636-31a2-58a7-b11d-7ccf3da4e000', '1e53834c-3e9c-53e4-82c9-43141dc14f8b', null, 0),
  ('78505b89-ca16-59d4-b6b2-766f8b6f0481', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', '283edbcb-d20d-598d-a784-b00812ef2064', null, 0),
  ('c2894f22-9314-592f-b69e-6e759c8bd430', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, '200bfc21-0ad3-5f48-8f4c-a2dc25d40d3a', 'f73f0a85-7f68-5efa-8aa7-8ad32251bfc9', null, 1),
  ('cd3ec063-377e-5703-bda0-7ca99b68aab8', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, null, '531a59b2-954f-5f5f-8711-ffb42e6a8bcf', null, 0),
  ('4beaa91a-e8bf-5f48-bcc2-5c9f17040df9', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, null, 'a5136d16-7fed-5d65-9b31-5bf7736cedd9', null, 1),
  ('b9ef21ee-804e-5136-9892-f02d81aff3e4', '4e41c66b-e562-5fd1-901c-bc7321cd0e69', 6, null, '209fc2f9-7b12-5cb6-a220-dcccbba2efca', null, 2)
on conflict do nothing;

-- Done. Next: create the admin login in Authentication → Users (see README in ROSTER_PLAN.md).

-- ---------- Hospital details (editable on the roster page) -----------
create table if not exists roster_org (
  id            int primary key default 1 check (id = 1),
  hospital_name text not null default 'AURORA SPECIALIZED HOSPITAL LTD.',
  address       text default '19/1 Kakrail, Dhaka-1000'
);
insert into roster_org (id) values (1) on conflict do nothing;

alter table roster_org enable row level security;
drop policy if exists "roster_org read" on roster_org;
create policy "roster_org read" on roster_org for select using (true);
drop policy if exists "roster_org admin write" on roster_org;
create policy "roster_org admin write" on roster_org for all to authenticated
  using (roster_is_admin()) with check (roster_is_admin());
grant select on roster_org to anon, authenticated;
grant insert, update, delete on roster_org to authenticated;
