export function registerProfileRoutes({ app, pool, asyncRoute, hasRole, fail, text, bcrypt }) {
  app.patch('/api/profile', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    const userId = req.session.user.id;
    const name = text(req.body.fullName, 'Name', 100, true);
    const phone = text(req.body.phone, 'Phone', 15);
    if (phone && !/^[+()\d -]{7,15}$/.test(phone)) throw fail(400, 'Enter a valid phone number.', 'VALIDATION');
    let result;
    if (req.session.user.role === 'STUDENT') {
      result = await pool.query(
        `UPDATE users SET full_name = $1, phone = $2
         WHERE id = $3 AND role = 'STUDENT' AND status = 'ACTIVE'
         RETURNING id, full_name, email, role, phone, roll_no, department, year_of_study`,
        [name, phone, userId]
      );
    } else if (req.session.user.role === 'COUNSELLOR') {
      const bio = text(req.body.bio, 'Biography', 1500);
      const languages = text(req.body.languages, 'Languages', 120);
      const location = text(req.body.officeLocation, 'Office location', 120, true);
      result = await pool.query(
        `UPDATE users SET full_name = $1, phone = $2, bio = $3, languages = $4, office_location = $5
         WHERE id = $6 AND role = 'COUNSELLOR' AND status = 'ACTIVE'
         RETURNING id, full_name, email, role, phone, designation, specialization, qualification,
                   experience_years, bio, office_location, languages`,
        [name, phone, bio, languages, location, userId]
      );
    } else {
      result = await pool.query(
        `UPDATE users SET full_name = $1, phone = $2
         WHERE id = $3 AND role = 'ADMIN' AND status = 'ACTIVE'
         RETURNING id, full_name, email, role, phone`,
        [name, phone, userId]
      );
    }
    if (!result.rowCount) throw fail(404, 'Profile not found.', 'NOT_FOUND');
    res.json({ user: result.rows[0], message: 'Profile saved.' });
  }));

  app.patch('/api/password', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    if (typeof req.body.currentPassword !== 'string' || typeof req.body.newPassword !== 'string') {
      throw fail(400, 'Enter your current and new password.', 'VALIDATION');
    }
    const currentPassword = req.body.currentPassword;
    const newPassword = req.body.newPassword;
    if (newPassword.length < 12 || newPassword.length > 200 || !/[a-z]/.test(newPassword) ||
        !/[A-Z]/.test(newPassword) || !/\d/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword)) {
      throw fail(400, 'Use at least 12 characters with an uppercase letter, a lowercase letter, a number, and a symbol.', 'VALIDATION');
    }
    if (currentPassword === newPassword) throw fail(400, 'Choose a password different from your current one.', 'VALIDATION');
    const id = req.session.user.id;
    const result = await pool.query('SELECT password_hash FROM users WHERE id = $1 AND status = $2', [id, 'ACTIVE']);
    if (!result.rowCount || !(await bcrypt.compare(currentPassword, result.rows[0].password_hash))) {
      throw fail(400, 'Your current password is incorrect.', 'INVALID_PASSWORD');
    }
    const hash = await bcrypt.hash(newPassword, 12);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, id]);
    res.json({ message: 'Password changed.' });
  }));

}
