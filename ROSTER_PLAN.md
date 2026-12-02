# Roster Management — Build Plan (draft v1)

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

## 7. Open points

1. **Supabase access.** This cloud session can't reach `supabase.co`. Choose one:
   - (a) I write the SQL file and you run it in the SQL editor.
   - (b) You let me allow that host in this environment, so I can verify against the real DB.
2. **Admin account(s):** which email(s) should be admins?
3. **Mobile numbers are public.** Viewing needs no login, so anyone with the app URL can see staff mobile numbers. Is that OK, or should mobiles be admin-only?
4. **History:** should versions older than 6 months be hidden (kept in the DB) or deleted?
5. **Rest rules are off.** Night → next-day Morning (e.g. Fahim, Sakin) won't be flagged. Is that OK?
