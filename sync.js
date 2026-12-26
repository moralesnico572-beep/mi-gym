'use strict';
// Sincronización con Firebase por su API web. La apiKey es pública; los datos los protegen las reglas.
const FB = { key: 'AIzaSyAY009GXm9NU-HEWdX27LjvRGKXCIsaTuA', db: 'https://mi-gym-19848-default-rtdb.firebaseio.com' };
const AUTH = 'migym:auth';
let user = null, token = null, tokenUntil = 0, syncing = false, again = false, syncMsg = '';
try { user = JSON.parse(localStorage.getItem(AUTH)); } catch (e) {}

async function call(url, options) {
  const r = await fetch(url, options);
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error((data && data.error && (data.error.message || data.error)) || 'Error ' + r.status);
  return data;
}
async function login(email, password) {
  const d = await call('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + FB.key,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  user = { email: d.email, uid: d.localId, refresh: d.refreshToken };
  token = d.idToken; tokenUntil = Date.now() + 3000000;
  localStorage.setItem(AUTH, JSON.stringify(user));
}
function logout() { user = null; token = null; syncMsg = ''; localStorage.removeItem(AUTH); }
async function idToken() {
  if (token && Date.now() < tokenUntil) return token;
  const d = await call('https://securetoken.googleapis.com/v1/token?key=' + FB.key,
    { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: user.refresh }) });
  token = d.id_token; tokenUntil = Date.now() + 3000000;
  user.refresh = d.refresh_token; localStorage.setItem(AUTH, JSON.stringify(user));
  return token;
}
async function node(path, method = 'GET', body) {
  const url = FB.db + '/users/' + user.uid + path + '.json?auth=' + encodeURIComponent(await idToken());
  return call(url, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

// Resumen pequeño que leerá el reloj
function watchState() {
  const ex = {};
  for (const d in DAYS) for (const e of DAYS[d].ex) {
    const c = info(e[0]), a = advice(e[0]);
    ex[e[0]] = { w: a.w || 0, up: a.up, ok: !a.up && a.done ? 1 : 0, sets: c.sets, min: c.min, max: c.max, step: c.step };
  }
  return { unit: db.unit, rest: db.rest, updated: Date.now(), ex };
}

async function sync() {
  if (!user) return;
  if (syncing) { again = true; return; }
  syncing = true; syncMsg = 'Sincronizando…';
  try {
    const remote = (await node('')) || {};
    db.deleted = Object.assign({}, remote.deleted, db.deleted);
    const theirs = remote.sessions || {};
    const all = new Map();
    Object.values(theirs).filter(validSession).forEach(s => all.set(String(s.start), s));
    db.sessions.forEach(s => all.set(String(s.start), s));
    Object.keys(db.deleted).forEach(id => all.delete(id));
    db.sessions = [...all.values()].sort((a, b) => a.start - b.start);
    if ((remote.cfgAt || 0) > (db.cfgAt || 0)) { db.cfg = cleanCfg(remote.cfg); db.unit = remote.unit === 'kg' ? 'kg' : 'lb'; db.cfgAt = remote.cfgAt; }
    save();
    const changes = { deleted: db.deleted, cfg: db.cfg, unit: db.unit, cfgAt: db.cfgAt || 0, state: watchState() };
    for (const s of db.sessions) if (!theirs[s.start]) changes['sessions/' + s.start] = s;
    for (const id in db.deleted) if (theirs[id]) changes['sessions/' + id] = null;
    await node('', 'PATCH', changes);
    syncMsg = 'Sincronizado a las ' + new Date().toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit' });
  } catch (e) {
    syncMsg = 'Sin sincronizar: ' + (e instanceof TypeError ? 'no hay conexión' : e.message);
  }
  syncing = false;
  if (user && ['home', 'history', 'routine', 'summary'].includes(view)) render();
  if (again) { again = false; sync(); }
}
