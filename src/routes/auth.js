import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';

export function registerAuthRoutes({ app, pool, asyncRoute, fail, text, csrfToken, isProduction }) {
  app.get('/api/session', asyncRoute(async (req, res) => {
    let user = null;
    if (req.session.user) {
      const result = await pool.query(
        `SELECT id, full_name, email, role, phone, roll_no, department, year_of_study,
                designation, specialization, qualification, experience_years, bio,
                office_location, languages, status
         FROM users WHERE id = $1 AND status = 'ACTIVE'`,
        [req.session.user.id]
      );
      if (!result.rowCount) {
        await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
      } else {
        user = result.rows[0];
        req.session.user = { id: user.id, role: user.role };
      }
    }
    res.json({
      user,
      csrfToken: csrfToken(req),
      ...(user ? {
        dashboardUrl: user.role === 'COUNSELLOR' ? '/counsellor/dashboard'
          : user.role === 'ADMIN' ? '/admin/dashboard' : '/student/dashboard',
        expiresAt: Date.now() + req.session.cookie.maxAge
      } : {})
    });
  }));

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many sign-in attempts. Please wait a few minutes and try again.' }
  });

  app.post('/api/login', loginLimiter, asyncRoute(async (req, res) => {
    const email = text(req.body.email, 'Email', 150, true).toLowerCase();
    if (typeof req.body.password !== 'string' || !req.body.password || req.body.password.length > 200) {
      throw fail(400, 'Enter a valid password.', 'VALIDATION');
    }
    const password = req.body.password;
    const result = await pool.query(
      `SELECT id, full_name, email, password_hash, role, status, phone, roll_no, department,
              year_of_study, designation, specialization, qualification, experience_years,
              bio, office_location, languages
       FROM users WHERE lower(email) = $1`,
      [email]
    );
    const account = result.rows[0];
    if (!account || account.status !== 'ACTIVE' || !(await bcrypt.compare(password, account.password_hash))) {
      throw fail(401, 'Email or password is incorrect.', 'INVALID_CREDENTIALS');
    }
    await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.user = { id: account.id, role: account.role };
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    await pool.query('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1', [account.id]);
    const { password_hash: _passwordHash, ...user } = account;
    res.json({
      user,
      csrfToken: req.session.csrfToken,
      dashboardUrl: account.role === 'COUNSELLOR' ? '/counsellor/dashboard'
        : account.role === 'ADMIN' ? '/admin/dashboard' : '/student/dashboard',
      expiresAt: Date.now() + req.session.cookie.maxAge
    });
  }));

  app.post('/api/register', loginLimiter, asyncRoute(async (req, res) => {
    const fullName = text(req.body.fullName, 'Name', 100, true);
    const email = text(req.body.email, 'Email', 150, true).toLowerCase();
    const rollNo = text(req.body.rollNo, 'Student ID', 30, true);
    const department = text(req.body.department, 'Department', 80, true);
    const yearOfStudy = Number(req.body.yearOfStudy);
    const phone = text(req.body.phone, 'Phone', 15);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw fail(400, 'Enter a valid college email address.', 'VALIDATION');
    }
    if (!Number.isInteger(yearOfStudy) || yearOfStudy < 1 || yearOfStudy > 6) {
      throw fail(400, 'Year of study must be between 1 and 6.', 'VALIDATION');
    }
    if (phone && !/^[+()\d -]{7,15}$/.test(phone)) {
      throw fail(400, 'Enter a valid phone number.', 'VALIDATION');
    }
    const password = req.body.password;
    if (typeof password !== 'string' || password.length < 12 || password.length > 200 ||
        !/[a-z]/.test(password) || !/[A-Z]/.test(password) ||
        !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      throw fail(400, 'Use at least 12 characters with uppercase and lowercase letters, a number, and a symbol.', 'VALIDATION');
    }
    const passwordHash = await bcrypt.hash(password, 12);
    let account;
    try {
      const result = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role, status, roll_no, department, year_of_study, phone)
         VALUES ($1, $2, $3, 'STUDENT', 'ACTIVE', $4, $5, $6, $7)
         RETURNING id, full_name, email, role, status, roll_no, department, year_of_study, phone`,
        [fullName, email, passwordHash, rollNo, department, yearOfStudy, phone]
      );
      account = result.rows[0];
    } catch (error) {
      if (error.code === '23505') throw fail(409, 'That email or student ID is already registered.', 'DUPLICATE_ACCOUNT');
      throw error;
    }
    await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
    req.session.user = { id: account.id, role: account.role };
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
    res.status(201).json({
      user: account,
      csrfToken: req.session.csrfToken,
      dashboardUrl: '/student/dashboard',
      expiresAt: Date.now() + req.session.cookie.maxAge
    });
  }));

  app.post('/api/logout', asyncRoute(async (req, res) => {
    await new Promise((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
    res.clearCookie('mindcare.sid', { httpOnly: true, secure: isProduction, sameSite: 'lax' });
    res.status(204).end();
  }));

}
