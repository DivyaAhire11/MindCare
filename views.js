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
      actions += '<button class="btn btn-outline btn-sm" data-action="reschedule-appointment" data-id="' + appointment.id + '" data-counsellor-id="' + appointment.counsellor_id + '">Reschedule</button>';
      actions += '<button class="btn btn-danger btn-sm" data-action="cancel-appointment" data-id="' + appointment.id + '">Cancel</button>';
    }
    if (user.role === 'STUDENT' && appointment.status === 'SUGGESTED') {
      actions += '<button class="btn btn-primary btn-sm" data-action="set-appointment" data-status="APPROVED" data-id="' + appointment.id + '">Accept time</button>' +
        '<button class="btn btn-outline btn-sm" data-action="set-appointment" data-status="REJECTED" data-id="' + appointment.id + '">Decline time</button>';
    }
    if (user.role === 'STUDENT' && ['REJECTED', 'CANCELLED'].includes(appointment.status)) {
      actions += '<a class="btn btn-outline btn-sm" href="/book-appointment?counsellor=' + appointment.counsellor_id + '" data-nav="book">Find another time</a>';
    }
    if (user.role === 'STUDENT' && appointment.status === 'COMPLETED') {
      actions += appointment.feedback_submitted
        ? '<span class="muted small">Feedback received</span>'
        : '<div class="feedback-actions" role="group" aria-label="Private session feedback">' +
          '<button class="btn btn-outline btn-sm" data-action="send-feedback" data-rating="5" data-id="' + appointment.id + '">Helpful</button>' +
          '<button class="btn btn-outline btn-sm" data-action="send-feedback" data-rating="3" data-id="' + appointment.id + '">Somewhat</button>' +
          '<button class="btn btn-outline btn-sm" data-action="send-feedback" data-rating="1" data-id="' + appointment.id + '">Not helpful</button></div>';
    }
    if (user.role === 'COUNSELLOR' && appointment.status === 'PENDING') {
      actions += '<button class="btn btn-primary btn-sm" data-action="set-appointment" data-status="APPROVED" data-session-type="' + esc(appointment.session_type) + '" data-id="' + appointment.id + '">Approve</button>' +
        '<button class="btn btn-danger btn-sm" data-action="set-appointment" data-status="REJECTED" data-id="' + appointment.id + '">Decline</button>' +
        '<button class="btn btn-outline btn-sm" data-action="suggest-time" data-id="' + appointment.id + '" data-session-type="' + esc(appointment.session_type) + '">Suggest another time</button>';
    }
    if (user.role === 'COUNSELLOR' && appointment.status === 'APPROVED' && appointment.can_complete) {
      actions += '<button class="btn btn-secondary btn-sm" data-action="set-appointment" data-status="COMPLETED" data-id="' + appointment.id + '">Complete</button>' +
        '<button class="btn btn-outline btn-sm" data-action="set-appointment" data-status="NO_SHOW" data-id="' + appointment.id + '">No-show</button>';
    }
    if (user.role === 'ADMIN' && ['PENDING', 'APPROVED'].includes(appointment.status)) {
      actions += '<button class="btn btn-danger btn-sm" data-action="cancel-appointment" data-id="' + appointment.id + '">Cancel</button>';
    }
    return actions ? '<div class="actions">' + actions + '</div>' : '';
  }

  function appointmentNextStep(appointment) {
    if (state.user.role === 'STUDENT') {
      if (appointment.status === 'PENDING') return 'Usually confirmed within 24 hours.';
      if (appointment.status === 'SUGGESTED') return 'Your counsellor suggested a different time. Review it below.';
      if (appointment.status === 'APPROVED') return 'Attend your ' + (appointment.session_type === 'ONLINE' ? 'online' : appointment.session_type === 'PHONE' ? 'phone' : 'in-person') + ' session.';
      if (appointment.status === 'COMPLETED') return 'Session complete.';
      if (appointment.status === 'REJECTED' || appointment.status === 'CANCELLED' || appointment.status === 'NO_SHOW') return 'Choose another time if you need support.';
    }
    if (state.user.role === 'COUNSELLOR') {
      if (appointment.status === 'PENDING') return 'Review this request and respond.';
      if (appointment.status === 'SUGGESTED') return 'Waiting for the student to respond.';
      if (appointment.status === 'APPROVED') return 'Prepare for the scheduled session.';
      if (appointment.status === 'COMPLETED') return 'Session complete.';
    }
    return appointment.status === 'PENDING' ? 'Awaiting counsellor confirmation.' : 'Appointment record.';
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
    return '<div class="table-wrap appointment-table-wrap"><table class="table appointment-table appointment-table-' + state.user.role.toLowerCase() + '"><thead><tr><th>' + counterpart + '</th>' + (state.user.role === 'ADMIN' ? '<th>Counsellor</th>' : '') + '<th>Date and time</th><th>Status</th><th>Next step</th></tr></thead><tbody>' +
      items.map(function (item) {
        return '<tr><td class="appointment-person"><div class="row"><span class="avatar">' + esc(window.MindCare.fmt.initials(appointmentPerson(item))) + '</span><span>' + esc(appointmentPerson(item)) + (state.user.role === 'COUNSELLOR' && item.roll_no ? '<small class="table-subtitle">' + esc(item.roll_no) + '</small>' : '') + '</span></div></td>' +
          (state.user.role === 'ADMIN' ? '<td>' + esc(item.counsellor_name) + '</td>' : '') +
          '<td>' + esc(appointmentTime(item)) + '<small class="table-subtitle">' + (item.session_type === 'ONLINE' && item.meeting_link
            ? '<a href="' + esc(item.meeting_link) + '" target="_blank" rel="noopener noreferrer">Join online session</a>'
            : esc(item.session_type === 'ONLINE' ? 'Online session' : item.session_type === 'PHONE' ? 'Phone session' : item.office_location || 'In-person session')) + '</small></td>' +
          '<td>' + statusBadge(item.status) + '</td><td class="appointment-next"><span class="small">' + esc(appointmentNextStep(item)) + '</span>' + appointmentActions(item) + '</td></tr>';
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
    var pendingHint = state.user.role === 'STUDENT' && stats.pending
      ? '<p class="alert alert-info mt-4" role="status">Usually confirmed within 24 hours.</p>' : '';
    var history = data.history && data.history.length
      ? '<section class="card mt-5"><div class="card-header"><div><h3>History</h3><p class="muted small mb-0">Past and closed appointments.</p></div></div>' + appointmentTable(data.history, 8) + '</section>' : '';
    return '<section class="grid ' + (state.user.role === 'ADMIN' ? 'grid-4' : 'grid-3') + '" aria-label="Summary">' + cards + '</section>' +
      '<div class="grid dashboard-columns"><section class="card"><div class="card-header"><div><h3>Upcoming appointments</h3><p class="muted small mb-0">' + esc(data.appointments.length ? 'Your next sessions and requests.' : 'Your upcoming sessions will appear here.') + '</p></div>' +
        '<a class="btn btn-outline btn-sm" href="/appointments" data-nav="appointments">View all</a></div>' + pendingHint + appointmentTable(data.appointments, 5) + history + '</section>' +
        '<aside><section class="card card-tint"><span class="stat-icon mb-4">' + icon('leaf') + '</span><h3>' + (state.user.role === 'STUDENT' ? 'A moment for yourself' : 'Keep support accessible') + '</h3><p class="small muted">' + (state.user.role === 'STUDENT' ? 'You do not need a specific reason to speak with a counsellor. Choose a time that works for you.' : 'A consistent, welcoming space can help students reach out when they need support.') + '</p>' + quickAction + '</section></aside></div>';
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
    var results = await Promise.all([
      request('/api/counsellors'),
      state.user.role === 'STUDENT' ? request('/api/availability') : Promise.resolve({ availability: [] })
    ]);
    var availability = results[1].availability;
    var topicTerms = {
      'Academic stress': ['academic', 'exam', 'study', 'stress', 'pressure'],
      Anxiety: ['anxiety', 'panic', 'worry'],
      'Sleep and burnout': ['sleep', 'burnout', 'fatigue', 'exhaustion', 'rest'],
      'Emotional well-being': ['emotional', 'wellbeing', 'well-being', 'relationship', 'mood', 'grief', 'self-esteem']
    };
    var people = results[0].counsellors.filter(function (person) {
      var searchable = [person.full_name, person.designation, person.specialization, person.qualification, person.languages, person.bio]
        .join(' ').toLowerCase();
      var topicText = [person.specialization, person.bio, person.qualification].join(' ').toLowerCase();
      var languageList = String(person.languages || '').split(/[;,/]/).map(function (language) { return language.trim().toLowerCase(); });
      var selectedTerms = topicTerms[state.counsellorTopic];
      return (!state.search || searchable.includes(state.search.toLowerCase()))
        && (!selectedTerms || selectedTerms.some(function (term) { return topicText.includes(term); }))
        && (!state.counsellorLanguage || languageList.includes(state.counsellorLanguage.toLowerCase()));
    });
    var topics = ['', 'Academic stress', 'Anxiety', 'Sleep and burnout', 'Emotional well-being'];
    var filters = topics.map(function (topic) {
      var label = topic || 'All';
      return '<button class="counsellor-filter-chip" type="button" data-action="filter-counsellor-topic" data-counsellor-topic aria-pressed="' +
        String(state.counsellorTopic === topic) + '" data-topic="' + esc(topic) + '">' + esc(label) + '</button>';
    }).join('');
    var languages = ['', 'English', 'Hindi', 'Marathi', 'Gujarati'];
    var languageOptions = languages.map(function (language) {
      return '<option value="' + esc(language) + '"' + (state.counsellorLanguage === language ? ' selected' : '') + '>' +
        esc(language || 'All languages') + '</option>';
    }).join('');
    var controls = '<section class="counsellor-toolbar" aria-label="Find a counsellor">' +
      '<div class="search counsellor-search">' + icon('search') +
        '<input class="input" id="counsellor-search" type="search" data-search aria-label="Search counsellors by name, specialty, or language" placeholder="Search counsellors" value="' + esc(state.search) + '"></div>' +
      '<div class="counsellor-filters" role="group" aria-label="Filter counsellors by topic">' + filters + '</div>' +
      '<div class="field counsellor-language"><label class="label" for="counsellor-language-filter">Language</label>' +
        '<select class="select" id="counsellor-language-filter" data-counsellor-language>' + languageOptions + '</select></div>' +
      '</section>' +
      '<p class="counsellor-reassurance">' + icon('check') + '<span>Sessions are private. You do not need to share a reason.</span></p>';
    var anyCard = state.user.role === 'STUDENT'
      ? '<article class="card counsellor-any-card"><div><p class="eyebrow">FLEXIBLE SUPPORT</p><h2>Any available counsellor</h2><p class="muted mb-0">Choose from the next available times without picking a specific counsellor.</p></div>' +
        '<a class="btn btn-primary" href="/book-appointment" data-nav="book">Find a time</a></article>'
      : '';
    var cards = people.length ? '<div class="grid counsellors-grid">' + people.map(function (person) {
      var bio = person.bio || 'Available to support students through college life.';
      var specialties = String(person.specialization || 'Student support').split(/[;,|]/)
        .map(function (item) { return item.trim(); }).filter(Boolean);
      var nextSlot = availability.find(function (slot) {
        return String(slot.counsellor_id) === String(person.id) && !slot.is_booked && !slot.student_conflict;
      });
      var nextTime = nextSlot
        ? dateLabel(nextSlot.available_date, { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + timeLabel(nextSlot.start_time)
        : 'No free times in the next 7 days';
      var experience = person.experience_years === null || person.experience_years === undefined || person.experience_years === ''
        ? 'Not listed'
        : person.experience_years + (Number(person.experience_years) === 1 ? ' year' : ' years');
      var languageText = person.languages || 'Ask when booking';
      return '<article class="card counsellor-card"><div class="counsellor-card-heading"><span class="avatar avatar-lg">' +
        esc(window.MindCare.fmt.initials(person.full_name)) + '</span><div><h2>' + esc(person.full_name) + '</h2><p>' +
        esc(person.designation || 'College counsellor') + '</p></div></div>' +
        '<div class="counsellor-specialties" aria-label="Specialties">' + specialties.map(function (specialty) {
          return '<span class="specialty-chip">' + esc(specialty) + '</span>';
        }).join('') + '</div>' +
        '<details class="counsellor-bio"><summary><span class="counsellor-bio-preview">' + esc(bio) + '</span>' +
          '<span class="counsellor-bio-more">Read more</span><span class="counsellor-bio-less">Read less</span></summary>' +
          '<p class="counsellor-bio-full">' + esc(bio) + '</p></details>' +
        '<div class="counsellor-details">' +
          '<div>' + icon('briefcase') + '<span><strong>Experience</strong><span>' + esc(experience) + '</span></span></div>' +
          '<div>' + icon('map-pin') + '<span><strong>Location</strong><span>' + esc(person.office_location || 'Contact the support centre') + '</span></span></div>' +
          '<div>' + icon('globe') + '<span><strong>Languages</strong><span>' + esc(languageText) + '</span></span></div>' +
        '</div>' +
        '<p class="counsellor-next-available"><span class="availability-dot" aria-hidden="true"></span><span><strong>Next available:</strong> ' + esc(nextTime) + '</span></p>' +
        (state.user.role === 'STUDENT'
          ? '<a class="btn btn-primary counsellor-book" href="/book-appointment?counsellor=' + encodeURIComponent(person.id) +
            '" data-nav="book" aria-label="Book a session with ' + esc(person.full_name) + '">Book a session</a>'
          : '') + '</article>';
    }).join('') + '</div>' : emptyState('No counsellors match these filters', 'Try a different search or clear the filters.',
      '<button class="btn btn-outline" type="button" data-action="clear-counsellor-filters">Clear filters</button>');
    return controls + anyCard + cards;
  }

  async function bookingView() {
    var result = await Promise.all([request('/api/counsellors'), request('/api/availability')]);
    var counsellors = result[0].counsellors;
    var slots = result[1].availability;
    var params = new URLSearchParams(location.search);
    var selectedId = params.get('counsellor') || '';
    var selectedTopic = params.get('topic') || '';
    var selectedLanguage = params.get('language') || '';
    var rescheduleId = params.get('reschedule') || '';
    var topics = Array.from(new Set(counsellors.map(function (person) { return person.specialization; }).filter(Boolean)));
    var languages = Array.from(new Set(counsellors.reduce(function (all, person) {
      return all.concat(String(person.languages || '').split(/[;,]/).map(function (value) { return value.trim(); }).filter(Boolean));
    }, [])));
    var topicOptions = '<option value="">All topics</option>' + topics.map(function (topic) {
      return '<option value="' + esc(topic) + '"' + (topic === selectedTopic ? ' selected' : '') + '>' + esc(topic) + '</option>';
    }).join('');
    var languageOptions = '<option value="">All languages</option>' + languages.map(function (language) {
      return '<option value="' + esc(language) + '"' + (language === selectedLanguage ? ' selected' : '') + '>' + esc(language) + '</option>';
    }).join('');
    var availablePeople = counsellors.filter(function (person) {
      return (!selectedTopic || person.specialization === selectedTopic)
        && (!selectedLanguage || String(person.languages || '').split(/[;,]/).map(function (value) { return value.trim(); }).includes(selectedLanguage));
    });
    var options = '<option value="">Any available</option>' + availablePeople.map(function (person) {
      return '<option value="' + person.id + '"' + (String(person.id) === selectedId ? ' selected' : '') + '>' + esc(person.full_name) + '</option>';
    }).join('');
    var filteredSlots = slots.filter(function (slot) {
      return (!selectedId || String(slot.counsellor_id) === selectedId)
        && (!selectedTopic || slot.specialization === selectedTopic)
        && (!selectedLanguage || String(slot.languages || '').split(/[;,]/).map(function (value) { return value.trim(); }).includes(selectedLanguage));
    });
    var freeSlots = filteredSlots.filter(function (slot) {
      return !slot.is_booked && !slot.student_conflict;
    });
    var dates = Array.from(new Set(freeSlots.map(function (slot) { return String(slot.available_date).slice(0, 10); })));
    var selectedCounsellor = counsellors.find(function (person) { return String(person.id) === selectedId; });
    var noAvailabilityMessage = selectedId && selectedCounsellor
      ? selectedCounsellor.full_name + ' has no open times in the next 7 days. Choose Any available or ask them to publish another slot.'
      : 'No counsellors have open times in the next 7 days for these filters. Clear the filters or ask a counsellor to publish availability.';
    var requestedDate = params.get('date') || '';
    var selectedDate = dates.includes(requestedDate) ? requestedDate : (dates[0] || '');
    var dateStrip = dates.length ? '<div class="date-strip" role="group" aria-label="Choose a date">' + dates.map(function (date) {
      var value = new Date(date + 'T00:00:00');
      return '<button class="date-chip" type="button" data-action="select-booking-date" data-date="' + esc(date) + '" aria-pressed="' + String(date === selectedDate) + '">' +
        '<span class="dow">' + esc(value.toLocaleDateString('en-IN', { weekday: 'short' })) + '</span><span class="day">' + esc(value.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })) + '</span></button>';
    }).join('') + '</div>' : '';
    var daySlots = filteredSlots.filter(function (slot) { return String(slot.available_date).slice(0, 10) === selectedDate; });
    var slotContent = !dates.length
      ? ''
      : '<section class="card mt-5"><h3>Available times</h3><div class="slot-grid">' + daySlots.map(function (slot) {
          var taken = slot.is_booked || slot.student_conflict;
          var blockedText = slot.student_conflict ? 'Conflicts with your appointment' : 'Taken';
          return '<button class="slot' + (taken ? ' slot-taken' : '') + '" type="button" data-action="book-slot" data-id="' + slot.id + '"' +
            (taken ? ' disabled aria-disabled="true"' : ' data-counsellor="' + esc(slot.counsellor_name) +
            '" data-date="' + esc(dateLabel(slot.available_date)) + '" data-time="' + esc(timeLabel(slot.start_time) + '–' + timeLabel(slot.end_time)) + ' title="' + esc(slot.counsellor_name) + '"') + '>' +
            esc(timeLabel(slot.start_time) + '–' + timeLabel(slot.end_time)) + '<small class="slot-counsellor">' + esc(slot.counsellor_name) + '</small>' +
            (taken ? '<small>' + esc(blockedText) + '</small>' : '') + '</button>';
        }).join('') + '</div></section>';
    var rescheduleInfo = rescheduleId ? '<p class="alert alert-info mt-4">Rescheduling releases your current time when you send this request. The new time will need counsellor approval.</p>' : '';
    return '<section class="card"><div class="card-header"><div><h3>Choose a counsellor, date and time</h3><p class="muted small mb-0">No reason is needed to book. Choose a topic or language, or select any available counsellor.</p></div></div>' +
      '<div class="grid grid-3 booking-filters"><div class="field"><label class="label" for="booking-topic">Topic</label><select class="select" id="booking-topic" data-filter-booking="topic">' + topicOptions + '</select></div>' +
      '<div class="field"><label class="label" for="booking-language">Language</label><select class="select" id="booking-language" data-filter-booking="language">' + languageOptions + '</select></div>' +
      '<div class="field"><label class="label" for="counsellor-filter">1. Counsellor</label><select class="select" id="counsellor-filter" data-filter-counsellor>' + options + '</select></div></div>' +
      '<div class="field"><p class="label">2. Choose a date (next 7 days)</p>' +
        (dateStrip || '<p class="small muted" role="status">' + esc(noAvailabilityMessage) + '</p>') + '</div>' +
      rescheduleInfo + '<div class="notice-line"><span class="stat-icon">' + icon('check') + '</span><span>Requests need counsellor approval before your session is confirmed.</span></div></section>' + slotContent +
      '<dialog class="booking-dialog" id="booking-confirm-dialog" aria-labelledby="booking-confirm-title"><form data-form="booking-confirm">' +
        '<div class="card-header"><div><p class="eyebrow">APPOINTMENT REQUEST</p><h2 id="booking-confirm-title">Appointment details</h2><p class="small muted" data-booking-summary></p></div>' +
        '<button class="icon-btn" type="button" data-action="close-booking-confirm" aria-label="Close">×</button></div>' +
        '<input type="hidden" name="availabilityId"><input type="hidden" name="rescheduleId" value="' + esc(rescheduleId) + '">' +
        '<div data-booking-details><div class="field"><label class="label" for="session-type">Session type</label><select class="select" id="session-type" name="sessionType" required><option value="IN_PERSON">In person</option><option value="ONLINE">Online</option><option value="PHONE">Phone</option></select></div>' +
        '<div class="field"><label class="label" for="student-note">Optional note <span class="muted">(no reason needed)</span></label><textarea class="textarea" id="student-note" name="studentNote" maxlength="500" placeholder="Share anything that may help prepare for your session."></textarea><p class="hint">Only the counsellor assigned to this appointment can see this note.</p></div>' +
        '<label class="check urgent-check"><input type="checkbox" name="urgentHelp" data-urgent-help><span>I need to talk urgently</span></label>' +
        '<div class="alert alert-warning urgent-helplines hidden" data-urgent-helplines><div><strong>If you or someone else is in immediate danger, call <a href="tel:112">112</a>.</strong><p class="small mb-0">For mental health support, call <a href="tel:14416">Tele-MANAS 14416</a>, available 24 hours a day.</p><a href="/support" data-nav="support">View all support contacts</a></div></div>' +
        '<div class="row row-between mt-4"><button class="btn btn-outline" type="button" data-action="close-booking-confirm">Go back</button><button class="btn btn-primary" type="button" data-action="review-booking">Review request</button></div></div>' +
        '<div class="hidden" data-booking-review><h3>Review and confirm</h3><p class="small" data-booking-review-summary></p><p class="alert alert-info">You can cancel or reschedule up to 2 hours before the appointment. This request is pending until the counsellor confirms it.</p>' +
        '<div class="row row-between mt-4"><button class="btn btn-outline" type="button" data-action="back-to-booking-details">Back to details</button><button class="btn btn-primary" type="submit">Send request</button></div></div></form></dialog>';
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
    var selectedCategory = new URLSearchParams(location.search).get('category') || '';
    var resources = selectedCategory ? data.resources.filter(function (resource) { return resource.category === selectedCategory; }) : data.resources;
    var chips = ['<button class="pill" type="button" data-action="filter-wellness" data-category="" aria-pressed="' + String(!selectedCategory) + '">All</button>']
      .concat(categories.map(function (category) {
        return '<button class="pill" type="button" data-action="filter-wellness" data-category="' + esc(category) + '" aria-pressed="' + String(category === selectedCategory) + '">' + esc(category) + '</button>';
      })).join('');
    var cards = resources.map(function (resource) {
      return '<article class="card resource-card"><div class="row row-between"><span class="tag">' + esc(resource.resource_type) + '</span><span class="muted small">' + esc(resource.read_minutes) + ' min read</span></div>' +
        '<h3 class="mt-4">' + esc(resource.title) + '</h3><p class="muted small">' + esc(resource.summary) + '</p><button class="btn btn-outline btn-sm" type="button" data-action="open-resource" data-resource-id="' + resource.id + '">Read resource</button></article>';
    }).join('');
    var dialogs = resources.map(function (resource) {
      return '<dialog class="resource-dialog" id="resource-dialog-' + resource.id + '" aria-labelledby="resource-title-' + resource.id + '">' +
        '<div class="card-header"><div><p class="eyebrow">' + esc(resource.category) + '</p><h2 id="resource-title-' + resource.id + '">' + esc(resource.title) + '</h2></div>' +
        '<button class="icon-btn" type="button" data-action="close-resource" data-resource-id="' + resource.id + '" aria-label="Close">×</button></div>' +
        '<p class="small muted">' + esc(resource.read_minutes) + ' min read · ' + esc(resource.resource_type) + '</p><p class="resource-content">' + esc(resource.content).replace(/\n/g, '<br>') + '</p>' +
        '<button class="btn btn-outline" type="button" data-action="close-resource" data-resource-id="' + resource.id + '">Close</button></dialog>';
    }).join('');
    return '<section class="card mb-5"><h3>Browse by topic</h3><div class="pills" role="group" aria-label="Filter wellness topics">' + chips + '</div></section>' +
      (resources.length ? '<div class="grid grid-auto">' + cards + '</div>' : emptyState('No resources in this topic', 'Choose another topic or clear your search.')) + dialogs;
  }

  async function supportView() {
    var data = await request('/api/support');
    var contacts = data.contacts.filter(function (contact) {
      return !state.search || [contact.name, contact.contact_type, contact.description, contact.phone, contact.available_hours].join(' ').toLowerCase().includes(state.search.toLowerCase());
    });
    if (!contacts.length) return emptyState('No contacts found', state.search ? 'Try another search.' : 'Support contacts have not been added yet. Contact your college administrator.');
    return '<div class="grid grid-auto">' + contacts.map(function (contact) {
      var phone = contact.phone ? contact.phone.split(/[\/,|;]/).map(function (value) {
        var display = value.trim();
        var number = display.replace(/[^\d+]/g, '');
        return number.length >= 7 ? '<p class="mb-0"><a class="contact-phone" href="tel:' + esc(number) + '">' + esc(display) + '</a></p>' : '';
      }).join('') : '';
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
    var deletionSection = user.role === 'STUDENT'
      ? '<section class="card profile-card mt-5 account-deletion"><h3>Delete my account</h3><p class="small muted">Your account is deactivated immediately. You have 7 days to cancel deletion from the link sent to your email.</p>' +
        '<button class="btn btn-danger" type="button" data-action="open-account-deletion">Review account deletion</button></section>' +
        '<dialog class="account-deletion-dialog" id="account-deletion-dialog" aria-labelledby="account-deletion-title">' +
        '<form data-form="account-deletion"><div class="card-header"><div><p class="eyebrow">ACCOUNT DELETION</p><h2 id="account-deletion-title">Review what happens next</h2></div>' +
        '<button class="icon-btn" type="button" data-action="close-account-deletion" aria-label="Close">×</button></div>' +
        '<p>After you confirm, you will be signed out and cannot sign in while deletion is pending. You can cancel within 7 days using the emailed link. Pending and upcoming appointments will be cancelled.</p>' +
        '<div class="deletion-data-list"><h3>Deleted</h3><ul><li>Your profile and direct contact details</li><li>Notifications, verification tokens, preferences, check-ins, chat history and feedback associated with your account</li></ul>' +
        '<h3>Anonymised</h3><ul><li>Completed appointment records: your name, email, phone number and student ID are removed</li><li>Any retained safety-case record has account identifiers removed</li></ul>' +
        '<h3>Retained</h3><ul><li>Completed appointment date, time and status</li><li>Clinical notes and safety-case records follow the configured retention policy; retained clinical notes are visible only to the assigned counsellor</li><li>A non-identifying deletion audit record</li></ul></div>' +
        '<div class="field"><label class="label" for="delete-account-current-password">Current password</label><input class="input" id="delete-account-current-password" name="currentPassword" type="password" autocomplete="current-password" maxlength="200" required></div>' +
        '<div class="field"><label class="label" for="delete-account-confirmation">Type DELETE to confirm</label><input class="input" id="delete-account-confirmation" name="confirmation" required pattern="DELETE" autocomplete="off"></div>' +
        '<div class="row"><button class="btn btn-outline" type="button" data-action="close-account-deletion">Keep my account</button><button class="btn btn-danger" type="submit">Deactivate and schedule deletion</button></div></form></dialog>'
      : '';
    return '<section class="card profile-card"><div class="row mb-5"><span class="avatar avatar-lg avatar-teal">' + esc(window.MindCare.fmt.initials(user.full_name)) + '</span><div><h3 class="mb-0">' + esc(user.full_name) + '</h3><span class="muted small">' + esc(roleLabels[user.role]) + ' · ' + esc(user.email) + '</span></div></div>' +
      '<form data-form="profile"><div class="field"><label class="label" for="profile-name">Full name</label><input class="input" id="profile-name" name="fullName" maxlength="100" required value="' + esc(user.full_name) + '"></div>' +
      '<div class="field"><label class="label" for="profile-email">College email</label><input class="input" id="profile-email" type="email" value="' + esc(user.email) + '" disabled><p class="hint">Contact your administrator to change your account email.</p></div>' +
      (user.role === 'STUDENT' ? '<div class="profile-facts small"><span><strong>Student ID</strong> ' + esc(user.roll_no || 'Not set') + '</span><span><strong>Department</strong> ' + esc(user.department || 'Not set') + '</span><span><strong>Year</strong> ' + esc(user.year_of_study || 'Not set') + '</span></div>' :
        user.role === 'COUNSELLOR' ? '<div class="profile-facts small mb-4"><span><strong>Specialization</strong> ' + esc(user.specialization || 'Not set') + '</span><span><strong>Qualification</strong> ' + esc(user.qualification || 'Not set') + '</span></div>' : '<p class="small muted">Platform administrator</p>') +
      '<div class="field mt-4"><label class="label" for="profile-phone">Phone</label><input class="input" id="profile-phone" name="phone" type="tel" maxlength="15" value="' + esc(user.phone || '') + '"></div>' +
      (user.role === 'COUNSELLOR' ? '<div class="field"><label class="label" for="profile-office">Office location</label><input class="input" id="profile-office" name="officeLocation" maxlength="120" required value="' + esc(user.office_location || '') + '"></div><div class="field"><label class="label" for="profile-languages">Languages</label><input class="input" id="profile-languages" name="languages" maxlength="120" value="' + esc(user.languages || '') + '"></div><div class="field"><label class="label" for="profile-bio">Profile biography</label><textarea class="textarea" id="profile-bio" name="bio" maxlength="1500">' + esc(user.bio || '') + '</textarea></div>' : '') +
      '<button class="btn btn-primary" type="submit">Save profile</button></form></section>' +
      '<section class="card profile-card mt-5"><h3>Change password</h3><p class="small muted">Use a unique password. It must contain at least 12 characters with uppercase and lowercase letters, a number, and a symbol.</p>' +
      '<form data-form="password"><div class="field"><label class="label" for="current-password">Current password</label><div class="password-control"><input class="input" id="current-password" name="currentPassword" type="password" autocomplete="current-password" required maxlength="200"><button class="password-toggle" type="button" data-action="toggle-password" data-target="current-password">Show</button></div></div>' +
      '<div class="field"><label class="label" for="new-password-self">New password</label><div class="password-control"><input class="input" id="new-password-self" name="newPassword" data-password-watch type="password" autocomplete="new-password" required minlength="12" maxlength="200" aria-describedby="profile-password-strength"><button class="password-toggle" type="button" data-action="toggle-password" data-target="new-password-self">Show</button></div>' +
      '<meter class="password-meter" min="0" max="6" value="0" data-password-meter aria-label="Password strength"></meter><p class="hint" id="profile-password-strength" data-password-strength>Strength: enter a new password.</p></div>' +
      '<div class="field"><label class="label" for="confirm-password-self">Confirm new password</label><div class="password-control"><input class="input" id="confirm-password-self" name="confirmPassword" type="password" autocomplete="new-password" required minlength="12" maxlength="200"><button class="password-toggle" type="button" data-action="toggle-password" data-target="confirm-password-self">Show</button></div><p class="hint" data-password-match></p></div>' +
      '<button class="btn btn-outline" type="submit">Update password</button></form></section>' +
      '<section class="card profile-card mt-5"><h3>Privacy controls</h3><form data-form="notification-preferences"><label class="check"><input type="checkbox" name="inAppNotificationsEnabled"' + (user.in_app_notifications_enabled ? ' checked' : '') + '> <span>Receive in-app updates about my appointments and support activity</span></label><button class="btn btn-outline mt-4" type="submit">Save preferences</button></form>' +
      '<div class="row mt-5"><button class="btn btn-outline" type="button" data-action="download-data">Download my data</button></div>' +
      '<p class="hint mt-4">Manage your privacy rights under applicable law, including India DPDP Act. You can request account deletion below.</p></section>' + deletionSection;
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
