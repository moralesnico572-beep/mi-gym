'use strict';
// [id, nombre, detalle, repsMin, repsMax, salto de peso]
const DAYS = {
  push: { name: 'PUSH', desc: 'Pecho, hombros y tríceps', ex: [
    ['bench', 'Bench Press', 'Press de banca', 6, 10, 5],
    ['incline', 'Incline Bench Press', 'Press de banca inclinado', 6, 10, 5],
    ['inclinem', 'Incline Chest Press Machine', 'Máquina de press inclinado', 8, 12, 5],
    ['pecfly', 'Pec Fly Machine', 'Aperturas en máquina', 10, 15, 5],
    ['pushdown', 'Triceps Pushdown', 'Tríceps en polea hacia abajo', 10, 15, 5],
    ['ohext', 'Overhead Cable Triceps Extension', 'Tríceps en polea por detrás de la cabeza', 10, 15, 5],
    ['crunch', 'Cable Crunch', 'Abdominales en polea', 10, 15, 5]] },
  pull: { name: 'PULL', desc: 'Espalda, bíceps y abdomen', ex: [
    ['csrow', 'Chest Supported Row', 'Remo con pecho apoyado', 8, 12, 5],
    ['bbrow', 'Barbell Row', 'Remo con barra', 6, 10, 5],
    ['curl', 'Biceps Curl', 'Curl de bíceps', 8, 12, 5],
    ['hammer', 'Hammer Curls', 'Curl martillo', 8, 12, 5],
    ['legraise', "Captain's Chair Leg Raise", 'Elevación de piernas con brazos apoyados', 8, 15, 5],
    ['backext', 'Back Extension Machine', 'Extensión de espalda baja', 10, 15, 5]] },
  legs: { name: 'LEGS', desc: 'Piernas', ex: [
    ['squat', 'Squats', 'Sentadillas', 6, 10, 10],
    ['legpress', 'Leg Press', 'Prensa de piernas', 8, 12, 10],
    ['rdl', 'Romanian Deadlift', 'Peso muerto rumano', 6, 10, 10],
    ['legcurl', 'Leg Curl', 'Curl femoral', 8, 12, 5],
    ['calf', 'Standing Calf Raise Machine', 'Elevación de talones de pie', 10, 15, 10]] }
};
const KEY = 'migym:v1';
const app = document.getElementById('app');
const blank = () => ({ deleted: {}, cfgAt: 0, sessions: [], cfg: {}, unit: 'lb', rest: 75, active: null, backup: 0 });
let db = blank();
try { db = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
let view = 'home', arg = null, draft = null, beeped = false, audio = null, lock = null;

const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { alert('No se pudo guardar. Revisa el espacio del teléfono.'); } };
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const mmss = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const info = id => {
  for (const d in DAYS) for (const e of DAYS[d].ex) if (e[0] === id)
    return Object.assign({ id, name: e[1], es: e[2], sets: 3, min: e[3], max: e[4], step: e[5] }, db.cfg[id]);
};

// Doble progresión: tope de reps en todas las series, dos sesiones seguidas, con el mismo peso
function advice(id) {
  const c = info(id), u = db.unit;
  const past = db.sessions.map(s => s.sets.filter(x => x.ex === id)).filter(a => a.length).reverse();
  if (!past.length) return { w: null, last: '', text: 'Elige un peso con el que te queden 1 a 3 reps de reserva', up: false };
  const w = Math.max(...past[0].map(x => x.w));
  const done = a => !!a && Math.max(...a.map(x => x.w)) === w && a.filter(x => x.w === w && x.r >= c.max).length >= c.sets;
  const last = 'Última: ' + w + ' ' + u + ' × ' + past[0].map(x => x.r).join(', ');
  if (done(past[0]) && done(past[1])) return { w: w + c.step, last, up: true, text: '▲ Sube a ' + (w + c.step) + ' ' + u + ' hoy' };
  if (done(past[0])) return { w, last, up: false, done: true, text: 'Repite ' + c.max + ' reps en todas una vez más para subir' };
  return { w, last, up: false, text: 'Mantén el peso y busca más reps' };
}

const validSession = s => !!s && !!DAYS[s.day] && Number.isFinite(s.start) && Array.isArray(s.sets) && s.sets.every(x => x && typeof x.ex === 'string' && Number.isFinite(x.w) && Number.isFinite(x.r));
const cleanCfg = c => Object.fromEntries(Object.entries(c || {}).filter(([, v]) => v && ['sets', 'min', 'max', 'step'].every(k => Number.isFinite(v[k]))));
const setsOf = id => db.active.sets.filter(x => x.ex === id);
const now = () => db.active.pausedAt || Date.now();
const restElapsed = () => (now() - db.active.resting.start - db.active.resting.paused) / 1000;

function newDraft() {
  const id = db.active.cur, mine = setsOf(id), a = advice(id);
  const prev = mine[mine.length - 1];
  draft = { w: prev ? prev.w : (a.w ?? 0), r: prev ? prev.r : info(id).min };
}

async function awake() {
  try { if (db.active && !db.active.pausedAt && 'wakeLock' in navigator && !lock) {
    lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => lock = null); } } catch (e) {}
}
function alarm() {
  if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 400]);
  try { [0, .35, .7].forEach(t => { const o = audio.createOscillator(); o.frequency.value = 880; o.connect(audio.destination);
    o.start(audio.currentTime + t); o.stop(audio.currentTime + t + .2); }); } catch (e) {}
}
function closeRest() {
  const a = db.active; if (!a.resting) return;
  const el = restElapsed(), last = a.sets[a.sets.length - 1];
  if (last) { last.rest = Math.round(el); last.planned = a.resting.planned; last.over = Math.max(0, Math.round(el - a.resting.planned)); }
  a.resting = null;
}

const A = {
  go: v => { view = v; arg = null; },
  start: day => { db.active = { day, start: Date.now(), paused: 0, pausedAt: 0, plus30: 0, sets: [], cur: DAYS[day].ex[0][0], resting: null }; newDraft(); view = 'work'; },
  resume: () => { newDraft(); view = 'work'; },
  list: () => { view = 'list'; },
  pick: id => { closeRest(); db.active.cur = id; newDraft(); view = 'work'; },
  adj: k => { const [f, d] = k.split(':'); const step = f === 'w' ? info(db.active.cur).step : 1; draft[f] = Math.max(0, +(draft[f] + d * step).toFixed(2)); },
  done: () => {
    const a = db.active;
    a.sets.push({ ex: a.cur, name: info(a.cur).name, w: draft.w, r: draft.r, t: Date.now() });
    a.resting = { start: Date.now(), paused: 0, planned: db.rest }; beeped = false;
  },
  rep: d => { const s = db.active.sets[db.active.sets.length - 1]; s.r = Math.max(0, s.r + +d); draft.r = s.r; },
  base: s => { const r = db.active.resting; r.planned += +s - db.rest; db.rest = +s; beeped = restElapsed() >= r.planned; },
  plus: () => { db.active.resting.planned += 30; db.active.plus30++; beeped = restElapsed() >= db.active.resting.planned; },
  next: () => {
    closeRest();
    const a = db.active;
    if (setsOf(a.cur).length >= info(a.cur).sets) {
      const n = DAYS[a.day].ex.find(e => setsOf(e[0]).length < info(e[0]).sets);
      if (n) a.cur = n[0]; else { view = 'list'; return; }
    }
    newDraft();
  },
  undo: () => { if (confirm('¿Borrar la última serie?')) { db.active.sets.pop(); db.active.resting = null; newDraft(); } },
  pause: () => { const a = db.active; a.pausedAt = Date.now(); if (lock) lock.release(); },
  unpause: () => { const a = db.active, d = Date.now() - a.pausedAt; a.paused += d; if (a.resting) a.resting.paused += d; a.pausedAt = 0; },
  finish: () => {
    const a = db.active;
    if (!confirm(a.sets.length ? '¿Terminar y guardar la sesión?' : 'No hay series. ¿Salir sin guardar?')) return;
    if (a.pausedAt) A.unpause();
    closeRest();
    if (a.sets.length) { const s = { day: a.day, start: a.start, end: Date.now(), paused: a.paused, plus30: a.plus30, sets: a.sets }; db.sessions.push(s); arg = s.start; view = 'summary'; setTimeout(sync); }
    else view = 'home';
    db.active = null; if (lock) lock.release();
  },
  summary: i => { view = 'summary'; arg = +i; },
  login: () => {
    const email = document.getElementById('email').value.trim(), pass = document.getElementById('pass').value;
    syncMsg = 'Entrando…';
    login(email, pass).then(sync).catch(e => { syncMsg = 'No se pudo entrar. Revisa correo, contraseña y conexión. (' + e.message + ')'; render(); });
  },
  logout: () => { if (confirm('¿Cerrar sesión? Los datos del teléfono se quedan.')) logout(); },
  syncNow: () => { setTimeout(sync); },
  del: i => { if (confirm('¿Borrar esta sesión del historial?')) { db.sessions = db.sessions.filter(s => s.start !== +i); db.deleted[i] = 1; view = 'history'; setTimeout(sync); } },
  unit: u => { db.unit = u; db.cfgAt = Date.now(); setTimeout(sync); },
  edit: id => { view = 'edit'; arg = id; },
  saveCfg: () => {
    const v = n => Number(document.getElementById(n).value);
    const c = { sets: Math.round(v('sets')), min: Math.round(v('min')), max: Math.round(v('max')), step: v('step') };
    if (!(c.sets >= 1 && c.min >= 1 && c.max >= c.min && c.step > 0)) return alert('Revisa los valores.');
    db.cfg[arg] = c; db.cfgAt = Date.now(); setTimeout(sync); view = 'routine';
  },
  backup: () => {
    db.backup = Date.now(); save();
    const l = document.createElement('a');
    l.href = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: 'application/json' }));
    l.download = 'mi-gym-respaldo-' + new Date().toLocaleDateString('sv') + '.json'; l.click();
  },
  restore: () => {
    const f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json';
    f.onchange = async () => {
      try {
        const d = JSON.parse(await f.files[0].text());
        if (!Array.isArray(d.sessions) || !d.sessions.every(validSession)) throw 0;
        if (!confirm('Esto reemplaza el historial actual. ¿Continuar?')) return;
        db = Object.assign(blank(), d, { cfg: cleanCfg(d.cfg), unit: d.unit === 'kg' ? 'kg' : 'lb', rest: [60, 75, 90].includes(d.rest) ? d.rest : 75, active: null }); save(); view = 'home'; render(); sync();
      } catch (e) { alert('Ese archivo no es un respaldo válido.'); }
    };
    f.click();
  }
};

const btn = (act, val, label, cls = '') => `<button class="${cls}" data-a="${act}" data-v="${val}">${label}</button>`;
const stepper = (label, f) => `<div class="card"><p class="sub">${label}</p><div class="row step">${btn('adj', f + ':-1', '−')}<input id="in-${f}" data-f="${f}" type="number" inputmode="decimal" min="0" value="${draft[f]}" aria-label="${label}">${btn('adj', f + ':1', '+')}</div></div>`;

const V = {
  home() {
    const last = db.sessions[db.sessions.length - 1];
    const stale = last && Date.now() - (db.backup || db.sessions[0].start) > 14 * 864e5;
    return `<h1>¿Qué toca hoy?</h1>` +
      (db.active ? btn('resume', '', 'Continuar sesión de ' + DAYS[db.active.day].name, 'main') :
        Object.keys(DAYS).map(d => btn('routine', d, DAYS[d].name + `<span>${DAYS[d].desc}</span>`, 'day' + (d === 'push' ? ' main' : ''))).join('')) +
      (last ? `<p class="sub">Última sesión: ${DAYS[last.day].name}, ${new Date(last.start).toLocaleDateString('es-GT', { weekday: 'long', day: 'numeric', month: 'short' })}</p>` : '') +
      (stale ? `<p class="orange">Haz un respaldo: hace más de 2 semanas que no guardas una copia.</p>` : '') +
      btn('go', 'history', 'Historial y respaldo', 'ghost');
  },
  routine() {
    return `<div class="row"><h1>${DAYS[arg].name}</h1>${btn('go', 'home', 'Volver', 'ghost')}</div>` +
      btn('start', arg, 'Empezar sesión', 'main') + `<p class="sub">Toca un ejercicio para cambiar series, reps o salto de peso.</p>` +
      DAYS[arg].ex.map(e => { const c = info(e[0]), a = advice(e[0]);
        return `<button class="card${a.up ? ' up' : ''}" data-a="edit" data-v="${e[0]}"><h2>${c.name}</h2><span class="sub">${c.es}</span><span class="sub">${c.sets} series × ${c.min}–${c.max} reps${a.last ? ' · ' + a.last : ''}</span><span class="${a.up ? 'lime' : 'sub'}">${a.text}</span></button>`; }).join('');
  },
  edit() {
    const c = info(arg), day = Object.keys(DAYS).find(d => DAYS[d].ex.some(e => e[0] === arg));
    const f = (id, label) => `<label class="card"><span class="sub">${label}</span><input id="${id}" type="number" inputmode="decimal" value="${c[id]}"></label>`;
    return `<h1>${c.name}</h1>` + f('sets', 'Series') + f('min', 'Reps mínimas') + f('max', 'Reps máximas') + f('step', 'Salto de peso (' + db.unit + ')') +
      btn('saveCfg', '', 'Guardar', 'main') + btn('routine', day, 'Cancelar', 'ghost');
  },
  work() {
    const a = db.active, c = info(a.cur), n = setsOf(a.cur).length;
    if (a.pausedAt) return `<h1 class="center">Sesión en pausa</h1><p class="center big" id="clock"></p><p class="sub center">El descanso está congelado.</p>` + btn('unpause', '', 'Continuar', 'main') + btn('finish', '', 'Terminar sesión', 'ghost');
    const foot = btn('pause', '', '❚❚ Pausar sesión') + `<div class="grid3">${btn('list', '', 'Ejercicios', 'ghost')}${a.sets.length ? btn('undo', '', 'Deshacer', 'ghost') : '<span></span>'}${btn('finish', '', 'Terminar', 'ghost')}</div>`;
    if (a.resting) {
      const s = a.sets[a.sets.length - 1];
      return `<p class="sub center">${esc(c.name)} · serie ${n} de ${c.sets} hecha</p><div class="ring" id="ring"><div><span class="big" id="clock"></span><span class="sub" id="note"></span></div></div>` +
        `<div class="grid3">${[60, 75, 90].map(x => btn('base', x, mmss(x), db.rest === x ? 'main' : '')).join('')}</div>` + btn('plus', '', '+30 segundos') +
        `<div class="card center"><p class="sub">¿Cuántas reps hiciste?</p><div class="row step">${btn('rep', -1, '−')}<span class="big">${s.r}</span>${btn('rep', 1, '+')}</div></div>` +
        btn('next', '', n >= c.sets ? 'Siguiente ejercicio' : 'Empezar serie ' + (n + 1), 'main') + foot;
    }
    const ad = advice(a.cur);
    return `<p class="sub">${DAYS[a.day].name} · serie ${n + 1} de ${c.sets}</p><h1>${c.name}</h1><p class="sub">${c.es} · meta ${c.min}–${c.max} reps</p>` +
      `<p class="${ad.up ? 'lime' : 'sub'}">${ad.text}</p>${ad.last ? `<p class="sub">${ad.last}</p>` : ''}` +
      stepper('Peso (' + db.unit + ')', 'w') + stepper('Repeticiones', 'r') + btn('done', '', '✓ Serie hecha', 'main') + foot;
  },
  list() {
    const a = db.active;
    return `<h1>Ejercicios</h1><p class="sub">Toca el que quieras hacer, por si una máquina está ocupada.</p>` +
      DAYS[a.day].ex.map(e => { const c = info(e[0]), n = setsOf(e[0]).length;
        return `<button class="card" data-a="pick" data-v="${e[0]}"><h2>${n >= c.sets ? '✓ ' : ''}${c.name}</h2><span class="sub">${n} de ${c.sets} series</span></button>`; }).join('') +
      btn('finish', '', 'Terminar sesión', 'main');
  },
  summary() {
    const s = db.sessions.find(x => x.start === arg);
    if (!s) return `<h1>Sesión no encontrada</h1>` + btn('go', 'home', 'Volver', 'main');
    const over = s.sets.reduce((t, x) => t + (x.over || 0), 0);
    const card = (l, v, cls = '') => `<div class="card"><p class="sub">${l}</p><h1 class="${cls}">${v}</h1></div>`;
    const ids = [...new Set(s.sets.map(x => x.ex))];
    return `<h1>${DAYS[s.day].name} · ${new Date(s.start).toLocaleDateString('es-GT')}</h1>` +
      card('Tiempo total', Math.round((s.end - s.start) / 60000) + ' min') + card('Descanso de más', mmss(over), 'orange') +
      card('Veces que usaste +30 s', Number(s.plus30) || 0) + card('En pausa', mmss(s.paused / 1000)) +
      ids.map(id => { const a = s.sets.filter(x => x.ex === id); return `<div class="card"><h2>${esc((info(id) || a[0]).name || id)}</h2><p class="sub">${a.map(x => x.w + ' × ' + x.r).join(' · ')}</p></div>`; }).join('') +
      btn('go', 'home', 'Listo', 'main') + btn('del', arg, 'Borrar sesión', 'ghost');
  },
  history() {
    return `<div class="row"><h1>Historial</h1>${btn('go', 'home', 'Volver', 'ghost')}</div>` +
      `<div class="grid3" style="grid-template-columns:1fr 1fr">${['lb', 'kg'].map(u => btn('unit', u, u, db.unit === u ? 'main' : '')).join('')}</div>` +
      `<p class="sub">Cambiar la unidad no convierte los pesos ya anotados.</p>` +
      (user ? `<div class="card"><h2>Nube activada</h2><p class="sub">${esc(user.email)}</p><p class="sub">${esc(syncMsg)}</p>${btn('syncNow', '', 'Sincronizar ahora', 'main')}${btn('logout', '', 'Cerrar sesión', 'ghost')}</div>`
        : `<div class="card"><h2>Guardar en la nube</h2><input id="email" type="email" autocomplete="username" placeholder="Correo" aria-label="Correo"><input id="pass" type="password" autocomplete="current-password" placeholder="Contraseña" aria-label="Contraseña">${btn('login', '', 'Entrar', 'main')}<p class="sub">${esc(syncMsg)}</p></div>`) +
      btn('backup', '', 'Exportar respaldo') + btn('restore', '', 'Restaurar respaldo') +
      db.sessions.map(s => btn('summary', s.start, `${DAYS[s.day].name} · ${new Date(s.start).toLocaleDateString('es-GT')} · ${s.sets.length} series`, 'ghost')).reverse().join('');
  }
};
A.routine = d => { view = 'routine'; arg = d; };

function tick() {
  if (view !== 'work' || !db.active) return;
  const el = document.getElementById('clock'); if (!el) return;
  const a = db.active;
  if (a.pausedAt) { el.textContent = mmss((Date.now() - a.pausedAt) / 1000); return; }
  if (!a.resting) return;
  const left = a.resting.planned - restElapsed(), over = left <= 0;
  if (over && !beeped) { beeped = true; alarm(); }
  el.textContent = over ? '+' + mmss(-left) : mmss(Math.ceil(left));
  el.className = 'big' + (over ? ' orange' : '');
  document.getElementById('note').textContent = over ? 'de más' : 'de descanso';
  document.getElementById('ring').style.background = over ? '#FF9F43' : `conic-gradient(#C6F432 ${left / a.resting.planned * 100}%, #2A3037 0)`;
}
function render() { app.innerHTML = V[view](); tick(); awake(); }

app.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  try { audio = audio || new AudioContext(); audio.resume(); } catch (x) {}
  const before = view;
  A[b.dataset.a](b.dataset.v);
  save(); render();
  if (view !== before) scrollTo(0, 0);
});
app.addEventListener('input', e => { const f = e.target.dataset.f; if (f) draft[f] = Math.max(0, Number(e.target.value) || 0); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); awake(); } });
setInterval(tick, 250);
addEventListener('online', () => sync());
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render();
sync();
