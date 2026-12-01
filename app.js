import './ui.js';
import { createViews } from './views.js';

(function () {
  'use strict';

  var root = document.getElementById('app-root');
  var state = { user: null, csrf: null, view: 'dashboard', search: '', notifications: [], busy: false };
  var sessionExpiryTimer = null;
  var roleLabels = { STUDENT: 'Student', COUNSELLOR: 'Counsellor', ADMIN: 'Administrator' };
  var navByRole = {
    STUDENT: [
      ['dashboard', 'Dashboard', 'home'], ['book', 'Book appointment', 'cal'],
      ['appointments', 'My appointments', 'list'], ['counsellors', 'Counsellors', 'users'],
      ['wellness', 'Wellness centre', 'leaf'], ['support', 'Support directory', 'phone'],
      ['profile', 'Profile', 'user']
    ],
    COUNSELLOR: [
      ['dashboard', 'Dashboard', 'home'], ['appointments', 'Requests & appointments', 'list'],
      ['availability', 'My availability', 'cal'], ['wellness', 'Wellness resources', 'leaf'],
      ['support', 'Support directory', 'phone'], ['profile', 'Profile', 'user']
    ],
    ADMIN: [
      ['dashboard', 'Dashboard', 'home'], ['appointments', 'Appointments', 'list'],
      ['users', 'User management', 'users'], ['counsellors', 'Counsellors', 'users'],
      ['wellness', 'Wellness centre', 'leaf'], ['support', 'Support directory', 'phone'],
      ['profile', 'Profile', 'user']
    ]
  };
  var pathByView = {
    login: '/login', register: '/register', dashboard: '/dashboard',
    appointments: '/appointments', book: '/book-appointment',
    counsellors: '/counsellors', availability: '/availability',
    wellness: '/wellness', support: '/support', profile: '/profile',
    users: '/admin/users'
  };
  var viewByPath = Object.keys(pathByView).reduce(function (result, view) {
    result[pathByView[view]] = view;
    return result;
  }, { '/student/dashboard': 'dashboard', '/counsellor/dashboard': 'dashboard', '/admin/dashboard': 'dashboard' });

  function dashboardUrlFor(role) {
    return role === 'COUNSELLOR' ? '/counsellor/dashboard'
      : role === 'ADMIN' ? '/admin/dashboard' : '/student/dashboard';
  }

  function scheduleSessionExpiry(expiresAt) {
    window.clearTimeout(sessionExpiryTimer);
    if (!expiresAt) return;
    var delay = Math.max(0, Number(expiresAt) - Date.now());
    sessionExpiryTimer = window.setTimeout(function () {
      state.user = null;
      state.csrf = null;
      history.replaceState({}, '', '/login?reason=session_expired');
      renderLogin('Your session has expired. Please sign in again.');
    }, Math.min(delay, 2147483647));
  }

  function viewFromPath() {
    return viewByPath[location.pathname] || 'login';
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
    });
  }

  function icon(name) {
    return '<svg aria-hidden="true"><use href="/icons.svg#i-' + esc(name) + '"></use></svg>';
  }

  function dateLabel(date, options) {
    if (!date) return '—';
    var value = new Date(String(date).slice(0, 10) + 'T00:00:00');
    return Number.isNaN(value.getTime()) ? '—' : value.toLocaleDateString('en-IN', options || { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  function timeLabel(time) {
    if (!time) return '—';
    var parts = String(time).split(':');
    var hour = Number(parts[0]);
    var minute = parts[1] || '00';
    return ((hour % 12) || 12) + ':' + minute + ' ' + (hour >= 12 ? 'PM' : 'AM');
  }

  function statusBadge(status) {
    var name = String(status || '').toLowerCase();
    return '<span class="badge badge-' + esc(name) + '">' + esc(window.MindCare.fmt.status(status)) + '</span>';
  }

  function toast(message, type) {
    var region = document.querySelector('.toast-region');
    var item = document.createElement('div');
    item.className = 'toast' + (type === 'error' ? ' error' : '');
    item.textContent = message;
    region.appendChild(item);
    window.setTimeout(function () { item.remove(); }, 4500);
  }

  async function request(url, options) {
    options = options || {};
    var headers = Object.assign({ Accept: 'application/json' }, options.headers || {});
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = state.csrf || '';
    var response = await fetch(url, Object.assign({ credentials: 'same-origin' }, options, { headers: headers }));
    if (response.status === 204) return null;
    var payload;
    try { payload = await response.json(); } catch (_) { payload = {}; }
    if (!response.ok) {
      if (response.status === 401 && state.user) {
        state.user = null;
        state.csrf = null;
        history.replaceState({}, '', '/login?reason=session_expired');
        renderLogin('Your session has ended. Please sign in again.');
      }
      var error = new Error(payload.error || 'The request could not be completed.');
      error.status = response.status;
      error.code = payload.code;
      throw error;
    }
    if (payload.csrfToken) state.csrf = payload.csrfToken;
    if (payload.user && state.user) state.user = payload.user;
    return payload;
  }

  function titleFor(view) {
    var item = (navByRole[state.user.role] || []).find(function (entry) { return entry[0] === view; });
    return item ? item[1] : 'Dashboard';
  }

  function allowedView(view) {
    return (navByRole[state.user.role] || []).some(function (item) { return item[0] === view; }) ? view : 'dashboard';
  }

  function renderLogin(message) {
    document.title = 'Sign in | MindCare College';
    root.innerHTML =
      '<main class="auth-wrap">' +
        '<section class="auth-side"><a class="brand" href="/"><span class="brand-mark">' + icon('leaf') + '</span><span>MindCare<small>College support centre</small></span></a>' +
          '<div><p class="tag">A space to pause and connect</p><h1>Support for your college journey.</h1><p class="lead">Speak with a counsellor, find practical wellness resources, and get support at a pace that feels right for you.</p>' +
          '<div class="auth-points"><p>' + icon('check') + ' Private, supportive appointments</p><p>' + icon('check') + ' Practical, student-friendly resources</p><p>' + icon('check') + ' Help from your college support team</p></div></div>' +
        '</section>' +
        '<section class="auth-main"><form class="auth-card card" data-form="login" novalidate><span class="eyebrow">MINDCARE COLLEGE</span><h2>Welcome back</h2><p class="muted">Sign in with your college account to continue.</p>' +
          (message ? '<div class="alert alert-info" role="status">' + esc(message) + '</div>' : '') +
          '<div class="alert alert-error hidden" data-login-error role="alert"></div>' +
          '<div class="field"><label class="label" for="login-email">College email</label><input class="input" id="login-email" name="email" type="email" autocomplete="username" required maxlength="150" placeholder="you@college.edu"></div>' +
          '<div class="field"><label class="label" for="login-password">Password</label><input class="input" id="login-password" name="password" type="password" autocomplete="current-password" required maxlength="200"></div>' +
          '<button class="btn btn-primary btn-block btn-lg" type="submit">Sign in</button><p class="hint mt-4">New student? <a href="/register">Create an account</a>.</p><p class="hint">Counsellor and administrator access is provided by your college.</p>' +
          '<p class="small muted auth-crisis">If you are in immediate danger, contact your local emergency service.</p></form></section>' +
      '</main>';
  }

  function renderRegister() {
    document.title = 'Register | MindCare College';
    root.innerHTML =
      '<main class="auth-wrap">' +
        '<section class="auth-side"><a class="brand" href="/login"><span class="brand-mark">' + icon('leaf') + '</span><span>MindCare<small>College support centre</small></span></a>' +
          '<div><p class="tag">A space to pause and connect</p><h1>Your support starts here.</h1><p class="lead">Create a student account to find counsellors, request appointments, and access trusted wellness resources.</p>' +
          '<div class="auth-points"><p>' + icon('check') + ' Private, supportive appointments</p><p>' + icon('check') + ' You do not need to share a reason to book</p></div></div>' +
        '</section>' +
        '<section class="auth-main"><form class="auth-card card" data-form="register" novalidate><span class="eyebrow">MINDCARE COLLEGE</span><h2>Create a student account</h2><p class="muted">Use your college details to get started.</p>' +
          '<div class="alert alert-error hidden" data-register-error role="alert"></div>' +
          '<div class="field"><label class="label" for="register-name">Full name</label><input class="input" id="register-name" name="fullName" autocomplete="name" maxlength="100" required></div>' +
          '<div class="field"><label class="label" for="register-email">College email</label><input class="input" id="register-email" name="email" type="email" autocomplete="email" maxlength="150" required></div>' +
          '<div class="grid grid-2"><div class="field"><label class="label" for="register-roll">Student ID</label><input class="input" id="register-roll" name="rollNo" maxlength="30" required></div>' +
          '<div class="field"><label class="label" for="register-year">Year of study</label><input class="input" id="register-year" name="yearOfStudy" type="number" min="1" max="6" required></div></div>' +
          '<div class="field"><label class="label" for="register-department">Department</label><input class="input" id="register-department" name="department" maxlength="80" required></div>' +
          '<div class="field"><label class="label" for="register-phone">Phone (optional)</label><input class="input" id="register-phone" name="phone" type="tel" maxlength="15"></div>' +
          '<div class="field"><label class="label" for="register-password">Password</label><input class="input" id="register-password" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="200" required><p class="hint">At least 12 characters with uppercase and lowercase letters, a number, and a symbol.</p></div>' +
          '<div class="field"><label class="label" for="register-confirm">Confirm password</label><input class="input" id="register-confirm" name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="200" required></div>' +
          '<button class="btn btn-primary btn-block btn-lg" type="submit">Create account</button><p class="hint mt-4">Already registered? <a href="/login">Sign in</a>.</p>' +
          '<p class="small muted auth-crisis">Counsellor and administrator accounts are created by your college administrator.</p></form></section>' +
      '</main>';
  }

  function showGuestPage() {
    if (viewFromPath() === 'register') return renderRegister();
    if (location.pathname !== pathByView.login) history.replaceState({}, '', pathByView.login);
    renderLogin();
  }

  function navMarkup() {
    return (navByRole[state.user.role] || []).map(function (item) {
      return '<a href="' + pathByView[item[0]] + '" data-nav="' + item[0] + '"' + (state.view === item[0] ? ' aria-current="page"' : '') + '>' +
        icon(item[2]) + esc(item[1]) + '</a>';
    }).join('');
  }

  function renderShell(content, busy) {
    var user = state.user;
    var initials = window.MindCare.fmt.initials(user.full_name);
    var searchable = ['appointments', 'book', 'availability', 'counsellors', 'wellness', 'support', 'users'].includes(state.view);
    var roleDetail = user.role === 'STUDENT'
      ? [user.department, user.year_of_study ? 'Year ' + user.year_of_study : null].filter(Boolean).join(' · ')
      : user.role === 'COUNSELLOR' ? (user.designation || user.specialization || 'Counsellor') : 'Platform administration';
    root.innerHTML =
      '<div class="app">' +
        '<aside class="sidebar" id="sidebar" aria-label="Main navigation">' +
          '<a class="brand" href="/dashboard"><span class="brand-mark">' + icon('leaf') + '</span><span>MindCare<small>College support centre</small></span></a>' +
          '<p class="nav-label">WORKSPACE</p><nav class="nav">' + navMarkup() + '</nav>' +
          '<div class="sidebar-help" data-emergency><strong>Support when you need it</strong><span class="small muted">Loading support contacts…</span></div>' +
          '<div class="sidebar-footer"><button class="btn btn-ghost btn-block" type="button" data-action="logout">Sign out</button></div>' +
        '</aside><div class="scrim"></div>' +
        '<div class="main"><header class="topbar">' +
          '<button class="icon-btn menu-toggle" data-menu-toggle aria-label="Open menu" aria-expanded="false">' + icon('menu') + '</button>' +
          (searchable ?           '<div class="search top-search"><svg><use href="/icons.svg#i-search"></use></svg><input class="input" type="search" data-search aria-label="Search current section" placeholder="Search ' + esc(state.view === 'wellness' ? 'resources' : state.view === 'users' ? 'people' : 'this section') + '" value="' + esc(state.search) + '"></div>' : '<div class="topbar-spacer"></div>') +
          '<div class="row"><button class="icon-btn notification-toggle" type="button" data-action="notifications" aria-label="Notifications">' + icon('bell') +
            (state.notifications.some(function (item) { return !item.is_read; }) ? '<span class="dot"></span>' : '') + '</button>' +
            '<div class="topbar-user"><span class="avatar avatar-teal">' + esc(initials) + '</span><div class="meta"><div class="name">' + esc(user.full_name) + '</div><div class="role">' + esc(roleDetail || roleLabels[user.role]) + '</div></div></div>' +
          '</div></header>' +
          '<main class="content" id="main" tabindex="-1"><div class="page-head"><p class="eyebrow">' + esc(roleLabels[user.role]) + ' workspace</p><h1>' + esc(titleFor(state.view)) + '</h1><p>' + (state.view === 'dashboard' ? 'A clear view of your MindCare activity and next steps.' : 'Your MindCare information, kept together in one place.') + '</p></div>' +
            (busy ? loadingMarkup() : content) +
          '</main></div></div>' +
        '<div class="notification-panel hidden" data-notification-panel aria-label="Notifications"></div>';
    wireSidebar();
    loadEmergencyContact();
  }

  function loadingMarkup() {
    return '<div class="grid grid-3" aria-label="Loading"><div class="card loading-card"></div><div class="card loading-card"></div><div class="card loading-card"></div></div><div class="card loading-panel"></div>';
  }

  function emptyState(title, message, action) {
    return '<div class="empty"><span class="stat-icon mb-4">' + icon('leaf') + '</span><h4>' + esc(title) + '</h4><p>' + esc(message) + '</p>' + (action || '') + '</div>';
  }

  function errorState(error, retryView) {
    return '<div class="card"><div class="alert alert-error" role="alert">' + esc(error.message || 'This section could not be loaded.') + '</div><button class="btn btn-outline mt-4" type="button" data-action="retry" data-view="' + esc(retryView) + '">Try again</button></div>';
  }

  var views = createViews({state, request, esc, icon, dateLabel, timeLabel, statusBadge, emptyState, roleLabels});

  async function loadView() {
    if (!state.user) return;
    state.view = allowedView(viewFromPath());
    document.title = titleFor(state.view) + ' | MindCare College';
    renderShell('', true);
    try {
      var content = await views[state.view]();
      renderShell(content, false);
      if (state.view === 'users') {
        var roleFilter = document.querySelector('[data-filter-role]');
        if (roleFilter) roleFilter.value = new URLSearchParams(location.search).get('role') || '';
      }
    } catch (error) {
      if (error.status === 401) return;
      renderShell(errorState(error, state.view), false);
    }
  }

  function navigate(view, params) {
    state.view = allowedView(view);
    state.search = '';
    var url = new URL(location.href);
    url.pathname = state.view === 'dashboard' ? dashboardUrlFor(state.user.role) : pathByView[state.view];
    url.search = '';
    if (params) Object.keys(params).forEach(function (key) { if (params[key]) url.searchParams.set(key, params[key]); });
    history.pushState({}, '', url);
    loadView();
    var sidebar = document.querySelector('.sidebar');
    if (sidebar) sidebar.classList.remove('open');
  }

  function wireSidebar() {
    var toggle = document.querySelector('[data-menu-toggle]');
    var sidebar = document.querySelector('.sidebar');
    var scrim = document.querySelector('.scrim');
    if (!toggle || !sidebar || !scrim) return;
    function set(open) {
      sidebar.classList.toggle('open', open);
      scrim.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    }
    toggle.addEventListener('click', function () { set(!sidebar.classList.contains('open')); });
    scrim.addEventListener('click', function () { set(false); });
  }

  async function loadEmergencyContact() {
    try {
      var data = await request('/api/support');
      var contact = data.contacts.find(function (item) { return item.contact_type === 'EMERGENCY'; });
      var target = document.querySelector('[data-emergency]');
      if (!target || !contact) return;
      target.innerHTML = '<strong>' + esc(contact.name) + '</strong><span class="small">' + esc(contact.description || '') + '</span>' +
        (contact.phone ? '<a href="tel:' + esc(contact.phone.replace(/[^\d+]/g, '')) + '"><b>' + esc(contact.phone) + '</b></a>' : '') +
        '<span class="hint">' + esc(contact.available_hours || '') + '</span>';
    } catch (_) {
      var target = document.querySelector('[data-emergency]');
      if (target) target.innerHTML = '<strong>Support directory</strong><span class="small">View current college and emergency contacts.</span><a href="/support" data-nav="support">Open directory</a>';
    }
  }

  async function showNotifications() {
    var panel = document.querySelector('[data-notification-panel]');
    if (!panel) return;
    if (!panel.classList.contains('hidden')) {
      panel.classList.add('hidden');
      return;
    }
    try {
      var data = await request('/api/notifications');
      state.notifications = data.notifications;
      panel.innerHTML = '<div class="card-header"><h3>Notifications</h3><button class="icon-btn" type="button" data-action="notifications" aria-label="Close notifications">×</button></div>' +
        (data.notifications.length ? '<ul class="notification-list">' + data.notifications.map(function (item) {
          return '<li class="' + (item.is_read ? '' : 'unread') + '"><p>' + esc(item.message) + '</p><time>' + esc(new Date(item.created_at).toLocaleString('en-IN')) + '</time>' +
            (!item.is_read ? '<button class="btn btn-ghost btn-sm" data-action="read-notification" data-id="' + item.id + '">Mark read</button>' : '') + '</li>';
        }).join('') + '</ul>' : emptyState('No notifications', 'Updates from your support team will appear here.'));
      panel.classList.remove('hidden');
      updateNotificationButton();
    } catch (error) { toast(error.message, 'error'); }
  }

  function updateNotificationButton() {
    var button = document.querySelector('.notification-toggle');
    if (!button) return;
    button.innerHTML = icon('bell') + (state.notifications.some(function (item) { return !item.is_read; }) ? '<span class="dot"></span>' : '');
  }

  function formValues(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  async function submitForm(form) {
    var kind = form.getAttribute('data-form');
    var submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      if (kind === 'login') {
        var result = await request('/api/login', { method: 'POST', body: JSON.stringify(formValues(form)) });
        state.user = result.user;
        state.csrf = result.csrfToken;
        scheduleSessionExpiry(result.expiresAt);
        state.notifications = [];
        state.search = '';
        navigate('dashboard');
        return;
      }
      if (kind === 'register') {
        var registration = formValues(form);
        if (registration.password !== registration.confirmPassword) {
          throw Object.assign(new Error('The passwords do not match.'), { code: 'PASSWORD_MISMATCH' });
        }
        delete registration.confirmPassword;
        var registered = await request('/api/register', { method: 'POST', body: JSON.stringify(registration) });
        state.user = registered.user;
        state.csrf = registered.csrfToken;
        scheduleSessionExpiry(registered.expiresAt);
        state.notifications = [];
        state.search = '';
        navigate('dashboard');
        return;
      }
      if (kind === 'availability') {
        var availability = formValues(form);
        await request('/api/availability', { method: 'POST', body: JSON.stringify(availability) });
        toast('Availability published.');
        return loadView();
      }
      if (kind === 'profile') {
        var profile = formValues(form);
        await request('/api/profile', { method: 'PATCH', body: JSON.stringify(profile) });
        toast('Profile saved.');
        return loadView();
      }
      if (kind === 'password') {
        await request('/api/password', { method: 'PATCH', body: JSON.stringify(formValues(form)) });
        form.reset();
        toast('Password changed.');
        return;
      }
      if (kind === 'admin-user') {
        await request('/api/admin/users', { method: 'POST', body: JSON.stringify(formValues(form)) });
        toast('Account created.');
        return loadView();
      }
    } catch (error) {
      if (kind === 'login' || kind === 'register') {
        var message = form.querySelector(kind === 'login' ? '[data-login-error]' : '[data-register-error]');
        message.textContent = error.message;
        message.classList.remove('hidden');
      } else {
        toast(error.message, 'error');
      }
    } finally {
      if (submit && document.contains(submit)) submit.disabled = false;
    }
  }

  async function handleAction(button) {
    var action = button.getAttribute('data-action');
    var id = button.getAttribute('data-id');
    if (action === 'notifications') return showNotifications();
    if (action === 'toggle-create-user') {
      var form = document.querySelector('[data-form="admin-user"]');
      if (form) {
        form.classList.toggle('hidden');
        if (!form.classList.contains('hidden')) form.querySelector('[name="role"]').focus();
      }
      return;
    }
    if (action === 'logout') {
      button.disabled = true;
      try {
        await request('/api/logout', { method: 'POST' });
        window.clearTimeout(sessionExpiryTimer);
        state.user = null;
        state.csrf = null;
        var session = await request('/api/session');
        state.csrf = session.csrfToken;
        history.replaceState({}, '', '/login');
        renderLogin('You have signed out.');
      } catch (error) { toast(error.message, 'error'); }
      finally { button.disabled = false; }
    }
    if (action === 'retry') navigate(button.getAttribute('data-view'));
    if (action === 'book-slot') {
      button.disabled = true;
      try {
        var booked = await request('/api/appointments', { method: 'POST', body: JSON.stringify({ availabilityId: id }) });
        toast(booked.message);
        navigate('appointments');
      } catch (error) {
        toast(error.message, 'error');
        button.disabled = false;
      }
    }
    if (action === 'cancel-appointment') {
      if (!window.confirm('Cancel this appointment? The time will be released for other students.')) return;
      button.disabled = true;
      try {
        await request('/api/appointments/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ status: 'CANCELLED' }) });
        toast('Appointment cancelled.');
        loadView();
      } catch (error) { toast(error.message, 'error'); button.disabled = false; }
    }
    if (action === 'set-appointment') {
      var status = button.getAttribute('data-status');
      var note = null;
      if (status === 'REJECTED') {
        note = window.prompt('Optional note for the student (do not include sensitive clinical details):', '');
        if (note === null) return;
      }
      button.disabled = true;
      try {
        await request('/api/appointments/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ status: status, counsellorNote: note }) });
        toast('Appointment ' + (status === 'APPROVED' ? 'approved.' : status === 'REJECTED' ? 'declined.' : 'updated.'));
        loadView();
      } catch (error) { toast(error.message, 'error'); button.disabled = false; }
    }
    if (action === 'withdraw-slot') {
      if (!window.confirm('Withdraw this availability?')) return;
      button.disabled = true;
      try {
        await request('/api/availability/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify({ isActive: false }) });
        toast('Availability withdrawn.');
        loadView();
      } catch (error) { toast(error.message, 'error'); button.disabled = false; }
    }
    if (action === 'toggle-user') {
      var targetStatus = button.getAttribute('data-status');
      var confirmation = targetStatus === 'INACTIVE' ? 'Deactivate this account? The user will be signed out.' : 'Activate this account?';
      if (!window.confirm(confirmation)) return;
      button.disabled = true;
      try {
        await request('/api/admin/users/' + encodeURIComponent(id) + '/status', { method: 'PATCH', body: JSON.stringify({ status: targetStatus }) });
        toast('Account ' + targetStatus.toLowerCase() + '.');
        loadView();
      } catch (error) { toast(error.message, 'error'); button.disabled = false; }
    }
    if (action === 'read-notification') {
      try {
        await request('/api/notifications/' + encodeURIComponent(id) + '/read', { method: 'PATCH', body: JSON.stringify({}) });
        var panel = document.querySelector('[data-notification-panel]');
        if (panel) panel.classList.add('hidden');
        showNotifications();
      } catch (error) { toast(error.message, 'error'); }
    }
  }

  var searchTimer;
  root.addEventListener('click', function (event) {
    var nav = event.target.closest('[data-nav]');
    if (nav) {
      event.preventDefault();
      var params = {};
      if (nav.getAttribute('href')) {
        var url = new URL(nav.href);
        if (url.searchParams.get('counsellor')) params.counsellor = url.searchParams.get('counsellor');
      }
      navigate(nav.getAttribute('data-nav'), params);
      return;
    }
    var button = event.target.closest('[data-action]');
    if (button) handleAction(button);
  });

  root.addEventListener('submit', function (event) {
    var form = event.target.closest('[data-form]');
    if (!form) return;
    event.preventDefault();
    if (form.reportValidity()) submitForm(form);
  });

  root.addEventListener('input', function (event) {
    if (!event.target.matches('[data-search]')) return;
    state.search = event.target.value.trim();
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(loadView, 250);
  });

  root.addEventListener('change', function (event) {
    if (event.target.matches('[data-new-role]')) {
      var form = event.target.closest('[data-form="admin-user"]');
      var isStudent = event.target.value === 'STUDENT';
      var isCounsellor = event.target.value === 'COUNSELLOR';
      form.querySelectorAll('.student-field').forEach(function (field) {
        field.classList.toggle('hidden', !isStudent);
        field.querySelectorAll('input').forEach(function (input) { input.required = isStudent; });
      });
      form.querySelectorAll('.counsellor-field').forEach(function (field) {
        field.classList.toggle('hidden', !isCounsellor);
        field.querySelectorAll('input').forEach(function (input) {
          input.required = isCounsellor && ['designation', 'specialization', 'qualification', 'officeLocation'].includes(input.name);
        });
      });
    }
    if (event.target.matches('[data-filter-counsellor]')) {
      var url = new URL(location.href);
      if (event.target.value) url.searchParams.set('counsellor', event.target.value);
      else url.searchParams.delete('counsellor');
      history.replaceState({}, '', url);
      loadView();
    }
    if (event.target.matches('[data-filter-role]')) {
      var url = new URL(location.href);
      if (event.target.value) url.searchParams.set('role', event.target.value);
      else url.searchParams.delete('role');
      history.replaceState({}, '', url);
      loadView();
    }
  });

  window.addEventListener('popstate', function () {
    if (!state.user) return showGuestPage();
    var view = viewFromPath();
    if (view === 'login' || view === 'register') {
      view = 'dashboard';
      history.replaceState({}, '', pathByView[view]);
    }
    state.view = allowedView(view);
    var expectedPath = state.view === 'dashboard' ? dashboardUrlFor(state.user.role) : pathByView[state.view];
    if (expectedPath !== location.pathname) history.replaceState({}, '', expectedPath);
    loadView();
  });

  async function start() {
    try {
      var sessionData = await request('/api/session');
      state.csrf = sessionData.csrfToken;
      state.user = sessionData.user;
      scheduleSessionExpiry(sessionData.expiresAt);
      if (!state.user) return showGuestPage();
      var notificationData = await request('/api/notifications');
      state.notifications = notificationData.notifications;
      updateNotificationButton();
      var requestedView = viewFromPath();
      if (requestedView === 'login' || requestedView === 'register') requestedView = 'dashboard';
      state.view = allowedView(requestedView);
      var dashboardPath = state.view === 'dashboard' ? dashboardUrlFor(state.user.role) : pathByView[state.view];
      if (dashboardPath !== location.pathname) history.replaceState({}, '', dashboardPath);
      loadView();
    } catch (error) {
      if (state.user) {
        var failedView = viewFromPath();
        if (failedView === 'login' || failedView === 'register') failedView = 'dashboard';
        state.view = allowedView(failedView);
        if (pathByView[state.view] !== location.pathname) history.replaceState({}, '', pathByView[state.view]);
        renderShell(errorState(error, state.view), false);
      } else if (viewFromPath() === 'register') {
        renderRegister();
      } else {
        history.replaceState({}, '', pathByView.login);
        renderLogin('MindCare could not connect. Refresh this page or contact your administrator if the problem continues.');
      }
      toast(error.message, 'error');
    }
  }

  start();

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    var sidebar = document.querySelector('.sidebar');
    var scrim = document.querySelector('.scrim');
    var toggle = document.querySelector('[data-menu-toggle]');
    if (sidebar) sidebar.classList.remove('open');
    if (scrim) scrim.classList.remove('open');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
    var panel = document.querySelector('[data-notification-panel]');
    if (panel) panel.classList.add('hidden');
  });
})();
