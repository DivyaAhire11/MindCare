export function registerAppointmentRoutes({ app, pool, asyncRoute, hasRole, fail, intParam, text, transaction, APPOINTMENT_SELECT, appointmentScope, notify }) {
  app.get('/api/appointments', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    const scope = appointmentScope(req.session.user);
    const result = await pool.query(
      `${APPOINTMENT_SELECT} ${scope.sql}
       ORDER BY av.available_date DESC, av.start_time DESC`,
      scope.values
    );
    res.json({ appointments: result.rows });
  }));

  app.post('/api/appointments', hasRole('STUDENT'), asyncRoute(async (req, res) => {
    const slotId = intParam(req.body.availabilityId, 'Availability');
    const studentId = req.session.user.id;
    const appointment = await transaction(async (client) => {
      const student = await client.query(
        `SELECT id FROM users WHERE id = $1 AND role = 'STUDENT' AND status = 'ACTIVE' FOR UPDATE`,
        [studentId]
      );
      if (!student.rowCount) throw fail(401, 'Your student account is inactive.', 'ACCOUNT_INACTIVE');
      await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [studentId]);
      const owner = await client.query('SELECT counsellor_id FROM availability WHERE id = $1', [slotId]);
      if (!owner.rowCount) throw fail(409, 'That time is no longer available. Choose another slot.', 'SLOT_UNAVAILABLE');
      await client.query('SELECT pg_advisory_xact_lock($1::bigint)', [owner.rows[0].counsellor_id]);
      const slotResult = await client.query(
        `SELECT av.*, u.full_name AS counsellor_name, u.role AS counsellor_role,
                u.status AS counsellor_status
         FROM availability av JOIN users u ON u.id = av.counsellor_id
         WHERE av.id = $1 FOR UPDATE OF av, u`,
        [slotId]
      );
      const slot = slotResult.rows[0];
      if (!slot || !slot.is_active || slot.is_booked || slot.counsellor_role !== 'COUNSELLOR' || slot.counsellor_status !== 'ACTIVE') {
        throw fail(409, 'That time is no longer available. Choose another slot.', 'SLOT_UNAVAILABLE');
      }
      if (slot.counsellor_id === studentId) throw fail(400, 'You cannot book an appointment with your own account.', 'VALIDATION');
      const inFuture = await client.query(
        `SELECT ($1::date + $2::time) > CURRENT_TIMESTAMP + INTERVAL '2 hours' AS ok`,
        [slot.available_date, slot.start_time]
      );
      if (!inFuture.rows[0].ok) throw fail(400, 'Appointments must be booked at least two hours ahead.', 'VALIDATION');
      const conflict = await client.query(
        `SELECT 1
         FROM appointments ap JOIN availability other_slot ON other_slot.id = ap.availability_id
         WHERE ap.status IN ('PENDING', 'APPROVED')
           AND other_slot.available_date = $2
           AND other_slot.start_time < $3 AND other_slot.end_time > $4
           AND (ap.student_id = $1 OR ap.counsellor_id = $5)
         LIMIT 1`,
        [studentId, slot.available_date, slot.end_time, slot.start_time, slot.counsellor_id]
      );
      if (conflict.rowCount) throw fail(409, 'The student or counsellor already has an appointment at that time.', 'APPOINTMENT_CONFLICT');
      const inserted = await client.query(
        `INSERT INTO appointments (student_id, counsellor_id, availability_id, status)
         VALUES ($1, $2, $3, 'PENDING') RETURNING id`,
        [studentId, slot.counsellor_id, slot.id]
      );
      await client.query('UPDATE availability SET is_booked = TRUE WHERE id = $1', [slot.id]);
      await notify(client, slot.counsellor_id, 'A student has requested an appointment. Please review the request.', '/appointments');
      return inserted.rows[0];
    });
    res.status(201).json({ appointmentId: appointment.id, message: 'Your request was sent to the counsellor.' });
  }));

  app.patch('/api/appointments/:id', hasRole('STUDENT', 'COUNSELLOR', 'ADMIN'), asyncRoute(async (req, res) => {
    const appointmentId = intParam(req.params.id, 'Appointment');
    const status = text(req.body.status, 'Status', 20, true).toUpperCase();
    const user = req.session.user;
    const note = user.role === 'COUNSELLOR' ? text(req.body.counsellorNote, 'Note', 500) : null;
    if (!['CANCELLED', 'APPROVED', 'REJECTED', 'COMPLETED', 'NO_SHOW'].includes(status)) {
      throw fail(400, 'Choose a supported appointment status.', 'VALIDATION');
    }
    if (user.role === 'STUDENT' && status !== 'CANCELLED') throw fail(403, 'Students may only cancel their own appointments.', 'FORBIDDEN');
    if (user.role === 'COUNSELLOR' && !['APPROVED', 'REJECTED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'].includes(status)) {
      throw fail(403, 'You cannot make that appointment change.', 'FORBIDDEN');
    }
    await transaction(async (client) => {
      const result = await client.query(
        `${APPOINTMENT_SELECT}
         WHERE ap.id = $1
         FOR UPDATE OF ap`,
        [appointmentId]
      );
      const appt = result.rows[0];
      if (!appt) throw fail(404, 'Appointment not found.', 'NOT_FOUND');
      if (user.role === 'STUDENT' && appt.student_id !== user.id) throw fail(404, 'Appointment not found.', 'NOT_FOUND');
      if (user.role === 'COUNSELLOR' && appt.counsellor_id !== user.id) throw fail(404, 'Appointment not found.', 'NOT_FOUND');
      if (!['PENDING', 'APPROVED'].includes(appt.status)) throw fail(409, 'This appointment is no longer active.', 'INVALID_TRANSITION');

      if (status === 'APPROVED' || status === 'REJECTED') {
        if (user.role !== 'COUNSELLOR' || appt.status !== 'PENDING') throw fail(409, 'Only the assigned counsellor can decide a pending request.', 'INVALID_TRANSITION');
      }
      if (status === 'COMPLETED' || status === 'NO_SHOW') {
        if (user.role !== 'COUNSELLOR' || appt.status !== 'APPROVED') throw fail(409, 'Only the assigned counsellor can close an approved appointment.', 'INVALID_TRANSITION');
        const ended = await client.query(
          `SELECT ($1::date + $2::time) <= CURRENT_TIMESTAMP AS ok`,
          [appt.available_date, appt.end_time]
        );
        if (!ended.rows[0].ok) throw fail(400, 'An appointment can only be completed after its scheduled end time.', 'VALIDATION');
      }
      if (status === 'CANCELLED') {
        if (user.role === 'ADMIN' && !['PENDING', 'APPROVED'].includes(appt.status)) throw fail(409, 'This appointment cannot be cancelled.', 'INVALID_TRANSITION');
        const canCancel = await client.query(
          `SELECT ($1::date + $2::time) > CURRENT_TIMESTAMP + INTERVAL '2 hours' AS ok`,
          [appt.available_date, appt.start_time]
        );
        if (!canCancel.rows[0].ok && user.role !== 'ADMIN') throw fail(400, 'Appointments can only be cancelled at least two hours before they start. Contact the support centre for help.', 'CANCELLATION_WINDOW');
      }

      const updated = await client.query(
        `UPDATE appointments
         SET status = $1,
             counsellor_note = CASE WHEN $2::text IS NULL THEN counsellor_note ELSE $2 END
         WHERE id = $3
         RETURNING id`,
        [status, note, appointmentId]
      );
      if (['CANCELLED', 'REJECTED', 'COMPLETED', 'NO_SHOW'].includes(status)) {
        await client.query('UPDATE availability SET is_booked = FALSE WHERE id = $1', [appt.availability_id]);
      } else {
        await client.query('UPDATE availability SET is_booked = TRUE WHERE id = $1', [appt.availability_id]);
      }
      const message = {
        APPROVED: 'Your appointment request was approved.',
        REJECTED: 'Your appointment request was declined. Please choose another available time.',
        CANCELLED: user.role === 'STUDENT' ? 'A student has cancelled an appointment.' : 'An appointment was cancelled.',
        COMPLETED: 'Your counselling session was marked complete.',
        NO_SHOW: 'Your counsellor marked the appointment as missed.'
      }[status];
      const targetUser = user.role === 'STUDENT' ? appt.counsellor_id : appt.student_id;
      await notify(client, targetUser, message, '/appointments');
      return updated;
    });
    res.json({ message: 'Appointment updated.' });
  }));

}
