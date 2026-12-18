'use strict';

// Parkwise classroom server: shared JSON database, hashed passwords, and role-based API.
// Start with: node server.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const PORT = Number(process.env.PORT || 8000);
const HOST = '0.0.0.0';
const DATA_DIR = process.env.PARKWISE_DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'parkwise-data.json');
const SESSION_HOURS = 8;
const ROWS = 4, COLS = 6;
const DEFAULT_RATES = { base: 20, extra: 10, ev: 10, surge: 1.5 };
const SAMPLE_PLATES = [
  ['KA 05 M 9999', 'motorcycle'], ['MH 12 AB 1234', 'car'],
  ['KA 03 EV 4321', 'ev'], ['DL 01 C 5678', 'car'], ['DL 10 CE 8888', 'car']
];
const sessions = new Map();

function seedBays() {
  return Array.from({ length: ROWS * COLS }, (_, i) => {
    const row = Math.floor(i / COLS), col = i % COLS;
    const id = String.fromCharCode(65 + row) + (col + 1);
    const seedIndex = ['A1','A2','A3','B1','B2'].indexOf(id);
    const sample = seedIndex >= 0 ? SAMPLE_PLATES[seedIndex] : null;
    const vehicle = sample ? sample[1] :
      (['C1','C2','D5'].includes(id) ? 'ev' : (['B4','C5','D1'].includes(id) ? 'accessible' : 'car'));
    return { id, row, col, distance: row + col,
      status: sample ? 'occupied' : 'available', plate: sample ? sample[0] : '',
      vehicle, ticket: sample ? 1010 + ['A1','A2','A3','B1','B2'].indexOf(id) : null };
  });
}
function initialDB() {
  const bays = seedBays();
  const now = Date.now();
  const sessions = bays.filter(b => b.status === 'occupied').map((b, i) => ({
    ticket: b.ticket, userId: null, plate: b.plate, vehicle: b.vehicle, bay: b.id,
    row: b.row, col: b.col, status: 'Active', createdAt: now, entryAt: now - (i + 2) * 60000,
    exitAt: null, elapsedMs: 0, billableHours: null, fee: null, isSample: true
  }));
  return { users: [], vehicles: [], bays, sessions, rates: { ...DEFAULT_RATES },
    nextTicket: 1015, events: [{ at: now, text: 'Demo parking lot initialized', detail: 'Five sample vehicles loaded' }] };
}
fs.mkdirSync(DATA_DIR, { recursive: true });
let db;
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
catch { db = initialDB(); saveDB(); }
function saveDB() {
  const temp = DB_FILE + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(temp, DB_FILE);
}
function addEvent(text, detail) {
  db.events.unshift({ at: Date.now(), text, detail });
  db.events = db.events.slice(0, 40);
}
function json(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extraHeaders });
  res.end(body);
}
function fail(res, status, message) { json(res, status, { error: message }); }
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim()).filter(Boolean)
    .map(s => { const i = s.indexOf('='); return [s.slice(0, i), decodeURIComponent(s.slice(i + 1))]; }));
}
function currentUser(req) {
  const token = cookies(req).parkwise_session;
  const entry = token && sessions.get(token);
  if (!entry) return null;
  if (entry.expires < Date.now()) { sessions.delete(token); return null; }
  return db.users.find(u => u.id === entry.userId) || null;
}
function publicUser(user) {
  const { id, name, email, role, facility, facilityType } = user;
  return { id, name, email, role, facility: facility || '', facilityType: facilityType || '' };
}
function requireRole(req, res, role) {
  const user = currentUser(req);
  if (!user) { fail(res, 401, 'Please sign in again.'); return null; }
  if (role && user.role !== role) { fail(res, 403, 'This action is not available for your account role.'); return null; }
  return user;
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '', size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 64 * 1024) { reject(new Error('Request is too large.')); req.destroy(); return; }
      raw += chunk;
    });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('Invalid JSON request.')); } });
    req.on('error', reject);
  });
}
function validPlate(value) { return /^[A-Z]{2}\s?\d{2}\s?[A-Z]{1,3}\s?\d{4}$/.test(String(value || '').toUpperCase().replace(/-/g, ' ').trim().replace(/\s+/g, ' ')); }
function normalizePlate(value) { return String(value).toUpperCase().replace(/-/g, ' ').trim().replace(/\s+/g, ' '); }
function plateOwner(plate) { return db.vehicles.find(v => v.plate === plate); }
function vehicleFits(bay, type) {
  if (type === 'ev') return bay.vehicle === 'ev';
  if (type === 'accessible') return bay.vehicle === 'accessible';
  return bay.vehicle === 'car' || bay.vehicle === 'motorcycle';
}
function billableHours(ms) { return Math.max(1, Math.ceil(Math.max(0, ms) / 3600000)); }
function feeFor(type, hours) {
  const h = Math.max(1, hours), occupied = db.bays.filter(b => b.status !== 'available').length;
  const multiplier = occupied / db.bays.length > 0.8 ? Number(db.rates.surge) || 1.5 : 1;
  const base = Number(db.rates.base) || 0;
  const extra = Math.max(0, h - 1) * (Number(db.rates.extra) || 0);
  const ev = type === 'ev' ? h * (Number(db.rates.ev) || 0) : 0;
  return { base, extra, ev, multiplier, total: Math.round((base + extra + ev) * multiplier * 100) / 100 };
}
function safeSession(s) {
  return { ticket: s.ticket, plate: s.plate, vehicle: s.vehicle, bay: s.bay,
    row: s.row, col: s.col, status: s.status, createdAt: s.createdAt,
    entryAt: s.entryAt, exitAt: s.exitAt, elapsedMs: s.elapsedMs,
    billableHours: s.billableHours, fee: s.fee, isSample: !!s.isSample,
    customerName: db.users.find(u => u.id === s.userId)?.name || (s.isSample ? 'Sample vehicle' : 'Customer') };
}
function dashboardFor(user) {
  const sessions = db.sessions.map(safeSession).sort((a, b) => b.createdAt - a.createdAt);
  const counts = { total: db.bays.length, available: db.bays.filter(b => b.status === 'available').length,
    occupied: db.bays.filter(b => b.status === 'occupied').length, reserved: db.bays.filter(b => b.status === 'reserved').length };
  const basic = { user: publicUser(user), counts, rates: db.rates, events: db.events.slice(0, 15),
    occupancyRate: (counts.occupied + counts.reserved) / counts.total };
  if (user.role === 'provider') return { ...basic, bays: db.bays,
    vehicles: db.vehicles.map(v => ({ ...v, customerName: db.users.find(u => u.id === v.userId)?.name || 'Customer' })),
    sessions };
  return { ...basic,
    vehicles: db.vehicles.filter(v => v.userId === user.id),
    sessions: sessions.filter(s => db.sessions.some(raw => raw.ticket === s.ticket && raw.userId === user.id)) };
}
async function api(req, res, url) {
  const route = req.method + ' ' + url.pathname;
  if (route === 'GET /api/me') {
    const user = currentUser(req);
    return json(res, 200, user ? { user: publicUser(user) } : { user: null });
  }
  if (route === 'POST /api/auth/register') {
    const b = await readBody(req);
    const name = String(b.name || '').trim().slice(0, 80);
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    const role = b.role;
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, 'Enter your name and a valid email address.');
    if (password.length < 8) return fail(res, 400, 'Use a password with at least 8 characters.');
    if (!['customer', 'provider'].includes(role)) return fail(res, 400, 'Choose Customer or Parking provider.');
    if (db.users.some(u => u.email === email)) return fail(res, 409, 'An account with this email already exists. Sign in instead.');
    let facility = '', facilityType = '';
    if (role === 'provider') {
      facility = String(b.facility || '').trim().slice(0, 90);
      facilityType = String(b.facilityType || '').trim().slice(0, 50);
      if (!facility || !facilityType) return fail(res, 400, 'Enter your parking service name and choose its type.');
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
    const user = { id: crypto.randomUUID(), name, email, role, facility, facilityType, salt, passwordHash, createdAt: Date.now() };
    db.users.push(user); saveDB();
    return createSession(res, user, 201);
  }
  if (route === 'POST /api/auth/login') {
    const b = await readBody(req);
    const email = String(b.email || '').trim().toLowerCase();
    const user = db.users.find(u => u.email === email && u.role === b.role);
    if (!user) return fail(res, 401, 'Email, password, or account type is incorrect.');
    const hash = crypto.scryptSync(String(b.password || ''), user.salt, 64);
    const expected = Buffer.from(user.passwordHash, 'hex');
    if (hash.length !== expected.length || !crypto.timingSafeEqual(hash, expected)) return fail(res, 401, 'Email, password, or account type is incorrect.');
    return createSession(res, user, 200);
  }
  if (route === 'POST /api/auth/logout') {
    const token = cookies(req).parkwise_session;
    if (token) sessions.delete(token);
    return json(res, 200, { ok: true }, { 'Set-Cookie': 'parkwise_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  }
  const user = currentUser(req);
  if (!user) return fail(res, 401, 'Please sign in to continue.');
  if (route === 'GET /api/dashboard') return json(res, 200, dashboardFor(user));
  if (route === 'POST /api/vehicles' && user.role === 'customer') {
    const b = await readBody(req), plate = normalizePlate(b.plate), type = String(b.vehicleType || '');
    if (!validPlate(plate)) return fail(res, 400, 'Enter a valid vehicle number, for example DL 10 CE 8888.');
    if (!['car','motorcycle','ev','accessible'].includes(type)) return fail(res, 400, 'Choose a valid vehicle type.');
    const parked = db.sessions.find(session => session.plate === plate && ['Reserved','Active'].includes(session.status));
    if (parked) return fail(res, 409, 'That vehicle number is already in this parking lot.');
    const existing = plateOwner(plate);
    if (existing) return fail(res, 409, existing.userId === user.id ? 'This vehicle is already registered to your account.' : 'That vehicle number is already registered. Ask the parking provider to verify it.');
    db.vehicles.push({ id: crypto.randomUUID(), userId: user.id, plate, vehicleType: type, createdAt: Date.now() });
    addEvent(`${plate} registered`, `${user.name} added a customer vehicle`); saveDB();
    return json(res, 201, { ok: true });
  }
  if (route === 'POST /api/reservations' && user.role === 'customer') {
    const b = await readBody(req), vehicle = db.vehicles.find(v => v.id === b.vehicleId && v.userId === user.id);
    if (!vehicle) return fail(res, 404, 'Choose a vehicle registered to your account.');
    const open = db.sessions.find(s => s.plate === vehicle.plate && ['Reserved','Active'].includes(s.status));
    if (open) return fail(res, 409, 'This vehicle already has an open parking ticket.');
    const bay = db.bays.filter(x => x.status === 'available' && vehicleFits(x, vehicle.vehicleType))
      .sort((a, b) => a.distance - b.distance || a.row - b.row || a.col - b.col)[0];
    if (!bay) return fail(res, 409, 'No suitable bay is currently available.');
    const session = { ticket: db.nextTicket++, userId: user.id, plate: vehicle.plate, vehicle: vehicle.vehicleType,
      bay: bay.id, row: bay.row, col: bay.col, status: 'Reserved', createdAt: Date.now(), entryAt: null,
      exitAt: null, elapsedMs: 0, billableHours: null, fee: null, destination: String(b.destination || '').slice(0, 60), isSample: false };
    bay.status = 'reserved'; bay.plate = vehicle.plate; bay.ticket = session.ticket;
    db.sessions.unshift(session); addEvent(`${vehicle.plate} reserved ${bay.id}`, `Customer ${user.name} · ticket #${session.ticket}`); saveDB();
    return json(res, 201, { ok: true, ticket: session.ticket, bay: bay.id });
  }
  if (route === 'POST /api/entry' && user.role === 'provider') {
    const b = await readBody(req), session = db.sessions.find(s => s.ticket === Number(b.ticket));
    if (!session || session.status !== 'Reserved') return fail(res, 409, 'Choose a reservation that is waiting for entry.');
    const bay = db.bays.find(x => x.id === session.bay);
    session.status = 'Active'; session.entryAt = Date.now(); bay.status = 'occupied';
    addEvent(`${session.plate} entered ${session.bay}`, `Entry sensor · ticket #${session.ticket}`); saveDB();
    return json(res, 200, { ok: true });
  }
  if (route === 'POST /api/exit' && user.role === 'provider') {
    const b = await readBody(req), session = db.sessions.find(s => s.ticket === Number(b.ticket));
    if (!session || session.status !== 'Active' || !session.entryAt) return fail(res, 409, 'Choose an active session before triggering exit.');
    session.exitAt = Date.now(); session.elapsedMs = Math.max(0, session.exitAt - session.entryAt);
    session.billableHours = billableHours(session.elapsedMs);
    const charge = feeFor(session.vehicle, session.billableHours); session.fee = charge.total; session.status = 'Completed';
    const bay = db.bays.find(x => x.id === session.bay);
    if (bay) { bay.status = 'available'; bay.plate = ''; bay.ticket = null; }
    addEvent(`${session.plate} exited ${session.bay}`, `${formatElapsed(session.elapsedMs)} · ₹${session.fee.toFixed(2)} · ticket #${session.ticket}`); saveDB();
    return json(res, 200, { ok: true, elapsedMs: session.elapsedMs, billableHours: session.billableHours, fee: session.fee });
  }
  if (route === 'POST /api/rates' && user.role === 'provider') {
    const b = await readBody(req);
    const next = { base: Number(b.base), extra: Number(b.extra), ev: Number(b.ev), surge: Number(b.surge) };
    if (Object.values(next).some(n => !Number.isFinite(n) || n < 0) || next.surge < 1) return fail(res, 400, 'Rates must be valid non-negative numbers and surge must be at least 1.');
    db.rates = next; saveDB(); return json(res, 200, { ok: true });
  }
  return fail(res, 404, 'This action is unavailable for your account.');
}
function createSession(res, user, status) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId: user.id, expires: Date.now() + SESSION_HOURS * 3600000 });
  return json(res, status, { user: publicUser(user) }, { 'Set-Cookie': `parkwise_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_HOURS * 3600}` });
}
function formatElapsed(ms) {
  const mins = Math.floor(ms / 60000);
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed.');
    const publicFiles = {
      '/': ['index.html', 'text/html; charset=utf-8'],
      '/index.html': ['index.html', 'text/html; charset=utf-8'],
      '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
      '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
      '/favicon.svg': ['favicon.svg', 'image/svg+xml']
    };
    const file = publicFiles[url.pathname];
    if (!file) { res.writeHead(404); return res.end('Not found'); }
    const body = fs.readFileSync(path.join(__dirname, file[0]));
    res.writeHead(200, { 'Content-Type': file[1],
      'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) {
    if (res.headersSent) return res.destroy();
    fail(res, 500, err.message === 'Invalid JSON request.' ? err.message : 'The server could not complete that request.');
  }
});
server.listen(PORT, HOST, () => {
  console.log(`Parkwise is running at http://localhost:${PORT}`);
  console.log(`For another device on this Wi-Fi, use this computer's IPv4 address and port ${PORT}.`);
  console.log(`Shared project data is saved in ${DB_FILE}`);
  if (process.argv.includes('--open')) {
    const { execFile } = require('node:child_process');
    const url = `http://localhost:${PORT}/`;
    const command = process.platform === 'win32' ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url];
    execFile(command, args, err => { if (err) console.log(`Open ${url} in your browser.`); });
  }
});
server.on('error', err => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Open http://localhost:${PORT} if Parkwise is already running.` : err.message);
  process.exitCode = 1;
});
