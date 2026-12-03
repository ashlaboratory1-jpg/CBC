# Roster Management

## Setup (one time, about 5 minutes)

1. **Create the tables.** In Supabase, open **SQL Editor → New query**, paste all of
   [`supabase/roster_schema.sql`](supabase/roster_schema.sql) and click **Run**.
   - This creates the `roster_*` tables, the security rules and the save/publish functions.
   - It loads your staff and the current rosters from Aurora_Roster.xlsx:
     - Sample Collection from 01 Dec 2026 (plus the 01 Oct 2026 version as history)
     - Laboratory from 05 Dec 2026
   - It's safe to run again. The `reports` table is untouched.
   - **Already ran it before?** Also run [`supabase/roster_org.sql`](supabase/roster_org.sql) once. It adds the editable hospital name and address.
   - For the separate **Male Collection** and **Female Collection** rosters (01 Dec 2026), also run [`supabase/roster_collection_split.sql`](supabase/roster_collection_split.sql) once. The combined Sample Collection roster stays. Rosters with the same printed title count as one roster in the checks and Summary, so duties are not counted twice.
2. **Create the admin login.** In Supabase, open **Authentication → Users → Add user → Create new user**.
   - Email: `ash.laboratory1@gmail.com`
   - Choose a password and tick **Auto Confirm User**.
   - Only emails listed in the `roster_admins` table can edit. To add another admin, run:
     `insert into roster_admins values ('someone@example.com');`
3. **Open `roster.html`,** or click **Roster** in the AutoLab header. Viewing needs no login. Use **Admin login** to edit.

To try the roster without touching the database, open `roster.html?demo`. Demo data is stored only in that browser.

## How it works

- **View (everyone):**
  - Pick Sample Collection or Laboratory, then a version from the dropdown.
  - "Find a person" highlights one person's duties and shows their week.
  - Print gives the A4 landscape layout with logo and signatories.
  - Excel exports the roster plus a summary sheet.
- **Edit (admin):** **Edit roster** creates a draft, copied from the roster you are looking at.
  - **Drag** people from the Staff list into cells, between cells, onto Day off, or onto **Bench**. Bench means temporarily off: leave, training, sick.
  - **Click a cell** to pick people with search. **Click a person** to add a timing note, move them to Day off, bench them, swap them or remove them.
  - **Swap** (or the S key): click two people to exchange them.
  - Undo/Redo (Ctrl+Z / Ctrl+Y). Drafts save automatically.
  - **Publish:** set the effective date. If warnings remain, a reason is required. Versions older than 6 months are deleted on publish, but the roster in force is always kept.
- **Checks:**
  - Post coverage: each post's min/max staff per day.
  - Weekly balance: duties against the person's target (default 6) plus 1 day off. Extra duties show as "double", and bench days reduce the target.
  - Someone on duty on their day off, or rostered while benched, shows as an error.
  - Combined posts (one person on two posts in the same shift) count as one duty.
- **Summary tab:** per person Morning / Evening / Night / Other / Off / Bench / Duty / Target / Double, across departments.
- **Staff tab:** everyone can view, admins edit. Validation covers unique name, Bangladeshi mobile format, unique Emp ID, joining date not in the future, and at least one department.
- **Settings tab (admin):**
  - Departments, shifts (name, time, colour) and posts (min/max), signatories.
  - Import a roster tab from an .xlsx file as a draft.

---

# Original build plan

Adds a **Roster** module next to the existing **AutoLab** page, on the same Supabase project.
It replaces the `Aurora_Roster` Google Sheet (Final Collection, Final Lab, Employee/summary tabs).

## 1. What we learned from Aurora_Roster

| Item | Today in the sheet | In the new system |
|---|---|---|
| Rosters | Two tabs: **Sample Collection** and **Laboratory** | Departments, editable in the app (both seeded on first run) |
| Period | Weekly template Sat → Fri + "Effective from" date | Same; each publish is a new **version** |
| Columns | Shift → Post (e.g. Morning → Outdoor (Female)) + Day off (+ Lab's QC/ISO monitoring column) | Shifts and posts, editable; Day off is a built-in column |
| Shift colours | Morning `#E2FFED`, Evening `#FCFFD4`, Night `#E8CDFF` | Kept as the default shift colours |
| Cells | Free-text names, comma separated | Staff chips picked from the staff list (no typos, no "sultan" vs "Sultan") |
| Custom hours | Typed into the cell: "Yousuf (3pm-11pm)" | A timing note on the assignment, pre-filled from the person's default timing |
| Combined posts | Ataur on Blood Bank + Serology the same shift | Allowed, **counts as ONE duty**, shown with a link icon |
| Summary | `COUNTIF("*name*")` formulas, 6 duties + 1 off rule | Calculated live and correctly (exact staff IDs, no substring or double-count bugs) |
| Versions | Hidden backup tabs (`backup Final Collection`, `1122026 Final Lab`…) | Version history with the **last 6 months** viewable |
| Printout | Landscape A4, logo, hospital header, 5 signatories | Print view that matches the current PDFs |

## 2. Decisions so far

- **Pages:** `index.html` stays as **AutoLab**. A new `roster.html` is the **Roster** page. Both share a header menu: `AutoLab | Roster`.
- **Access:**
  - Everyone can view everything, with no login, including staff profiles.
  - Only an **admin** (Supabase Auth email login) can edit.
- **Model:** a weekly roster per department.
  - Draft → Publish creates a new version with an effective date.
  - History covers the last 6 months.
- **Validations:**
  - **Weekly balance:** each person should have 6 duties + 1 off. Anything beyond that counts as Double (overtime).
  - **Post coverage:** each post has a min/max number of staff.
  - Both only **warn**: publishing is still allowed, with a reason.
- **Editing tools:**
  - **Drag and drop:** palette → cell, cell → cell, with touch support.
  - **Swap:** pick two chips and swap them.
  - **Temporary bench:** a person set aside for this week (leave, training, sick). Their posts show as uncovered until someone fills them.
- **Setup:** departments, shifts (name, time, colour), posts (name, min/max) and signatories are editable by the admin.
- **Staff profile fields:** display name, full name, department(s), Emp ID, mobile, blood group, joining date, default timing note, weekly duty target (default 6), active flag.
- **Output:** a print view matching the PDF, an Excel export, a summary report, and a one-time **import from the Aurora_Roster .xlsx**.

## 3. Database (new tables, `reports` untouched)

```
roster_departments  id, name, title ("Roster Of Sample Collection"), sort, active
roster_shifts       id, department_id, name, starts, ends, color, sort
roster_posts        id, shift_id, name, min_staff, max_staff, sort
roster_staff        id, display_name, full_name, emp_id, mobile, blood_group,
                    joining_date, default_timing, duty_target(6), active
roster_staff_departments  staff_id, department_id          (Motakabbir → both)
roster_versions     id, department_id, effective_from, status(draft|published),
                    note, publish_reason, published_by, published_at, created_at
roster_assignments  id, version_id, weekday(0=Sat..6=Fri), post_id | 'OFF',
                    staff_id, timing_note, sort
roster_bench        version_id, staff_id, weekdays[], reason
roster_signatories  department_id, sort, name, designation
roster_audit        id, version_id, action, detail jsonb, actor, at
```

**Security (RLS):**
- `select` is open to the anon key, which the app already uses.
- `insert`/`update`/`delete` are allowed only for authenticated users listed in `roster_admins`.

The schema ships as `supabase/roster_schema.sql` so it can be run in the Supabase SQL editor.

## 4. Roster page UI

**Header:** the shared nav, a department switch (Collection / Lab), a version picker ("Effective from 05/12/2026 · Published", with older versions listed), and Print / Excel / Summary buttons.

**View mode (everyone):**
- A grid laid out like the PDF: coloured shift bands, post sub-headers, staff chips.
- Today's weekday row is highlighted.
- A **"Find person"** search highlights one person's duties across the week.

**Edit mode (admin):**
- **Staff palette:** every department member with a live counter (`5/6 ✓`, `7/6 +1 double`, `0 off ⚠`).
- **Interactions:**
  - Drag a chip into a cell, or click a cell to get a searchable picker (keyboard friendly).
  - Swap mode: click two chips to exchange them.
  - **Bench tray:** drag a person onto it to bench them for chosen days, with a reason.
- **Editing safety:** undo/redo and draft autosave.
- **Issues panel:** live warnings such as "Night/All Dept Tue has 1 staff, min 2" or "Nazrul: 7 duties (+1 double), 0 day off". Each one links to the cell.
- **Publish dialog:** set the effective date. If warnings remain, a reason is required. Publishing creates a new version and logs an audit entry.

**Other tabs:**
- **Summary:** per-person Morning / Evening / Night / Off / Duty / Double, colour coded as in summary.pdf, printable.
- **Staff:** a directory everyone can view; the admin can add, edit and deactivate staff.
- **Settings (admin):** departments, shifts, posts, signatories and the logo.

The visual style is the current AutoLab look: emerald theme, cards, toasts. It's mobile friendly, and the print CSS is landscape A4.

## 5. Tech

- Same stack: a static HTML/JS/CSS PWA with no build step.
- **CDN libraries:**
  - `@supabase/supabase-js` for auth and data.
  - **SortableJS** for drag and drop with touch support.
  - **SheetJS** for the Excel export and the import.
- The service worker adds `roster.html` to its cache, and its cache version is bumped.

## 6. Build phases

1. **Schema + seed:** the SQL file, plus seed data for both departments' shifts, posts and signatories.
2. **Shared nav + read-only roster view + print layout.**
3. **Admin login + editor:** drag and drop, swap, bench, timing notes, live validations, draft/publish, versions and 6-month history.
4. **Staff directory + settings.**
5. **Summary report, Excel export, xlsx import.**

Each phase is tested with Playwright screenshots on desktop and mobile.

## 7. Resolved

- **Database:** you run the SQL file yourself (`supabase/roster_schema.sql`).
- **Admin:** `ash.laboratory1@gmail.com`. Only admins log in; the rest of the app needs no login.
- **Staff fields:** all of them, including mobile numbers, are visible to everyone.
- **History:** versions older than 6 months are deleted when a new version is published.
- **Rest rules:** not checked, as requested.
