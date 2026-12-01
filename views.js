export function createViews(context) {
  const { state, request, esc, icon, dateLabel, timeLabel, statusBadge, emptyState, roleLabels } = context;
  function statTile(value, label, iconName, color) {
    return '<div class="card stat"><span class="stat-icon ' + (color || '') + '">' + icon(iconName) + '</span><div><div class="stat-value">' + esc(value) + '</div><div class="stat-label">' + esc(label) + '</div></div></div>';
  }

  function appointmentTime(appointment) {
    return dateLabel(appointment.available_date) + ' · ' + timeLabel(appointment.start_time);
  }

  function appointmentPerson(appointment) {
    return state.user.role === 'STUDENT' ? appointment.counsellor_name : appointment.student_name;
  }

  function appointmentActions(appointment) {
    var actions = '';
    var user = state.user;
    if (user.role === 'STUDENT' && ['PENDING', 'APPROVED'].includes(appointment.status) && appointment.can_cancel) {
      actions += '<button class="btn btn-danger btn-sm" data-action="cancel-appointment" data-id="' + appointment.id + '">Cancel</button>';
    }
    if (user.role === 'COUNSELLOR' && appointment.status === 'PENDING') {
      actions += '<button class="btn btn-primary btn-sm" data-action="set-appointment" data-status="APPROVED" data-id="' + appointment.id + '">Approve</button>' +
        '<button class="btn btn-danger btn-sm" data-action="set-appointment" data-status="REJECTED" data-id="' + appointment.id + '">Decline</button>';
    }
    if (user.role === 'COUNSELLOR' && appointment.status === 'APPROVED' && appointment.can_complete) {
      actions += '<button class="btn btn-secondary btn-sm" data-action="set-appointment" data-status="COMPLETED" data-id="' + appointment.id + '">Complete</button>' +
        '<button class="btn btn-outline btn-sm" data-action="set-appointment" data-status="NO_SHOW" data-id="' + appointment.id + '">No-show</button>';
    }
    if (user.role === 'ADMIN' && ['PENDING', 'APPROVED'].includes(appointment.status)) {
      actions += '<button class="btn btn-danger btn-sm" data-action="cancel-appointment" data-id="' + appointment.id + '">Cancel</button>';
    }
    return actions ? '<div class="actions">' + actions + '</div>' : '<span class="muted small">—</span>';
  }

  function appointmentTable(items, limit) {
    if (state.search) {
      var query = state.search.toLowerCase();
      items = items.filter(function (item) {
        return [appointmentPerson(item), item.counsellor_name, item.student_name, item.status, item.available_date, item.start_time]
          .join(' ').toLowerCase().includes(query);
      });
    }
    items = limit ? items.slice(0, limit) : items;
    if (!items.length) return emptyState('No appointments yet', 'When there is an appointment to show, it will appear here.', state.user.role === 'STUDENT' ? '<a class="btn btn-primary" href="/book-appointment" data-nav="book">Find a time</a>' : '');
    var counterpart = state.user.role === 'STUDENT' ? 'Counsellor' : state.user.role === 'COUNSELLOR' ? 'Student' : 'Student and counsellor';
    return '<div class="table-wrap"><table class="table"><thead><tr><th>' + counterpart + '</th>' + (state.user.role === 'ADMIN' ? '<th>Counsellor</th>' : '') + '<th>Date and time</th><th>Status</th><th>Next step</th></tr></thead><tbody>' +
      items.map(function (item) {
        return '<tr><td><div class="row"><span class="avatar">' + esc(window.MindCare.fmt.initials(appointmentPerson(item))) + '</span><span>' + esc(appointmentPerson(item)) + (state.user.role === 'COUNSELLOR' && item.roll_no ? '<small class="table-subtitle">' + esc(item.roll_no) + '</small>' : '') + '</span></div></td>' +
          (state.user.role === 'ADMIN' ? '<td>' + esc(item.counsellor_name) + '</td>' : '') +
          '<td>' + esc(appointmentTime(item)) + '<small class="table-subtitle">' + esc(item.office_location || '') + '</small></td>' +
          '<td>' + statusBadge(item.status) + '</td><td>' + appointmentActions(item) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  async function dashboardView() {
    var data = await request('/api/dashboard');
    var stats = data.stats;
    var cards;
    var quickAction;
    if (state.user.role === 'STUDENT') {
      cards = statTile(stats.upcoming, 'Upcoming sessions', 'cal') + statTile(stats.pending, 'Waiting for approval', 'clock', 'amber') + statTile(stats.completed, 'Sessions completed', 'check', 'lav');
      quickAction = '<a class="btn btn-primary" href="/book-appointment" data-nav="book">Book an appointment</a>';
    } else if (state.user.role === 'COUNSELLOR') {
      cards = statTile(stats.pending, 'Requests to review', 'clock', 'amber') + statTile(stats.upcoming, 'Upcoming sessions', 'cal') + statTile(stats.completed, 'Sessions completed', 'check', 'lav');
      quickAction = '<a class="btn btn-primary" href="/availability" data-nav="availability">Manage availability</a>';
    } else {
      cards = statTile(stats.students, 'Active students', 'users') + statTile(stats.counsellors, 'Active counsellors', 'user', 'lav') + statTile(stats.pending, 'Pending requests', 'clock', 'amber') + statTile(stats.appointments, 'Total appointments', 'cal');
      quickAction = '<a class="btn btn-primary" href="/admin/users" data-nav="users">Manage users</a>';
    }
    var firstName = state.user.full_name.split(/\s+/)[0];
    return '<section class="grid ' + (state.user.role === 'ADMIN' ? 'grid-4' : 'grid-3') + '" aria-label="Summary">' + cards + '</section>' +
      '<div class="grid dashboard-columns"><section class="card"><div class="card-header"><div><h3>Appointments</h3><p class="muted small mb-0">' + esc(data.appointments.length ? 'Your latest appointment activity.' : 'Your activity will appear here.') + '</p></div>' +
        '<a class="btn btn-outline btn-sm" href="/appointments" data-nav="appointments">View all</a></div>' + appointmentTable(data.appointments, 5) + '</section>' +
        '<aside class="stack"><section class="card card-tint"><span class="stat-icon mb-4">' + icon('leaf') + '</span><h3>' + (state.user.role === 'STUDENT' ? 'A moment for yourself' : 'Keep support accessible') + '</h3><p class="small muted">' + (state.user.role === 'STUDENT' ? 'You do not need a specific reason to speak with a counsellor. Choose a time that works for you.' : 'A consistent, welcoming space can help students reach out when they need support.') + '</p>' + quickAction + '</section>' +
        '<section class="card"><h3>Need support now?</h3><p class="small muted">See trusted college and external support contacts.</p><a class="btn btn-secondary btn-sm" href="/support" data-nav="support">Open support directory</a></section></aside></div>';
  }

  async function appointmentsView() {
    var data = await request('/api/appointments');
    var help = state.user.role === 'STUDENT'
      ? 'You can cancel a pending or approved appointment up to two hours before it begins.'
      : state.user.role === 'COUNSELLOR' ? 'Review new requests, keep your availability current, and close sessions after they end.' : 'Platform-wide appointments and their current status.';
    return '<section class="card"><div class="card-header"><div><h3>Appointment activity</h3><p class="muted small mb-0">' + esc(help) + '</p></div>' +
      (state.user.role === 'STUDENT' ? '<a class="btn btn-primary btn-sm" href="/book-appointment" data-nav="book">Book appointment</a>' : '') + '</div>' +
      appointmentTable(data.appointments) + '</section>';
  }

  async function counsellorsView() {
    var data = await request('/api/counsellors');
    var people = data.counsellors.filter(function (person) {
      return !state.search || [person.full_name, person.specialization, person.qualification, person.languages].join(' ').toLowerCase().includes(state.search.toLowerCase());
    });
    if (!people.length) return emptyState('No counsellors found', state.search ? 'Try another search.' : 'Counsellor profiles will appear here when available.');
    return '<div class="grid grid-auto">' + people.map(function (person) {
      return '<article class="card counsellor-card"><div class="row"><span class="avatar avatar-lg">' + esc(window.MindCare.fmt.initials(person.full_name)) + '</span><div><h3 class="mb-0">' + esc(person.full_name) + '</h3><p class="muted small mb-0">' + esc(person.designation || 'College counsellor') + '</p></div></div>' +
        '<p class="mt-4"><span class="tag">' + esc(person.specialization || 'Student support') + '</span></p>' +
        '<p class="small muted">' + esc(person.bio || 'Available to support students through college life.') + '</p>' +
        '<div class="profile-facts small"><span><strong>Experience</strong> ' + esc(person.experience_years || 0) + ' years</span><span><strong>Location</strong> ' + esc(person.office_location || 'Contact the support centre') + '</span><span><strong>Languages</strong> ' + esc(person.languages || 'Ask when booking') + '</span></div>' +
        (state.user.role === 'STUDENT' ? '<a class="btn btn-primary btn-sm mt-4" href="/book-appointment?counsellor=' + person.id + '" data-nav="book">View available times</a>' : '') + '</article>';
    }).join('') + '</div>';
  }

  async function bookingView() {
    var result = await Promise.all([request('/api/counsellors'), request('/api/availability')]);
    var counsellors = result[0].counsellors;
    var slots = result[1].availability;
    var selectedId = new URLSearchParams(location.search).get('counsellor') || '';
    var selected = slots.filter(function (slot) { return !selectedId || String(slot.counsellor_id) === selectedId; });
    var filtered = selected.filter(function (slot) {
      return !state.search || [slot.counsellor_name, slot.specialization, slot.available_date, slot.start_time].join(' ').toLowerCase().includes(state.search.toLowerCase());
    });
    var options = '<option value="">All counsellors</option>' + counsellors.map(function (person) {
      return '<option value="' + person.id + '"' + (String(person.id) === selectedId ? ' selected' : '') + '>' + esc(person.full_name) + ' · ' + esc(person.specialization || '') + '</option>';
    }).join('');
    var slotContent = filtered.length ? '<div class="grid grid-auto">' + filtered.map(function (slot) {
      return '<article class="card slot-card"><span class="tag">' + esc(slot.specialization || 'Counselling') + '</span><h3 class="mt-4 mb-0">' + esc(slot.counsellor_name) + '</h3><p class="muted small">' + esc(dateLabel(slot.available_date)) + '<br>' + esc(timeLabel(slot.start_time)) + '–' + esc(timeLabel(slot.end_time)) + '</p>' +
        '<button class="btn btn-primary btn-block" data-action="book-slot" data-id="' + slot.id + '">Request this time</button></article>';
    }).join('') + '</div>' : emptyState('No times available', state.search ? 'Try clearing your search or changing the counsellor filter.' : 'There are no bookable times right now. Please check again later.');
    return '<section class="card"><div class="card-header"><div><h3>Choose a counsellor and time</h3><p class="muted small mb-0">You do not need to share a reason to request an appointment.</p></div></div>' +
      '<div class="field booking-filter"><label class="label" for="counsellor-filter">Counsellor</label><select class="select" id="counsellor-filter" data-filter-counsellor>' + options + '</select></div>' +
      '<div class="notice-line"><span class="stat-icon">' + icon('check') + '</span><span>Requests are private and need approval before your session is confirmed.</span></div></section><div class="mt-5">' + slotContent + '</div>';
  }

  async function availabilityView() {
    var data = await request('/api/availability');
    var slots = data.availability.filter(function (slot) {
      return !state.search || [slot.available_date, slot.start_time].join(' ').toLowerCase().includes(state.search.toLowerCase());
    });
    var list = slots.length ? '<div class="table-wrap"><table class="table"><thead><tr><th>Date and time</th><th>Status</th><th></th></tr></thead><tbody>' +
      slots.map(function (slot) {
        var stateLabel = !slot.is_active ? 'Withdrawn' : slot.is_booked ? 'Booked' : 'Available';
        var badge = !slot.is_active ? statusBadge('CANCELLED') : slot.is_booked ? statusBadge('PENDING') : statusBadge('ACTIVE');
        return '<tr><td>' + esc(dateLabel(slot.available_date)) + '<small class="table-subtitle">' + esc(timeLabel(slot.start_time)) + '–' + esc(timeLabel(slot.end_time)) + '</small></td><td>' + badge + '</td><td>' +
          (slot.is_active && !slot.is_booked ? '<button class="btn btn-danger btn-sm" data-action="withdraw-slot" data-id="' + slot.id + '">Withdraw</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : emptyState('No availability published', 'Add a time to make it available for student requests.');
    return '<div class="grid availability-columns"><section class="card"><h3>Publish availability</h3><p class="small muted">Add a future time between 30 and 120 minutes. Existing appointments cannot be withdrawn.</p>' +
      '<form data-form="availability"><div class="field"><label class="label" for="slot-date">Date</label><input class="input" id="slot-date" type="date" name="date" required min="' + new Date().toISOString().slice(0, 10) + '"></div>' +
      '<div class="grid grid-2"><div class="field"><label class="label" for="slot-start">Start time</label><input class="input" id="slot-start" type="time" name="startTime" required></div>' +
      '<div class="field"><label class="label" for="slot-end">End time</label><input class="input" id="slot-end" type="time" name="endTime" required></div></div><button class="btn btn-primary" type="submit">Publish time</button></form></section>' +
      '<section class="card"><div class="card-header"><div><h3>Upcoming availability</h3><p class="muted small mb-0">Only unbooked times can be withdrawn.</p></div></div>' + list + '</section></div>';
  }

  async function wellnessView() {
    var query = state.search ? '?search=' + encodeURIComponent(state.search) : '';
    var data = await request('/api/resources' + query);
    if (!data.resources.length) return emptyState('No resources found', state.search ? 'Try another search term.' : 'Published wellness resources will appear here.');
    var categories = Array.from(new Set(data.resources.map(function (resource) { return resource.category; })));
    return '<div class="stack">' + categories.map(function (category) {
      return '<section><div class="section-head"><p class="eyebrow">WELLNESS TOPIC</p><h2>' + esc(category) + '</h2></div><div class="grid grid-auto">' +
        data.resources.filter(function (resource) { return resource.category === category; }).map(function (resource) {
          return '<article class="card resource-card"><div class="row row-between"><span class="tag">' + esc(resource.resource_type) + '</span><span class="muted small">' + esc(resource.read_minutes) + ' min read</span></div>' +
            '<h3 class="mt-4">' + esc(resource.title) + '</h3><p class="muted small">' + esc(resource.summary) + '</p><details><summary>Read resource</summary><p class="resource-content">' + esc(resource.content).replace(/\n/g, '<br>') + '</p></details></article>';
        }).join('') + '</div></section>';
    }).join('') + '</div>';
  }

  async function supportView() {
    var data = await request('/api/support');
    var contacts = data.contacts.filter(function (contact) {
      return !state.search || [contact.name, contact.contact_type, contact.description, contact.phone, contact.available_hours].join(' ').toLowerCase().includes(state.search.toLowerCase());
    });
    if (!contacts.length) return emptyState('No contacts found', state.search ? 'Try another search.' : 'Support contacts have not been added yet. Contact your college administrator.');
    return '<div class="grid grid-auto">' + contacts.map(function (contact) {
      var phone = contact.phone ? '<a class="contact-phone" href="tel:' + esc(contact.phone.replace(/[^\d+]/g, '')) + '">' + esc(contact.phone) + '</a>' : '';
      var email = contact.email ? '<p class="small mb-0"><a href="mailto:' + esc(contact.email) + '">' + esc(contact.email) + '</a></p>' : '';
      var websiteUrl = '';
      try {
        var parsedUrl = new URL(contact.website || '');
        if (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') websiteUrl = parsedUrl.href;
      } catch (_) {}
      var website = websiteUrl ? '<p class="small mb-0"><a href="' + esc(websiteUrl) + '" target="_blank" rel="noopener noreferrer">Visit website</a></p>' : '';
      return '<article class="card contact-card ' + (contact.contact_type === 'EMERGENCY' ? 'contact-emergency' : '') + '"><span class="stat-icon ' + (contact.contact_type === 'EMERGENCY' ? 'amber' : '') + '">' + icon('phone') + '</span><div><span class="tag">' + esc(contact.contact_type) + '</span><h3 class="mt-4">' + esc(contact.name) + '</h3><p class="small muted">' + esc(contact.description || '') + '</p>' + phone + email + website + '<p class="hint mt-4">' + esc(contact.available_hours || 'Availability not specified') + '</p></div></article>';
    }).join('') + '</div>';
  }

  async function usersView() {
    var params = new URLSearchParams();
    if (state.search) params.set('search', state.search);
    var role = new URLSearchParams(location.search).get('role');
    if (role) params.set('role', role);
    var query = params.toString() ? '?' + params.toString() : '';
    var data = await request('/api/admin/users' + query);
    return '<section class="card"><div class="card-header"><div><h3>People and access</h3><p class="muted small mb-0">Inactive accounts cannot sign in. Deactivating an account does not remove its records.</p></div>' +
      '<div class="row"><label class="small">Role <select class="select select-compact" data-filter-role><option value="">All roles</option><option>STUDENT</option><option>COUNSELLOR</option><option>ADMIN</option></select></label>' +
      '<button class="btn btn-primary btn-sm" type="button" data-action="toggle-create-user">Add account</button></div></div>' +
      '<form class="card admin-user-form hidden" data-form="admin-user"><h3>Create an account</h3><p class="small muted">Set an initial password and share it with the account holder through a private channel. They can change it from their profile.</p>' +
      '<div class="grid grid-2"><div class="field"><label class="label" for="new-role">Role</label><select class="select" id="new-role" name="role" data-new-role required><option value="STUDENT">Student</option><option value="COUNSELLOR">Counsellor</option><option value="ADMIN">Administrator</option></select></div>' +
      '<div class="field"><label class="label" for="new-name">Full name</label><input class="input" id="new-name" name="fullName" maxlength="100" required></div>' +
      '<div class="field"><label class="label" for="new-email">College email</label><input class="input" id="new-email" name="email" type="email" maxlength="150" required></div>' +
      '<div class="field"><label class="label" for="new-password">Initial password</label><input class="input" id="new-password" name="password" type="password" minlength="12" maxlength="200" autocomplete="new-password" required><p class="hint">12+ characters, upper/lowercase, number and symbol.</p></div>' +
      '<div class="field"><label class="label" for="new-phone">Phone (optional)</label><input class="input" id="new-phone" name="phone" type="tel" maxlength="15"></div>' +
      '<div class="field student-field"><label class="label" for="new-roll">Student ID</label><input class="input" id="new-roll" name="rollNo" maxlength="30" required></div>' +
      '<div class="field student-field"><label class="label" for="new-department">Department</label><input class="input" id="new-department" name="department" maxlength="80" required></div>' +
      '<div class="field student-field"><label class="label" for="new-year">Year of study</label><input class="input" id="new-year" name="yearOfStudy" type="number" min="1" max="6" required></div>' +
      '<div class="field counsellor-field hidden"><label class="label" for="new-designation">Designation</label><input class="input" id="new-designation" name="designation" maxlength="80"></div>' +
      '<div class="field counsellor-field hidden"><label class="label" for="new-specialization">Specialization</label><input class="input" id="new-specialization" name="specialization" maxlength="150"></div>' +
      '<div class="field counsellor-field hidden"><label class="label" for="new-qualification">Qualification</label><input class="input" id="new-qualification" name="qualification" maxlength="150"></div>' +
      '<div class="field counsellor-field hidden"><label class="label" for="new-experience">Experience (years)</label><input class="input" id="new-experience" name="experienceYears" type="number" min="0" max="60" value="0"></div>' +
      '<div class="field counsellor-field hidden"><label class="label" for="new-office">Office location</label><input class="input" id="new-office" name="officeLocation" maxlength="120"></div>' +
      '<div class="field counsellor-field hidden"><label class="label" for="new-languages">Languages</label><input class="input" id="new-languages" name="languages" maxlength="120"></div>' +
      '<div class="field counsellor-field hidden"><label class="label" for="new-bio">Profile biography</label><textarea class="textarea" id="new-bio" name="bio" maxlength="1500"></textarea></div></div>' +
      '<button class="btn btn-primary" type="submit">Create account</button></form>' +
      (data.users.length ? '<div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Role</th><th>Account</th><th>Details</th><th></th></tr></thead><tbody>' +
      data.users.map(function (person) {
        var details = person.role === 'STUDENT' ? [person.roll_no, person.department].filter(Boolean).join(' · ') : person.specialization || person.email;
        return '<tr data-user-role="' + esc(person.role) + '"><td>' + esc(person.full_name) + '<small class="table-subtitle">' + esc(person.email) + '</small></td><td>' + esc(roleLabels[person.role]) + '</td><td>' + statusBadge(person.status) + '</td><td>' + esc(details || '—') + '</td><td>' +
          (person.id !== state.user.id ? '<button class="btn btn-outline btn-sm" data-action="toggle-user" data-id="' + person.id + '" data-status="' + (person.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE') + '">' + (person.status === 'ACTIVE' ? 'Deactivate' : 'Activate') + '</button>' : '<span class="muted small">You</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : emptyState('No users found', state.search ? 'Try another search.' : 'Create the first account to get started.')) + '</section>';
  }

  async function profileView() {
    var user = state.user;
    return '<section class="card profile-card"><div class="row mb-5"><span class="avatar avatar-lg avatar-teal">' + esc(window.MindCare.fmt.initials(user.full_name)) + '</span><div><h3 class="mb-0">' + esc(user.full_name) + '</h3><span class="muted small">' + esc(roleLabels[user.role]) + ' · ' + esc(user.email) + '</span></div></div>' +
      '<form data-form="profile"><div class="field"><label class="label" for="profile-name">Full name</label><input class="input" id="profile-name" name="fullName" maxlength="100" required value="' + esc(user.full_name) + '"></div>' +
      '<div class="field"><label class="label" for="profile-email">College email</label><input class="input" id="profile-email" type="email" value="' + esc(user.email) + '" disabled><p class="hint">Contact your administrator to change your account email.</p></div>' +
      (user.role === 'STUDENT' ? '<div class="profile-facts small"><span><strong>Student ID</strong> ' + esc(user.roll_no || 'Not set') + '</span><span><strong>Department</strong> ' + esc(user.department || 'Not set') + '</span><span><strong>Year</strong> ' + esc(user.year_of_study || 'Not set') + '</span></div>' :
        user.role === 'COUNSELLOR' ? '<div class="profile-facts small mb-4"><span><strong>Specialization</strong> ' + esc(user.specialization || 'Not set') + '</span><span><strong>Qualification</strong> ' + esc(user.qualification || 'Not set') + '</span></div>' : '<p class="small muted">Platform administrator</p>') +
      '<div class="field mt-4"><label class="label" for="profile-phone">Phone</label><input class="input" id="profile-phone" name="phone" type="tel" maxlength="15" value="' + esc(user.phone || '') + '"></div>' +
      (user.role === 'COUNSELLOR' ? '<div class="field"><label class="label" for="profile-office">Office location</label><input class="input" id="profile-office" name="officeLocation" maxlength="120" required value="' + esc(user.office_location || '') + '"></div><div class="field"><label class="label" for="profile-languages">Languages</label><input class="input" id="profile-languages" name="languages" maxlength="120" value="' + esc(user.languages || '') + '"></div><div class="field"><label class="label" for="profile-bio">Profile biography</label><textarea class="textarea" id="profile-bio" name="bio" maxlength="1500">' + esc(user.bio || '') + '</textarea></div>' : '') +
      '<button class="btn btn-primary" type="submit">Save profile</button></form></section>' +
      '<section class="card profile-card mt-5"><h3>Change password</h3><p class="small muted">Use a unique password. It must contain at least 12 characters with uppercase and lowercase letters, a number, and a symbol.</p>' +
      '<form data-form="password"><div class="field"><label class="label" for="current-password">Current password</label><input class="input" id="current-password" name="currentPassword" type="password" autocomplete="current-password" required maxlength="200"></div>' +
      '<div class="field"><label class="label" for="new-password-self">New password</label><input class="input" id="new-password-self" name="newPassword" type="password" autocomplete="new-password" required minlength="12" maxlength="200"></div>' +
      '<button class="btn btn-outline" type="submit">Update password</button></form></section>';
  }

  return {
    dashboard: dashboardView,
    appointments: appointmentsView,
    book: bookingView,
    counsellors: counsellorsView,
    availability: availabilityView,
    wellness: wellnessView,
    support: supportView,
    users: usersView,
    profile: profileView
  };
}
