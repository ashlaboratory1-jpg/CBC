/* Aurora Duty Roster — roster.html
   Data: Supabase (same project as AutoLab). Everyone can view; only admins (Supabase Auth + roster_admins) edit.
   Add ?demo to the URL to run against a local, browser-only copy of the data. */
'use strict';
const SB = 'https://wdmvigllyymdhmpscoxt.supabase.co', KEY = 'sb_publishable_sQsc0qxL2Aqh7rrhnYCALg_VEfsYpSF';
const HOSPITAL = { name: 'AURORA SPECIALIZED HOSPITAL LTD.', address: '19/1 Kakrail, Dhaka-1000' };
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thurs', 'Fri'];
const DAYS_LONG = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const DEMO = new URLSearchParams(location.search).has('demo');

/* ====================================================================== helpers */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : r & 3 | 8).toString(16) });
const clone = o => JSON.parse(JSON.stringify(o));
const by = k => (a, b) => (a[k] ?? 0) - (b[k] ?? 0);
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) } };
const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d) };
const todayIso = () => isoOf(new Date());
const fmtDate = iso => iso ? dateOf(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const dmy = iso => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';
const todayWd = () => (new Date().getDay() + 1) % 7;           // JS Sun=0 → Sat=0 … Fri=6
const nextSaturday = fromIso => { const d = dateOf(fromIso); d.setDate(d.getDate() + 1); while (d.getDay() !== 6) d.setDate(d.getDate() + 1); return isoOf(d) };
const ICON = {
  link: '<svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M18 15l-6-6-6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
};

function toast(msg, opt = {}) {
  const t = $('toast'); clearTimeout(toast.t);
  t.className = opt.err ? 'err' : ''; t.innerHTML = esc(msg);
  if (opt.action) { const b = document.createElement('button'); b.textContent = opt.action; b.onclick = () => { t.classList.remove('s'); opt.onAction() }; t.appendChild(b) }
  requestAnimationFrame(() => t.classList.add('s'));
  toast.t = setTimeout(() => t.classList.remove('s'), opt.ms || (opt.err ? 5000 : 2600));
}
const errMsg = e => (e && (e.message || e.error_description || e.hint)) || String(e);

/* modal: returns a promise resolved by close(value) */
let modalResolve = null;
function modal(html, { wide = false, onOpen } = {}) {
  const box = $('modalBox'); box.className = 'card modal' + (wide ? ' wide' : ''); box.innerHTML = html;
  $('modal').classList.add('s');
  const f = box.querySelector('[autofocus]') || box.querySelector('input,select,textarea,button.pri');
  setTimeout(() => f && f.focus(), 30);
  onOpen && onOpen(box);
  return new Promise(r => modalResolve = r);
}
function closeModal(v) { $('modal').classList.remove('s'); const r = modalResolve; modalResolve = null; r && r(v) }
$('modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(null) });
async function confirmBox(title, body, okText = 'Confirm', danger = false) {
  const r = modal(`<div class="mh"><h2>${esc(title)}</h2></div><div>${body}</div>
    <div class="mf"><button class="btn" data-x>Cancel</button><button class="btn ${danger ? 'dan' : 'pri'}" data-ok>${esc(okText)}</button></div>`);
  $('modalBox').querySelector('[data-x]').onclick = () => closeModal(false);
  $('modalBox').querySelector('[data-ok]').onclick = () => closeModal(true);
  return !!(await r);
}

/* ====================================================================== data layer */
function supabaseApi() {
  const sb = supabase.createClient(SB, KEY, { auth: { persistSession: true, storageKey: 'roster-auth' } });
  const q = async p => { const { data, error } = await p; if (error) throw error; return data };
  return {
    async meta() {
      const [departments, shifts, posts, staff, staffDepts, signatories] = await Promise.all([
        q(sb.from('roster_departments').select('*').order('sort')),
        q(sb.from('roster_shifts').select('*').order('sort')),
        q(sb.from('roster_posts').select('*').order('sort')),
        q(sb.from('roster_staff').select('*').order('display_name')),
        q(sb.from('roster_staff_departments').select('*')),
        q(sb.from('roster_signatories').select('*').order('sort'))]);
      // Hospital details: optional table (supabase/roster_org.sql); fall back to the built-in name if it is missing
      const org = await sb.from('roster_org').select('*').eq('id', 1).maybeSingle().then(r => r.error ? null : r.data, () => null);
      return { departments, shifts, posts, staff, staffDepts, signatories, org };
    },
    versions: () => q(sb.from('roster_versions').select('*').order('effective_from', { ascending: false }).order('published_at', { ascending: false, nullsFirst: true })),
    async version(id) {
      const [assignments, bench] = await Promise.all([
        q(sb.from('roster_assignments').select('weekday,post_id,staff_id,timing_note,sort').eq('version_id', id).order('sort')),
        q(sb.from('roster_bench').select('weekday,staff_id,reason').eq('version_id', id))]);
      return { assignments, bench };
    },
    createDraft: (deptId, eff, note) => q(sb.from('roster_versions').insert({ department_id: deptId, effective_from: eff, status: 'draft', note }).select().single()),
    saveDraft: (id, data, eff, note) => q(sb.rpc('roster_save_draft', { p_version: id, p_assignments: data.assignments, p_bench: data.bench, p_effective: eff || null, p_note: note ?? null })),
    publish: (id, eff, reason, warnings, note) => q(sb.rpc('roster_publish', { p_version: id, p_effective: eff, p_reason: reason || null, p_warnings: warnings, p_note: note ?? null })),
    deleteVersion: id => q(sb.from('roster_versions').delete().eq('id', id)),
    upsert: (table, row, onConflict) => q(sb.from(table).upsert(row, onConflict ? { onConflict } : undefined).select()),
    remove: (table, match) => q(sb.from(table).delete().match(match)),
    count: (table, match) => sb.from(table).select('*', { count: 'exact', head: true }).match(match).then(r => { if (r.error) throw r.error; return r.count }),
    async signIn(email, password) { const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error },
    signOut: () => sb.auth.signOut(),
    async user() { const { data } = await sb.auth.getSession(); return data.session ? data.session.user : null },
    isAdmin: () => q(sb.rpc('roster_is_admin')),
    onAuth(cb) { sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') cb() }) },
  };
}

/* Browser-only copy of the database, for ?demo (same behaviour as the SQL functions). */
function demoApi() {
  const K = 'roster_demo_db_v1', UK = 'roster_demo_user';
  const load = () => { try { const d = JSON.parse(localStorage.getItem(K)); if (d && d.departments) return d } catch (e) { } return clone(window.ROSTER_DEMO_SEED) };
  let db = load();
  const save = () => localStorage.setItem(K, JSON.stringify(db));
  const T = { roster_departments: 'departments', roster_shifts: 'shifts', roster_posts: 'posts', roster_staff: 'staff', roster_staff_departments: 'staff_departments', roster_signatories: 'signatories', roster_versions: 'versions', roster_org: 'org', roster_assignments: 'assignments' };
  const wait = v => new Promise(r => setTimeout(() => r(clone(v)), 60));
  const match = (r, m) => Object.entries(m).every(([k, v]) => r[k] === v);
  const admin = () => { if (!localStorage.getItem(UK)) throw new Error('Only roster admins can edit') };
  const cascade = () => {   // emulate ON DELETE CASCADE
    const ids = k => new Set(db[k].map(r => r.id));
    let d = ids('departments'); db.shifts = db.shifts.filter(s => d.has(s.department_id)); db.signatories = db.signatories.filter(s => d.has(s.department_id)); db.versions = db.versions.filter(v => d.has(v.department_id));
    let s = ids('shifts'); db.posts = db.posts.filter(p => s.has(p.shift_id));
    let p = ids('posts'), v = ids('versions'), st = ids('staff');
    db.assignments = db.assignments.filter(a => v.has(a.version_id) && st.has(a.staff_id) && (a.post_id == null || p.has(a.post_id)));
    db.bench = db.bench.filter(b => v.has(b.version_id) && st.has(b.staff_id));
    db.staff_departments = db.staff_departments.filter(x => d.has(x.department_id) && st.has(x.staff_id));
  };
  return {
    meta: () => wait({ departments: [...db.departments].sort(by('sort')), shifts: [...db.shifts].sort(by('sort')), posts: [...db.posts].sort(by('sort')), staff: [...db.staff].sort((a, b) => a.display_name.localeCompare(b.display_name)), staffDepts: db.staff_departments, signatories: [...db.signatories].sort(by('sort')), org: (db.org || [])[0] || null }),
    versions: () => wait([...db.versions].sort((a, b) => b.effective_from.localeCompare(a.effective_from) || String(b.published_at || '9').localeCompare(String(a.published_at || '9')))),
    version: id => wait({ assignments: db.assignments.filter(a => a.version_id === id).sort(by('sort')), bench: db.bench.filter(b => b.version_id === id) }),
    async createDraft(deptId, eff, note) {
      admin(); if (db.versions.some(v => v.department_id === deptId && v.status === 'draft')) throw new Error('A draft already exists for this department');
      const v = { id: uuid(), department_id: deptId, effective_from: eff, status: 'draft', note, publish_reason: null, published_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      db.versions.push(v); save(); return wait(v);
    },
    async saveDraft(id, data, eff, note) {
      admin(); const v = db.versions.find(x => x.id === id); if (!v || v.status !== 'draft') throw new Error('Draft not found');
      db.assignments = db.assignments.filter(a => a.version_id !== id).concat(data.assignments.map(a => ({ ...a, id: uuid(), version_id: id })));
      db.bench = db.bench.filter(b => b.version_id !== id).concat(data.bench.map(b => ({ ...b, id: uuid(), version_id: id })));
      if (eff) v.effective_from = eff; if (note != null) v.note = note; v.updated_at = new Date().toISOString(); save(); return wait(v.updated_at);
    },
    async publish(id, eff, reason, warnings, note) {
      admin(); const v = db.versions.find(x => x.id === id); if (!v || v.status !== 'draft') throw new Error('Draft not found');
      if (warnings > 0 && !String(reason || '').trim()) throw new Error(`A reason is required to publish with ${warnings} warning(s)`);
      Object.assign(v, { status: 'published', effective_from: eff, publish_reason: reason || null, published_at: new Date().toISOString() }); if (note != null) v.note = note;
      const t = todayIso(), lim = dateOf(t); lim.setMonth(lim.getMonth() - 6); const limIso = isoOf(lim);
      const pub = db.versions.filter(x => x.department_id === v.department_id && x.status === 'published');
      const inForce = pub.filter(x => x.effective_from <= t).sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
      const del = pub.filter(x => x.effective_from < limIso && x !== inForce).map(x => x.id);
      db.versions = db.versions.filter(x => !del.includes(x.id)); cascade(); save(); return wait(del.length);
    },
    async deleteVersion(id) { admin(); db.versions = db.versions.filter(v => v.id !== id); cascade(); save(); return wait(null) },
    async upsert(table, row) {
      admin(); const k = T[table], rows = Array.isArray(row) ? row : [row]; db[k] = db[k] || [];
      for (const r of rows) {
        if (k === 'staff_departments') { if (!db[k].some(x => match(x, r))) db[k].push({ ...r }); continue }
        const i = db[k].findIndex(x => x.id === r.id);
        if (i >= 0) Object.assign(db[k][i], r); else db[k].push({ id: uuid(), ...r });
      }
      save(); return wait(rows);
    },
    async remove(table, m) { admin(); const k = T[table]; db[k] = db[k].filter(x => !match(x, m)); cascade(); save(); return wait(null) },
    async count(table, m) { const k = table === 'roster_assignments' ? 'assignments' : T[table]; return db[k].filter(x => match(x, m)).length },
    async signIn(email, password) { if (!/^\S+@\S+\.\S+$/.test(email) || !password) throw new Error('Enter an email and password'); localStorage.setItem(UK, email) },
    async signOut() { localStorage.removeItem(UK) },
    async user() { const e = localStorage.getItem(UK); return e ? { email: e } : null },
    async isAdmin() { return !!localStorage.getItem(UK) },
    onAuth() { },
    reset() { localStorage.removeItem(K); db = load() },
  };
}

/* ====================================================================== state */
const api = DEMO ? null : supabaseApi();   // demo api is created after the seed script loads
let API = api;
const S = {
  meta: null, versions: [], cache: {},        // cache: versionId → {assignments, bench}
  deptId: null, verId: null, data: { assignments: [], bench: [] },
  admin: false, user: null, editing: false,
  undo: [], redo: [], swapMode: false, swapSel: null, find: null,
  saveState: 'saved', tab: 'roster',
};
const M = {};   // indexes rebuilt from S.meta
function index() {
  const m = S.meta;
  M.staff = new Map(m.staff.map(s => [s.id, s]));
  M.shift = new Map(m.shifts.map(s => [s.id, s]));
  M.post = new Map(m.posts.map(p => [p.id, p]));
  M.dept = new Map(m.departments.map(d => [d.id, d]));
  M.staffDepts = new Map();
  for (const x of m.staffDepts) { if (!M.staffDepts.has(x.staff_id)) M.staffDepts.set(x.staff_id, new Set()); M.staffDepts.get(x.staff_id).add(x.department_id) }
  computeCombined();
}
const dept = () => M.dept.get(S.deptId);
const shiftsOf = deptId => S.meta.shifts.filter(s => s.department_id === deptId).sort(by('sort'));
const postsOf = shiftId => S.meta.posts.filter(p => p.shift_id === shiftId && !(M.hiddenPost && M.hiddenPost.has(p.id))).sort(by('sort'));
const columns = deptId => shiftsOf(deptId).flatMap(s => postsOf(s.id).map(p => ({ post: p, shift: s })));
const staffName = id => (M.staff.get(id) || { display_name: '(removed)' }).display_name;
const deptsOfStaff = id => M.staffDepts.get(id) || new Set();
const deptStaff = deptId => S.meta.staff.filter(s => s.active && deptsOfStaff(s.id).has(deptId)).sort((a, b) => a.display_name.localeCompare(b.display_name));
const cat = shift => /night/i.test(shift.name) ? 'N' : /even/i.test(shift.name) ? 'E' : /morn/i.test(shift.name) ? 'M' : 'O';
const curVer = () => S.versions.find(v => v.id === S.verId);
const deptVersions = deptId => S.versions.filter(v => v.department_id === deptId && (v.status === 'published' || S.admin));
function inForce(deptId) {
  const pub = S.versions.filter(v => v.department_id === deptId && v.status === 'published');
  const t = todayIso();
  return pub.filter(v => v.effective_from <= t).sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0]
    || pub.sort((a, b) => a.effective_from.localeCompare(b.effective_from))[0] || null;
}
function verStatus(v) {
  if (!v) return null;
  if (v.status === 'draft') return { t: 'Draft', c: 'draft' };
  const f = inForce(v.department_id);
  if (f && f.id === v.id) return v.effective_from > todayIso() ? { t: 'Upcoming', c: 'info' } : { t: 'In force', c: 'ok' };
  return v.effective_from > todayIso() ? { t: 'Upcoming', c: 'info' } : { t: 'Past', c: '' };
}
async function versionData(id) {
  if (id === S.verId) return S.data;
  if (!S.cache[id]) S.cache[id] = await API.version(id);
  return S.cache[id];
}
/* Assignments of other departments (in force, or draft if it is being edited) for staff in several departments. */
/* Departments with the same printed title are one roster split into views (e.g. Sample Collection and its
   Male / Female versions): their duties are never added together. */
const rosterKey = d => String((d && (d.title || d.name)) || '').trim().toLowerCase();
const sameRoster = (a, b) => !!a && !!b && rosterKey(a) === rosterKey(b);
/* One department per group to count from: the preferred one if it is in the group, else the first by sort. */
function groupReps(prefer) {
  const reps = new Map();
  for (const d of [...S.meta.departments].sort(by('sort'))) {
    const k = rosterKey(d);
    if (!reps.has(k) || (prefer && d.id === prefer)) reps.set(k, d.id);
  }
  return new Set(reps.values());
}
async function otherDeptData() {
  const out = [], me = dept(), reps = groupReps();
  for (const d of S.meta.departments) {
    if (d.id === S.deptId || sameRoster(d, me) || !reps.has(d.id)) continue;
    const v = inForce(d.id); if (!v) continue;
    const data = await versionData(v.id);
    data.assignments.forEach(a => out.push({ ...a, _dept: d.id }));
  }
  return out;
}

/* ====================================================================== validation */
function analyse(data, deptId, other = []) {
  const cols = columns(deptId), people = new Map(), cells = new Map(), list = [];
  const P = id => { if (!people.has(id)) people.set(id, { id, duty: new Set(), off: new Set(), bench: new Set(), M: 0, E: 0, N: 0, O: 0, other: 0, conflicts: [] }); return people.get(id) };
  deptStaff(deptId).forEach(s => P(s.id));
  const add = (a, foreign) => {
    const p = P(a.staff_id);
    if (a.post_id == null) { p.off.add(a.weekday); return }
    const post = M.post.get(a.post_id); if (!post) return;
    const sh = M.shift.get(post.shift_id), k = a.weekday + '|' + sh.id;
    if (!p.duty.has(k)) { p.duty.add(k); p[cat(sh)]++; if (foreign) p.other++ }
  };
  data.assignments.forEach(a => add(a, false));
  other.filter(a => people.has(a.staff_id) && deptsOfStaff(a.staff_id).size > 1).forEach(a => add(a, true));
  data.bench.forEach(b => P(b.staff_id).bench.add(b.weekday));
  // coverage
  for (let wd = 0; wd < 7; wd++) for (const { post, shift } of cols) {
    const n = new Set(data.assignments.filter(a => a.weekday === wd && a.post_id === post.id).map(a => a.staff_id)).size;
    const k = wd + '|' + post.id, c = { n, min: post.min_staff, max: post.max_staff, state: n < post.min_staff ? 'under' : n > post.max_staff ? 'over' : '' };
    cells.set(k, c);
    if (c.state === 'under') list.push({ sev: 'warn', kind: 'cov', key: k, html: `<b>${DAYS[wd]} · ${esc(shift.name)}</b> ${esc(post.name)}: ${n ? n + ' of ' : 'no staff, needs '}${post.min_staff}` });
    if (c.state === 'over') list.push({ sev: 'warn', kind: 'cov', key: k, html: `<b>${DAYS[wd]} · ${esc(shift.name)}</b> ${esc(post.name)}: ${n} staff, max ${post.max_staff}` });
  }
  // weekly balance
  for (const p of people.values()) {
    const s = M.staff.get(p.id); if (!s) continue;
    const target = Math.max(0, (s.duty_target ?? 6) - p.bench.size);
    p.target = target; p.duties = p.duty.size; p.double = Math.max(0, p.duties - target);
    const dutyDays = new Set([...p.duty].map(k => +k.split('|')[0]));
    for (const wd of p.off) if (dutyDays.has(wd)) p.conflicts.push(`on duty on day off (${DAYS[wd]})`);
    for (const wd of p.bench) if (dutyDays.has(wd) || p.off.has(wd)) p.conflicts.push(`benched but rostered (${DAYS[wd]})`);
    const nm = `<b>${esc(s.display_name)}</b>`;
    p.conflicts.forEach(c => list.push({ sev: 'err', kind: 'bal', staff: p.id, html: `${nm}: ${esc(c)}` }));
    if (!s.active && (p.duties || p.off.size)) list.push({ sev: 'warn', kind: 'bal', staff: p.id, html: `${nm} is inactive but rostered` });
    if (p.duties > target) list.push({ sev: 'info', kind: 'bal', staff: p.id, html: `${nm}: ${p.duties} duties, <b>+${p.duties - target} double</b> (target ${target})` });
    else if (p.duties < target) list.push({ sev: 'warn', kind: 'bal', staff: p.id, html: `${nm}: ${p.duties} of ${target} duties` });
    if (!p.off.size && !p.bench.size && s.active) list.push({ sev: 'warn', kind: 'bal', staff: p.id, html: `${nm}: no day off this week` });
    p.state = p.conflicts.length ? 'err' : (!p.off.size && !p.bench.size) || p.duties < target ? 'warn' : p.duties > target ? 'info' : 'ok';
  }
  const rank = { err: 0, warn: 1, info: 2 };
  list.sort((a, b) => rank[a.sev] - rank[b.sev]);
  return { people, cells, list, warnings: list.filter(i => i.sev !== 'info').length, doubles: list.filter(i => i.sev === 'info').length };
}

/* ====================================================================== roster grid */
let A = null, OTHER = [];   // current analysis, other-department assignments
async function refreshAnalysis() { OTHER = await otherDeptData(); A = analyse(S.data, S.deptId, OTHER) }

const hueOf = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360 };
const initials = n => String(n || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const avatar = (id, name) => `<i class="av" style="--h:${hueOf(id)}">${esc(initials(name))}</i>`;
/* Hospital details: from roster_org when the table exists, otherwise the built-in defaults */
const ORG = () => ({ name: (S.meta && S.meta.org && S.meta.org.hospital_name) || HOSPITAL.name, address: S.meta && S.meta.org ? (S.meta.org.address ?? '') : HOSPITAL.address });
const canEdit = () => S.admin && S.editing;
/* An inline-editable text. key = "table|id|field"; becomes plain text when not editing. */
const ed = (key, val, ph, cls = '') => canEdit()
  ? `<span class="ed ${cls}" contenteditable="plaintext-only" spellcheck="false" data-ed="${esc(key)}" data-ph="${esc(ph)}" title="Click to edit">${esc(val || '')}</span>`
  : `<span class="${cls}">${esc(val || '')}</span>`;
const opBtn = (op, label, title, cls = '') => `<button class="op ${cls}" data-op="${esc(op)}" title="${esc(title)}" tabindex="-1">${label}</button>`;

function chipHtml(a, i, combinedWith) {
  const cls = ['chip'];
  if (S.find) cls.push(a.staff_id === S.find ? 'hl' : 'dim');
  if (S.swapSel && S.swapSel.t === 'a' && S.swapSel.i === i) cls.push('sel');
  const lk = combinedWith ? `<i class="lk" title="Combined post: also on ${esc(combinedWith)} (counted as one duty)">${ICON.link}</i>` : '';
  const nm = staffName(a.staff_id);
  return `<span class="${cls.join(' ')}" data-a="${i}" data-s="${a.staff_id}">${avatar(a.staff_id, nm)}<span class="tx"><b>${esc(nm)}</b>${a.timing_note ? `<small>${esc(a.timing_note)}</small>` : ''}</span>${lk}</span>`;
}
function benchChipHtml(b, i) {
  const cls = ['chip', 'bench'];
  if (S.find) cls.push(b.staff_id === S.find ? 'hl' : 'dim');
  if (S.swapSel && S.swapSel.t === 'b' && S.swapSel.i === i) cls.push('sel');
  const nm = staffName(b.staff_id);
  return `<span class="${cls.join(' ')}" data-b="${i}" data-s="${b.staff_id}" title="${esc(b.reason || 'Benched')}">${avatar(b.staff_id, nm)}<span class="tx"><b>${esc(nm)}</b>${b.reason ? `<small>${esc(b.reason)}</small>` : ''}</span></span>`;
}

/* ---- the sheet: header (hospital, title, effective date) + grid + signatories ---- */
/* Hospital header and signatures collapse to free space (remembered per browser); the title row with the
   effective date always stays visible. Print always shows everything. */
const PREF = (k, d) => { try { const v = localStorage.getItem('roster_' + k); return v == null ? d : v === '1' } catch (e) { return d } };
const setPref = (k, v) => { try { localStorage.setItem('roster_' + k, v ? '1' : '0') } catch (e) { } };
S.headOpen = PREF('head_open', false); S.footOpen = PREF('foot_open', false);
const CHEV = up => `<svg viewBox="0 0 24 24"><path d="${up ? 'M18 15l-6-6-6 6' : 'M6 9l6 6 6-6'}"/></svg>`;

function renderPaperHead() {
  const d = dept(), v = curVer(), o = ORG();
  const s = verStatus(v);
  const effEditable = S.admin && v && !isCombined(S.deptId);
  const tog = `<button class="ptog" data-tog="head" title="${S.headOpen ? 'Hide' : 'Show'} the hospital header">${S.headOpen ? CHEV(true) + 'Hide header' : CHEV(false) + esc(o.name)}</button>`;
  $('paperHead').classList.toggle('collapsed', !S.headOpen);
  $('paperHead').innerHTML = `
    ${S.headOpen ? `<div class="brand"><img src="assets/aurora-logo.png" alt="" onerror="this.remove()">
      <div><div class="hn">${ed('org|1|hospital_name', o.name, 'Hospital name')}</div><div class="ha">${ed('org|1|address', o.address, 'Address')}</div></div>
      <img src="assets/iso-badge.png" alt="" onerror="this.remove()"></div>` : ''}
    <div class="trow">
      <div class="tl">${s ? `<span class="badge ${s.c}">${s.t}</span>` : ''}${tog}</div>
      <div class="ht">${d ? ed(`d|${d.id}|title`, d.title || d.name, 'Roster title') : ''}</div>
      <div class="ef">${v ? `<span class="efl">Effective from</span>${effEditable
        ? `<button class="effb" id="effBtn" title="Change the effective date"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 10h18M8 2v4M16 2v4"/></svg>${fmtDate(v.effective_from)}<i class="efc">Change</i></button><input type="date" id="effIn" class="effin" value="${v.effective_from}" tabindex="-1" aria-label="Effective date">`
        : `<b class="effv">${fmtDate(v.effective_from)}</b>`}` : ''}</div>
    </div>`;
}
function renderPaperFoot() {
  const d = dept();
  const sig = d ? S.meta.signatories.filter(g => g.department_id === d.id).sort(by('sort')) : [];
  const el = $('paperFoot');
  el.hidden = !sig.length && !canEdit();
  el.classList.toggle('collapsed', !S.footOpen);
  if (!S.footOpen) {
    el.innerHTML = `<button class="ptog wide" data-tog="foot" title="Show the signatories">${CHEV(true)}Signatories · ${sig.length ? esc(sig.map(g => g.name).join(' · ')) : 'none yet'}</button>`;
    return;
  }
  el.innerHTML = `<button class="ptog corner" data-tog="foot" title="Hide the signatories">${CHEV(false)}Hide</button>` + sig.map(g => `<div class="sg1">${canEdit() ? opBtn(`del|g|${g.id}`, ICON.x, 'Remove signatory', 'x') : ''}
      <b>${ed(`g|${g.id}|name`, g.name, 'Name')}</b>${ed(`g|${g.id}|designation`, g.designation, 'Designation', 'sd')}</div>`).join('')
    + (canEdit() && d ? `<button class="addsig" data-op="add|g|${d.id}">${ICON.plus}Signatory</button>` : '');
}

const ZOOM_IN = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M11 8v6M8 11h6"/></svg>';
const ZOOM_OUT = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6"/></svg>';
const zoomBtn = s => `<button class="zoom" data-focus="${S.focus ? '' : s.id}" title="${S.focus ? 'Back to the whole week (Esc)' : 'Zoom into ' + esc(s.name)}" tabindex="-1">${S.focus ? ZOOM_OUT : ZOOM_IN}</button>`;

/* Shift focus: show one shift (plus Day off) large, with an animated transition. */
function setFocus(id) {
  id = id || null; if (id === S.focus) return;
  closePop();
  const go = () => { S.focus = id; S.zoom = 1; renderGrid(); renderFocusBar(); fitNow() };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(go); else go();
}
function renderFocusBar() {
  const d = dept(), el = $('focusSeg'); if (!el) return;
  const sh = d && curVer() ? shiftsOf(d.id).filter(s => postsOf(s.id).length) : [];
  el.hidden = sh.length < 2;
  el.innerHTML = `<span class="fl">View</span><button data-focus="" class="${S.focus ? '' : 'act'}" title="Whole week (0)"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 10h18M9 10v11M15 10v11"/></svg>Whole week</button>`
    + sh.map((s, i) => { const dup = sh.filter(x => x.name === s.name).length > 1; return `<button data-focus="${s.id}" class="${S.focus === s.id ? 'act' : ''}" style="--c:${esc(s.color || '#F1F5F9')}" title="Zoom into ${esc(s.name)}${s.time_label ? ' · ' + esc(s.time_label) : ''} (${i + 1})"><i class="dot"></i>${esc(s.name)}${dup && s.time_label ? `<small class="dup">${esc(s.time_label)}</small>` : ''}</button>` }).join('');
}
$('focusSeg').addEventListener('click', e => { const b = e.target.closest('[data-focus]'); if (b) setFocus(b.dataset.focus) });

function renderGrid() {
  const d = dept(), wrap = $('gridScroll');
  renderPaperHead(); renderPaperFoot();
  if (!d) { wrap.innerHTML = '<div class="empty">No departments yet.' + (S.admin ? ' Add one in Settings.' : '') + '</div>'; return fitPaper() }
  const v = curVer();
  if (!v) { wrap.innerHTML = `<div class="empty">No roster published for ${esc(d.name)} yet.${S.admin ? '<br><br><button class="btn pri" onclick="startEdit()">Create the first roster</button>' : ''}</div>`; renderPrintSheet(); return fitPaper() }
  const E = canEdit();
  const allShifts = shiftsOf(d.id).filter(s => postsOf(s.id).length);
  if (S.focus && !allShifts.some(s => s.id === S.focus)) S.focus = null;
  const shifts = S.focus ? allShifts.filter(s => s.id === S.focus) : allShifts;
  const cols = shifts.flatMap(s => postsOf(s.id).map(p => ({ post: p, shift: s }))), showBench = S.editing || S.data.bench.length > 0, tw = todayWd();
  const cv = s => `style="--c:${esc(s.color || '#F1F5F9')}"`;
  let h = '<table class="grid" id="grid"><thead><tr class="r1"><th class="day" rowspan="3"><span>Day</span></th>';
  shifts.forEach(s => h += `<th class="sh sg zoomable" colspan="${postsOf(s.id).length}" ${cv(s)} data-focus="${S.focus ? '' : s.id}" title="${S.focus ? 'Click to see the whole week' : 'Click to zoom into ' + esc(s.name)}"><div class="shd">${zoomBtn(s)}${ed(`s|${s.id}|name`, s.name, 'Shift', 'shn')}${E ? `<span class="tools">
      <label class="op sw" title="Shift colour"><input type="color" data-color="${s.id}" value="${esc(s.color || '#F1F5F9')}" tabindex="-1"></label>
      ${opBtn(`add|p|${s.id}`, ICON.plus + 'Post', 'Add a post (column) to this shift')}${opBtn(`del|s|${s.id}`, ICON.trash, 'Delete this shift', 'dan')}</span>` : ''}</div></th>`);
  h += '<th class="offh sg" rowspan="3"><span>Day off</span>' + (E ? `<div class="addshift">${opBtn(`add|s|${d.id}`, ICON.plus + 'Shift', 'Add a shift')}</div>` : '') + '</th>'
    + (showBench ? '<th class="benchh" rowspan="3" title="Temporarily off: leave, training, sick. Not printed."><span>Bench</span></th>' : '') + '</tr><tr class="r2">';
  shifts.forEach(s => h += `<th class="sht sg" colspan="${postsOf(s.id).length}" ${cv(s)}>${E || s.time_label ? ed(`s|${s.id}|time_label`, s.time_label, 'Add time', 'tp') : ''}</th>`);
  h += '</tr><tr class="r3">';
  cols.forEach((c, j) => h += `<th class="po${j === 0 || cols[j - 1].shift.id !== c.shift.id ? ' sg' : ''}" ${cv(c.shift)}>${ed(`p|${c.post.id}|name`, c.post.name, 'Post name')}${E && postsOf(c.shift.id).length > 1 ? opBtn(`del|p|${c.post.id}`, ICON.x, 'Delete this post', 'px') : ''}</th>`);
  h += '</tr></thead><tbody>';
  const idx = S.data.assignments.map((a, i) => [a, i]);
  for (let wd = 0; wd < 7; wd++) {
    h += `<tr class="${S.day === wd ? 'dsel' : S.day != null ? 'ddim' : ''}"><th class="day" data-day="${wd}" title="${S.day === wd ? 'Close ' + DAYS_LONG[wd] : 'Show ' + DAYS_LONG[wd] + ' details'}"><span class="dn">${DAYS[wd]}</span><span class="dl">${DAYS_LONG[wd]}</span></th>`;
    const dayA = idx.filter(([a]) => a.weekday === wd);
    cols.forEach(({ post, shift }, j) => {
      const k = wd + '|' + post.id, c = A && A.cells.get(k), here = dayA.filter(([a]) => a.post_id === post.id).sort((x, y) => x[0].sort - y[0].sort);
      const chips = here.map(([a, i]) => {
        const other = dayA.find(([b]) => b.staff_id === a.staff_id && b.post_id && b.post_id !== post.id && M.post.get(b.post_id) && M.post.get(b.post_id).shift_id === shift.id);
        return chipHtml(a, i, other && M.post.get(other[0].post_id).name);
      }).join('');
      const need = c && c.state === 'under' && S.editing ? `<span class="need" title="Minimum ${c.min}">${c.n}/${c.min}</span>` : '';
      const sg = j === 0 || cols[j - 1].shift.id !== shift.id ? ' sg' : '';
      h += `<td class="cell${sg} ${c ? c.state : ''}${S.sel === k ? ' csel' : ''}" ${cv(shift)} data-k="${k}" title="${esc(post.name)} · ${DAYS_LONG[wd]}${c && c.state ? ` — ${c.n} staff (min ${c.min}, max ${c.max})` : ''}">${need}<div class="lst" data-k="${k}">${chips || (S.editing ? '<span class="ph">+</span>' : '')}</div></td>`;
    });
    const off = dayA.filter(([a]) => a.post_id == null).sort((x, y) => x[0].sort - y[0].sort).map(([a, i]) => chipHtml(a, i)).join('');
    h += `<td class="cell offc sg${S.sel === wd + '|off' ? ' csel' : ''}" data-k="${wd}|off"><div class="lst" data-k="${wd}|off">${off || (S.editing ? '<span class="ph">+</span>' : '')}</div></td>`;
    if (showBench) {
      const bn = S.data.bench.map((b, i) => [b, i]).filter(([b]) => b.weekday === wd).map(([b, i]) => benchChipHtml(b, i)).join('');
      h += `<td class="cell benchc${S.sel === wd + '|bench' ? ' csel' : ''}" data-k="${wd}|bench"><div class="lst" data-k="${wd}|bench">${bn}</div></td>`;
    }
    h += '</tr>';
  }
  wrap.innerHTML = h + '</tbody></table>';
  if (S.editing) bindSortables();
  renderPrintSheet();
  fitPaper();
}

/* Scale the sheet so the whole week fits the window (desktop): widen + scale down when tall,
   stretch rows when there is spare room. Below 55% it scrolls instead. */
let fitRaf = 0;
function fitPaper() { clearTimeout(fitRaf); fitRaf = setTimeout(fitNow, 0) }
function fitNow() {
  clearTimeout(fitRaf);
  {
    const box = $('fitbox'), p = $('paper');
    if (!box || $('tab-roster').hidden) return;
    p.querySelectorAll('.grid tbody tr').forEach(tr => tr.style.height = '');
    const W = box.clientWidth, H = Math.max(420, innerHeight - box.getBoundingClientRect().top - 16);
    box.style.height = H + 'px';
    $('side').style.height = H + 'px';
    // Largest scale at which the sheet still fits: binary search on z, laying out at width W/z.
    // The cap grows as columns shrink, so a focused shift can zoom up to 2x.
    const nCols = p.querySelectorAll('.grid thead tr.r3 th').length + 1;
    const zMax = Math.max(1, Math.min(2, W / (220 + nCols * 118)));
    const fits = z => { p.style.width = (W / z) + 'px'; return p.offsetHeight * z <= H + 1 };
    let lo = .55, hi = zMax, z;
    if (fits(hi)) z = hi;
    else { for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid } z = lo }
    p.style.width = (W / z) + 'px';
    const h = p.offsetHeight;
    const rows = [...p.querySelectorAll('.grid tbody tr')];
    if (h * z < H - 2 && rows.length) { const wt = tr => tr.classList.contains('dsel') ? 3 : 1, W8 = rows.reduce((t, tr) => t + wt(tr), 0), extra = (H / z - h) / W8; rows.forEach(tr => tr.style.height = (tr.offsetHeight + extra * wt(tr)) + 'px') }
    const zf = Math.max(.4, Math.min(2.6, z * (S.zoom || 1)));
    if ((S.zoom || 1) !== 1) rows.forEach(tr => tr.style.height = '');
    const hh = p.offsetHeight;
    p.style.transform = Math.abs(zf - 1) > .005 ? `scale(${zf})` : '';
    const sz = $('fitsize'); sz.style.width = (W / z * zf) + 'px'; sz.style.height = (hh * zf) + 'px';
    box.classList.toggle('scrolls', hh * zf > H + 1 || W / z * zf > W + 1);
    p.style.setProperty('--z', zf);
    const pct = $('zPct'); if (pct) { pct.textContent = Math.round(zf * 100) + '%'; pct.classList.toggle('adj', (S.zoom || 1) !== 1) }
  }
}
addEventListener('resize', fitPaper);
(() => { const p = $('paper'), sz = document.createElement('div'); sz.className = 'fitsize'; sz.id = 'fitsize'; p.parentNode.insertBefore(sz, p); sz.appendChild(p) })();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitPaper);

/* ---- inline editing of sheet texts (hospital, title, shifts, posts, signatories) ---- */
const paperEl = $('paper');
paperEl.addEventListener('focusin', e => { const el = e.target.closest('[data-ed]'); if (el) { el.dataset.orig = el.textContent; closePop() } });
paperEl.addEventListener('focusout', e => { const el = e.target.closest('[data-ed]'); if (el) commitEd(el) });
paperEl.addEventListener('keydown', e => {
  const el = e.target.closest('[data-ed]'); if (!el) return;
  e.stopPropagation();
  if (e.key === 'Enter') { e.preventDefault(); el.blur() }
  if (e.key === 'Escape') { el.textContent = el.dataset.orig || ''; el.blur() }
});
paperEl.addEventListener('paste', e => { const el = e.target.closest('[data-ed]'); if (!el) return; e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData.getData('text/plain') || '').replace(/\s+/g, ' ')) });
const OPTIONAL = new Set(['designation', 'time_label', 'address']);
async function commitEd(el) {
  const [t, id, f] = el.dataset.ed.split('|');
  const v = el.textContent.replace(/\s+/g, ' ').trim(), was = (el.dataset.orig || '').trim();
  if (v === was) { el.textContent = was; return }
  if (!v && !OPTIONAL.has(f)) { el.textContent = was; return toast('This can’t be empty', { err: true }) }
  el.textContent = v; el.dataset.orig = v;
  await saveMeta(t, id, { [f]: v || null });
}
async function saveMeta(t, id, patch) {
  const cur = t === 'org' ? (S.meta.org || { id: 1, hospital_name: HOSPITAL.name, address: HOSPITAL.address }) : rowsOf(t).find(r => String(r.id) === String(id));
  if (!cur) return;
  const row = { ...cur, ...patch };
  try {
    await API.upsert(TBL[t], row);
    if (t === 'org') S.meta.org = row; else Object.assign(cur, patch);
    index(); renderPrintSheet(); toast('Saved', { ms: 1200 });
    if (t === 'd' || patch.color) { renderToolbar(); renderGrid() }
  } catch (e) {
    toast(t === 'org' && /roster_org|relation|schema|404/i.test(errMsg(e)) ? 'To edit the hospital name, run supabase/roster_org.sql in Supabase once.' : 'Could not save: ' + errMsg(e), { err: true, ms: 6000 });
    renderGrid();
  }
}
paperEl.addEventListener('click', async e => {
  if (e.target.closest('[data-ed]') && canEdit()) return;
  const zf = e.target.closest('[data-focus]'); if (zf && !e.target.closest('[data-op],label,input,.op')) return setFocus(zf.dataset.focus);
  const dd = e.target.closest('th.day[data-day]'); if (dd) return setDay(+dd.dataset.day);
  const tg = e.target.closest('[data-tog]');
  if (tg) { const k = tg.dataset.tog; if (k === 'head') setPref('head_open', S.headOpen = !S.headOpen); else setPref('foot_open', S.footOpen = !S.footOpen); renderPaperHead(); renderPaperFoot(); fitNow(); if (k === 'foot' && S.footOpen && canEdit()) { const n = document.querySelector('#paperFoot [data-ed]'); n && n.scrollIntoView({ block: 'nearest' }) } return }
  const eb = e.target.closest('#effBtn');
  if (eb) { const i = $('effIn'); try { i.showPicker() } catch (x) { i.focus(); i.click() } return }
  const b = e.target.closest('[data-op]'); if (!b) return;
  e.stopPropagation();
  const [kind, t, id] = b.dataset.op.split('|');
  await metaOp(kind, t, id);
  if (kind === 'add' && t === 'g') { const n = [...document.querySelectorAll('#paperFoot [data-ed$="|name"]')].pop(); if (n) { n.focus(); document.getSelection().selectAllChildren(n) } }
  if (kind === 'add' && t === 'p') { const n = [...document.querySelectorAll('#grid th.po [data-ed]')].find(x => x.textContent === 'New post'); if (n) { n.focus(); document.getSelection().selectAllChildren(n) } }
});
paperEl.addEventListener('change', async e => {
  if (e.target.id === 'effIn') return changeEffective(e.target.value);
  const c = e.target.dataset.color; if (c) await saveMeta('s', c, { color: e.target.value });
});
async function changeEffective(iso) {
  const v = curVer(); if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso === v.effective_from) return;
  try {
    if (v.status === 'draft') await API.saveDraft(v.id, draftPayload(), iso, null);
    else {
      if (!await confirmBox('Change the effective date?', `<p class="sub">This published roster will show <b>${fmtDate(iso)}</b> instead of ${fmtDate(v.effective_from)}.</p>`, 'Change date')) return renderGrid();
      await API.upsert('roster_versions', { ...v, effective_from: iso });
    }
    S.versions = await API.versions();
    renderToolbar(); renderGrid(); toast('Effective from ' + fmtDate(iso));
  } catch (x) { toast('Could not change the date: ' + errMsg(x), { err: true }); renderGrid() }
}

/* Print sheet: an A4-landscape copy of the roster laid out like the hospital's printed PDFs
   (logo + hospital header, coloured shift bands, grey name tags, signatories). Bench is never printed. */
function renderPrintSheet() {
  const el = $('printSheet'), d = dept(), v = curVer(), o = ORG();
  if (!d || !v) { el.innerHTML = ''; return }
  const shifts = shiftsOf(d.id).filter(s => postsOf(s.id).length), cols = columns(d.id);
  const sig = S.meta.signatories.filter(s => s.department_id === d.id).sort(by('sort'));
  const bg = s => `style="background:${esc(s.color || '#fff')}"`;
  const tag = a => {
    const t = a.timing_note ? `<span class="tn">(${esc(a.timing_note.replace(/^\((.*)\)$/, '$1'))})</span>` : '';
    return `<span class="nm">${esc(staffName(a.staff_id))}${t}</span>`;
  };
  let t = `<table class="pg"><colgroup><col class="c-day">${cols.map(() => '<col>').join('')}<col class="c-off"></colgroup><thead><tr><th class="pd" rowspan="3">Day</th>`;
  shifts.forEach(s => t += `<th class="psh" colspan="${postsOf(s.id).length}" ${bg(s)}>${esc(s.name)}</th>`);
  t += '<th class="pd" rowspan="3">Day off</th></tr><tr>';
  shifts.forEach(s => t += `<th class="pti" colspan="${postsOf(s.id).length}" ${bg(s)}>${esc(s.time_label || '')}</th>`);
  t += '</tr><tr>';
  cols.forEach(c => t += `<th class="ppo" ${bg(c.shift)}>${esc(c.post.name)}</th>`);
  t += '</tr></thead><tbody>';
  for (let wd = 0; wd < 7; wd++) {
    const dayA = S.data.assignments.filter(a => a.weekday === wd).sort(by('sort'));
    t += `<tr><th>${DAYS[wd]}</th>`;
    cols.forEach(({ post }) => t += `<td>${dayA.filter(a => a.post_id === post.id).map(tag).join('')}</td>`);
    t += `<td>${dayA.filter(a => a.post_id == null).map(tag).join('')}</td></tr>`;
  }
  t += '</tbody></table>';
  el.className = `ps cols-${cols.length > 8 ? 'many' : 'few'}${sig.length ? ' has-sig' : ''}`;
  el.innerHTML = `<header class="ps-h">
      <div class="ps-brand"><img src="assets/aurora-logo.png" alt="" onerror="this.remove()">
        <div class="ps-name"><div class="hn">${esc(o.name)}</div><div class="ha">${esc(o.address)}</div></div>
        <img src="assets/iso-badge.png" alt="" onerror="this.remove()"></div>
      <div class="ps-row"><span></span><div class="ht">${esc(d.title || d.name)}</div>
        <div class="ef">Effective from: <b>${dmy(v.effective_from)}</b>${v.status === 'draft' ? ' <i>(Draft)</i>' : ''}</div></div>
    </header>
    <div class="ps-body">${t}</div>
    ${sig.length ? `<footer class="ps-f">${sig.map(s => `<div><b>${esc(s.name)}</b><span>${esc(s.designation || '')}</span></div>`).join('')}</footer>` : ''}
    ${v.status === 'draft' ? '<div class="ps-wm">DRAFT</div>' : ''}`;
}

/* ====================================================================== command bar / side panel */
const HINT = 'Double-click a cell to add people · drag to move · click any text to edit';
function renderToolbar() {
  $('depts').innerHTML = S.meta.departments.filter(isRosterDept).map(d => `<button data-d="${d.id}" class="${d.id === S.deptId ? 'act' : ''}">${esc(d.name)}</button>`).join('');
  const vs = deptVersions(S.deptId);
  $('ver').innerHTML = vs.length ? vs.map(v => {
    const s = verStatus(v);
    return `<option value="${v.id}" ${v.id === S.verId ? 'selected' : ''}>${v.status === 'draft' ? 'Draft · ' : ''}From ${fmtDate(v.effective_from)}${s && v.status !== 'draft' && s.t !== 'Past' ? ' · ' + s.t : ''}</option>`;
  }).join('') : '<option>No versions</option>';
  $('ver').disabled = !vs.length;
  const s = verStatus(curVer());
  $('verBadge').innerHTML = s ? `<span class="badge ${s.c}">${s.t}</span>` : '';
  const draft = S.versions.find(v => v.department_id === S.deptId && v.status === 'draft');
  $('editBtn').hidden = !S.admin || S.editing || isCombined(S.deptId);
  $('editTxt').textContent = draft ? 'Continue editing' : 'Edit roster';
  $('cmdView').hidden = S.editing;
  $('editbar').hidden = !S.editing;
  $('layout').classList.toggle('editing', S.editing);
  document.body.classList.toggle('is-editing', S.editing);
  $('side').hidden = !S.editing;
  $('undoBtn').disabled = !S.undo.length; $('redoBtn').disabled = !S.redo.length;
  $('swapBtn').classList.toggle('on', S.swapMode);
  document.body.classList.toggle('swap-on', S.swapMode);
  $('editHint').hidden = !S.editing;
  $('editHint').innerHTML = S.swapMode
    ? `<b>Swap:</b> ${S.swapSel ? 'now click the person to swap with.' : 'click the first person.'} <span class="mini">Esc to cancel</span>`
    : `<b>Editing</b> · ${HINT}`;
  const ib = $('issBadge');
  if (A && curVer()) {
    ib.hidden = false;
    ib.className = 'badge ' + (A.list.some(i => i.sev === 'err') ? 'err' : A.warnings ? 'warn' : 'ok');
    ib.textContent = A.warnings ? `⚠ ${A.warnings} to check` : '✓ All good';
    ib.title = A.doubles ? `${A.doubles} people on double duty` : '';
  } else ib.hidden = true;
  $('combNote').hidden = !isCombined(S.deptId);
  renderFocusBar();
  renderSetupBar();
  renderSaveState();
}

let palSortable = null;
function renderSide() {
  if (!S.editing) return;
  const f = $('palFind').value.trim().toLowerCase();
  const mine = deptStaff(S.deptId), ids = new Set(mine.map(s => s.id));
  const others = S.meta.staff.filter(s => s.active && !ids.has(s.id));
  const row = s => {
    const p = A.people.get(s.id) || { duties: 0, target: s.duty_target, off: new Set(), state: 'warn' };
    const txt = `${p.duties}/${p.target}${p.duties > p.target ? ` +${p.duties - p.target}` : ''} · ${p.off.size} off`;
    return `<div class="pr" data-s="${s.id}" data-pal="1" title="Drag onto the roster"><span class="chip">${avatar(s.id, s.display_name)}<span class="tx"><b>${esc(s.display_name)}</b></span></span><span class="cnt ${p.state || ''}" title="Duties / target · days off">${txt}</span></div>`;
  };
  const flt = l => l.filter(s => !f || s.display_name.toLowerCase().includes(f));
  const a = flt(mine), b = flt(others);
  $('pal').innerHTML = (a.length ? a.map(row).join('') : '<div class="empty">No staff in this department.</div>') +
    (b.length ? `<div class="grp">Other departments</div>` + b.map(row).join('') : '');
  if (palSortable) palSortable.destroy();
  palSortable = Sortable.create($('pal'), { group: { name: 'r', pull: 'clone', put: false }, sort: false, draggable: '.pr', emptyInsertThreshold: 0, delay: 150, delayOnTouchOnly: true, ghostClass: 'ghost', animation: 120 });
  const R = checkReport(), ORDER = [['clash', 'err'], ['gap', 'warn'], ['over', 'warn'], ['nooff', 'warn'], ['short', 'warn'], ['inactive', 'warn'], ['extra', 'info']];
  const items = ORDER.flatMap(([k, sev]) => R[k].map(x => ({ ...x, sev })));
  const nw = items.filter(x => x.sev !== 'info').length, nx = R.extra.length;
  $('issCount').innerHTML = items.length ? `<button class="badge ${R.clash.length ? 'err' : nw ? 'warn' : 'info'}" onclick="openChecks()" title="Open the full check">${nw ? nw + ' to fix' : ''}${nw && nx ? ' · ' : ''}${nx ? nx + ' extra' : ''}</button>` : '<span class="badge ok">All good</span>';
  $('issues').innerHTML = items.length ? items.map(x => `<button class="iss ${x.sev}" ${x.key ? `data-ck-cell="${x.key}"` : `data-ck-staff="${x.staff}"`}><span class="ic">${x.sev === 'info' ? '+' : '!'}</span><span><span class="it">${x.html}</span><span class="id">${x.detail}</span></span></button>`).join('')
    : `<div class="ok-note">${ICON.check} Every post is covered and everyone has a balanced week.</div>`;
}
$('issues').addEventListener('click', e => {
  const c = e.target.closest('[data-ck-cell]'), st = e.target.closest('[data-ck-staff]');
  if (c) { if (S.focus) setFocus(null); if (S.day != null) setDay(null); setTimeout(() => flashCell(c.dataset.ckCell), 60) }
  else if (st) setFind(st.dataset.ckStaff);
});
$('palFind').addEventListener('input', () => renderSide());
function flashCell(k) {
  const td = document.querySelector(`td.cell[data-k="${k}"]`); if (!td) return;
  td.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  td.classList.remove('flash'); void td.offsetWidth; td.classList.add('flash');
}

function setFind(id) {
  if (id && S.day != null) { S.day = null; renderDay() }
  S.find = id || null; $('find').value = id ? staffName(id) : ''; $('findClear').hidden = !id; $('findKbd').hidden = !!id;
  renderGrid(); renderPerson();
}
/* Day focus: clicking a day name enlarges that row, fades the others and shows the day's details above
   the roster. It shares the top slot with a person's week, so opening one closes the other. */
function setDay(wd) {
  wd = wd == null || wd === S.day ? null : wd;
  const go = () => {
    S.day = wd;
    if (wd != null && S.find) { S.find = null; $('find').value = ''; $('findClear').hidden = true; $('findKbd').hidden = false; renderPerson() }
    renderGrid(); renderDay(); fitNow();
  };
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(go); else go();
}
function renderDay() {
  const el = $('dayInfo'), wd = S.day, d = dept();
  if (wd == null || !d || !curVer()) { if (!el.hidden) { el.hidden = true; el.innerHTML = '' } return }
  const as = S.data.assignments.filter(a => a.weekday === wd);
  const names = list => list.length ? list.map(id => `<span class="dn1">${esc(staffName(id))}</span>`).join('') : '<span class="dnone">Nobody</span>';
  const shifts = shiftsOf(d.id).filter(s => postsOf(s.id).length);
  const blocks = shifts.map(sh => {
    const k = { M: 'm', E: 'e', N: 'n', O: 'o' }[cat(sh)];
    const posts = postsOf(sh.id).map(po => {
      const here = as.filter(a => a.post_id === po.id).sort(by('sort'));
      const note = here.filter(a => a.timing_note).map(a => `${staffName(a.staff_id)}: ${a.timing_note}`);
      return `<div class="dpost"><span class="dpn" title="${esc(po.name)}">${esc(po.name)}</span><div class="dnames">${names(here.map(a => a.staff_id))}</div>${note.length ? `<div class="dnote">${esc(note.join(' · '))}</div>` : ''}</div>`;
    }).join('');
    const n = new Set(as.filter(a => a.post_id && postsOf(sh.id).some(p => p.id === a.post_id)).map(a => a.staff_id)).size;
    const np = postsOf(sh.id).length;
    return `<div class="dblk k-${k}" style="--c:${esc(sh.color || '#F1F5F9')};flex:${np} 1 0"><div class="dhead"><span class="pchip">${esc(sh.name)}</span>${sh.time_label ? `<span class="tchip">${esc(sh.time_label)}</span>` : ''}<span class="dcount">${n}</span></div><div class="dposts" style="--n:${np}">${posts}</div></div>`;
  }).join('');
  const off = as.filter(a => !a.post_id).sort(by('sort')).map(a => a.staff_id);
  const bench = S.data.bench.filter(b => b.weekday === wd);
  const onDuty = new Set(as.filter(a => a.post_id).map(a => a.staff_id)).size;
  el.innerHTML = `<div class="dwho"><span class="dbig">${DAYS_LONG[wd]}</span><span class="dsum"><b>${onDuty}</b> on duty · <b>${off.length}</b> off${bench.length ? ` · <b>${bench.length}</b> benched` : ''}</span>
      <span class="dnav"><button data-dnav="-1" title="Previous day (←)">‹</button><button data-dnav="1" title="Next day (→)">›</button></span></div>
    <div class="dblocks">${blocks}
      <div class="dblk k-off"><div class="dhead"><span class="pchip">Day off</span><span class="dcount">${off.length}</span></div><div class="dnames">${names(off)}</div>
      ${bench.length ? `<div class="dhead" style="margin-top:6px"><span class="pchip kb">Bench</span></div><div class="dnames">${bench.map(b => `<span class="dn1" title="${esc(b.reason || '')}">${esc(staffName(b.staff_id))}${b.reason ? ' · ' + esc(b.reason) : ''}</span>`).join('')}</div>` : ''}</div>
    </div>
    <button class="px" data-dclose title="Close (Esc)"><svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg></button>`;
  el.hidden = false;
}
$('dayInfo').addEventListener('click', e => {
  if (e.target.closest('[data-dclose]')) return setDay(null);
  const n = e.target.closest('[data-dnav]'); if (n) setDay((S.day + +n.dataset.dnav + 7) % 7);
});

/* Person strip above the roster: a day chip, then one bold duty chip per shift (coloured by shift type),
   its time chip and the post(s). Never covers the grid. */
function renderPerson() {
  const el = $('person'), id = S.find;
  const wasHidden = el.hidden;
  if (!id || !A || !M.staff.get(id)) { el.hidden = true; el.innerHTML = ''; if (!wasHidden) fitPaper(); return }
  const s = M.staff.get(id), p = A.people.get(id), tw = todayWd();
  let days = '';
  for (let wd = 0; wd < 7; wd++) {
    const mine = S.data.assignments.filter(a => a.weekday === wd && a.staff_id === id);
    const bn = S.data.bench.find(b => b.weekday === wd && b.staff_id === id);
    const byShift = new Map();
    mine.filter(a => a.post_id).forEach(a => {
      const po = M.post.get(a.post_id), sh = po && M.shift.get(po.shift_id); if (!sh) return;
      if (!byShift.has(sh.id)) byShift.set(sh.id, { sh, posts: [], notes: [] });
      const g = byShift.get(sh.id); g.posts.push(po.name); if (a.timing_note) g.notes.push(a.timing_note);
    });
    const duties = [...byShift.values()].sort((a, b) => a.sh.sort - b.sh.sort).map(g => {
      const k = { M: 'm', E: 'e', N: 'n', O: 'o' }[cat(g.sh)];
      const time = g.notes[0] || g.sh.time_label || '';
      return `<span class="pchip k-${k}" title="${esc(g.sh.name + (time ? ' · ' + time : '') + ' · ' + g.posts.join(' + '))}">${esc(g.sh.name)}</span>`;
    }).join('');
    const off = mine.some(a => !a.post_id);
    const body = duties
      + (bn ? `<span class="pchip k-bench">Benched${bn.reason ? ' · ' + esc(bn.reason) : ''}</span>` : '')
      + (off && !duties ? '<span class="pchip k-off">Day off</span>' : off ? '<span class="pchip k-warn" title="Also marked as day off">Also day off</span>' : '')
      + (!duties && !bn && !off ? '<span class="pnone">Not rostered</span>' : '');
    days += `<div class="pday${!duties ? ' rest' : ''}"><span class="dchip">${DAYS[wd]}</span>${body}</div>`;
  }
  const st = p ? `<span class="pstat ${p.state === 'ok' ? 'ok' : p.state}">${p.duties}/${p.target} duties${p.double ? ` · +${p.double} double` : ''} · ${p.off.size} off</span>` : '';
  el.innerHTML = `<div class="pwho">${avatar(s.id, s.display_name)}<div><span class="peye">This week</span><b>${esc(s.display_name)}</b>${st}</div></div>
    <div class="pweek">${days}</div>
    <button class="px" onclick="setFind(null)" title="Close (Esc)"><svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg></button>`;
  el.hidden = false;
  if (wasHidden) fitPaper();
}
/* ---- Find a person: search box with instant, ranked suggestions ---- */
const FIND = { items: [], kb: 0 };
function matchScore(name, q) {
  const n = name.toLowerCase();
  if (n === q) return 1000;
  if (n.startsWith(q)) return 800 - n.length;
  const words = n.split(/[\s.\-]+/);
  if (words.some(w => w.startsWith(q))) return 600 - n.length;
  const i = n.indexOf(q); if (i >= 0) return 400 - i;
  if (q.length >= 2 && words.map(w => w[0]).join('').startsWith(q)) return 300;   // initials, e.g. "th" → Tufazzal Hossain
  let j = 0; for (const c of n) if (c === q[j]) j++;                              // letters in order, e.g. "hmd" → Hamidullah
  return j === q.length ? 100 - n.length : 0;
}
function todayLine(id) {
  const wd = todayWd(), mine = S.data.assignments.filter(a => a.weekday === wd && a.staff_id === id);
  if (S.data.bench.some(b => b.weekday === wd && b.staff_id === id)) return { t: 'Benched today', c: 'bn' };
  const duty = mine.filter(a => a.post_id).map(a => { const po = M.post.get(a.post_id), sh = po && M.shift.get(po.shift_id); return sh ? `${sh.name} · ${po.name}` : '' }).filter(Boolean);
  if (duty.length) return { t: 'Today: ' + duty.join(', '), c: 'on' };
  if (mine.length) return { t: 'Day off today', c: 'off' };
  const ds = [...deptsOfStaff(id)].map(x => M.dept.get(x)?.name).filter(Boolean).join(', ');
  return { t: ds || 'Not on this roster', c: '' };
}
function hiName(name, q) {
  if (!q) return esc(name);
  const i = name.toLowerCase().indexOf(q);
  return i < 0 ? esc(name) : esc(name.slice(0, i)) + '<mark>' + esc(name.slice(i, i + q.length)) + '</mark>' + esc(name.slice(i + q.length));
}
function renderFind() {
  const inp = $('find'), box = $('findList'), q = inp.value.trim().toLowerCase();
  $('findClear').hidden = !inp.value; $('findKbd').hidden = !!inp.value || document.activeElement === inp;
  if (!S.meta || document.activeElement !== inp) { box.hidden = true; inp.setAttribute('aria-expanded', 'false'); return }
  const mine = new Set(deptStaff(S.deptId).map(s => s.id));
  const onRoster = new Set(S.data.assignments.map(a => a.staff_id));
  let list = S.meta.staff.filter(s => s.active || onRoster.has(s.id)).map(s => {
    let sc = q ? matchScore(s.display_name, q) || (s.full_name ? matchScore(s.full_name, q) * .8 : 0) || (s.emp_id && s.emp_id.toLowerCase().includes(q) ? 250 : 0) : 1;
    if (sc && (mine.has(s.id) || onRoster.has(s.id))) sc += q ? 50 : 10;
    return { s, sc };
  }).filter(x => x.sc > 0);
  list.sort((a, b) => b.sc - a.sc || a.s.display_name.localeCompare(b.s.display_name));
  FIND.items = list.slice(0, 8).map(x => x.s); FIND.kb = Math.min(FIND.kb, Math.max(0, FIND.items.length - 1));
  box.innerHTML = (q ? '' : '<div class="fs-h">People on this roster</div>') + (FIND.items.length ? FIND.items.map((s, i) => {
    const tl = todayLine(s.id);
    return `<button class="fs-it ${i === FIND.kb ? 'kb' : ''} ${s.id === S.find ? 'cur' : ''}" role="option" data-s="${s.id}" aria-selected="${i === FIND.kb}">${avatar(s.id, s.display_name)}
      <span class="fs-t"><b>${hiName(s.display_name, q)}</b><small class="${tl.c}">${esc(tl.t)}</small></span>${s.full_name && s.full_name !== s.display_name ? `<span class="fs-f">${esc(s.full_name)}</span>` : ''}</button>`;
  }).join('') : `<div class="fs-none">No one matches “${esc(inp.value.trim())}”</div>`)
    + `<div class="fs-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> show week</span><span><kbd>Esc</kbd> close</span></div>`;
  box.hidden = false; inp.setAttribute('aria-expanded', 'true');
}
function pickFind(id) { $('find').blur(); setFind(id); renderFind() }
$('find').addEventListener('input', () => { FIND.kb = 0; if (!$('find').value.trim() && S.find) setFind(null); renderFind() });
$('find').addEventListener('focus', () => { $('find').select(); renderFind() });
$('find').addEventListener('blur', () => setTimeout(renderFind, 120));
$('find').addEventListener('keydown', e => {
  const n = FIND.items.length;
  if (e.key === 'ArrowDown' && n) { e.preventDefault(); FIND.kb = (FIND.kb + 1) % n; renderFind() }
  else if (e.key === 'ArrowUp' && n) { e.preventDefault(); FIND.kb = (FIND.kb - 1 + n) % n; renderFind() }
  else if (e.key === 'Enter') { e.preventDefault(); if (n) pickFind(FIND.items[FIND.kb].id) }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if ($('find').value) { $('find').value = ''; if (S.find) setFind(null); renderFind() } else $('find').blur() }
});
$('findList').addEventListener('mousedown', e => { e.preventDefault(); const b = e.target.closest('.fs-it'); if (b) pickFind(b.dataset.s) });
$('findList').addEventListener('mousemove', e => { const b = e.target.closest('.fs-it'); if (!b) return; const i = FIND.items.findIndex(s => s.id === b.dataset.s); if (i !== FIND.kb) { FIND.kb = i; $('findList').querySelectorAll('.fs-it').forEach((x, k) => x.classList.toggle('kb', k === i)) } });
$('findClear').onclick = () => { $('find').value = ''; setFind(null); $('find').focus() };

/* ====================================================================== editing */
function snapshot() { S.undo.push(JSON.stringify(S.data)); if (S.undo.length > 100) S.undo.shift(); S.redo = [] }
function normalise() {
  const seen = new Set();
  S.data.assignments = S.data.assignments.filter(a => { const k = a.weekday + '|' + (a.post_id || 'off') + '|' + a.staff_id; if (seen.has(k)) return false; seen.add(k); return true });
  const groups = {};
  S.data.assignments.forEach(a => { const k = a.weekday + '|' + (a.post_id || 'off'); (groups[k] = groups[k] || []).push(a) });
  Object.values(groups).forEach(g => g.sort((x, y) => x.sort - y.sort).forEach((a, i) => a.sort = i));
  const sb = new Set();
  S.data.bench = S.data.bench.filter(b => { const k = b.weekday + '|' + b.staff_id; if (sb.has(k)) return false; sb.add(k); return true });
}
async function mutate(fn) {
  snapshot(); fn(); normalise(); S.dirty = true;
  await afterChange(); scheduleSave();
}
async function afterChange() { A = analyse(S.data, S.deptId, OTHER); renderToolbar(); renderGrid(); renderSide(); renderPerson(); renderDay() }
function undo() { if (!S.undo.length) return; S.redo.push(JSON.stringify(S.data)); S.data = JSON.parse(S.undo.pop()); S.dirty = true; afterChange(); scheduleSave() }
function redo() { if (!S.redo.length) return; S.undo.push(JSON.stringify(S.data)); S.data = JSON.parse(S.redo.pop()); S.dirty = true; afterChange(); scheduleSave() }

const parseKey = k => { const [wd, p] = k.split('|'); return { wd: +wd, post: p === 'off' ? null : p === 'bench' ? 'bench' : p } };
function defaultNote(staffId, postId) {
  const s = M.staff.get(staffId); if (!s || !s.default_timing || !postId) return null;
  return s.default_timing;
}
/* place staff into target cell key at index (null = end) */
function place(staffId, key, index, note) {
  const t = parseKey(key);
  if (t.post === 'bench') {
    S.data.assignments = S.data.assignments.filter(a => !(a.weekday === t.wd && a.staff_id === staffId));
    S.data.bench.push({ weekday: t.wd, staff_id: staffId, reason: null });
    return;
  }
  S.data.bench = S.data.bench.filter(b => !(b.weekday === t.wd && b.staff_id === staffId));
  if (S.data.assignments.some(a => a.weekday === t.wd && a.post_id === t.post && a.staff_id === staffId)) return;
  const cell = S.data.assignments.filter(a => a.weekday === t.wd && a.post_id === t.post).sort((x, y) => x.sort - y.sort);
  const pos = index == null ? cell.length : Math.min(index, cell.length);
  cell.forEach((a, i) => a.sort = i < pos ? i : i + 1);
  S.data.assignments.push({ weekday: t.wd, post_id: t.post, staff_id: staffId, timing_note: note === undefined ? defaultNote(staffId, t.post) : note, sort: pos });
}

let sortables = [];
function bindSortables() {
  sortables.forEach(s => s.destroy()); sortables = [];
  document.querySelectorAll('#grid .lst').forEach(el => sortables.push(Sortable.create(el, {
    group: { name: 'r', pull: true, put: true }, draggable: '.chip', animation: 120, emptyInsertThreshold: 24, delay: 150, delayOnTouchOnly: true,
    ghostClass: 'ghost', filter: '.ph', disabled: S.swapMode,
    onAdd: ev => setTimeout(() => onDrop(ev), 0),
    onUpdate: ev => setTimeout(() => onDrop(ev), 0),
  })));
}
function onDrop(ev) {
  const it = ev.item, to = ev.to.dataset.k, sid = it.dataset.s;
  const dropIndex = [...ev.to.children].filter(x => x.classList.contains('chip') || x === it).indexOf(it);
  if (it.dataset.pal) { it.remove(); return mutate(() => place(sid, to, dropIndex)) }
  if (it.dataset.b != null) { const b = S.data.bench[+it.dataset.b]; return mutate(() => { S.data.bench = S.data.bench.filter(x => x !== b); place(b.staff_id, to, dropIndex) }) }
  const a = S.data.assignments[+it.dataset.a];
  mutate(() => {
    const from = a.weekday + '|' + (a.post_id || 'off');
    S.data.assignments = S.data.assignments.filter(x => x !== a);
    if (from === to) { S.data.assignments.push(a); const cell = S.data.assignments.filter(x => x.weekday === a.weekday && x.post_id === a.post_id && x !== a).sort((x, y) => x.sort - y.sort); cell.splice(dropIndex, 0, a); cell.forEach((x, i) => x.sort = i); return }
    const t = parseKey(to);
    place(a.staff_id, to, dropIndex, a.post_id && t.post && t.post !== 'bench' ? a.timing_note : undefined);
  });
}

/* ---- popovers ---- */
/* Popover: filled first, then placed on the side of the anchor with more room, height capped to that room.
   Above the anchor it is pinned by its bottom edge, so a shrinking list (search) stays attached. */
function openPop(anchor, html, onBind, opts = {}) {
  const p = $('pop'); p.innerHTML = html; p.hidden = false;
  p._side = !!opts.side; p.classList.toggle('side', p._side);
  p.style.top = p.style.bottom = 'auto'; p.style.maxHeight = 'none'; p.style.height = ''; p.style.left = '-9999px';
  onBind && onBind(p);
  placePop(anchor);
  p._anchor = anchor;
}
function placePop(anchor) {
  const p = $('pop'); if (p.hidden || !anchor || !anchor.isConnected) return;
  const r = anchor.getBoundingClientRect(), w = p.offsetWidth || 300, gap = 8, M = 12;
  if (p._side) {
    // Side panel: 80% of the window tall, centred vertically, to the right of the cell (left if no room).
    const h = Math.round(innerHeight * .8), top = Math.round((innerHeight - h) / 2), g = 12;
    let left = r.right + g, side = 'right';
    if (left + w > innerWidth - M) { left = r.left - g - w; side = 'left' }
    left = Math.min(Math.max(M, left), innerWidth - w - M);
    Object.assign(p.style, { top: top + 'px', bottom: 'auto', left: left + 'px', height: h + 'px', maxHeight: h + 'px' });
    p.dataset.side = side;
    p.style.setProperty('--ay', Math.min(h - 22, Math.max(22, r.top + r.height / 2 - top)) + 'px');
    return;
  }
  p.style.maxHeight = 'none';
  const natural = Math.min(p.scrollHeight, 560);
  const below = innerHeight - r.bottom - gap - M, above = r.top - gap - M;
  p.style.left = Math.min(Math.max(M, r.left + r.width / 2 - w / 2), innerWidth - w - M) + 'px';
  if (below >= natural || below >= above) { p.style.top = (r.bottom + gap) + 'px'; p.style.bottom = 'auto'; p.style.maxHeight = Math.max(160, below) + 'px'; p.dataset.side = 'below' }
  else { p.style.top = 'auto'; p.style.bottom = (innerHeight - r.top + gap) + 'px'; p.style.maxHeight = Math.max(160, above) + 'px'; p.dataset.side = 'above' }
}
addEventListener('resize', () => placePop($('pop')._anchor));
function closePop() { $('pop').hidden = true; $('pop').innerHTML = '' }
document.addEventListener('mousedown', e => { if (!$('pop').hidden && !e.target.closest('#pop')) closePop() });

function cellLabel(k) {
  const t = parseKey(k);
  if (t.post === null) return { title: 'Day off', sub: DAYS_LONG[t.wd] };
  if (t.post === 'bench') return { title: 'Bench', sub: DAYS_LONG[t.wd] };
  const po = M.post.get(t.post), sh = M.shift.get(po.shift_id);
  return { title: `${sh.name} · ${po.name}`, sub: `${DAYS_LONG[t.wd]}${sh.time_label ? ' · ' + sh.time_label : ''} · min ${po.min_staff}, max ${po.max_staff}` };
}
function openPicker(td, prefill = '') {
  const k = td.dataset.k, t = parseKey(k), L = cellLabel(k);
  selectCell(k);
  const render = (p, f = '') => {
    const here = t.post === 'bench'
      ? S.data.bench.filter(b => b.weekday === t.wd).map(b => b.staff_id)
      : S.data.assignments.filter(a => a.weekday === t.wd && a.post_id === t.post).sort((x, y) => x.sort - y.sort).map(a => a.staff_id);
    const inCell = new Set(here);
    const mine = deptStaff(S.deptId), ids = new Set(mine.map(s => s.id));
    const others = S.meta.staff.filter(s => s.active && !ids.has(s.id));
    const ff = s => !f || s.display_name.toLowerCase().includes(f.toLowerCase());
    const opt = s => {
      const today = S.data.assignments.filter(a => a.weekday === t.wd && a.staff_id === s.id && !(a.post_id === t.post));
      const bn = S.data.bench.some(b => b.weekday === t.wd && b.staff_id === s.id) && t.post !== 'bench';
      const pp = A.people.get(s.id);
      let meta = [...new Set(today.map(a => a.post_id ? M.shift.get(M.post.get(a.post_id).shift_id).name : 'Day off'))].join(', ');
      if (bn) meta = 'Benched';
      const cnt = pp ? `${pp.duties}/${pp.target}` : '';
      return `<button class="opt ${inCell.has(s.id) ? 'in' : ''}" data-s="${s.id}">${avatar(s.id, s.display_name)}<span class="ck">${ICON.check}</span><span class="on">${esc(s.display_name)}</span><span class="meta ${meta ? 'warn' : ''}">${esc(meta || '')}${meta && cnt ? ' · ' : ''}${cnt}</span></button>`;
    };
    // Pinned: people already in this cell, in cell order. Then everyone else.
    const pin = here.map(id => M.staff.get(id)).filter(Boolean).filter(ff);
    const a = mine.filter(s => !inCell.has(s.id)).filter(ff), b = others.filter(s => !inCell.has(s.id)).filter(ff);
    p.querySelector('.pb').innerHTML =
      (pin.length ? `<div class="lbl2 pinh">In this cell · ${pin.length}</div><div class="pinned">${pin.map(opt).join('')}</div>` : '')
      + (a.length ? `<div class="lbl2">${pin.length ? 'Add someone' : 'Staff'}</div>` + a.map(opt).join('') : '')
      + (b.length && f ? '<div class="lbl2">Other departments</div>' + b.map(opt).join('') : '')
      + (!pin.length && !a.length && !(b.length && f) ? '<div class="empty">No match</div>' : '');
  };
  openPop(td, `<div class="ph2"><b>${esc(L.title)}</b><span>${esc(L.sub)}</span></div>
    <div style="padding:9px 12px 0"><input type="search" placeholder="Search to add…" style="width:100%" id="pkf" autocomplete="off" value="${esc(prefill)}"></div>
    <div class="pb"></div><div class="pf"><span class="mini">Click to add or remove · Enter adds the first match · Esc closes</span></div>`, p => {
    const inp = p.querySelector('#pkf'); render(p, prefill.trim());
    setTimeout(() => { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length) }, 20);
    inp.oninput = () => render(p, inp.value.trim());
    inp.onkeydown = e => {
      if (e.key === 'Enter') { e.preventDefault(); const b = p.querySelector('.opt:not(.in)') || p.querySelector('.opt'); b && b.click(); inp.value = '' }
      if (e.key === 'Escape') { e.stopPropagation(); closePop() }
    };
    p.querySelector('.pb').onclick = async e => {
      const b = e.target.closest('.opt'); if (!b) return;
      const sid = b.dataset.s, isIn = b.classList.contains('in');
      await mutate(() => {
        if (isIn) { if (t.post === 'bench') S.data.bench = S.data.bench.filter(x => !(x.weekday === t.wd && x.staff_id === sid)); else S.data.assignments = S.data.assignments.filter(x => !(x.weekday === t.wd && x.post_id === t.post && x.staff_id === sid)) }
        else place(sid, k);
      });
      render(p, inp.value.trim()); inp.focus();
    };
  }, { side: true });
}

/* ---- cell selection (edit mode): click selects, double-click or Enter opens the picker ---- */
function selectCell(k) {
  S.sel = k || null;
  document.querySelectorAll('#grid td.csel').forEach(x => x.classList.remove('csel'));
  const td = k && document.querySelector(`#grid td.cell[data-k="${k}"]`);
  if (td) td.classList.add('csel');
}
function selTd() { return S.sel && document.querySelector(`#grid td.cell[data-k="${S.sel}"]`) }
function moveSel(dr, dc) {
  const rows = [...document.querySelectorAll('#grid tbody tr')];
  let td = selTd();
  if (!td) { const f = rows[0] && rows[0].querySelector('td.cell'); if (f) selectCell(f.dataset.k); return }
  const r = rows.indexOf(td.parentElement), cells = [...td.parentElement.querySelectorAll('td.cell')], c = cells.indexOf(td);
  const nr = Math.max(0, Math.min(rows.length - 1, r + dr)), ncells = [...rows[nr].querySelectorAll('td.cell')];
  const nc = Math.max(0, Math.min(ncells.length - 1, c + dc));
  selectCell(ncells[nc].dataset.k);
  ncells[nc].scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function clearCell(k) {
  const t = parseKey(k);
  const n = t.post === 'bench' ? S.data.bench.filter(b => b.weekday === t.wd).length : S.data.assignments.filter(a => a.weekday === t.wd && a.post_id === t.post).length;
  if (!n) return;
  mutate(() => {
    if (t.post === 'bench') S.data.bench = S.data.bench.filter(b => b.weekday !== t.wd);
    else S.data.assignments = S.data.assignments.filter(a => !(a.weekday === t.wd && a.post_id === t.post));
  });
  toast(`Cleared ${n} ${n === 1 ? 'person' : 'people'}`, { action: 'Undo', onAction: undo });
}

function openChipMenu(chip) {
  const isB = chip.dataset.b != null, i = +(isB ? chip.dataset.b : chip.dataset.a);
  const item = isB ? S.data.bench[i] : S.data.assignments[i]; if (!item) return;
  const s = M.staff.get(item.staff_id), wd = item.weekday;
  const where = isB ? 'Bench' : item.post_id ? (() => { const po = M.post.get(item.post_id); return M.shift.get(po.shift_id).name + ' · ' + po.name })() : 'Day off';
  openPop(chip, `<div class="ph2"><b>${esc(s ? s.display_name : '?')}</b><span>${DAYS_LONG[wd]} · ${esc(where)}</span></div>
    <div class="pb">
      ${isB ? `<label class="fld"><span>Reason</span><input type="text" id="cmNote" value="${esc(item.reason || '')}" placeholder="e.g. Leave, Training, Sick" maxlength="40"></label>`
      : item.post_id ? `<label class="fld"><span>Timing note</span><input type="text" id="cmNote" value="${esc(item.timing_note || '')}" placeholder="e.g. 3 pm – 11 pm" maxlength="40"><span class="hint">Shown under the name when hours differ from the shift.</span></label>` : ''}
    </div>
    <div class="pf">
      ${!isB && item.post_id ? '<button class="btn sm" data-act="off">Move to Day off</button>' : ''}
      ${!isB ? '<button class="btn sm" data-act="bench">Bench today</button>' : ''}
      <button class="btn sm" data-act="swap">Swap…</button>
      <button class="btn sm" data-act="find">Show week</button>
      <button class="btn sm dan" data-act="rm">${isB ? 'Remove from bench' : 'Remove'}</button>
    </div>`, p => {
    const note = p.querySelector('#cmNote');
    if (note) {
      setTimeout(() => note.focus(), 20);
      const commit = () => { const v = note.value.trim() || null; const cur = isB ? item.reason : item.timing_note; if (v !== (cur || null)) mutate(() => { isB ? item.reason = v : item.timing_note = v }) };
      note.onkeydown = e => { if (e.key === 'Enter') { commit(); closePop() } if (e.key === 'Escape') closePop() };
      note.onblur = commit;
    }
    p.querySelector('.pf').onclick = e => {
      const act = e.target.closest('[data-act]'); if (!act) return; const a = act.dataset.act;
      if (note) note.onblur = null;
      closePop();
      if (a === 'rm') mutate(() => { if (isB) S.data.bench = S.data.bench.filter(x => x !== item); else S.data.assignments = S.data.assignments.filter(x => x !== item) });
      if (a === 'off') mutate(() => { S.data.assignments = S.data.assignments.filter(x => x !== item); place(item.staff_id, wd + '|off', null, null) });
      if (a === 'bench') benchPerson(item.staff_id, wd);
      if (a === 'swap') { S.swapMode = true; S.swapSel = { t: isB ? 'b' : 'a', i }; renderToolbar(); renderGrid() }
      if (a === 'find') setFind(item.staff_id);
    };
  });
}
async function benchPerson(staffId, wd) {
  const n = S.data.assignments.filter(a => a.weekday === wd && a.staff_id === staffId).length;
  const r = await modal(`<div class="mh"><div><div class="eyebrow">Temporary bench</div><h2>Bench ${esc(staffName(staffId))} on ${DAYS_LONG[wd]}</h2></div></div>
    <p class="sub">They will be taken off ${n} post${n === 1 ? '' : 's'} that day, which may leave a post uncovered until you fill it.</p>
    <div class="form" style="margin-top:12px"><label class="fld full"><span>Reason</span><input type="text" id="bReason" placeholder="Leave, Training, Sick…" maxlength="40" list="benchReasons" autofocus>
    <datalist id="benchReasons"><option value="Leave"><option value="Sick"><option value="Training"><option value="Official duty"></datalist></label></div>
    <div class="mf"><button class="btn" data-x>Cancel</button><button class="btn pri" data-ok>Bench</button></div>`, {
    onOpen: b => { b.querySelector('[data-x]').onclick = () => closeModal(null); b.querySelector('[data-ok]').onclick = () => closeModal({ reason: b.querySelector('#bReason').value.trim() }); b.querySelector('#bReason').onkeydown = e => { if (e.key === 'Enter') b.querySelector('[data-ok]').click() } }
  });
  if (!r) return;
  mutate(() => { place(staffId, wd + '|bench'); const b = S.data.bench.find(x => x.weekday === wd && x.staff_id === staffId); if (b) b.reason = r.reason || null });
}
function doSwap(a, b) {
  const get = x => x.t === 'a' ? S.data.assignments[x.i] : S.data.bench[x.i];
  const A1 = get(a), B1 = get(b); if (!A1 || !B1 || A1 === B1) return;
  if (A1.staff_id === B1.staff_id) return toast('Pick a different person to swap with');
  mutate(() => {
    const sa = A1.staff_id, sb = B1.staff_id;
    const na = a.t === 'a' ? A1.timing_note : null, nb = b.t === 'a' ? B1.timing_note : null;
    A1.staff_id = sb; B1.staff_id = sa;
    if (a.t === 'a' && b.t === 'a') { A1.timing_note = nb; B1.timing_note = na }
  });
  toast(`Swapped ${staffName(A1.staff_id)} ⇄ ${staffName(B1.staff_id)}`);
}

$('gridScroll').addEventListener('click', e => {
  const chip = e.target.closest('.chip');
  if (chip && !S.editing) { setFind(S.find === chip.dataset.s ? null : chip.dataset.s); return }
  if (!S.editing) return;
  if (chip) {
    if (S.swapMode) {
      const sel = { t: chip.dataset.b != null ? 'b' : 'a', i: +(chip.dataset.b ?? chip.dataset.a) };
      if (!S.swapSel) { S.swapSel = sel; renderToolbar(); renderGrid() }
      else { const first = S.swapSel; S.swapSel = null; S.swapMode = false; doSwap(first, sel); bindSortables() }
      return;
    }
    return openChipMenu(chip);
  }
  const td = e.target.closest('td.cell');
  if (td && !S.swapMode) selectCell(td.dataset.k);
});
$('gridScroll').addEventListener('dblclick', e => {
  if (!S.editing || S.swapMode || e.target.closest('.chip')) return;
  const td = e.target.closest('td.cell'); if (td) { getSelection().removeAllRanges(); openPicker(td) }
});

/* ---- save / publish ---- */
const scheduleSave = debounce(saveNow, 900);
function renderSaveState() {
  const el = $('saveSt'); if (!el) return;
  const st = S.saveState;
  el.className = 'save-st' + (st === 'error' ? ' err' : '');
  el.innerHTML = st === 'saving' ? 'Saving…' : st === 'error' ? `Not saved <button class="btn sm" onclick="saveNow()">Retry</button>` : S.dirty ? 'Unsaved changes' : `${ICON.check} Saved`;
}
function draftPayload() { return { assignments: S.data.assignments.map(a => ({ weekday: a.weekday, post_id: a.post_id, staff_id: a.staff_id, timing_note: a.timing_note, sort: a.sort })), bench: S.data.bench.map(b => ({ weekday: b.weekday, staff_id: b.staff_id, reason: b.reason })) } }
async function saveNow() {
  if (!S.editing || !S.dirty) return true;
  const v = curVer(); S.saveState = 'saving'; renderSaveState();
  const payload = draftPayload();
  const snap = JSON.stringify(S.data);
  try { await API.saveDraft(v.id, payload); if (JSON.stringify(S.data) === snap) S.dirty = false; S.saveState = 'saved'; renderSaveState(); if (S.dirty) scheduleSave(); return true }
  catch (e) { S.saveState = 'error'; renderSaveState(); toast('Could not save draft: ' + errMsg(e), { err: true }); return false }
}
addEventListener('beforeunload', e => { if (S.editing && (S.dirty || S.saveState === 'saving')) { e.preventDefault(); e.returnValue = '' } });

async function startEdit() {
  if (isCombined(S.deptId)) return toast('Sample Collection is built from the Male and Female rosters. Edit one of those.', { ms: 5000 });
  if (!S.admin) return;
  let draft = S.versions.find(v => v.department_id === S.deptId && v.status === 'draft');
  if (!draft) {
    const base = curVer() || inForce(S.deptId);
    const latest = S.versions.filter(v => v.department_id === S.deptId && v.status === 'published').map(v => v.effective_from).sort().pop();
    const eff = nextSaturday(latest && latest > todayIso() ? latest : todayIso());
    try {
      draft = await API.createDraft(S.deptId, eff, base ? `Based on version from ${fmtDate(base.effective_from)}` : 'New roster');
      const src = base ? await versionData(base.id) : { assignments: [], bench: [] };
      await API.saveDraft(draft.id, clone(src), null, null);
      S.versions = await API.versions(); S.cache = {};
      toast(base ? `Draft created from the ${fmtDate(base.effective_from)} roster` : 'New draft created');
    } catch (e) { return toast('Could not create draft: ' + errMsg(e), { err: true }) }
  }
  await selectVersion(draft.id);
}
async function discardDraft() {
  if (!await confirmBox('Discard this draft?', '<p class="sub">All changes in this draft will be deleted. Published rosters are not affected.</p>', 'Discard draft', true)) return;
  try { await API.deleteVersion(S.verId); S.dirty = false; S.versions = await API.versions(); S.editing = false; const f = inForce(S.deptId); await selectVersion(f ? f.id : null); toast('Draft discarded') }
  catch (e) { toast('Could not discard: ' + errMsg(e), { err: true }) }
}
async function publish() {
  if (!await saveNow()) return;
  const v = curVer(), warn = A.list.filter(i => i.sev !== 'info'), dbl = A.list.filter(i => i.sev === 'info');
  const same = S.versions.find(x => x.department_id === S.deptId && x.status === 'published' && x.effective_from === v.effective_from);
  const html = `<div class="mh"><div><div class="eyebrow">${esc(dept().name)}</div><h2>Publish roster</h2></div></div>
    <div class="form">
      <label class="fld"><span>Effective from</span><input type="date" id="pEff" value="${v.effective_from}" required><span class="er" id="pEffEr"></span></label>
      <label class="fld"><span>Note (optional)</span><input type="text" id="pNote" value="${esc(v.note || '')}" maxlength="120" placeholder="e.g. Winter roster"></label>
    </div>
    ${warn.length ? `<div class="callout warn"><b>${warn.length} warning${warn.length > 1 ? 's' : ''} still open.</b> You can publish anyway, but please give a reason.<ul>${warn.slice(0, 6).map(i => `<li>${i.html}</li>`).join('')}${warn.length > 6 ? `<li>…and ${warn.length - 6} more</li>` : ''}</ul></div>
      <label class="fld"><span>Reason for publishing with warnings</span><textarea id="pReason" rows="2" maxlength="300" placeholder="e.g. Two staff on leave, covered by overtime"></textarea><span class="er" id="pReasonEr"></span></label>`
      : `<div class="callout info">${ICON.check} No coverage or balance warnings.</div>`}
    ${dbl.length ? `<p class="sub" style="margin-top:8px">${dbl.length} people have double duty (overtime) this week.</p>` : ''}
    <p class="sub" style="margin-top:8px" id="pSame">${same ? `A roster effective ${fmtDate(same.effective_from)} already exists; this one will be shown as the newer version.` : ''}</p>
    <p class="sub">Published versions older than 6 months are deleted automatically (the roster in force is always kept).</p>
    <div class="mf"><button class="btn" data-x>Cancel</button><button class="btn pri" data-ok>Publish</button></div>`;
  const r = await modal(html, {
    onOpen: b => {
      b.querySelector('[data-x]').onclick = () => closeModal(null);
      b.querySelector('[data-ok]').onclick = () => {
        const eff = b.querySelector('#pEff'), rs = b.querySelector('#pReason'); let ok = true;
        b.querySelector('#pEffEr').textContent = ''; eff.classList.remove('bad');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(eff.value)) { b.querySelector('#pEffEr').textContent = 'Choose a date'; eff.classList.add('bad'); ok = false }
        if (rs) { rs.classList.remove('bad'); b.querySelector('#pReasonEr').textContent = ''; if (rs.value.trim().length < 5) { rs.classList.add('bad'); b.querySelector('#pReasonEr').textContent = 'Please write a short reason (at least 5 characters)'; ok = false } }
        if (ok) closeModal({ eff: eff.value, reason: rs ? rs.value.trim() : null, note: b.querySelector('#pNote').value.trim() || null });
      };
    }
  });
  if (!r) return;
  try {
    const removed = await API.publish(v.id, r.eff, r.reason, warn.length, r.note);
    S.editing = false; S.dirty = false; S.undo = []; S.redo = []; S.swapMode = false; S.swapSel = null;
    S.versions = await API.versions(); S.cache = {};
    await selectVersion(v.id);
    toast(`Published · effective ${fmtDate(r.eff)}${removed ? ` · ${removed} old version${removed > 1 ? 's' : ''} removed` : ''}`);
  } catch (e) { toast('Could not publish: ' + errMsg(e), { err: true }) }
}

/* ====================================================================== navigation */
async function selectVersion(id) {
  closePop();
  if (S.editing && S.dirty) await saveNow();
  S.verId = id; S.sel = null; S.undo = []; S.redo = []; S.swapMode = false; S.swapSel = null; S.dirty = false; S.saveState = 'saved';
  const v = curVer();
  S.editing = !!(v && v.status === 'draft' && S.admin && !isCombined(S.deptId));
  if (v) { $('gridScroll').innerHTML = '<div class="sk"></div>'; S.data = clone(S.cache[id] || await API.version(id)); S.cache[id] = clone(S.data) }
  else S.data = { assignments: [], bench: [] };
  await refreshAnalysis();
  renderToolbar(); renderGrid(); renderSide(); renderPerson(); renderDay();
  if (S.tab === 'summary') renderSummary();
  const u = new URL(location); u.searchParams.set('dept', S.deptId || ''); history.replaceState(null, '', u);
}
async function selectDept(id) {
  if (S.editing && S.dirty) await saveNow();
  S.deptId = id; S.editing = false; S.focus = null; S.day = null; renderDay();
  const v = inForce(id) || deptVersions(id)[0];
  await selectVersion(v ? v.id : null);
}
$('depts').addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (b && b.dataset.d !== S.deptId) selectDept(b.dataset.d) });
$('ver').addEventListener('change', e => selectVersion(e.target.value));
$('editBtn').onclick = startEdit;
$('closeEditBtn').onclick = closeEdit;
/* Leave edit mode but keep the draft ("Continue editing" brings it back). */
async function closeEdit() {
  if (!await saveNow()) return;
  const f = inForce(S.deptId) || S.versions.find(v => v.department_id === S.deptId && v.status === 'published');
  S.editing = false;
  if (f) await selectVersion(f.id); else { renderToolbar(); renderGrid() }
  toast('Draft kept. Click “Continue editing” to carry on.');
}
$('discardBtn').onclick = discardDraft;
$('publishBtn').onclick = publish;
$('undoBtn').onclick = undo; $('redoBtn').onclick = redo;
$('swapBtn').onclick = () => { S.swapMode = !S.swapMode; S.swapSel = null; closePop(); renderToolbar(); renderGrid() };
$('issBadge').onclick = openChecks;

function showTab(t) {
  if (t === 'settings' && !S.admin) t = 'roster';
  S.tab = t;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('act', b.dataset.tab === t));
  ['roster', 'summary', 'staff', 'settings'].forEach(x => $('tab-' + x).hidden = x !== t);
  if (t === 'summary') renderSummary(); if (t === 'staff') renderStaff(); if (t === 'settings') renderSettings(); if (t === 'roster') fitPaper();
  if (location.hash.slice(1) !== t) history.replaceState(null, '', location.pathname + location.search + (t === 'roster' ? '' : '#' + t));
}
$('tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab) });

addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.key === 'Escape') { if ($('modal').classList.contains('s')) closeModal(null); else if (!$('pop').hidden) closePop(); else if (S.swapMode) { S.swapMode = false; S.swapSel = null; renderToolbar(); renderGrid() } else if (S.day != null && !typing) setDay(null); else if (S.find) setFind(null); else if (S.sel && !typing) selectCell(null); else if (S.focus && !typing) setFocus(null) }
  if (typing || $('modal').classList.contains('s')) return;
  if (S.editing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() }
  if (S.editing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo() }
  if (S.editing && S.sel && !e.ctrlKey && !e.metaKey && !e.altKey && $('pop').hidden) {
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (mv) { e.preventDefault(); return moveSel(...mv) }
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); const td = selTd(); if (td) openPicker(td); return }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return clearCell(S.sel) }
    if (/^[a-z]$/i.test(e.key) && e.key.toLowerCase() !== 's') { e.preventDefault(); const td = selTd(); if (td) openPicker(td, e.key); return }
  }
  if (S.editing && e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) $('swapBtn').click();
  if (e.key === '/' && S.tab === 'roster') { e.preventDefault(); $('find').focus() }
  if (S.day != null && !S.sel && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); return setDay((S.day + (e.key === 'ArrowRight' ? 1 : -1) + 7) % 7) }
  if (S.editing && !S.sel && /^Arrow/.test(e.key) && $('pop').hidden) { e.preventDefault(); moveSel(0, 0) }
  if (S.tab === 'roster' && /^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { const sh = shiftsOf(S.deptId).filter(x => postsOf(x.id).length), n = +e.key; if (n === 0) setFocus(null); else if (sh[n - 1]) setFocus(sh[n - 1].id) }
});

/* ====================================================================== summary */
/* ====================================================================== week data (Summary + Staff) */
/* Each person's week across the rosters in force (the one on screen for the current department).
   Views of the same roster (same printed title) are counted once. */
async function weekData(prefer) {
  const reps = groupReps(prefer), all = [], basis = [];
  for (const d of S.meta.departments) {
    if (!reps.has(d.id)) continue;
    const v = d.id === S.deptId && curVer() ? curVer() : inForce(d.id);
    if (!v) continue;
    const data = await versionData(v.id);
    basis.push({ d, v });
    data.assignments.forEach(a => all.push({ ...a, _dept: d.id })); data.bench.forEach(b => all.push({ ...b, _bench: 1, _dept: d.id }));
  }
  const W = new Map();
  for (const s of S.meta.staff) {
    const days = Array.from({ length: 7 }, () => ({ k: [], off: false, bench: false })), seen = new Set(), c = { M: 0, E: 0, N: 0, O: 0 };
    let duty = 0, off = new Set(), bench = new Set(), depts = new Set();
    all.filter(a => a.staff_id === s.id).forEach(a => {
      depts.add(a._dept);
      if (a._bench) { bench.add(a.weekday); days[a.weekday].bench = true; return }
      if (a.post_id == null) { off.add(a.weekday); days[a.weekday].off = true; return }
      const po = M.post.get(a.post_id); if (!po) return; const sh = M.shift.get(po.shift_id), key = a.weekday + '|' + sh.id;
      if (seen.has(key)) return; seen.add(key); duty++; c[cat(sh)]++; days[a.weekday].k.push({ cat: cat(sh), name: sh.name });
    });
    const target = Math.max(0, (s.duty_target ?? 6) - bench.size);
    W.set(s.id, { s, ...c, duty, target, diff: duty - target, off: off.size, bench: bench.size, days, depts, clash: days.some(x => x.off && x.k.length) });
  }
  return { W, basis };
}
const CATK = { M: 'm', E: 'e', N: 'n', O: 'o' };
const weekStrip = w => `<div class="wk7">${w.days.map((d, i) => {
  const t = d.k.length ? d.k.map(x => x.name).join(' + ') : d.bench ? 'Benched' : d.off ? 'Day off' : 'Not rostered';
  const cls = d.k.length ? (d.off ? 'clash' : '') : d.bench ? 'bench' : d.off ? 'off' : 'none';
  return `<span class="w1 ${cls}" title="${DAYS_LONG[i]}: ${esc(t)}${d.off && d.k.length ? ' (also Day off!)' : ''}">${d.k.length ? d.k.map(x => `<i class="k-${CATK[x.cat]}"></i>`).join('') : ''}<b>${DAYS[i][0]}</b></span>`;
}).join('')}</div>`;
const statusPill = w => w.clash ? '<span class="st clash">Clash</span>'
  : !w.duty && !w.off ? '<span class="st none">Not rostered</span>'
  : w.diff > 0 ? `<span class="st extra">+${w.diff} extra</span>`
  : w.diff < 0 ? `<span class="st short">${w.diff} short</span>`
  : !w.off && !w.bench ? '<span class="st nooff">No day off</span>'
  : '<span class="st ok">On target</span>';

/* ====================================================================== summary */
let sumSort = 'name';
async function renderSummary() {
  const sel = $('sumDept'), cur = sel.value || 'all';
  sel.innerHTML = '<option value="all">All departments</option>' + S.meta.departments.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
  sel.value = [...sel.options].some(o => o.value === cur) ? cur : 'all';
  $('sumSortSel').value = sumSort;
  const { W, basis } = await weekData(sel.value !== 'all' ? sel.value : null);
  const ids = new Set(sel.value === 'all' ? S.meta.departments.map(d => d.id) : [sel.value]);
  $('sumBasis').innerHTML = basis.filter(b => sel.value === 'all' || ids.has(b.d.id) || sameRoster(b.d, M.dept.get(sel.value))).map(b => `${esc(b.d.name)} · ${b.v.status === 'draft' ? 'draft' : 'from'} ${fmtDate(b.v.effective_from)}`).join('  ·  ') || 'No published rosters';
  let rows = [...W.values()].filter(w => [...deptsOfStaff(w.s.id)].some(x => ids.has(x)) || [...w.depts].some(x => ids.has(x)));
  const order = { name: (a, b) => a.s.display_name.localeCompare(b.s.display_name), duty: (a, b) => b.duty - a.duty, extra: (a, b) => b.diff - a.diff, short: (a, b) => a.diff - b.diff,
    issues: (a, b) => (b.clash - a.clash) || (Math.abs(b.diff) - Math.abs(a.diff)) };
  rows.sort((a, b) => order[sumSort](a, b) || a.s.display_name.localeCompare(b.s.display_name));
  const act = rows.filter(w => w.duty || w.off);
  const T = { duties: act.reduce((t, w) => t + w.duty, 0), on: act.filter(w => w.diff === 0 && !w.clash).length, extra: act.filter(w => w.diff > 0), short: act.filter(w => w.diff < 0), nooff: act.filter(w => !w.off && !w.bench).length, clash: act.filter(w => w.clash).length };
  const scale = Math.max(8, ...rows.map(w => Math.max(w.duty, w.target)));
  const tile = (lbl, val, sub, cls = '') => `<div class="stile ${cls}"><span>${lbl}</span><b>${val}</b><small>${sub}</small></div>`;
  $('sumBody').innerHTML = `<div class="stiles">
      ${tile('People rostered', act.length, `${T.duties} duties · ${(T.duties / Math.max(1, act.length)).toFixed(1)} each`)}
      ${tile('On target', T.on, `${Math.round(T.on / Math.max(1, act.length) * 100)}% of people`, 'ok')}
      ${tile('Extra duty', T.extra.length, T.extra.length ? `+${T.extra.reduce((t, w) => t + w.diff, 0)} duties in total` : 'nobody over target', T.extra.length ? 'extra' : '')}
      ${tile('Below target', T.short.length, T.short.length ? `${T.short.reduce((t, w) => t + w.diff, 0)} duties in total` : 'nobody under target', T.short.length ? 'short' : '')}
      ${tile('Clashes', T.clash, T.clash ? 'on duty on a day off' : 'no clashes', T.clash ? 'clash' : '')}
      ${tile('No day off', T.nooff, T.nooff ? 'working all 7 days' : 'everyone gets a day off', T.nooff ? 'short' : '')}
    </div>
    <div class="slegend"><span><i class="k-m"></i>Morning</span><span><i class="k-e"></i>Evening</span><span><i class="k-n"></i>Night</span><span><i class="k-o"></i>Other</span><span><i class="lg-off"></i>Day off</span><span><i class="lg-tgt"></i>Target</span></div>
    <div class="slist">${rows.length ? rows.map(w => {
      const seg = (k, n) => n ? `<i class="k-${k}" style="width:${n / scale * 100}%" title="${n} ${{ m: 'Morning', e: 'Evening', n: 'Night', o: 'Other' }[k]}">${n}</i>` : '';
      return `<div class="srow${w.s.active ? '' : ' inact'}" data-s="${w.s.id}">
        <div class="sname">${avatar(w.s.id, w.s.display_name)}<div><b>${esc(w.s.display_name)}</b><small>${[...deptsOfStaff(w.s.id)].map(x => esc(M.dept.get(x)?.name || '')).join(' · ') || '—'}</small></div></div>
        ${weekStrip(w)}
        <div class="sbar"><div class="strack">${seg('m', w.M)}${seg('e', w.E)}${seg('n', w.N)}${seg('o', w.O)}<span class="stgt" style="left:${w.target / scale * 100}%" title="Target ${w.target}"></span></div><span class="snum"><b>${w.duty}</b>/${w.target}</span></div>
        <div class="soff">${w.off ? `${w.off} off` : '<em>no off</em>'}${w.bench ? ` · ${w.bench} bench` : ''}</div>
        ${statusPill(w)}
      </div>`;
    }).join('') : '<div class="empty">No staff</div>'}</div>`;
}
$('sumDept').onchange = renderSummary;
$('sumSortSel').onchange = e => { sumSort = e.target.value; renderSummary() };
$('sumBody').addEventListener('click', e => { const r = e.target.closest('.srow'); if (!r) return; showTab('roster'); setFind(r.dataset.s) });
$('sumPrint').onclick = () => printAs('p-summary');

/* ====================================================================== staff */
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const SI = {
  phone: '<svg viewBox="0 0 24 24"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
  id: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2.5"/><path d="M14 10h4M14 14h3"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 10h18M8 2v4M16 2v4"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
};
function staffDetails(s) {
  const f = [
    s.mobile && `<div>${SI.phone}<dd><a href="tel:${esc(s.mobile.replace(/[^\d+]/g, ''))}">${esc(s.mobile)}</a></dd></div>`,
    s.emp_id && `<div>${SI.id}<dd>Emp ID ${esc(s.emp_id)}</dd></div>`,
    s.joining_date && `<div>${SI.cal}<dd>Joined ${fmtDate(s.joining_date)}</dd></div>`,
    s.default_timing && `<div>${SI.clock}<dd>${esc(s.default_timing)}</dd></div>`,
  ].filter(Boolean);
  if (f.length) return `<dl>${f.join('')}</dl>`;
  return S.admin ? `<button class="adddet" data-edit="${s.id}">+ Add mobile, Emp ID, joining date</button>` : '';
}
let staffSeq = 0;
async function renderStaff() {
  const seq = ++staffSeq;
  const sel = $('staffDept'), cur = sel.value || 'all';
  sel.innerHTML = '<option value="all">All departments</option>' + S.meta.departments.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('') + '<option value="inactive">Inactive</option>';
  sel.value = [...sel.options].some(o => o.value === cur) ? cur : 'all';
  const f = $('staffFind').value.trim().toLowerCase();
  const list = S.meta.staff.filter(s => {
    if (sel.value === 'inactive') { if (s.active) return false } else if (sel.value !== 'all' && !deptsOfStaff(s.id).has(sel.value)) return false;
    return !f || [s.display_name, s.full_name, s.emp_id, s.mobile, s.blood_group].some(x => String(x || '').toLowerCase().includes(f));
  }).sort((a, b) => a.display_name.localeCompare(b.display_name));
  $('staffCount').textContent = `${list.length} of ${S.meta.staff.length} staff · ${S.meta.staff.filter(s => s.active).length} active`;
  const { W } = await weekData();
  if (seq !== staffSeq) return;
  const tel = m => m ? `<a href="tel:${esc(m.replace(/[^\d+]/g, ''))}">${esc(m)}</a>` : '<span class="nil">No mobile</span>';
  const card = s => {
    const w = W.get(s.id);
    return `<article class="scard${s.active ? '' : ' inact'}">
      <header>${avatar(s.id, s.display_name)}<div class="sn"><b>${esc(s.display_name)}</b>${s.full_name && s.full_name !== s.display_name ? `<small>${esc(s.full_name)}</small>` : ''}</div>
        ${s.blood_group ? `<span class="blood" title="Blood group">${esc(s.blood_group)}</span>` : ''}${S.admin ? `<button class="btn ic sm" data-edit="${s.id}" title="Edit">${SI.edit}</button>` : ''}</header>
      <div class="sdepts">${[...deptsOfStaff(s.id)].map(x => `<span>${esc(M.dept.get(x)?.name || '')}</span>`).join('') || '<span class="nil">No department</span>'}${s.active ? '' : '<span class="tag inact">inactive</span>'}</div>
      ${staffDetails(s)}
      <footer><span class="lbl">This week</span>${w ? weekStrip(w) : ''}<span class="snum"><b>${w ? w.duty : 0}</b>/${s.duty_target ?? 6}</span></footer>
    </article>`;
  };
  $('staffGrid').innerHTML = list.length ? staffSections(list).map(({ d, list: L }) => `<section class="ssec"><h3>${esc(d.name)} <span>${L.length}</span>${d.id && !isRosterDept(d) ? '<em>staff group</em>' : ''}</h3><div class="sgrid">${L.map(card).join('')}</div></section>`).join('') : '<div class="empty">No staff match.</div>';
}
$('staffFind').oninput = renderStaff; $('staffDept').onchange = renderStaff;
$('staffGrid').addEventListener('click', e => { const b = e.target.closest('[data-edit]'); if (b) editStaff(M.staff.get(b.dataset.edit)) });
$('addStaff').onclick = () => editStaff(null);

async function editStaff(s) {
  const isNew = !s; s = s || { display_name: '', duty_target: 6, active: true };
  const myD = isNew ? new Set(S.deptId ? [S.deptId] : []) : deptsOfStaff(s.id);
  const html = `<div class="mh"><div><div class="eyebrow">${isNew ? 'New staff member' : 'Edit staff'}</div><h2>${esc(s.display_name || 'Add staff')}</h2></div><button class="btn ic" data-x>${ICON.x}</button></div>
  <form class="form" id="sf" novalidate>
    <label class="fld"><span>Display name *</span><input type="text" name="display_name" value="${esc(s.display_name)}" maxlength="30" autofocus placeholder="As shown on the roster"><span class="er"></span></label>
    <label class="fld"><span>Full name</span><input type="text" name="full_name" value="${esc(s.full_name || '')}" maxlength="80"><span class="er"></span></label>
    <label class="fld"><span>Employee ID</span><input type="text" name="emp_id" value="${esc(s.emp_id || '')}" maxlength="20"><span class="er"></span></label>
    <label class="fld"><span>Mobile</span><input type="tel" name="mobile" value="${esc(s.mobile || '')}" maxlength="16" placeholder="01XXXXXXXXX"><span class="er"></span></label>
    <label class="fld"><span>Blood group</span><select name="blood_group"><option value="">—</option>${BLOOD.map(b => `<option ${s.blood_group === b ? 'selected' : ''}>${b}</option>`).join('')}</select><span class="er"></span></label>
    <label class="fld"><span>Joining date</span><input type="date" name="joining_date" value="${esc(s.joining_date || '')}" max="${todayIso()}"><span class="er"></span></label>
    <label class="fld"><span>Usual hours (optional)</span><input type="text" name="default_timing" value="${esc(s.default_timing || '')}" maxlength="40" placeholder="e.g. 3 pm – 11 pm"><span class="hint">Pre-filled as a timing note when assigned.</span><span class="er"></span></label>
    <label class="fld"><span>Duties per week</span><input type="number" name="duty_target" value="${s.duty_target ?? 6}" min="0" max="14"><span class="hint">Normally 6 (+1 day off).</span><span class="er"></span></label>
    <div class="fld full"><span>Departments *</span><div class="checks">${S.meta.departments.map(d => `<label><input type="checkbox" name="dept" value="${d.id}" ${myD.has(d.id) ? 'checked' : ''}>${esc(d.name)}</label>`).join('')}</div><span class="er" id="deptEr"></span></div>
    <label class="fld full" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> <span>Active (shown in the staff list when editing rosters)</span></label>
  </form>
  <div class="mf">${isNew ? '' : '<button class="btn dan" data-del style="margin-right:auto">Delete</button>'}<button class="btn" data-x>Cancel</button><button class="btn pri" data-ok>${isNew ? 'Add staff' : 'Save'}</button></div>`;
  const r = await modal(html, {
    onOpen: b => {
      b.querySelectorAll('[data-x]').forEach(x => x.onclick = () => closeModal(null));
      const del = b.querySelector('[data-del]'); if (del) del.onclick = () => closeModal({ del: true });
      b.querySelector('[data-ok]').onclick = () => {
        const f = b.querySelector('#sf'), g = n => f.elements[n], val = n => g(n).value.trim();
        f.querySelectorAll('.er').forEach(e => e.textContent = ''); f.querySelectorAll('.bad').forEach(e => e.classList.remove('bad'));
        const bad = (n, m) => { const el = n === 'dept' ? b.querySelector('#deptEr') : g(n).parentElement.querySelector('.er'); el.textContent = m; if (n !== 'dept') g(n).classList.add('bad'); ok = false };
        let ok = true;
        const dn = val('display_name').replace(/\s+/g, ' ');
        if (!dn) bad('display_name', 'Required');
        else if (S.meta.staff.some(x => x.id !== s.id && x.display_name.toLowerCase() === dn.toLowerCase())) bad('display_name', 'Another staff member already uses this name');
        else if (/[,()]/.test(dn)) bad('display_name', 'Commas and brackets are not allowed');
        const mob = val('mobile').replace(/[\s-]/g, '');
        if (mob && !/^(\+?880)?01[3-9]\d{8}$/.test(mob)) bad('mobile', 'Use a Bangladeshi mobile number, e.g. 01712345678');
        const eid = val('emp_id');
        if (eid && S.meta.staff.some(x => x.id !== s.id && (x.emp_id || '').toLowerCase() === eid.toLowerCase())) bad('emp_id', 'This Employee ID is already used');
        const jd = val('joining_date'); if (jd && jd > todayIso()) bad('joining_date', 'Cannot be in the future');
        const dt = +val('duty_target'); if (!Number.isInteger(dt) || dt < 0 || dt > 14) bad('duty_target', '0 – 14');
        const depts = [...f.querySelectorAll('input[name=dept]:checked')].map(x => x.value);
        if (!depts.length) bad('dept', 'Choose at least one department');
        if (!ok) { const first = f.querySelector('.bad'); first && first.focus(); return }
        closeModal({ row: { ...(isNew ? {} : { id: s.id }), display_name: dn, full_name: val('full_name') || null, emp_id: eid || null, mobile: mob || null, blood_group: val('blood_group') || null, joining_date: jd || null, default_timing: val('default_timing') || null, duty_target: dt, active: g('active').checked }, depts });
      };
    }
  });
  if (!r) return;
  try {
    if (r.del) {
      const n = await API.count('roster_assignments', { staff_id: s.id });
      if (!await confirmBox(`Delete ${s.display_name}?`, `<p class="sub">${n ? `They appear ${n} time${n > 1 ? 's' : ''} in saved rosters, and will be removed from all of them, including published history. <b>Marking them inactive is usually better.</b>` : 'They are not on any roster.'}</p>`, 'Delete', true)) return;
      await API.remove('roster_staff', { id: s.id }); toast('Staff deleted');
    } else {
      const id = r.row.id || uuid(); r.row.id = id;
      await API.upsert('roster_staff', r.row);
      const had = isNew ? new Set() : deptsOfStaff(id);
      for (const d of r.depts) if (!had.has(d)) await API.upsert('roster_staff_departments', { staff_id: id, department_id: d }, 'staff_id,department_id');
      for (const d of had) if (!r.depts.includes(d)) await API.remove('roster_staff_departments', { staff_id: id, department_id: d });
      toast(isNew ? `${r.row.display_name} added` : 'Saved');
    }
    await reloadMeta();
  } catch (e) { toast('Could not save: ' + errMsg(e), { err: true }) }
}
async function reloadMeta() { S.meta = await API.meta(); index(); S.cache = {}; await refreshAnalysis(); renderToolbar(); renderGrid(); renderSide(); renderPerson(); if (S.tab === 'staff') renderStaff(); if (S.tab === 'settings') renderSettings(); if (S.tab === 'summary') renderSummary() }

/* ====================================================================== settings (admin) */
const TBL = { d: 'roster_departments', s: 'roster_shifts', p: 'roster_posts', g: 'roster_signatories', org: 'roster_org', o: 'roster_org' };
const rowsOf = t => ({ d: S.meta.departments, s: S.meta.shifts, p: S.meta.posts, g: S.meta.signatories, o: [S.meta.org || { id: 1, hospital_name: HOSPITAL.name, address: HOSPITAL.address }] })[t];
function renderSettings() {
  if (!S.admin) return;
  const inp = (t, r, f, attrs = '') => `<input ${attrs} data-t="${t}" data-id="${r.id}" data-f="${f}" value="${esc(r[f] ?? '')}">`;
  const mv = (t, r) => `<span class="mv"><button class="btn sm ic" title="Move up" data-mv="${t}|${r.id}|-1">${ICON.up}</button><button class="btn sm ic" title="Move down" data-mv="${t}|${r.id}|1">${ICON.down}</button></span>`;
  const del = (t, r, what) => `<button class="btn sm ic dan" title="Delete ${what}" data-del="${t}|${r.id}">${ICON.trash}</button>`;
  const o = rowsOf('o')[0];
  $('settings').innerHTML = `<div class="card dept-card"><h3>Hospital</h3><div class="sub">Printed at the top of every roster. You can also edit it directly on the roster while editing.</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px"><label class="fld" style="flex:2;min-width:240px"><span>Hospital name</span>${inp('o', o, 'hospital_name', 'type="text" maxlength="80"')}</label>
      <label class="fld" style="flex:1;min-width:200px"><span>Address</span>${inp('o', o, 'address', 'type="text" maxlength="120"')}</label></div></div>` + S.meta.departments.map(d => `
    <div class="card dept-card">
      <div class="row" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">
        <label class="fld" style="flex:1;min-width:180px"><span>Department name</span>${inp('d', d, 'name', 'type="text" maxlength="40"')}</label>
        <label class="fld" style="flex:2;min-width:220px"><span>Title printed on the roster</span>${inp('d', d, 'title', 'type="text" maxlength="80"')}</label>
        ${mv('d', d)}${del('d', d, 'department')}
      </div>
      <h3 style="margin-top:16px">Shifts &amp; posts <span class="mini">· min/max = staff needed per post each day</span></h3>
      ${isRosterDept(d) ? '' : '<div class="callout info">Staff group only: no roster tab. Add a shift to give it its own roster.</div>'}
      ${shiftsOf(d.id).map(s => `<div class="shift-box">
        <div class="shift-row" style="background:${esc(s.color)}40;--sc:${esc(s.color)}">
          <input type="color" data-t="s" data-id="${s.id}" data-f="color" value="${esc(s.color)}" title="Colour">
          ${inp('s', s, 'name', 'type="text" class="w-name" maxlength="30" placeholder="Shift name" aria-label="Shift name"')}
          ${inp('s', s, 'time_label', 'type="text" class="w-time" maxlength="30" placeholder="7 am – 3 pm" aria-label="Shift time"')}
          ${mv('s', s)}<button class="btn sm" data-add="p|${s.id}">${ICON.plus}Post</button>${del('s', s, 'shift')}
        </div>
        ${postsOf(s.id).map(p => `<div class="post-row">
          ${inp('p', p, 'name', 'type="text" class="w-name" maxlength="50" placeholder="Post name" aria-label="Post name"')}
          <span class="mini">min</span>${inp('p', p, 'min_staff', 'type="number" class="w-num" min="0" max="20" aria-label="Minimum staff"')}
          <span class="mini">max</span>${inp('p', p, 'max_staff', 'type="number" class="w-num" min="0" max="20" aria-label="Maximum staff"')}
          ${mv('p', p)}${del('p', p, 'post')}
        </div>`).join('') || '<div class="post-row mini">No posts yet</div>'}
      </div>`).join('')}
      <button class="btn sm" style="margin-top:10px" data-add="s|${d.id}">${ICON.plus}Add shift</button>
      <h3 style="margin-top:18px">Signatories <span class="mini">· printed at the bottom</span></h3>
      ${S.meta.signatories.filter(g => g.department_id === d.id).sort(by('sort')).map(g => `<div class="post-row" style="padding-left:12px">
        ${inp('g', g, 'name', 'type="text" class="w-name" maxlength="60" placeholder="Name"')}${inp('g', g, 'designation', 'type="text" class="w-name" maxlength="90" placeholder="Designation"')}${mv('g', g)}${del('g', g, 'signatory')}</div>`).join('')}
      <button class="btn sm" style="margin-top:8px" data-add="g|${d.id}">${ICON.plus}Add signatory</button>
    </div>`).join('') + `
    <div class="card dept-card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1"><h3>Add a department</h3><div class="sub">e.g. Radiology, Pharmacy. It gets its own roster.</div></div><button class="btn pri" data-add="d|">${ICON.plus}Add department</button></div></div>
    <div class="card dept-card"><h3>Import from Excel</h3><div class="sub" style="margin-bottom:10px">Load a roster tab from an Aurora_Roster .xlsx file (e.g. "Final Lab"). It becomes a <b>draft</b> you can check before publishing. Columns are matched to the posts above, left to right, with the last column as Day off.</div>
      <label class="drop" id="drop"><input type="file" accept=".xlsx" id="xlsIn" hidden>Drop an .xlsx file here or <b>click to choose</b></label></div>
    ${splitMissing() ? `<div class="card dept-card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1"><h3>Male &amp; Female collection rosters</h3><div class="sub">Adds two tabs, Male Collection and Female Collection, with the 01 Dec 2026 rosters. The combined Sample Collection roster is not changed.</div></div><button class="btn pri" onclick="setupSplitRosters(this)">${ICON.plus}Add them now</button></div></div>` : ''}
    ${DEMO ? '<div class="card dept-card"><h3>Demo data</h3><button class="btn dan" onclick="API.reset();location.reload()">Reset demo data</button></div>' : ''}`;
  const drop = $('drop'), fin = $('xlsIn');
  fin.onchange = () => fin.files[0] && importXlsx(fin.files[0]);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('ov') }; drop.ondragleave = () => drop.classList.remove('ov');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('ov'); const f = e.dataTransfer.files[0]; f && importXlsx(f) };
}
$('settings').addEventListener('change', async e => {
  const el = e.target.closest('[data-t]'); if (!el) return;
  const t = el.dataset.t, row = { ...rowsOf(t).find(r => String(r.id) === el.dataset.id) }, f = el.dataset.f;
  let v = el.type === 'number' ? +el.value : el.value.trim();
  el.classList.remove('bad');
  if ((f === 'name' || f === 'hospital_name') && !v) { el.classList.add('bad'); return toast('Name is required', { err: true }) }
  if (el.type === 'number' && (!Number.isInteger(v) || v < 0 || v > 20)) { el.classList.add('bad'); return toast('Use a whole number 0–20', { err: true }) }
  row[f] = v === '' ? null : v;
  if (t === 'p' && row.min_staff > row.max_staff) { el.classList.add('bad'); return toast('Minimum cannot be more than maximum', { err: true }) }
  try { await API.upsert(TBL[t], row); toast('Saved'); await reloadMeta() } catch (er) { toast('Could not save: ' + errMsg(er), { err: true }) }
});
$('settings').addEventListener('click', e => {
  const b = e.target.closest('[data-mv],[data-del],[data-add]'); if (!b) return;
  if (b.dataset.mv) { const [t, id, dir] = b.dataset.mv.split('|'); metaOp('mv', t, id, dir) }
  else if (b.dataset.del) { const [t, id] = b.dataset.del.split('|'); metaOp('del', t, id) }
  else { const [t, parent] = b.dataset.add.split('|'); metaOp('add', t, parent) }
});
/* Add / delete / reorder departments, shifts, posts and signatories (Settings tab and the sheet itself). */
async function metaOp(kind, t, id, dir) {
  try {
    if (kind === 'mv') {
      const r = rowsOf(t).find(x => x.id === id);
      const sib = rowsOf(t).filter(x => t === 'd' || (t === 's' || t === 'g' ? x.department_id === r.department_id : x.shift_id === r.shift_id)).sort(by('sort'));
      const i = sib.indexOf(r), j = i + +dir; if (j < 0 || j >= sib.length) return;
      [sib[i], sib[j]] = [sib[j], sib[i]];
      await API.upsert(TBL[t], sib.map((x, k) => ({ ...x, sort: k })));
    }
    if (kind === 'del') {
      const r = rowsOf(t).find(x => x.id === id);
      let body = '<p class="sub">This cannot be undone.</p>';
      if (t === 'p') { const n = await API.count('roster_assignments', { post_id: id }); if (n) body = `<div class="callout warn">${n} assignment${n > 1 ? 's' : ''} in saved rosters (including published history) use this post and will be removed.</div>` }
      if (t === 's') body = `<div class="callout warn">All posts in this shift, and their assignments in every saved roster, will be removed.</div>`;
      if (t === 'd') body = `<div class="callout err">The department, its shifts, posts and <b>all its roster versions</b> will be deleted. Staff are kept.</div>`;
      if (t === 'g') body = '<p class="sub">The signatory is removed from this department’s printout.</p>';
      if (!await confirmBox(`Delete ${r.name || 'this item'}?`, body, 'Delete', true)) return;
      await API.remove(TBL[t], { id });
      if (t === 'd' && S.deptId === id) S.deptId = null;
    }
    if (kind === 'add') {
      const parent = id;
      const next = l => l.reduce((m, x) => Math.max(m, x.sort ?? 0), -1) + 1;
      if (t === 'd') {
        const d = { id: uuid(), name: 'New department', title: 'Duty Roster', sort: next(S.meta.departments) };
        await API.upsert(TBL.d, d);
        const sh = { id: uuid(), department_id: d.id, name: 'Morning', time_label: '8 am – 3 pm', color: '#E2FFED', sort: 0 };
        await API.upsert(TBL.s, sh); await API.upsert(TBL.p, { id: uuid(), shift_id: sh.id, name: 'General', min_staff: 1, max_staff: 3, sort: 0 });
      }
      if (t === 's') { const sh = { id: uuid(), department_id: parent, name: 'New shift', time_label: '', color: '#F1F5F9', sort: next(shiftsOf(parent)) }; await API.upsert(TBL.s, sh); await API.upsert(TBL.p, { id: uuid(), shift_id: sh.id, name: 'General', min_staff: 1, max_staff: 3, sort: 0 }) }
      if (t === 'p') await API.upsert(TBL.p, { id: uuid(), shift_id: parent, name: 'New post', min_staff: 1, max_staff: 3, sort: next(postsOf(parent)) });
      if (t === 'g') await API.upsert(TBL.g, { id: uuid(), department_id: parent, name: 'New signatory', designation: '', sort: next(S.meta.signatories.filter(g => g.department_id === parent)) });
    }
    await reloadMeta();
    if (!S.deptId && S.meta.departments[0]) { S.versions = await API.versions(); await selectDept(S.meta.departments[0].id) }
  } catch (er) { toast('Could not save: ' + errMsg(er), { err: true }) }
}

/* ====================================================================== Excel import / export */
let excelP = null;
const loadExcel = () => excelP || (excelP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/exceljs.min.js'; s.onload = res; s.onerror = () => { excelP = null; rej(new Error('Could not load the Excel library')) }; document.head.appendChild(s) }));
function normTime(t) {
  const ts = [...t.matchAll(/(\d{1,2})(?:[.:](\d{2}))?\s*(am|pm)?/gi)];
  if (ts.length !== 2) return t.trim();
  let [a, b] = ts.map(m => [m[1], m[2], (m[3] || '').toLowerCase()]);
  if (!a[2] && b[2]) a[2] = b[2];
  const f = ([h, m, ap]) => h + (m && m !== '00' ? ':' + m : '') + (ap ? ' ' + ap : '');
  return f(a) + ' – ' + f(b);
}
function parseCellText(v) {
  const out = [];
  for (let tok of String(v || '').split(/[,\n+]/)) {
    tok = tok.trim(); if (!tok || /^day\s*off$/i.test(tok) || /^[.\s]+$/.test(tok)) continue;
    let m = tok.match(/^\((.*)\)$/); if (m && out.length) { out[out.length - 1].note = normTime(m[1]); continue }
    m = tok.match(/^(.*?)\s*\((.*)\)$/);
    out.push({ name: (m ? m[1] : tok).replace(/\s+/g, ' ').trim(), note: m ? normTime(m[2]) : null });
  }
  return out;
}
const cellText = c => { const v = c.value; if (v == null) return ''; if (v.richText) return v.richText.map(r => r.text).join(''); if (v instanceof Date) return v; if (typeof v === 'object' && 'result' in v) return v.result ?? ''; return c.text ?? String(v) };
function matchStaff(name) {
  const n = name.toLowerCase(), all = S.meta.staff;
  return all.find(s => s.display_name.toLowerCase() === n) || (() => { const c = all.filter(s => s.display_name.toLowerCase().startsWith(n + ' ') || n.startsWith(s.display_name.toLowerCase() + ' ')); return c.length === 1 ? c[0] : null })();
}
async function importXlsx(file) {
  if (!/\.xlsx$/i.test(file.name)) return toast('Please choose an .xlsx file', { err: true });
  if (file.size > 15e6) return toast('File is too large (max 15 MB)', { err: true });
  let wb;
  try { await loadExcel(); wb = new ExcelJS.Workbook(); await wb.xlsx.load(await file.arrayBuffer()) } catch (e) { return toast('Could not read the file: ' + errMsg(e), { err: true }) }
  const sheets = wb.worksheets.filter(ws => { let n = 0; ws.eachRow(r => { if (/^(sat|sun|mon|tue|wed|thu|fri)/i.test(String(cellText(r.getCell(1))).trim())) n++ }); return n >= 7 });
  if (!sheets.length) return toast('No roster tab found (need a Day column with Sat … Fri)', { err: true });
  const guess = d => sheets.find(ws => ws.state !== 'hidden' && new RegExp(d.name.split(' ').pop().slice(0, 4), 'i').test(ws.name)) || sheets[0];
  const parse = (ws, deptId) => {
    const cols = columns(deptId), rows = [];
    ws.eachRow((r, i) => { if (/^(sat|sun|mon|tue|wed|thu|fri)/i.test(String(cellText(r.getCell(1))).trim())) rows.push(i) });
    let eff = null; ws.eachRow(r => r.eachCell(c => { if (!eff && c.value instanceof Date) eff = isoOf(new Date(c.value.getUTCFullYear(), c.value.getUTCMonth(), c.value.getUTCDate())) }));
    const asg = [], unknown = new Map(); let found = 0;
    rows.slice(0, 7).forEach((ri, wd) => {
      [...cols.map(c => c.post.id), null].forEach((pid, ci) => {
        parseCellText(cellText(ws.getRow(ri).getCell(2 + ci))).forEach((p, k) => {
          found++; const s = matchStaff(p.name);
          if (!s) unknown.set(p.name.toLowerCase(), p.name);
          asg.push({ weekday: wd, post_id: pid, name: p.name, staff_id: s && s.id, timing_note: p.note, sort: k });
        });
      });
    });
    // a post column containing only "Day off" means its usual person is off that day
    cols.forEach((c, ci) => {
      const cnt = new Map();
      asg.filter(a => a.post_id === c.post.id).forEach(a => cnt.set(a.name.toLowerCase(), [(cnt.get(a.name.toLowerCase()) || [0])[0] + 1, a]));
      const top = [...cnt.values()].sort((x, y) => y[0] - x[0])[0];
      rows.slice(0, 7).forEach((ri, wd) => {
        if (top && /^\s*day\s*off\s*$/i.test(String(cellText(ws.getRow(ri).getCell(2 + ci))))) asg.push({ ...top[1], weekday: wd, post_id: null, timing_note: null, sort: 99 });
      });
    });
    const headers = cols.map((c, ci) => { let h = ''; for (let r = rows[0] - 1; r >= Math.max(1, rows[0] - 3); r--) { const t = String(cellText(ws.getRow(r).getCell(2 + ci)) || '').trim(); if (t) { h = t; break } } return { post: c.post.name, sheet: h } });
    return { asg, unknown: [...unknown.values()], eff, found, headers };
  };
  const html = `<div class="mh"><div><div class="eyebrow">Import from ${esc(file.name)}</div><h2>Import roster tab</h2></div><button class="btn ic" data-x>${ICON.x}</button></div>
    <div class="form"><label class="fld"><span>Sheet</span><select id="imS">${sheets.map((ws, i) => `<option value="${i}">${esc(ws.name)}${ws.state === 'hidden' ? ' (hidden)' : ''}</option>`).join('')}</select></label>
    <label class="fld"><span>Into department</span><select id="imD">${S.meta.departments.map(d => `<option value="${d.id}" ${d.id === S.deptId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label></div>
    <div id="imP" style="margin-top:12px"></div>
    <div class="mf"><button class="btn" data-x>Cancel</button><button class="btn pri" data-ok>Import as draft</button></div>`;
  let parsed = null;
  const r = await modal(html, {
    wide: true, onOpen: b => {
      b.querySelectorAll('[data-x]').forEach(x => x.onclick = () => closeModal(null));
      const sS = b.querySelector('#imS'), sD = b.querySelector('#imD');
      sS.value = sheets.indexOf(guess(M.dept.get(sD.value)));
      const prev = () => {
        parsed = parse(sheets[+sS.value], sD.value);
        const mism = parsed.headers.filter(h => h.sheet && !h.sheet.toLowerCase().replace(/\W/g, '').includes(h.post.toLowerCase().replace(/\W/g, '').slice(0, 5)));
        b.querySelector('#imP').innerHTML = `<p class="sub">${parsed.found} names found · effective date in sheet: <b>${parsed.eff ? fmtDate(parsed.eff) : 'not found'}</b></p>
          <table class="tb" style="margin-top:8px"><thead><tr><th>Column in sheet</th><th>→ Post</th></tr></thead><tbody>${parsed.headers.map(h => `<tr><td>${esc(h.sheet.replace(/\s+/g, ' ') || '—')}</td><td>${esc(h.post)}</td></tr>`).join('')}<tr><td><i>last column</i></td><td>Day off</td></tr></tbody></table>
          ${mism.length ? `<div class="callout warn">Some column headers look different from the post names. Check the mapping above.</div>` : ''}
          ${parsed.unknown.length ? `<div class="callout info"><b>${parsed.unknown.length} new name${parsed.unknown.length > 1 ? 's' : ''}</b> will be added as staff in this department: ${parsed.unknown.map(esc).join(', ')}</div>` : '<div class="callout info">All names match existing staff.</div>'}
          ${S.versions.some(v => v.department_id === sD.value && v.status === 'draft') ? '<div class="callout warn">This department already has a draft. It will be <b>replaced</b> by the import.</div>' : ''}`;
      };
      sS.onchange = prev; sD.onchange = prev; prev();
      b.querySelector('[data-ok]').onclick = () => closeModal({ deptId: sD.value });
    }
  });
  if (!r || !parsed) return;
  try {
    const nameMap = new Map();
    for (const n of parsed.unknown) {
      const s = { id: uuid(), display_name: n.charAt(0).toUpperCase() + n.slice(1), duty_target: 6, active: true };
      await API.upsert('roster_staff', s); await API.upsert('roster_staff_departments', { staff_id: s.id, department_id: r.deptId }, 'staff_id,department_id');
      nameMap.set(n.toLowerCase(), s.id);
    }
    const asg = parsed.asg.map(a => ({ weekday: a.weekday, post_id: a.post_id, staff_id: a.staff_id || nameMap.get(a.name.toLowerCase()), timing_note: a.timing_note, sort: a.sort }));
    for (const a of asg) if (!deptsOfStaff(a.staff_id).has(r.deptId) && !nameMap.has(a.staff_id)) { await API.upsert('roster_staff_departments', { staff_id: a.staff_id, department_id: r.deptId }, 'staff_id,department_id'); M.staffDepts.set(a.staff_id, new Set([...deptsOfStaff(a.staff_id), r.deptId])) }
    const old = S.versions.find(v => v.department_id === r.deptId && v.status === 'draft');
    if (old) await API.deleteVersion(old.id);
    const v = await API.createDraft(r.deptId, parsed.eff || nextSaturday(todayIso()), `Imported from ${file.name}`);
    await API.saveDraft(v.id, { assignments: asg, bench: [] });
    S.meta = await API.meta(); index(); S.versions = await API.versions(); S.cache = {};
    S.deptId = r.deptId; showTab('roster'); await selectVersion(v.id);
    toast(`Imported ${asg.length} assignments as a draft. Check it, then publish.`);
  } catch (e) { toast('Import failed: ' + errMsg(e), { err: true }) }
}

async function exportXlsx() {
  const d = dept(), v = curVer(); if (!d || !v) return toast('Nothing to export');
  try { await loadExcel() } catch (e) { return toast(errMsg(e), { err: true }) }
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet((d.name).slice(0, 28), { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: .3, right: .3, top: .3, bottom: .3, header: 0, footer: 0 } } });
  const cols = columns(d.id), shifts = shiftsOf(d.id).filter(s => postsOf(s.id).length), N = cols.length + 2, bench = S.data.bench.length > 0, NC = N + (bench ? 1 : 0);
  const thin = { style: 'thin', color: { argb: 'FF555555' } }, B = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = hex => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + String(hex || '#FFFFFF').replace('#', '').toUpperCase() } });
  ws.columns = [{ width: 9 }, ...cols.map(() => ({ width: 17 })), { width: 18 }, ...(bench ? [{ width: 16 }] : [])];
  const title = (r, text, size, bold = true) => { ws.mergeCells(r, 1, r, NC); const c = ws.getCell(r, 1); c.value = text; c.font = { size, bold }; c.alignment = { horizontal: 'center' } };
  title(1, ORG().name, 16); title(2, ORG().address, 10, false); title(3, d.title || d.name, 13);
  ws.getCell(4, NC).value = 'Effective from: ' + dmy(v.effective_from) + (v.status === 'draft' ? ' (DRAFT)' : ''); ws.getCell(4, NC).font = { bold: true }; ws.getCell(4, NC).alignment = { horizontal: 'right' };
  const r1 = 5, r2 = 6, r3 = 7; let c = 2;
  ws.mergeCells(r1, 1, r3, 1); ws.getCell(r1, 1).value = 'Day';
  for (const s of shifts) { const n = postsOf(s.id).length; ws.mergeCells(r1, c, r1, c + n - 1); ws.getCell(r1, c).value = s.name; ws.mergeCells(r2, c, r2, c + n - 1); ws.getCell(r2, c).value = s.time_label || ''; postsOf(s.id).forEach((p, i) => { ws.getCell(r3, c + i).value = p.name; [r1, r2, r3].forEach(r => ws.getCell(r, c + i).fill = fill(s.color)) }); c += n }
  ws.mergeCells(r1, N, r3, N); ws.getCell(r1, N).value = 'Day off';
  if (bench) { ws.mergeCells(r1, NC, r3, NC); ws.getCell(r1, NC).value = 'Bench' }
  const names = list => list.map(a => staffName(a.staff_id) + (a.timing_note ? ` (${a.timing_note})` : a.reason ? ` (${a.reason})` : '')).join('\n');
  for (let wd = 0; wd < 7; wd++) {
    const r = r3 + 1 + wd, row = ws.getRow(r); row.getCell(1).value = DAYS[wd]; row.getCell(1).font = { bold: true };
    let lines = 1;
    cols.forEach((col, i) => { const l = S.data.assignments.filter(a => a.weekday === wd && a.post_id === col.post.id).sort(by('sort')); row.getCell(2 + i).value = names(l); lines = Math.max(lines, l.length) });
    const off = S.data.assignments.filter(a => a.weekday === wd && a.post_id == null).sort(by('sort')); row.getCell(N).value = names(off); lines = Math.max(lines, off.length);
    if (bench) row.getCell(NC).value = names(S.data.bench.filter(b => b.weekday === wd));
    row.height = Math.max(30, lines * 15 + 6);
  }
  for (let r = r1; r <= r3 + 7; r++) for (let k = 1; k <= NC; k++) { const cell = ws.getCell(r, k); cell.border = B; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; if (r <= r3) cell.font = { bold: true, size: r === r1 ? 12 : 10 } }
  const sig = S.meta.signatories.filter(s => s.department_id === d.id).sort(by('sort'));
  if (sig.length) {
    const sr = r3 + 11, w = Math.max(1, Math.floor(NC / sig.length));
    sig.forEach((s, i) => { const c0 = 1 + i * w, c1 = i === sig.length - 1 ? NC : c0 + w - 1; ws.mergeCells(sr, c0, sr, c1); ws.mergeCells(sr + 1, c0, sr + 1, c1); const a = ws.getCell(sr, c0), b = ws.getCell(sr + 1, c0); a.value = s.name; a.font = { bold: true }; a.border = { top: thin }; b.value = s.designation || ''; b.font = { size: 9 }; [a, b].forEach(x => x.alignment = { horizontal: 'center', wrapText: true }) });
    ws.getRow(sr + 1).height = 28;
  }
  // summary sheet
  const sum = wb.addWorksheet('Summary');
  sum.columns = [{ header: 'Name', width: 20 }, { header: 'Morning', width: 10 }, { header: 'Evening', width: 10 }, { header: 'Night', width: 10 }, { header: 'Other', width: 10 }, { header: 'Off', width: 8 }, { header: 'Bench', width: 8 }, { header: 'Duty', width: 8 }, { header: 'Target', width: 8 }, { header: 'Double', width: 8 }];
  sum.getRow(1).font = { bold: true };
  [...A.people.values()].map(p => ({ p, s: M.staff.get(p.id) })).filter(x => x.s).sort((a, b) => a.s.display_name.localeCompare(b.s.display_name))
    .forEach(({ p, s }) => { const r = sum.addRow([s.display_name, p.M, p.E, p.N, p.O, p.off.size, p.bench.size, p.duties, p.target, p.double]); if (p.duties !== p.target) r.getCell(8).fill = fill('#FDE2E4'); if (!p.off.size && !p.bench.size) r.getCell(6).fill = fill('#FDE2E4'); if (p.double > 0) r.getCell(10).fill = fill('#DCFCE7') });
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = `Roster_${d.name.replace(/\W+/g, '_')}_${v.effective_from}${v.status === 'draft' ? '_DRAFT' : ''}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Excel file downloaded');
}
$('xlsBtn').onclick = exportXlsx;

function printAs(cls) {
  closePop();
  if (cls === 'p-roster') renderPrintSheet();
  document.body.classList.add(cls);
  setTimeout(() => { window.print(); document.body.classList.remove(cls) }, 50);
}
window.addEventListener('beforeprint', () => { if (!document.body.classList.contains('p-summary')) renderPrintSheet() });
$('printBtn').onclick = () => { if (!curVer()) return toast('Nothing to print'); printAs('p-roster') };

/* ====================================================================== auth */
function renderAuth() {
  const box = $('authBox');
  if (S.user && S.admin) box.innerHTML = `<span class="pill" title="${esc(S.user.email)}"><span class="dot"></span><span class="hide-m">Admin</span></span> <button class="btn sm" id="outBtn">Sign out</button>`;
  else if (S.user) box.innerHTML = `<span class="pill" title="${esc(S.user.email)}">Not an admin</span> <button class="btn sm" id="outBtn">Sign out</button>`;
  else box.innerHTML = `<button class="btn" id="inBtn"><svg viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span class="hide-m">Admin login</span></button>`;
  const o = $('outBtn'); if (o) o.onclick = async () => { if (S.editing && S.dirty) await saveNow(); await API.signOut(); await authChanged() };
  const i = $('inBtn'); if (i) i.onclick = login;
  document.querySelectorAll('[data-admin]').forEach(el => el.hidden = !S.admin);
  $('editBtn').hidden = !S.admin || S.editing || isCombined(S.deptId);
}
async function login() {
  const r = await modal(`<div class="mh"><div><div class="eyebrow">Roster admin</div><h2>Sign in to edit</h2></div><button class="btn ic" data-x>${ICON.x}</button></div>
    <p class="sub" style="margin-bottom:12px">Only roster admins need to sign in. Everyone else can view the roster without logging in.</p>
    <form id="lf" class="form" novalidate>
      <label class="fld full"><span>Email</span><input type="email" name="email" autocomplete="username" autofocus required></label>
      <label class="fld full"><span>Password</span><input type="password" name="password" autocomplete="current-password" required></label>
      <div class="full er" id="lfEr" style="color:var(--err);font-size:12.5px;font-weight:600"></div>
      <button class="btn pri full" type="submit" style="justify-content:center;padding:11px">Sign in</button>
    </form>`, {
    onOpen: b => {
      b.querySelector('[data-x]').onclick = () => closeModal(null);
      b.querySelector('#lf').onsubmit = async e => {
        e.preventDefault(); const f = e.target, em = f.email.value.trim(), pw = f.password.value, er = b.querySelector('#lfEr');
        if (!/^\S+@\S+\.\S+$/.test(em)) { er.textContent = 'Enter a valid email address'; return f.email.focus() }
        if (!pw) { er.textContent = 'Enter your password'; return f.password.focus() }
        const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Signing in…'; er.textContent = '';
        try { await API.signIn(em, pw); closeModal(true) }
        catch (x) { er.textContent = /invalid login/i.test(errMsg(x)) ? 'Wrong email or password' : errMsg(x); btn.disabled = false; btn.textContent = 'Sign in' }
      };
    }
  });
  if (r) await authChanged(true);
}
async function authChanged(fromLogin) {
  S.user = await API.user();
  try { S.admin = S.user ? !!(await API.isAdmin()) : false } catch (e) { S.admin = false }
  if (fromLogin) toast(S.admin ? 'Signed in as admin' : 'This account is not a roster admin', { err: !S.admin });
  if (S.admin) setTimeout(applyDataFixes, 400);
  S.versions = await API.versions();
  renderAuth();
  if (S.deptId) { const v = curVer(); if (!v || (v.status === 'draft' && !S.admin)) await selectDept(S.deptId); else await selectVersion(S.verId) }
  if (S.tab === 'settings' && !S.admin) showTab('roster'); else showTab(S.tab);
}


/* ====================================================================== one-click setup: Male + Female collection rosters */
const SPLIT_IDS = ['8dccd892-0bd4-5d33-a0cf-c4d6c1a27896', '96041da6-c860-579a-a476-4f8d4b8df79d'];
const splitMissing = () => !!S.meta && !SPLIT_IDS.every(id => S.meta.departments.some(d => d.id === id))
  && !['male collection', 'female collection'].every(n => S.meta.departments.some(d => d.name.toLowerCase() === n));
const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src + '?v=' + Date.now(); s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s) });
function renderSetupBar() {
  const el = $('setupBar'); if (!el) return;
  let dismissed = false; try { dismissed = localStorage.getItem('roster_split_dismiss') === '1' } catch (e) { }
  const show = S.admin && splitMissing() && !dismissed;
  el.hidden = !show;
  if (show && !el.innerHTML) el.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a5 5 0 0 0-4-4.9"/></svg>
    <div><b>Separate Male and Female collection rosters are ready to add.</b> <span>Two new tabs with the 01 Dec 2026 rosters. The combined Sample Collection roster stays as it is.</span></div>
    <button class="btn pri sm" data-split-add>Add them now</button><button class="btn sm ghost" data-split-later>Not now</button>`;
}
$('setupBar').addEventListener('click', e => {
  if (e.target.closest('[data-split-add]')) setupSplitRosters(e.target.closest('[data-split-add]'));
  if (e.target.closest('[data-split-later]')) { try { localStorage.setItem('roster_split_dismiss', '1') } catch (x) { } renderSetupBar(); fitPaper(); toast('You can add them later from Settings') }
});
async function setupSplitRosters(btn) {
  if (!S.admin) return toast('Sign in as admin first', { err: true });
  const label = btn && btn.textContent; if (btn) { btn.disabled = true; btn.textContent = 'Adding…' }
  try {
    if (!window.ROSTER_SPLIT_DATA) await loadScript('roster-split-data.js');
    const D = window.ROSTER_SPLIT_DATA, missing = new Set();
    const who = n => { const s = S.meta.staff.find(x => x.display_name.toLowerCase() === n.toLowerCase()); if (!s) missing.add(n); return s };
    await API.upsert('roster_departments', D.departments);
    const lab = S.meta.departments.find(d => d.name === 'Laboratory' && d.sort === 1);
    if (lab) await API.upsert('roster_departments', { ...lab, sort: 3 });
    await API.upsert('roster_shifts', D.shifts);
    await API.upsert('roster_posts', D.posts);
    for (const dep of D.departments) if (!S.meta.signatories.some(g => g.department_id === dep.id)) { const g = (D.signatories || []).filter(g => g.department_id === dep.id); if (g.length) await API.upsert('roster_signatories', g) }
    const mem = D.members.map(m => { const s = who(m.name); return s && { staff_id: s.id, department_id: m.department_id } }).filter(Boolean);
    if (mem.length) await API.upsert('roster_staff_departments', mem, 'staff_id,department_id');
    for (const v of D.versions) {
      if (!S.versions.some(x => x.id === v.id)) await API.upsert('roster_versions', { id: v.id, department_id: v.department_id, effective_from: v.effective_from, status: 'published', note: v.note, published_at: v.published_at });
      const cur = await API.version(v.id);
      if (!cur.assignments.length) {
        const rows = D.assignments.filter(a => a.version_id === v.id).map(a => { const s = who(a.name); return s && { id: uuid(), version_id: v.id, weekday: a.weekday, post_id: a.post_id, staff_id: s.id, timing_note: null, sort: a.sort } }).filter(Boolean);
        if (rows.length) await API.upsert('roster_assignments', rows);
      }
    }
    S.versions = await API.versions(); S.cache = {};
    await reloadMeta();
    renderSetupBar();
    await selectDept(D.departments[0].id); showTab('roster');
    toast(`Male and Female collection rosters added${missing.size ? ` · not found in Staff: ${[...missing].join(', ')}` : ''}`, { ms: 6000 });
  } catch (e) {
    toast('Could not add the rosters: ' + errMsg(e), { err: true, ms: 7000 });
    if (btn) { btn.disabled = false; btn.textContent = label }
  }
}


/* ====================================================================== one-time data updates (admin) */
/* Requested changes for databases set up earlier: rename the 2 pm – 10 pm Evening post "General" to
   "Histopathology" and give the Male / Female collection rosters the default signatories.
   Runs once per browser for an admin, and only changes what still needs it. */
const DEFAULT_SIGS = [['Md Tufazzal Hossain', 'Quality Control Manager & Lab In-charge, A.S.H'], ['Golam Raquib', 'Deputy General Manager, A.S.H'], ['Md Hafizur Rahman', 'Director (Hospital Supervision), A.S.H'], ['Prof. Dr. Md. Maruf-Ur-Rahman', 'Chief Co-Ordinator, Laboratory Services, A.S.H'], ['Prof. Dr. Nahiduzzaman Shazzad', 'Supervised Director, Laboratory Services, A.S.H']];
const HISTO_POST = '3d8d1fd9-af66-52e3-90d1-df85227358fb';
function defaultSigs() {
  const src = [...S.meta.departments].sort(by('sort')).map(d => S.meta.signatories.filter(g => g.department_id === d.id).sort(by('sort'))).find(l => l.length);
  return src ? src.map(g => [g.name, g.designation || '']) : DEFAULT_SIGS;
}
async function addDefaultSigs(deptId) {
  await API.upsert('roster_signatories', defaultSigs().map(([n, ds], i) => ({ id: uuid(), department_id: deptId, name: n, designation: ds, sort: i })));
}
async function applyDataFixes() {
  if (!S.admin || applyDataFixes.busy) return;
  try {
    if (await moveHistopathology()) {
      S.versions = await API.versions(); S.cache = {}; await reloadMeta(); await selectDept(S.deptId);
      toast('Updated: Histopathology (Evening 2 pm – 10 pm) is now part of the Male collection roster', { ms: 6000 });
    }
    if (await addHistoDept()) { await reloadMeta(); renderToolbar(); toast('Added the Histopathology department (staff group; its duty stays on the Male collection roster)', { ms: 6000 }) }
  } catch (e) { console.warn('Histopathology update skipped:', errMsg(e)) }
  let done = false; try { done = localStorage.getItem('roster_fix_v1') === '1' } catch (e) { }
  if (done) return;
  applyDataFixes.busy = true;
  const notes = [];
  try {
    const histo = S.meta.posts.find(p => p.id === HISTO_POST && p.name === 'General');
    if (histo) { await API.upsert('roster_posts', { ...histo, name: 'Histopathology' }); notes.push('Evening post is now “Histopathology”') }
    const bare = SPLIT_IDS.map(id => M.dept.get(id)).filter(d => d && !S.meta.signatories.some(g => g.department_id === d.id));
    for (const d of bare) await addDefaultSigs(d.id);
    if (bare.length) notes.push('default signatures added to ' + bare.map(d => d.name).join(' and '));
    try { localStorage.setItem('roster_fix_v1', '1') } catch (e) { }
    if (notes.length) { await reloadMeta(); toast('Updated: ' + notes.join(' · '), { ms: 6000 }) }
  } catch (e) { console.warn('Roster data update skipped:', errMsg(e)) }
  applyDataFixes.busy = false;
}

/* ====================================================================== roster check (detailed popup) */
const SHIFT_KIND = sh => ({ M: 'm', E: 'e', N: 'n', O: 'o' }[cat(sh)]);
/* Everything a person does on one day: this roster's posts plus other rosters they are on. */
function dayDuties(staffId, wd) {
  const multi = deptsOfStaff(staffId).size > 1;
  const rows = S.data.assignments.filter(a => a.weekday === wd && a.staff_id === staffId).map(a => ({ a, dept: S.deptId }))
    .concat(multi ? (OTHER || []).filter(a => a.weekday === wd && a.staff_id === staffId).map(a => ({ a, dept: a._dept })) : []);
  return rows.map(({ a, dept }) => {
    if (!a.post_id) return { off: true, dept };
    const po = M.post.get(a.post_id), sh = po && M.shift.get(po.shift_id);
    return sh ? { sh, po, dept, note: a.timing_note } : null;
  }).filter(Boolean);
}
const deptTag = id => id && id !== S.deptId ? ` <span class="ck-dept">${esc((M.dept.get(id) || {}).name || '')}</span>` : '';
const shiftTag = d => `<span class="ck-shift k-${SHIFT_KIND(d.sh)}">${esc(d.sh.name)}</span> ${esc(d.po.name)}${deptTag(d.dept)}`;
/* Same shift on several posts reads as one: "Evening Outdoor (Male) + Outdoor (Female)". */
const shiftTags = list => { const g = new Map(); list.forEach(d => { const k = d.sh.id + '|' + d.dept; if (!g.has(k)) g.set(k, { ...d, posts: [] }); g.get(k).posts.push(d.po.name) }); return [...g.values()].map(d => `<span class="ck-shift k-${SHIFT_KIND(d.sh)}">${esc(d.sh.name)}</span> ${esc(d.posts.join(' + '))}${deptTag(d.dept)}`).join(' and ') };
function checkReport() {
  const R = { clash: [], gap: [], over: [], nooff: [], short: [], extra: [], inactive: [] };
  for (const [k, c] of A.cells) {
    if (!c.state) continue;
    const [wd, pid] = k.split('|'), po = M.post.get(pid), sh = po && M.shift.get(po.shift_id); if (!sh) continue;
    const names = S.data.assignments.filter(a => a.weekday === +wd && a.post_id === pid).map(a => staffName(a.staff_id));
    const row = { key: k, html: `<b>${DAYS_LONG[+wd]}</b> · <span class="ck-shift k-${SHIFT_KIND(sh)}">${esc(sh.name)}</span> ${esc(po.name)}`,
      detail: c.state === 'under' ? (c.n ? `${c.n} of ${c.min} needed (${esc(names.join(', '))}) · add ${c.min - c.n} more` : `nobody assigned · needs ${c.min}`) : `${c.n} assigned, max ${c.max} (${esc(names.join(', '))})` };
    (c.state === 'under' ? R.gap : R.over).push(row);
  }
  for (const p of A.people.values()) {
    const s = M.staff.get(p.id); if (!s) continue;
    const nm = esc(s.display_name);
    for (const wd of p.off) {
      const duty = dayDuties(p.id, wd).filter(d => !d.off);
      if (duty.length) {
        const offIn = dayDuties(p.id, wd).find(d => d.off);
        R.clash.push({ staff: p.id, html: `<b>${nm}</b> on <b>${DAYS_LONG[wd]}</b>`, detail: `rostered on ${shiftTags(duty)} but also marked <span class="ck-off">Day off</span>${offIn && offIn.dept !== S.deptId ? deptTag(offIn.dept) : ''}` });
      }
    }
    for (const wd of p.bench) {
      const duty = dayDuties(p.id, wd).filter(d => !d.off);
      if (duty.length || p.off.has(wd)) R.clash.push({ staff: p.id, html: `<b>${nm}</b> on <b>${DAYS_LONG[wd]}</b>`, detail: `benched${(S.data.bench.find(b => b.staff_id === p.id && b.weekday === wd) || {}).reason ? ' (' + esc(S.data.bench.find(b => b.staff_id === p.id && b.weekday === wd).reason) + ')' : ''} but still ${duty.length ? 'rostered on ' + shiftTags(duty) : 'listed as Day off'}` });
    }
    if (!s.active && (p.duties || p.off.size)) R.inactive.push({ staff: p.id, html: `<b>${nm}</b>`, detail: 'is marked inactive in Staff but appears on this roster' });
    if (!p.off.size && !p.bench.size && s.active && p.duties) R.nooff.push({ staff: p.id, html: `<b>${nm}</b>`, detail: `works all 7 days (${p.duties} duties) · give one day off` });
    const doubles = [];
    for (let wd = 0; wd < 7; wd++) { const sh = [...new Set(dayDuties(p.id, wd).filter(d => !d.off).map(d => d.sh.id))].map(id => M.shift.get(id)); if (sh.length > 1) doubles.push(`${DAYS[wd]} (${sh.map(x => x.name).join(' + ')})`) }
    if (p.duties > p.target) R.extra.push({ staff: p.id, n: p.duties - p.target, html: `<b>${nm}</b> <span class="ck-num">+${p.duties - p.target}</span>`, detail: `${p.duties} duties for a target of ${p.target}${doubles.length ? ' · two shifts on ' + doubles.join(', ') : ''}${p.other ? ` · ${p.other} on other rosters` : ''}` });
    else if (p.duties < p.target && s.active) {
      const free = []; for (let wd = 0; wd < 7; wd++) if (!dayDuties(p.id, wd).length && !p.bench.has(wd)) free.push(DAYS[wd]);
      R.short.push({ staff: p.id, n: p.target - p.duties, html: `<b>${nm}</b> <span class="ck-num">−${p.target - p.duties}</span>`, detail: p.duties ? `${p.duties} of ${p.target} duties${free.length ? ' · free on ' + free.join(', ') : ''}` : 'not on this week’s roster at all' });
    }
  }
  R.extra.sort((a, b) => b.n - a.n); R.short.sort((a, b) => b.n - a.n);
  return R;
}
function openChecks() {
  if (!A || !curVer()) return;
  const R = checkReport(), d = dept(), v = curVer();
  const SEC = [
    ['clash', 'err', 'Clashes', 'Someone is in two places at once. Fix these first.'],
    ['gap', 'warn', 'Posts not covered', 'Fewer people than the post needs.'],
    ['over', 'warn', 'Too many on a post', 'More people than the post allows.'],
    ['nooff', 'warn', 'No day off', 'Everyone should get at least one day off a week.'],
    ['short', 'warn', 'Below weekly target', 'Fewer duties than their target. Free days are listed.'],
    ['inactive', 'warn', 'Inactive staff on the roster', ''],
    ['extra', 'info', 'Extra duty (overtime)', 'More duties than their target. Allowed, shown for payroll and fairness.'],
  ];
  const total = k => R[k].length;
  const chips = SEC.filter(([k]) => total(k)).map(([k, sev, t]) => `<a class="ck-chip ${sev}" href="#ck-${k}">${total(k)} ${esc(t.toLowerCase())}</a>`).join('');
  const body = SEC.filter(([k]) => total(k)).map(([k, sev, t, sub]) => `<section class="ck-sec ${sev}" id="ck-${k}">
      <header><span class="ck-ic">${sev === 'err' ? '!' : sev === 'warn' ? '!' : '+'}</span><div><h3>${esc(t)} <span>${total(k)}</span></h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div></header>
      ${R[k].map(x => `<div class="ck-row"><div class="ck-main"><div class="ck-t">${x.html}</div><div class="ck-d">${x.detail}</div></div>
        <button class="btn sm" ${x.key ? `data-ck-cell="${x.key}"` : `data-ck-staff="${x.staff}"`}>${x.key ? 'Show post' : 'Show week'}</button></div>`).join('')}
    </section>`).join('');
  const ok = !SEC.some(([k]) => total(k));
  modal(`<div class="mh"><div><div class="eyebrow">Roster check</div><h2>${esc(d.name)} <span class="ck-ver">from ${fmtDate(v.effective_from)}</span></h2></div><button class="btn ic" data-x>${ICON.x}</button></div>
    ${ok ? `<div class="ck-ok">${ICON.check}<div><b>All good.</b> Every post is covered and everyone has a balanced week.</div></div>` : `<div class="ck-chips">${chips}</div><div class="ck-body">${body}</div>`}
    <p class="ck-foot">Duties are counted across every roster a person is on. Rosters with the same printed title (for example Sample Collection and its Male / Female versions) count once.</p>`, {
    wide: true, onOpen: b => {
      b.querySelector('[data-x]').onclick = () => closeModal();
      b.addEventListener('click', e => {
        const c = e.target.closest('[data-ck-cell]'), s = e.target.closest('[data-ck-staff]'), j = e.target.closest('.ck-chip');
        if (j) { e.preventDefault(); const t = b.querySelector(j.getAttribute('href')); t && t.scrollIntoView({ behavior: 'smooth', block: 'start' }); return }
        if (c) { closeModal(); if (S.focus) setFocus(null); if (S.day != null) setDay(null); setTimeout(() => flashCell(c.dataset.ckCell), 60) }
        if (s) { closeModal(); setFind(s.dataset.ckStaff) }
      });
    }
  });
}


/* ====================================================================== combined view */
/* Sample Collection is not stored separately any more: it is built on the fly from the Male and Female
   collection rosters (the source of truth), so the three can never disagree. It is read-only; edit Male or
   Female. Posts are matched by shift name + time + post name. Combined posts with no Male/Female
   counterpart are hidden. */
const COMBINED_ID = '0212f835-a851-546b-b33a-764eb924fa08', COMBINED_VER = 'combined-view';
const combinedOn = () => !!(M.dept && M.dept.has(COMBINED_ID) && SPLIT_IDS.every(id => M.dept.has(id)));
const isCombined = id => id === COMBINED_ID && combinedOn();
const pkey = p => { const sh = M.shift.get(p.shift_id); const n = x => String(x || '').toLowerCase().replace(/[\s–—-]+/g, ''); return sh ? `${n(sh.name)}|${n(sh.time_label)}|${n(p.name)}` : '' };
function computeCombined() {
  M.cmap = new Map(); M.hiddenPost = new Set();
  if (!combinedOn()) return;
  const inDept = d => S.meta.posts.filter(p => { const sh = M.shift.get(p.shift_id); return sh && sh.department_id === d });
  const target = new Map(inDept(COMBINED_ID).map(p => [pkey(p), p.id]));
  const used = new Set();
  SPLIT_IDS.forEach(d => inDept(d).forEach(p => { const c = target.get(pkey(p)); if (c) { M.cmap.set(p.id, c); used.add(c) } }));
  inDept(COMBINED_ID).forEach(p => { if (!used.has(p.id)) M.hiddenPost.add(p.id) });
}
const inForceOf = (list, deptId) => {
  const pub = list.filter(v => v.department_id === deptId && v.status === 'published'), t = todayIso();
  return pub.filter(v => v.effective_from <= t).sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0]
    || pub.sort((a, b) => a.effective_from.localeCompare(b.effective_from))[0] || null;
};
function combineVersions(vs) {
  if (!combinedOn()) return vs;
  const parts = SPLIT_IDS.map(id => inForceOf(vs, id)).filter(Boolean);
  const out = vs.filter(v => v.department_id !== COMBINED_ID);
  if (parts.length) out.push({
    id: COMBINED_VER, department_id: COMBINED_ID, status: 'published', _parts: parts.map(v => v.id),
    effective_from: parts.map(v => v.effective_from).sort().pop(),
    published_at: parts.map(v => v.published_at || '').sort().pop() || null,
    note: 'Combined automatically from the Male and Female collection rosters',
  });
  return out;
}
async function combinedData(rawVersion) {
  const v = S.versions.find(x => x.id === COMBINED_VER); if (!v) return { assignments: [], bench: [] };
  const seen = new Set(), assignments = [], bench = [];
  for (const id of v._parts) {
    const d = await rawVersion(id);
    d.assignments.forEach(a => {
      const post = a.post_id ? M.cmap.get(a.post_id) : null;
      if (a.post_id && !post) return;
      const k = a.weekday + '|' + (post || 'off') + '|' + a.staff_id; if (seen.has(k)) return; seen.add(k);
      assignments.push({ ...a, post_id: post });
    });
    d.bench.forEach(b => { if (!bench.some(x => x.weekday === b.weekday && x.staff_id === b.staff_id)) bench.push({ ...b }) });
  }
  // keep each cell's order stable: Male first, then Female
  const groups = {}; assignments.forEach(a => { const k = a.weekday + '|' + (a.post_id || 'off'); (groups[k] = groups[k] || []).push(a) });
  Object.values(groups).forEach(g => g.forEach((a, i) => a.sort = i));
  return { assignments, bench };
}
function wrapCombined(api) {
  const rawVersions = api.versions.bind(api), rawVersion = api.version.bind(api);
  api.rawVersions = rawVersions; api.rawVersion = rawVersion;
  api.versions = async () => combineVersions(await rawVersions());
  api.version = id => id === COMBINED_VER ? combinedData(rawVersion) : rawVersion(id);
}

/* One-time update for databases set up earlier: the Histopathology duty (Evening 2 pm – 10 pm) moves
   into the Male collection roster, copied from what the combined roster had. */
async function moveHistopathology() {
  let done = false; try { done = localStorage.getItem('roster_fix_v2') === '1' } catch (e) { }
  if (done || !S.admin || !SPLIT_IDS.every(id => M.dept.has(id))) return false;
  if (!window.ROSTER_SPLIT_DATA) await loadScript('roster-split-data.js');
  const D = window.ROSTER_SPLIT_DATA, MALE = SPLIT_IDS[0];
  const sh = D.shifts.find(s => s.department_id === MALE && s.time_label === '2 pm – 10 pm'), po = sh && D.posts.find(p => p.shift_id === sh.id);
  if (!sh || !po) return false;
  let changed = false;
  if (!M.shift.has(sh.id)) { await API.upsert('roster_shifts', sh); changed = true }
  if (!M.post.has(po.id)) { await API.upsert('roster_posts', po); changed = true }
  const raw = await API.rawVersions();
  const vm = inForceOf(raw, MALE), vc = inForceOf(raw, COMBINED_ID);
  if (vm) {
    const male = await API.rawVersion(vm.id);
    if (!male.assignments.some(a => a.post_id === po.id)) {
      const comb = vc ? await API.rawVersion(vc.id) : { assignments: [] };
      let rows = comb.assignments.filter(a => a.post_id === HISTO_POST).map(a => ({ weekday: a.weekday, staff_id: a.staff_id, sort: a.sort }));
      if (!rows.length) rows = D.assignments.filter(a => a.post_id === po.id).map(a => ({ weekday: a.weekday, staff_id: (S.meta.staff.find(s => s.display_name.toLowerCase() === a.name.toLowerCase()) || {}).id, sort: a.sort })).filter(a => a.staff_id);
      const who = new Set(rows.map(a => a.staff_id));
      const offs = comb.assignments.filter(a => !a.post_id && who.has(a.staff_id) && !male.assignments.some(m => m.weekday === a.weekday && m.staff_id === a.staff_id));
      const ins = rows.map(a => ({ id: uuid(), version_id: vm.id, weekday: a.weekday, post_id: po.id, staff_id: a.staff_id, timing_note: null, sort: a.sort || 0 }))
        .concat(offs.map(a => ({ id: uuid(), version_id: vm.id, weekday: a.weekday, post_id: null, staff_id: a.staff_id, timing_note: null, sort: 99 })));
      if (ins.length) { await API.upsert('roster_assignments', ins); changed = true }
      const mem = [...who].filter(id => !deptsOfStaff(id).has(MALE)).map(id => ({ staff_id: id, department_id: MALE }));
      if (mem.length) await API.upsert('roster_staff_departments', mem, 'staff_id,department_id');
    }
  }
  try { localStorage.setItem('roster_fix_v2', '1') } catch (e) { }
  return changed;
}


/* ====================================================================== staff groups, print, Excel */
/* A department with no shifts is a staff group (e.g. Histopathology): no roster tab, but staff belong to it. */
const isRosterDept = d => !!d && shiftsOf(d.id).some(s => postsOf(s.id).length);
const HISTO_DEPT = '1a327e45-8938-569d-acf1-01753228eded';
/* Each person once, under the department that describes them best: a staff group if they have one,
   otherwise their own roster(s) rather than the combined Sample Collection view. */
function staffSections(list) {
  const order = [...S.meta.departments].sort(by('sort')), sec = new Map(order.map(d => [d.id, []])), none = [];
  for (const s of list) {
    let ds = [...deptsOfStaff(s.id)].map(id => M.dept.get(id)).filter(Boolean);
    const groups = ds.filter(d => !isRosterDept(d));
    if (groups.length) ds = groups; else if (ds.length > 1) ds = ds.filter(d => !isCombined(d.id));
    if (!ds.length) none.push(s); else ds.forEach(d => sec.get(d.id).push(s));
  }
  return order.map(d => ({ d, list: sec.get(d.id) })).filter(x => x.list.length)
    .concat(none.length ? [{ d: { id: '', name: 'No department' }, list: none }] : []);
}
function staffFiltered() {
  const sel = $('staffDept').value || 'all', f = $('staffFind').value.trim().toLowerCase();
  return S.meta.staff.filter(s => {
    if (sel === 'inactive') { if (s.active) return false } else if (sel !== 'all' && !deptsOfStaff(s.id).has(sel)) return false;
    return !f || [s.display_name, s.full_name, s.emp_id, s.mobile, s.blood_group].some(x => String(x || '').toLowerCase().includes(f));
  }).sort((a, b) => a.display_name.localeCompare(b.display_name));
}
const staffRosters = s => [...deptsOfStaff(s.id)].map(id => M.dept.get(id)).filter(d => d && isRosterDept(d) && !isCombined(d.id)).map(d => d.name).join(', ');

function printStaff() {
  const secs = staffSections(staffFiltered()), o = ORG(), sel = $('staffDept');
  const scope = sel.value === 'all' ? 'All departments' : sel.selectedOptions[0].textContent;
  const total = secs.reduce((t, x) => t + x.list.length, 0);
  $('staffPrint').innerHTML = `<header class="sp-h">
      <div class="ps-brand"><img src="assets/aurora-logo.png" alt="" onerror="this.remove()"><div class="ps-name"><div class="hn">${esc(o.name)}</div><div class="ha">${esc(o.address)}</div></div><img src="assets/iso-badge.png" alt="" onerror="this.remove()"></div>
      <div class="sp-t"><b>Staff List</b><span>${esc(scope)} · ${total} staff · printed ${fmtDate(todayIso())}</span></div>
    </header>
    ${secs.map(({ d, list }) => `<section class="sp-sec"><h2>${esc(d.name)} <span>${list.length}</span></h2>
      <table><thead><tr><th>#</th><th>Name</th><th>Full name</th><th>Emp ID</th><th>Mobile</th><th>Blood</th><th>Joined</th><th>Usual hours</th><th>Roster</th></tr></thead><tbody>
      ${list.map((s, i) => `<tr><td>${i + 1}</td><td><b>${esc(s.display_name)}</b>${s.active ? '' : ' (inactive)'}</td><td>${esc(s.full_name || '')}</td><td>${esc(s.emp_id || '')}</td><td>${esc(s.mobile || '')}</td><td>${esc(s.blood_group || '')}</td><td>${s.joining_date ? dmy(s.joining_date) : ''}</td><td>${esc(s.default_timing || '')}</td><td>${esc(staffRosters(s))}</td></tr>`).join('')}
      </tbody></table></section>`).join('')}`;
  closePop(); document.body.classList.add('p-staff');
  setTimeout(() => { window.print(); document.body.classList.remove('p-staff') }, 60);
}
async function exportStaffXlsx() {
  try { await loadExcel() } catch (e) { return toast(errMsg(e), { err: true }) }
  const secs = staffSections(staffFiltered()), o = ORG();
  const wb = new ExcelJS.Workbook();
  const thin = { style: 'thin', color: { argb: 'FFB8C2BE' } }, B = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = hex => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + hex } });
  const H = ['#', 'Name', 'Full name', 'Emp ID', 'Mobile', 'Blood group', 'Joining date', 'Usual hours', 'Duties / week', 'Roster', 'Status'];
  const row = (s, i) => [i + 1, s.display_name, s.full_name || '', s.emp_id || '', s.mobile || '', s.blood_group || '', s.joining_date ? dmy(s.joining_date) : '', s.default_timing || '', s.duty_target ?? 6, staffRosters(s), s.active ? 'Active' : 'Inactive'];
  const widths = [5, 18, 26, 11, 15, 11, 13, 16, 12, 26, 10];
  // Sheet 1: by department
  const ws = wb.addWorksheet('Staff by department', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: .4, right: .4, top: .5, bottom: .5, header: 0, footer: 0 } } });
  ws.columns = widths.map(w => ({ width: w }));
  const title = (r, text, size, bold = true) => { ws.mergeCells(r, 1, r, H.length); const c = ws.getCell(r, 1); c.value = text; c.font = { size, bold }; c.alignment = { horizontal: 'center' } };
  title(1, o.name, 16); title(2, o.address, 10, false); title(3, 'Staff List', 13);
  ws.mergeCells(4, 1, 4, H.length); ws.getCell(4, 1).value = `Printed ${fmtDate(todayIso())}`; ws.getCell(4, 1).alignment = { horizontal: 'center' }; ws.getCell(4, 1).font = { size: 9, color: { argb: 'FF64748B' } };
  let r = 6;
  for (const { d, list } of secs) {
    ws.mergeCells(r, 1, r, H.length); const t = ws.getCell(r, 1); t.value = `${d.name}  (${list.length})`; t.font = { bold: true, size: 12, color: { argb: 'FF065F46' } }; t.fill = fill('ECFDF5'); r++;
    const hr = ws.getRow(r); hr.values = H; hr.font = { bold: true }; hr.eachCell(c => { c.fill = fill('F1F5F4'); c.border = B }); r++;
    list.forEach((s, i) => { const x = ws.getRow(r); x.values = row(s, i); x.eachCell({ includeEmpty: true }, c => c.border = B); r++ });
    r++;
  }
  // Sheet 2: one flat list (easy to sort / filter)
  const all = wb.addWorksheet('All staff');
  all.columns = [{ width: 18 }, ...widths.map(w => ({ width: w }))];
  all.addRow(['Department', ...H]).font = { bold: true };
  secs.forEach(({ d, list }) => list.forEach((s, i) => all.addRow([d.name, ...row(s, i)])));
  all.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: H.length + 1 } };
  all.views = [{ state: 'frozen', ySplit: 1 }];
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = `Staff_List_${todayIso()}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('Staff list downloaded');
}
$('staffPrintBtn').onclick = printStaff;
$('staffXlsBtn').onclick = exportStaffXlsx;

/* One-time update: add the Histopathology staff group with the people on the Histopathology post. */
async function addHistoDept() {
  let done = false; try { done = localStorage.getItem('roster_fix_v3') === '1' } catch (e) { }
  if (done || !S.admin) return false;
  let changed = false;
  let d = M.dept.get(HISTO_DEPT) || S.meta.departments.find(x => x.name.toLowerCase() === 'histopathology');
  if (!d) { d = { id: HISTO_DEPT, name: 'Histopathology', title: 'Histopathology Department', sort: Math.max(0, ...S.meta.departments.map(x => x.sort ?? 0)) + 1 }; await API.upsert('roster_departments', d); changed = true }
  const posts = new Set(S.meta.posts.filter(p => p.name.toLowerCase() === 'histopathology').map(p => p.id));
  const raw = await API.rawVersions(), who = new Set();
  for (const dep of S.meta.departments) { const v = inForceOf(raw, dep.id); if (!v) continue; (await API.rawVersion(v.id)).assignments.forEach(a => { if (posts.has(a.post_id)) who.add(a.staff_id) }) }
  const mem = [...who].filter(id => !deptsOfStaff(id).has(d.id)).map(id => ({ staff_id: id, department_id: d.id }));
  if (mem.length) { await API.upsert('roster_staff_departments', mem, 'staff_id,department_id'); changed = true }
  try { localStorage.setItem('roster_fix_v3', '1') } catch (e) { }
  return changed;
}

/* ====================================================================== init */
async function init() {
  if (DEMO) {
    $('demoBanner').hidden = false;
    document.querySelectorAll('.appsw a.al').forEach(a => a.href = './');
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'roster-demo.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s) });
    API = demoApi(); window.API = API;
  }
  wrapCombined(API);
  try {
    S.meta = await API.meta(); index();
    S.user = await API.user(); S.admin = S.user ? !!(await API.isAdmin()) : false;
    S.versions = await API.versions();
  } catch (e) {
    const missing = /roster_|relation|schema cache|does not exist|404/i.test(errMsg(e));
    $('gridScroll').innerHTML = `<div class="empty"><b>${missing ? 'The roster database is not set up yet.' : 'Could not load the roster.'}</b><br>${missing ? 'Run <code>supabase/roster_schema.sql</code> in the Supabase SQL editor, then reload.' : esc(errMsg(e)) + (navigator.onLine ? '' : ' — you are offline.')}<br><br><button class="btn" onclick="location.reload()">Reload</button></div>`;
    return;
  }
  renderAuth();
  const want = new URLSearchParams(location.search).get('dept');
  const d = S.meta.departments.find(x => x.id === want && isRosterDept(x)) || S.meta.departments.find(isRosterDept) || S.meta.departments[0];
  const t = location.hash.slice(1);
  S.tab = ['summary', 'staff', 'settings'].includes(t) ? t : 'roster';
  if (d) await selectDept(d.id); else { renderToolbar(); renderGrid() }
  showTab(S.tab);
  API.onAuth(() => authChanged());
  if (S.admin) applyDataFixes();
  // keep viewers up to date
  setInterval(async () => {
    if (S.editing || document.hidden || $('modal').classList.contains('s')) return;
    try { const vs = await API.versions(); if (JSON.stringify(vs.map(v => v.id + v.published_at)) !== JSON.stringify(S.versions.map(v => v.id + v.published_at))) { S.versions = vs; S.cache = {}; const cur = curVer(); if (!cur) await selectDept(S.deptId); else { renderToolbar() } toast('Roster updated') } } catch (e) { }
  }, 60000);
}
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => { });
window.setupSplitRosters = setupSplitRosters; window.startEdit = startEdit; window.setFind = setFind; window.saveNow = saveNow;
init();
$('combNote').addEventListener('click', e => { const b = e.target.closest('[data-cd]'); if (b) selectDept(SPLIT_IDS[b.dataset.cd === 'male' ? 0 : 1]) });
