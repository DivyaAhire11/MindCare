export function createAppointmentServices(pool) {
  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  const APPOINTMENT_SELECT = `
    SELECT ap.id, ap.student_id, ap.counsellor_id, ap.status, ap.counsellor_note,
           ap.created_at, ap.updated_at, s.full_name AS student_name,
           s.roll_no, s.department, s.year_of_study,
           c.full_name AS counsellor_name, c.specialization, c.office_location,
           av.id AS availability_id, av.available_date, av.start_time, av.end_time,
           (av.available_date + av.start_time > CURRENT_TIMESTAMP + INTERVAL '2 hours') AS can_cancel,
           (av.available_date + av.end_time <= CURRENT_TIMESTAMP) AS can_complete
    FROM appointments ap
    JOIN users s ON s.id = ap.student_id
    JOIN users c ON c.id = ap.counsellor_id
    JOIN availability av ON av.id = ap.availability_id`;

  function appointmentScope(user) {
    if (user.role === 'STUDENT') return { sql: 'WHERE ap.student_id = $1', values: [user.id] };
    if (user.role === 'COUNSELLOR') return { sql: 'WHERE ap.counsellor_id = $1', values: [user.id] };
    return { sql: '', values: [] };
  }

  async function notify(client, userId, message, linkUrl) {
    await client.query(
      'INSERT INTO notifications (user_id, message, link_url) VALUES ($1, $2, $3)',
      [userId, message, linkUrl]
    );
  }

    return { transaction, APPOINTMENT_SELECT, appointmentScope, notify };
}
