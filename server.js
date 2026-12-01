import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';
import pg from 'pg';
import { createAppointmentServices } from './src/services/appointments.js';
import { registerAuthRoutes } from './src/routes/auth.js';
import { registerDashboardRoutes } from './src/routes/dashboard.js';
import { registerAppointmentRoutes } from './src/routes/appointments.js';
import { registerAvailabilityRoutes } from './src/routes/availability.js';
import { registerDirectoryRoutes } from './src/routes/directory.js';
import { registerProfileRoutes } from './src/routes/profile.js';
import { registerAdminRoutes } from './src/routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_SIZE || 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : undefined
});
const app = express();
const PgSession = connectPgSimple(session);
const isProduction = process.env.NODE_ENV === 'production';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
if (isProduction && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
  throw new Error('SESSION_SECRET must contain at least 32 characters in production.');
}

app.disable('x-powered-by');
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: isProduction ? [] : null
    }
  },
  referrerPolicy: { policy: 'same-origin' }
}));
app.use(express.json({ limit: '32kb' }));
app.use((req, _res, next) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) req.body = {};
  next();
});
app.use(session({
  store: new PgSession({
    pool,
    tableName: 'user_sessions',
    createTableIfMissing: true
  }),
  name: 'mindcare.sid',
  secret: process.env.SESSION_SECRET || crypto.randomBytes(48).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const hasRole = (...roles) => asyncRoute(async (req, _res, next) => {
  if (!req.session.user) return next(fail(401, 'Please sign in to continue.', 'AUTH_REQUIRED'));
  const account = await pool.query('SELECT role, status FROM users WHERE id = $1', [req.session.user.id]);
  if (!account.rowCount || account.rows[0].status !== 'ACTIVE') {
    await new Promise((resolve) => req.session.destroy(() => resolve()));
    return next(fail(401, 'Your account is inactive. Contact your college administrator.', 'ACCOUNT_INACTIVE'));
  }
  req.session.user.role = account.rows[0].role;
  if (!roles.includes(account.rows[0].role)) return next(fail(403, 'You do not have permission to do that.', 'FORBIDDEN'));
  next();
});

function dashboardForRole(role) {
  if (role === 'COUNSELLOR') return '/counsellor/dashboard';
  if (role === 'ADMIN') return '/admin/dashboard';
  return '/student/dashboard';
}

async function activePageSession(req) {
  if (!req.session.user) return null;
  const account = await pool.query(
    "SELECT id, role, status FROM users WHERE id = $1",
    [req.session.user.id]
  );
  if (!account.rowCount || account.rows[0].status !== 'ACTIVE') {
    await new Promise((resolve) => req.session.destroy(() => resolve()));
    return null;
  }
  req.session.user.role = account.rows[0].role;
  return account.rows[0];
}

const protectPage = (allowedRoles) => asyncRoute(async (req, res, next) => {
  const account = await activePageSession(req);
  if (!account) return res.redirect('/login?reason=session_expired');
  if (allowedRoles && !allowedRoles.includes(account.role)) {
    return res.status(403).send('You do not have permission to access this page.');
  }
  next();
});

function csrfMatches(req) {
  const expected = req.session.csrfToken;
  const supplied = req.get('x-csrf-token');
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!csrfMatches(req)) return next(fail(403, 'Your session has expired. Refresh the page and try again.', 'CSRF_INVALID'));
  next();
});

function intParam(value, field) {
  if (!/^\d+$/.test(String(value || ''))) throw fail(400, `${field} must be a positive number.`, 'VALIDATION');
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw fail(400, `${field} must be a positive number.`, 'VALIDATION');
  return parsed;
}

function text(value, field, max, required = false) {
  if (typeof value !== 'string') {
    if (required) throw fail(400, `${field} is required.`, 'VALIDATION');
    return null;
  }
  const trimmed = value.trim();
  if (required && !trimmed) throw fail(400, `${field} is required.`, 'VALIDATION');
  if (trimmed.length > max) throw fail(400, `${field} must be ${max} characters or fewer.`, 'VALIDATION');
  return trimmed || null;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function csrfToken(req) {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  return req.session.csrfToken;
}

const appointmentServices = createAppointmentServices(pool);
const routeDependencies = { app, pool, asyncRoute, fail, hasRole, intParam, text, validDate, validTime, bcrypt, ...appointmentServices };
registerAuthRoutes({ ...routeDependencies, csrfToken, isProduction });
registerDashboardRoutes(routeDependencies);
registerAppointmentRoutes(routeDependencies);
registerAvailabilityRoutes(routeDependencies);
registerDirectoryRoutes(routeDependencies);
registerProfileRoutes(routeDependencies);
registerAdminRoutes(routeDependencies);

app.get('/design-system.css', (_req, res) => res.sendFile(path.join(__dirname, 'design-system.css')));
app.get('/ui.js', (_req, res) => res.sendFile(path.join(__dirname, 'ui.js')));
app.get('/app.js', (_req, res) => res.sendFile(path.join(__dirname, 'app.js')));
app.get('/views.js', (_req, res) => res.sendFile(path.join(__dirname, 'views.js')));
app.get('/icons.svg', (_req, res) => res.sendFile(path.join(__dirname, 'icons.svg')));
const pages = {
  '/appointments': 'appointments.html',
  '/book-appointment': 'book-appointment.html',
  '/counsellors': 'counsellors.html',
  '/availability': 'availability.html',
  '/wellness': 'wellness.html',
  '/support': 'support.html',
  '/profile': 'profile.html',
  '/admin/users': 'admin-users.html'
};
for (const [route, file] of Object.entries(pages)) {
  let roles = null;
  if (route === '/book-appointment') roles = ['STUDENT'];
  if (route === '/availability') roles = ['COUNSELLOR'];
  if (route === '/admin/users') roles = ['ADMIN'];
  if (route === '/counsellors') roles = ['STUDENT', 'ADMIN'];
  app.get(route, protectPage(roles), (_req, res) => res.sendFile(path.join(__dirname, 'pages', file)));
}
app.get(['/login', '/register'], asyncRoute(async (req, res) => {
  const account = await activePageSession(req);
  if (account) return res.redirect(dashboardForRole(account.role));
  const file = req.path === '/register' ? 'register.html' : 'login.html';
  res.sendFile(path.join(__dirname, 'pages', file));
}));
app.get('/dashboard', asyncRoute(async (req, res) => {
  const account = await activePageSession(req);
  if (!account) return res.redirect('/login?reason=session_expired');
  res.redirect(dashboardForRole(account.role));
}));
for (const roleDashboard of [
  ['/student/dashboard', 'STUDENT'],
  ['/counsellor/dashboard', 'COUNSELLOR'],
  ['/admin/dashboard', 'ADMIN']
]) {
  app.get(roleDashboard[0], protectPage([roleDashboard[1]]), (_req, res) =>
    res.sendFile(path.join(__dirname, 'pages', 'dashboard.html')));
}
app.get('/', asyncRoute(async (req, res) => {
  const account = await activePageSession(req);
  res.redirect(account ? dashboardForRole(account.role) : '/login');
}));
app.get('/healthz', asyncRoute(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
}));
app.use((_req, _res, next) => next(fail(404, 'That page could not be found.', 'NOT_FOUND')));
app.use((error, _req, res, _next) => {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON.', code: 'INVALID_JSON' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large.', code: 'PAYLOAD_TOO_LARGE' });
  }
  const known = Number.isInteger(error.status) && error.status >= 400 && error.status < 600;
  if (!known || error.code === '23505' || error.code === '23503') {
    console.error('MindCare request failed:', error);
  }
  if (error.code === '23505') {
    return res.status(409).json({ error: 'That time has just been booked or already exists. Refresh and try another.', code: 'CONFLICT' });
  }
  if (error.code === '23503') {
    return res.status(409).json({ error: 'This change conflicts with related records.', code: 'CONFLICT' });
  }
  res.status(known ? error.status : 500).json({
    error: known ? error.message : 'Something went wrong. Please try again.',
    code: known ? error.code || 'REQUEST_ERROR' : 'INTERNAL_ERROR'
  });
});

const server = app.listen(Number(process.env.PORT || 3000), () => {
  console.log(`MindCare listening on port ${server.address().port}`);
});

async function shutdown() {
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
