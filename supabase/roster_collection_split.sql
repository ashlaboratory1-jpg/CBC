-- Male and Female sample collection rosters (effective 01 Dec 2026), from the printed sheets.
-- Run once in Supabase → SQL Editor, after roster_schema.sql. Safe to run again: nothing is duplicated.
-- The combined "Sample Collection" roster is not changed. Staff are matched by display name.

-- Departments (tabs). Laboratory moves after the collection rosters.
insert into roster_departments (id, name, title, sort) values
  ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Male Collection', 'Roster Of Sample Collection', 1),
  ('96041da6-c860-579a-a476-4f8d4b8df79d', 'Female Collection', 'Roster Of Sample Collection', 2),
  ('1a327e45-8938-569d-acf1-01753228eded', 'Histopathology', 'Histopathology Department', 4)
on conflict (id) do nothing;
update roster_departments set sort = 3 where name = 'Laboratory' and sort = 1;

-- Shifts
insert into roster_shifts (id, department_id, name, time_label, color, sort) values
  ('d5175d59-4cbe-5d27-a88c-352e5e7b1984', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Morning', '7 am – 3 pm', '#E2FFED', 0),
  ('01b3f09b-5218-5d71-a7c0-1a1bfe247d5e', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Evening', '3 pm – 11 pm', '#FCFFD4', 1),
  ('215e1257-436c-50db-a32e-4b28051181b4', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Night', '10 pm – 8 am', '#E8CDFF', 2),
  ('90198697-f6c3-598d-ac0e-13247f8a27bb', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Evening', '2 pm – 10 pm', '#FFEFD9', 3),
  ('f8cdd237-cafb-5793-a2af-0dec2d55bbca', '96041da6-c860-579a-a476-4f8d4b8df79d', 'Morning', '7 am – 3 pm', '#E2FFED', 0),
  ('98014a0d-392e-5e00-a1b1-bc93c765f213', '96041da6-c860-579a-a476-4f8d4b8df79d', 'Evening', '3 pm – 11 pm', '#FCFFD4', 1)
on conflict (id) do nothing;

-- Posts (columns)
insert into roster_posts (id, shift_id, name, min_staff, max_staff, sort) values
  ('87bcb755-dde9-5026-a013-4ab78cb4ba13', 'd5175d59-4cbe-5d27-a88c-352e5e7b1984', 'Indoor + Outdoor (Male)', 1, 3, 0),
  ('9f440747-67d0-5dc7-acc4-3fd41770ec48', '01b3f09b-5218-5d71-a7c0-1a1bfe247d5e', 'Outdoor (Male)', 1, 3, 0),
  ('f50447cc-9cd4-5067-a702-fe594a6ae3e7', '215e1257-436c-50db-a32e-4b28051181b4', 'Indoor', 1, 2, 0),
  ('ca3cd7de-d499-52ca-acd3-04199a43e34e', '215e1257-436c-50db-a32e-4b28051181b4', 'Outdoor (Com. mor)', 1, 2, 1),
  ('fc5a3e3b-3bfb-585e-aeba-588f6895888c', '90198697-f6c3-598d-ac0e-13247f8a27bb', 'Histopathology', 0, 1, 0),
  ('fdc07c0a-7951-5b0a-a511-ef6d49ff5837', 'f8cdd237-cafb-5793-a2af-0dec2d55bbca', 'Outdoor + Indoor (Female)', 1, 3, 0),
  ('76300f18-fd1e-5dee-a325-6c730987bad3', '98014a0d-392e-5e00-a1b1-bc93c765f213', 'Outdoor (Female)', 1, 3, 0)
on conflict (id) do nothing;

-- Signatories printed at the bottom (the hospital's default five)
insert into roster_signatories (id, department_id, name, designation, sort) values
  ('91f16b85-e932-55cb-a141-87c221f50acc', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Md Tufazzal Hossain', 'Quality Control Manager & Lab In-charge, A.S.H', 0),
  ('20b20f37-1a45-534e-a717-9ff3a01d2353', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Golam Raquib', 'Deputy General Manager, A.S.H', 1),
  ('c29c7e13-8843-50d8-a43a-ac70c588596e', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Md Hafizur Rahman', 'Director (Hospital Supervision), A.S.H', 2),
  ('bf31aad5-37f2-5b7f-ac28-2df32526d315', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Prof. Dr. Md. Maruf-Ur-Rahman', 'Chief Co-Ordinator, Laboratory Services, A.S.H', 3),
  ('5e5a0e18-c0fc-51cd-afc2-c558f5ea1fd6', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', 'Prof. Dr. Nahiduzzaman Shazzad', 'Supervised Director, Laboratory Services, A.S.H', 4),
  ('80fa3675-ef0f-5115-a8ea-4f3916621315', '96041da6-c860-579a-a476-4f8d4b8df79d', 'Md Tufazzal Hossain', 'Quality Control Manager & Lab In-charge, A.S.H', 0),
  ('84afbb11-f758-5b1e-ae51-bfb8ace8fb8c', '96041da6-c860-579a-a476-4f8d4b8df79d', 'Golam Raquib', 'Deputy General Manager, A.S.H', 1),
  ('24648d1d-6dc9-5d03-af27-73cbc17a0fc2', '96041da6-c860-579a-a476-4f8d4b8df79d', 'Md Hafizur Rahman', 'Director (Hospital Supervision), A.S.H', 2),
  ('b22a3fad-44cc-5f13-a354-8dee338ed898', '96041da6-c860-579a-a476-4f8d4b8df79d', 'Prof. Dr. Md. Maruf-Ur-Rahman', 'Chief Co-Ordinator, Laboratory Services, A.S.H', 3),
  ('03361690-2050-57d8-a0f6-fb617931964b', '96041da6-c860-579a-a476-4f8d4b8df79d', 'Prof. Dr. Nahiduzzaman Shazzad', 'Supervised Director, Laboratory Services, A.S.H', 4)
on conflict (id) do nothing;

-- Staff membership (so they appear in each roster's staff list)
insert into roster_staff_departments (staff_id, department_id)
select s.id, m.department_id
from (values
  ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896'::uuid, 'Soleman'),
  ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896'::uuid, 'Emran'),
  ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896'::uuid, 'Jamshed'),
  ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896'::uuid, 'Motakabbir'),
  ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896'::uuid, 'Sultan'),
  ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896'::uuid, 'Fahim'),
  ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896'::uuid, 'Hossain'),
  ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896'::uuid, 'Arif'),
  ('96041da6-c860-579a-a476-4f8d4b8df79d'::uuid, 'Afsana'),
  ('96041da6-c860-579a-a476-4f8d4b8df79d'::uuid, 'Hashi'),
  ('96041da6-c860-579a-a476-4f8d4b8df79d'::uuid, 'Eshita'),
  ('96041da6-c860-579a-a476-4f8d4b8df79d'::uuid, 'Tahmina'),
  ('1a327e45-8938-569d-acf1-01753228eded'::uuid, 'Hossain')
) as m(department_id, name)
join roster_staff s on lower(s.display_name) = lower(m.name)
on conflict do nothing;

-- Published versions
insert into roster_versions (id, department_id, effective_from, status, note, published_at) values
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b', '8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', '2026-12-01', 'published', 'Set up from the printed male collection roster', '2026-12-01T08:00:00Z'),
  ('35c9d942-fb33-56ca-a07c-69076fe84079', '96041da6-c860-579a-a476-4f8d4b8df79d', '2026-12-01', 'published', 'Set up from the printed female collection roster', '2026-12-01T08:00:00Z')
on conflict (id) do nothing;

-- Assignments (post_id null = Day off). Only added if the version has none yet.
insert into roster_assignments (version_id, weekday, post_id, staff_id, timing_note, sort)
select a.version_id, a.weekday, a.post_id, s.id, null, a.sort
from (values
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 0, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Soleman', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 0, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Emran', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 0, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Jamshed', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 0, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Motakabbir', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 0, 'f50447cc-9cd4-5067-a702-fe594a6ae3e7'::uuid, 'Sultan', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 0, 'ca3cd7de-d499-52ca-acd3-04199a43e34e'::uuid, 'Fahim', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 0, 'fc5a3e3b-3bfb-585e-aeba-588f6895888c'::uuid, 'Hossain', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 0, null::uuid, 'Arif', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 1, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Soleman', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 1, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Fahim', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 1, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Motakabbir', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 1, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Arif', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 1, 'f50447cc-9cd4-5067-a702-fe594a6ae3e7'::uuid, 'Sultan', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 1, 'ca3cd7de-d499-52ca-acd3-04199a43e34e'::uuid, 'Jamshed', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 1, 'fc5a3e3b-3bfb-585e-aeba-588f6895888c'::uuid, 'Hossain', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 1, null::uuid, 'Emran', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 2, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Sultan', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 2, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Fahim', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 2, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Motakabbir', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 2, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Arif', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 2, 'f50447cc-9cd4-5067-a702-fe594a6ae3e7'::uuid, 'Emran', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 2, 'ca3cd7de-d499-52ca-acd3-04199a43e34e'::uuid, 'Soleman', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 2, 'fc5a3e3b-3bfb-585e-aeba-588f6895888c'::uuid, 'Hossain', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 2, null::uuid, 'Jamshed', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 3, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Emran', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 3, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Sultan', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 3, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Fahim', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 3, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Jamshed', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 3, 'f50447cc-9cd4-5067-a702-fe594a6ae3e7'::uuid, 'Arif', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 3, 'ca3cd7de-d499-52ca-acd3-04199a43e34e'::uuid, 'Motakabbir', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 3, 'fc5a3e3b-3bfb-585e-aeba-588f6895888c'::uuid, 'Hossain', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 3, null::uuid, 'Soleman', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 4, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Soleman', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 4, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Arif', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 4, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Sultan', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 4, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Fahim', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 4, 'f50447cc-9cd4-5067-a702-fe594a6ae3e7'::uuid, 'Emran', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 4, 'ca3cd7de-d499-52ca-acd3-04199a43e34e'::uuid, 'Jamshed', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 4, 'fc5a3e3b-3bfb-585e-aeba-588f6895888c'::uuid, 'Hossain', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 4, null::uuid, 'Motakabbir', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 5, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Emran', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 5, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Sultan', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 5, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Jamshed', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 5, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Arif', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 5, 'f50447cc-9cd4-5067-a702-fe594a6ae3e7'::uuid, 'Motakabbir', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 5, 'ca3cd7de-d499-52ca-acd3-04199a43e34e'::uuid, 'Soleman', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 5, 'fc5a3e3b-3bfb-585e-aeba-588f6895888c'::uuid, 'Hossain', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 5, null::uuid, 'Fahim', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 6, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Jamshed', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 6, '87bcb755-dde9-5026-a013-4ab78cb4ba13'::uuid, 'Soleman', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 6, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Emran', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 6, '9f440747-67d0-5dc7-acc4-3fd41770ec48'::uuid, 'Motakabbir', 1),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 6, 'f50447cc-9cd4-5067-a702-fe594a6ae3e7'::uuid, 'Arif', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 6, 'ca3cd7de-d499-52ca-acd3-04199a43e34e'::uuid, 'Fahim', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 6, null::uuid, 'Sultan', 0),
  ('ff019079-cf66-5d0e-a9f1-e5d9c904ea0b'::uuid, 6, null::uuid, 'Hossain', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 0, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Afsana', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 0, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Hashi', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 0, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Hashi', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 0, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Eshita', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 0, null::uuid, 'Tahmina', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 1, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Hashi', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 1, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Eshita', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 1, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Tahmina', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 1, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Afsana', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 2, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Eshita', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 2, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Hashi', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 2, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Afsana', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 2, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Tahmina', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 2, null::uuid, 'Hashi', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 3, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Eshita', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 3, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Afsana', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 3, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Hashi', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 3, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Tahmina', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 4, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Hashi', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 4, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Afsana', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 4, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Eshita', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 4, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Tahmina', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 5, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Eshita', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 5, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Hashi', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 5, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Eshita', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 5, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Tahmina', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 5, null::uuid, 'Afsana', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 6, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Tahmina', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 6, 'fdc07c0a-7951-5b0a-a511-ef6d49ff5837'::uuid, 'Hashi', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 6, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Afsana', 0),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 6, '76300f18-fd1e-5dee-a325-6c730987bad3'::uuid, 'Hashi', 1),
  ('35c9d942-fb33-56ca-a07c-69076fe84079'::uuid, 6, null::uuid, 'Eshita', 0)
) as a(version_id, weekday, post_id, name, sort)
join roster_staff s on lower(s.display_name) = lower(a.name)
where not exists (select 1 from roster_assignments x where x.version_id = a.version_id);

-- Check: each new roster should show 56 (male) and 32 (female) assignments.
select d.name, count(a.*) as assignments
from roster_departments d join roster_versions v on v.department_id = d.id
left join roster_assignments a on a.version_id = v.id
where d.id in ('8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', '96041da6-c860-579a-a476-4f8d4b8df79d', '1a327e45-8938-569d-acf1-01753228eded')
group by d.name order by d.name;
