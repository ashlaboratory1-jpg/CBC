-- Hospital details shown on every roster (name, address). Run once in Supabase → SQL Editor.
-- Safe to run again. Also included at the end of roster_schema.sql.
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
