export function registerAvailabilityRoutes({ app, pool, asyncRoute, hasRole, fail, intParam, validDate, validTime, transaction }) {
  app.get('/api/availability', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    const user = req.session.user;
    if (user.role === 'COUNSELLOR') {
      const result = await pool.query(
        `SELECT av.id, av.counsellor_id, av.available_date, av.start_time, av.end_time,
                av.is_active, av.is_booked
         FROM availability av
         WHERE av.counsellor_id = $1 AND av.available_date >= CURRENT_DATE
         ORDER BY av.available_date, av.start_time`,
        [user.id]
      );
      return res.json({ availability: result.rows });
    }
    const counsellorId = req.query.counsellorId ? intParam(req.query.counsellorId, 'Counsellor') : null;
    if (user.role === 'STUDENT') {
      const result = await pool.query(
        `SELECT av.id, av.counsellor_id, u.full_name AS counsellor_name, u.specialization,
                av.available_date, av.start_time, av.end_time
         FROM availability av JOIN users u ON u.id = av.counsellor_id
         WHERE av.is_active = TRUE AND av.is_booked = FALSE
           AND u.role = 'COUNSELLOR' AND u.status = 'ACTIVE'
           AND (av.available_date + av.start_time) > CURRENT_TIMESTAMP + INTERVAL '2 hours'
           AND ($1::int IS NULL OR av.counsellor_id = $1)
         ORDER BY av.available_date, av.start_time`,
        [counsellorId]
      );
      return res.json({ availability: result.rows });
    }
    const result = await pool.query(
      `SELECT av.id, av.counsellor_id, u.full_name AS counsellor_name, av.available_date,
              av.start_time, av.end_time, av.is_active, av.is_booked
       FROM availability av JOIN users u ON u.id = av.counsellor_id
       WHERE av.available_date >= CURRENT_DATE
       ORDER BY av.available_date, av.start_time`
    );
    res.json({ availability: result.rows });
  }));

  app.post('/api/availability', hasRole('COUNSELLOR'), asyncRoute(async (req, res) => {
    const date = req.body.date;
    const start = req.body.startTime;
    const end = req.body.endTime;
    if (!validDate(date)) throw fail(400, 'Enter a valid date.', 'VALIDATION');
    if (!validTime(start) || !validTime(end) || start >= end) throw fail(400, 'Choose a valid start and end time.', 'VALIDATION');
    const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    if (minutes(end) - minutes(start) < 30 || minutes(end) - minutes(start) > 120) {
      throw fail(400, 'Availability must be between 30 and 120 minutes.', 'VALIDATION');
    }
    const result = await transaction(async (client) => {
      const counsellorId = req.session.user.id;
      await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [counsellorId]);
      const future = await client.query(
        `SELECT ($1::date + $2::time) > CURRENT_TIMESTAMP + INTERVAL '2 hours'
                AND ($1::date + $2::time) < CURRENT_TIMESTAMP + INTERVAL '90 days' AS ok`,
        [date, start]
      );
      if (!future.rows[0].ok) throw fail(400, 'Availability must start at least two hours from now and within 90 days.', 'VALIDATION');
      const overlap = await client.query(
        `SELECT 1 FROM availability
         WHERE counsellor_id = $1 AND available_date = $2 AND is_active = TRUE
           AND start_time < $4::time AND end_time > $3::time
         LIMIT 1`,
        [counsellorId, date, start, end]
      );
      if (overlap.rowCount) throw fail(409, 'This time overlaps another active availability slot.', 'SLOT_CONFLICT');
      return client.query(
        `INSERT INTO availability (counsellor_id, available_date, start_time, end_time)
         VALUES ($1, $2, $3, $4)
         RETURNING id, counsellor_id, available_date, start_time, end_time, is_active, is_booked`,
        [counsellorId, date, start, end]
      );
    });
    res.status(201).json({ availability: result.rows[0], message: 'Availability published.' });
  }));

  app.patch('/api/availability/:id', hasRole('COUNSELLOR'), asyncRoute(async (req, res) => {
    const slotId = intParam(req.params.id, 'Availability');
    const result = await pool.query(
      `UPDATE availability av SET is_active = FALSE
       WHERE av.id = $1 AND av.counsellor_id = $2
         AND av.is_active = TRUE AND av.is_booked = FALSE
         AND av.available_date + av.start_time > CURRENT_TIMESTAMP
         AND NOT EXISTS (
           SELECT 1 FROM appointments ap
           WHERE ap.availability_id = av.id AND ap.status IN ('PENDING', 'APPROVED')
         )
       RETURNING av.id`,
      [slotId, req.session.user.id]
    );
    if (!result.rowCount) throw fail(409, 'This slot cannot be withdrawn. It may already be booked or has passed.', 'SLOT_UNAVAILABLE');
    res.json({ message: 'Availability withdrawn.' });
  }));

}
