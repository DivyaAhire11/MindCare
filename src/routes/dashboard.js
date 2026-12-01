export function registerDashboardRoutes({ app, pool, asyncRoute, hasRole, APPOINTMENT_SELECT }) {
  app.get('/api/dashboard', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    const user = req.session.user;
    if (user.role === 'STUDENT') {
      const [stats, appts] = await Promise.all([
        pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE ap.status = 'APPROVED' AND av.available_date + av.start_time > CURRENT_TIMESTAMP)::int AS upcoming,
             COUNT(*) FILTER (WHERE ap.status = 'PENDING')::int AS pending,
             COUNT(*) FILTER (WHERE ap.status = 'COMPLETED')::int AS completed
           FROM appointments ap JOIN availability av ON av.id = ap.availability_id
           WHERE ap.student_id = $1`,
          [user.id]
        ),
        pool.query(
          `${APPOINTMENT_SELECT} WHERE ap.student_id = $1
           ORDER BY av.available_date DESC, av.start_time DESC LIMIT 8`,
          [user.id]
        )
      ]);
      return res.json({ role: user.role, stats: stats.rows[0], appointments: appts.rows });
    }
    if (user.role === 'COUNSELLOR') {
      const [stats, appts] = await Promise.all([
        pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE ap.status = 'PENDING')::int AS pending,
             COUNT(*) FILTER (WHERE ap.status = 'APPROVED' AND av.available_date + av.start_time > CURRENT_TIMESTAMP)::int AS upcoming,
             COUNT(*) FILTER (WHERE ap.status = 'COMPLETED')::int AS completed
           FROM appointments ap JOIN availability av ON av.id = ap.availability_id
           WHERE ap.counsellor_id = $1`,
          [user.id]
        ),
        pool.query(
          `${APPOINTMENT_SELECT} WHERE ap.counsellor_id = $1
           ORDER BY (ap.status = 'PENDING') DESC, av.available_date, av.start_time LIMIT 10`,
          [user.id]
        )
      ]);
      return res.json({ role: user.role, stats: stats.rows[0], appointments: appts.rows });
    }
    const [stats, appts] = await Promise.all([
      pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM users WHERE role = 'STUDENT' AND status = 'ACTIVE') AS students,
           (SELECT COUNT(*)::int FROM users WHERE role = 'COUNSELLOR' AND status = 'ACTIVE') AS counsellors,
           (SELECT COUNT(*)::int FROM appointments WHERE status = 'PENDING') AS pending,
           (SELECT COUNT(*)::int FROM appointments) AS appointments`
      ),
      pool.query(`${APPOINTMENT_SELECT} ORDER BY ap.created_at DESC LIMIT 10`)
    ]);
    res.json({ role: user.role, stats: stats.rows[0], appointments: appts.rows });
  }));

}
