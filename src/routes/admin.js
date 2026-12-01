export function registerAdminRoutes({ app, pool, asyncRoute, hasRole, fail, intParam, text, bcrypt }) {
  app.post('/api/admin/users', hasRole('ADMIN'), asyncRoute(async (req, res) => {
    const role = text(req.body.role, 'Role', 20, true).toUpperCase();
    if (!['STUDENT', 'COUNSELLOR', 'ADMIN'].includes(role)) throw fail(400, 'Choose a supported account role.', 'VALIDATION');
    const fullName = text(req.body.fullName, 'Name', 100, true);
    const email = text(req.body.email, 'Email', 150, true).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, 'Enter a valid email address.', 'VALIDATION');
    if (typeof req.body.password !== 'string' || req.body.password.length < 12 || req.body.password.length > 200 ||
        !/[a-z]/.test(req.body.password) || !/[A-Z]/.test(req.body.password) ||
        !/\d/.test(req.body.password) || !/[^A-Za-z0-9]/.test(req.body.password)) {
      throw fail(400, 'Use at least 12 characters with an uppercase letter, a lowercase letter, a number, and a symbol.', 'VALIDATION');
    }
    const phone = text(req.body.phone, 'Phone', 15);
    if (phone && !/^[+()\d -]{7,15}$/.test(phone)) throw fail(400, 'Enter a valid phone number.', 'VALIDATION');
    const values = {
      fullName,
      email,
      passwordHash: await bcrypt.hash(req.body.password, 12),
      role,
      phone
    };
    if (role === 'STUDENT') {
      values.rollNo = text(req.body.rollNo, 'Student ID', 30, true);
      values.department = text(req.body.department, 'Department', 80, true);
      values.year = Number(req.body.yearOfStudy);
      if (!Number.isInteger(values.year) || values.year < 1 || values.year > 6) throw fail(400, 'Year of study must be between 1 and 6.', 'VALIDATION');
    }
    if (role === 'COUNSELLOR') {
      values.designation = text(req.body.designation, 'Designation', 80, true);
      values.specialization = text(req.body.specialization, 'Specialization', 150, true);
      values.qualification = text(req.body.qualification, 'Qualification', 150, true);
      values.experience = req.body.experienceYears === '' || req.body.experienceYears == null ? 0 : Number(req.body.experienceYears);
      if (!Number.isInteger(values.experience) || values.experience < 0 || values.experience > 60) throw fail(400, 'Experience must be between 0 and 60 years.', 'VALIDATION');
      values.bio = text(req.body.bio, 'Biography', 1500);
      values.office = text(req.body.officeLocation, 'Office location', 120, true);
      values.languages = text(req.body.languages, 'Languages', 120);
    }
    try {
      const result = await pool.query(
        `INSERT INTO users (
           full_name, email, password_hash, role, status, phone, roll_no, department, year_of_study,
           designation, specialization, qualification, experience_years, bio, office_location, languages
         ) VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING id, full_name, email, role, status`,
        [
          values.fullName, values.email, values.passwordHash, values.role, values.phone,
          values.rollNo || null, values.department || null, values.year || null,
          values.designation || null, values.specialization || null, values.qualification || null,
          values.experience == null ? null : values.experience, values.bio || null, values.office || null, values.languages || null
        ]
      );
      res.status(201).json({ user: result.rows[0], message: 'Account created.' });
    } catch (error) {
      if (error.code === '23505') throw fail(409, 'An account already uses that email or student ID.', 'DUPLICATE_ACCOUNT');
      throw error;
    }
  }));

  app.get('/api/admin/users', hasRole('ADMIN'), asyncRoute(async (req, res) => {
    const roleQuery = typeof req.query.role === 'string' ? req.query.role : '';
    if (roleQuery && !['STUDENT', 'COUNSELLOR', 'ADMIN'].includes(roleQuery)) {
      throw fail(400, 'Choose a supported account role.', 'VALIDATION');
    }
    const role = roleQuery || null;
    const search = text(typeof req.query.search === 'string' ? req.query.search : '', 'Search', 100) || '';
    const result = await pool.query(
      `SELECT id, full_name, email, role, status, phone, roll_no, department,
              year_of_study, specialization, created_at
       FROM users
       WHERE ($1::text IS NULL OR role::text = $1)
         AND ($2 = '' OR full_name ILIKE '%' || $2 || '%' OR email ILIKE '%' || $2 || '%')
       ORDER BY role, full_name LIMIT 200`,
      [role, search]
    );
    res.json({ users: result.rows });
  }));

  app.patch('/api/admin/users/:id/status', hasRole('ADMIN'), asyncRoute(async (req, res) => {
    const targetId = intParam(req.params.id, 'User');
    const status = text(req.body.status, 'Status', 10, true).toUpperCase();
    if (!['ACTIVE', 'INACTIVE'].includes(status)) throw fail(400, 'Choose Active or Inactive.', 'VALIDATION');
    if (targetId === req.session.user.id && status === 'INACTIVE') throw fail(400, 'You cannot deactivate your own account.', 'VALIDATION');
    const result = await pool.query(
      'UPDATE users SET status = $1 WHERE id = $2 RETURNING id, full_name, email, role, status',
      [status, targetId]
    );
    if (!result.rowCount) throw fail(404, 'User not found.', 'NOT_FOUND');
    if (status === 'INACTIVE') {
      await pool.query(
        `DELETE FROM user_sessions
         WHERE sess::jsonb #>> '{user,id}' = $1`,
        [String(targetId)]
      );
    }
    res.json({ user: result.rows[0], message: `Account ${status.toLowerCase()}.` });
  }));

}
