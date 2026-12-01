export function registerDirectoryRoutes({ app, pool, asyncRoute, hasRole, intParam, text }) {
  app.get('/api/counsellors', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    const result = await pool.query(
      `SELECT id, full_name, designation, specialization, qualification, experience_years,
              bio, office_location, languages
       FROM users
       WHERE role = 'COUNSELLOR' AND status = 'ACTIVE'
       ORDER BY full_name`
    );
    res.json({ counsellors: result.rows });
  }));

  app.get('/api/resources', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    const search = text(typeof req.query.search === 'string' ? req.query.search : '', 'Search', 100) || '';
    const result = await pool.query(
      `SELECT id, category, title, summary, content, resource_type, read_minutes
       FROM wellness_resources
       WHERE is_published = TRUE
         AND ($1 = '' OR to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(content, '') || ' ' || coalesce(category, ''))
           @@ plainto_tsquery('simple', $1))
       ORDER BY category, title`,
      [search]
    );
    res.json({ resources: result.rows });
  }));

  app.get('/api/support', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (_req, res) => {
    const result = await pool.query(
      `SELECT id, name, contact_type, description, phone, email, website, available_hours
       FROM support_contacts WHERE is_active = TRUE ORDER BY display_order, name`
    );
    res.json({ contacts: result.rows });
  }));

  app.get('/api/notifications', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    const result = await pool.query(
      `SELECT id, message, link_url, is_read, created_at
       FROM notifications WHERE user_id = $1
       ORDER BY created_at DESC LIMIT 30`,
      [req.session.user.id]
    );
    res.json({ notifications: result.rows });
  }));

  app.patch('/api/notifications/:id/read', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    const id = intParam(req.params.id, 'Notification');
    const result = await pool.query(
      'UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, req.session.user.id]
    );
    if (!result.rowCount) throw fail(404, 'Notification not found.', 'NOT_FOUND');
    res.json({ message: 'Notification marked as read.' });
  }));

}
