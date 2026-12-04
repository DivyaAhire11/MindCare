import './ui.js?v=20261205';
import { createViews } from './views.js?v=20261204-counsellor-redesign';

(function () {
  'use strict';

  var root = document.getElementById('app-root');
  var state = { user: null, csrf: null, view: 'dashboard', search: '', counsellorTopic: '', counsellorLanguage: '', notifications: [], busy: false };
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
    return '<svg aria-hidden="true"><use href="/icons.svg?v=20261204-counsellor-redesign#i-' + esc(name) + '"></use></svg>';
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

  function subtitleFor(view) {
    var subtitles = {
      dashboard: 'A clear view of your MindCare activity and next steps.',
      appointments: 'Review upcoming sessions, requests, and past appointments.',
      book: 'Find a counsellor and choose a time that works for you.',
      counsellors: 'Meet the counsellors available to support your wellbeing.',
      availability: 'Set and manage the times students can request.',
      wellness: 'Explore practical resources for your day-to-day wellbeing.',
      support: 'Find trusted college and helpline contacts.',
      profile: 'Manage your personal information, security, and privacy.',
      users: 'Manage college accounts and platform access.'
    };
    return subtitles[view] || '';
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
          '<div class="field"><label class="label" for="login-email">College email</label><input class="input" id="login-email" name="email" type="email" autocomplete="username" required maxlength="150" placeholder="you@kkw.edu"></div>' +
          '<div class="field"><label class="label" for="login-password">Password</label><input class="input" id="login-password" name="password" type="password" autocomplete="current-password" required maxlength="200"></div>' +
          '<button class="btn btn-primary btn-block btn-lg" type="submit">Sign in</button><p class="hint mt-4">New student? <a href="/register">Create an account</a>.</p><p class="hint">Counsellor and administrator access is provided by your college.</p>' +
          '<p class="small muted auth-crisis">If you are in immediate danger, contact your local emergency service.</p></form></section>' +
      '</main>';
  }

  function renderRegister() {
    document.title = 'Create your account | MindCare College';
    root.innerHTML = `<main class="auth-wrap registration-shell">
      <section class="auth-side registration-side">
        <a class="brand" href="/login"><span class="brand-mark">${icon('leaf')}</span><span>MindCare<small>College support centre</small></span></a>
        <div class="registration-intro">
          <p class="tag">A space to pause and connect</p>
          <h1>Support for your college journey.</h1>
          <p class="lead">A little support can make a meaningful difference. Connect with someone who understands campus life.</p>
          <ul class="registration-trust">
            <li>${icon('check')}<span>Confidential and private</span></li>
            <li>${icon('users')}<span>Verified college counsellors</span></li>
            <li>${icon('phone')}<span>Support when you need it</span></li>
          </ul>
        </div>
        <p class="registration-helpline"><strong>Need urgent help?</strong> <a href="tel:14416">Tele-MANAS 14416</a></p>
      </section>
      <section class="auth-main registration-main">
        <form class="auth-card card registration-card" data-form="register" novalidate aria-labelledby="register-title">
          <p class="eyebrow">MINDCARE COLLEGE</p>
          <h2 id="register-title">Create your student account</h2>
          <p class="muted registration-lead">A few details help us connect you with support on campus.</p>
          <div class="alert alert-error hidden registration-server-error" data-register-error role="alert" aria-live="assertive" tabindex="-1"></div>

          <fieldset class="registration-group">
            <legend>Personal details</legend>
            <div class="registration-field">
              <label class="label" for="register-name">Full name</label>
              <input class="input" id="register-name" name="fullName" autocomplete="name" maxlength="100" required aria-describedby="register-name-error" autofocus>
              <p class="field-error" id="register-name-error" hidden></p>
            </div>
            <div class="registration-field">
              <label class="label" for="register-email">College email</label>
              <input class="input" id="register-email" name="email" type="email" autocomplete="email" maxlength="150" placeholder="you@kkw.edu" required aria-describedby="register-email-hint register-email-error">
              <p class="hint" id="register-email-hint">Use your <strong>@kkw.edu</strong> address.</p>
              <p class="field-error" id="register-email-error" hidden></p>
            </div>
            <div class="registration-field">
              <label class="label" for="register-phone">Phone <span class="registration-optional">Optional</span></label>
              <input class="input" id="register-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="15" aria-describedby="register-phone-error">
              <p class="field-error" id="register-phone-error" hidden></p>
            </div>
          </fieldset>

          <fieldset class="registration-group">
            <legend>College details</legend>
            <div class="registration-grid">
              <div class="registration-field">
                <label class="label" for="register-roll">Student ID</label>
                <input class="input" id="register-roll" name="rollNo" autocomplete="off" maxlength="30" required aria-describedby="register-roll-error">
                <p class="field-error" id="register-roll-error" hidden></p>
              </div>
              <div class="registration-field">
                <label class="label" for="register-year">Year of study</label>
                <select class="select" id="register-year" name="yearOfStudy" required aria-describedby="register-year-error">
                  <option value="">Select year</option>
                  <option value="1">1st year</option>
                  <option value="2">2nd year</option>
                  <option value="3">3rd year</option>
                  <option value="4">4th year</option>
                  <option value="other">Other</option>
                </select>
                <p class="field-error" id="register-year-error" hidden></p>
              </div>
              <div class="registration-field registration-year-other hidden" data-year-other-field>
                <label class="label" for="register-year-other">Select your year</label>
                <select class="select" id="register-year-other" name="yearOfStudyOther" disabled aria-describedby="register-year-other-error">
                  <option value="">Select year</option>
                  <option value="5">5th year</option>
                  <option value="6">6th year</option>
                </select>
                <p class="field-error" id="register-year-other-error" hidden></p>
              </div>
            </div>
            <div class="registration-field">
              <label class="label" for="register-department">Department</label>
              <select class="select" id="register-department" name="department" required aria-describedby="register-department-error">
                <option value="">Choose your department</option>
                <option>Master of Computer Application (MCA)</option>
                <option>Master of Business Administration (MBA)</option>
                <option>Robotics and Automation</option>
                <option>Mechanical Engineering</option>
                <option>Information Technology</option>
                <option>Electronics &amp; Telecommunication Engineering</option>
                <option>Electrical Engineering</option>
                <option>Computer Science and Design</option>
                <option>Computer Engineering</option>
                <option>Civil Engineering</option>
                <option>Chemical Engineering</option>
                <option>Artificial Intelligence and Data Science</option>
                <option>Applied Science and Mathematics</option>
              </select>
              <p class="field-error" id="register-department-error" hidden></p>
            </div>
          </fieldset>

          <fieldset class="registration-group">
            <legend>Account security</legend>
            <div class="registration-field">
              <label class="label" for="register-password">Password</label>
              <div class="password-control">
                <input class="input" id="register-password" name="password" type="password" autocomplete="new-password" maxlength="200" required aria-describedby="register-password-error">
                <button class="password-toggle" type="button" data-action="toggle-password" data-target="register-password" aria-label="Show password" aria-pressed="false">Show</button>
              </div>
              <p class="field-error" id="register-password-error" hidden></p>
            </div>
            <div class="registration-field">
              <label class="label" for="register-confirm">Confirm password</label>
              <div class="password-control">
                <input class="input" id="register-confirm" name="confirmPassword" type="password" autocomplete="new-password" maxlength="200" required aria-describedby="register-confirm-hint register-confirm-error">
                <button class="password-toggle" type="button" data-action="toggle-password" data-target="register-confirm" aria-label="Show confirmation password" aria-pressed="false">Show</button>
              </div>
              <p class="hint" id="register-confirm-hint" data-password-match aria-live="polite">Enter your password again to confirm.</p>
              <p class="field-error" id="register-confirm-error" hidden></p>
            </div>
          </fieldset>

          <div class="registration-consent">
            <input id="register-consent" name="privacyConsent" type="checkbox" required aria-describedby="register-consent-error">
            <label for="register-consent">I agree to the <button type="button" class="inline-link" data-action="privacy-policy">Privacy Policy</button> and consent to my data being processed as described.</label>
          </div>
          <p class="field-error" id="register-consent-error" hidden></p>
          <p class="registration-reassurance">Your counselling information is never shared with parents or faculty without your consent, except in situations of serious danger.</p>
          <button class="btn btn-primary btn-block btn-lg registration-submit" type="submit" disabled>Create account</button>
          <p class="registration-signin">Already have an account? <a href="/login">Sign in</a></p>
        </form>
      </section>
      <dialog class="privacy-dialog" id="registration-privacy" aria-labelledby="privacy-title">
        <div class="privacy-dialog-head">
          <div><p class="eyebrow">YOUR PRIVACY</p><h2 id="privacy-title">Privacy Policy</h2></div>
          <button class="privacy-close" type="button" data-action="close-privacy" aria-label="Close privacy policy">×</button>
        </div>
        <p>MindCare uses the details you provide to create and secure your account, verify your college email, and help you access campus support.</p>
        <p>Your account details are available to authorized college administrators. Appointment details are shared with the counsellor assigned to your appointment. We do not share your counselling information with parents or faculty without your consent, except where there is a serious risk of harm.</p>
        <p>We use your email address only for account security and service messages. Your password is stored as a secure hash, never as plain text.</p>
        <button class="btn btn-primary" type="button" data-action="close-privacy">Close</button>
      </dialog>
    </main>`;
    bindRegistrationForm(root.querySelector('[data-form="register"]'));
  }

  function registrationFieldError(form, field) {
    var value = field.value.trim();
    switch (field.id) {
      case 'register-name':
        return value ? '' : 'Enter your full name.';
      case 'register-email':
        if (!value) return 'Enter your college email.';
        if (!/^[^\s@]+@[^\s@]+$/.test(value)) return 'Enter a valid email address.';
        return /@kkw\.edu$/i.test(value) ? '' : 'Use your @kkw.edu college email address.';
      case 'register-roll':
        return value ? '' : 'Enter your student ID.';
      case 'register-year':
        return value ? '' : 'Choose your year of study.';
      case 'register-year-other':
        return value ? '' : 'Choose your year of study.';
      case 'register-department':
        return value ? '' : 'Choose your department.';
      case 'register-phone':
        return !value || /^[+()\d -]{7,15}$/.test(value) ? '' : 'Enter a valid phone number, or leave this blank.';
      case 'register-password':
        if (!value) return 'Enter a password.';
        if (value.length > 200) return 'Use no more than 200 characters.';
        return '';
      case 'register-confirm':
        if (!value) return 'Enter your password again.';
        return value === form.querySelector('#register-password').value ? '' : 'These passwords do not match.';
      default:
        return '';
    }
  }

  function showRegistrationFieldError(form, field) {
    var error = registrationFieldError(form, field);
    var message = form.querySelector('#' + field.id + '-error');
    if (!message) return !error;
    message.textContent = error;
    message.hidden = !error;
    field.setAttribute('aria-invalid', error ? 'true' : 'false');
    return !error;
  }

  function updatePasswordMatch(form) {
    var password = form.querySelector('#register-password').value;
    var confirmation = form.querySelector('#register-confirm');
    var match = form.querySelector('[data-password-match]');
    if (!confirmation.value) {
      match.textContent = 'Enter your password again to confirm.';
      match.classList.remove('match-success', 'match-error');
    } else if (confirmation.value === password) {
      match.textContent = 'Passwords match.';
      match.classList.add('match-success');
      match.classList.remove('match-error');
    } else {
      match.textContent = 'Passwords do not match yet.';
      match.classList.add('match-error');
      match.classList.remove('match-success');
    }
  }

  function updateRegistrationValidity(form) {
    updatePasswordMatch(form);
    var fields = Array.from(form.querySelectorAll('.registration-field input, .registration-field select'))
      .filter(function (field) { return !field.disabled && !field.closest('.hidden'); });
    var fieldsValid = fields.every(function (field) { return !registrationFieldError(form, field); });
    var consent = form.querySelector('#register-consent');
    var consentError = form.querySelector('#register-consent-error');
    var consentValid = consent.checked;
    consentError.textContent = consentValid ? '' : 'Please agree to the Privacy Policy to continue.';
    consentError.hidden = consentValid || !consent.dataset.touched;
    consent.setAttribute('aria-invalid', consentValid ? 'false' : consent.dataset.touched ? 'true' : 'false');
    form.querySelector('[type="submit"]').disabled = !(fieldsValid && consentValid);
  }

  function bindRegistrationForm(form) {
    var year = form.querySelector('#register-year');
    var otherYearField = form.querySelector('#register-year-other');
    var otherYearWrap = form.querySelector('[data-year-other-field]');
    var errorAlert = form.querySelector('[data-register-error]');

    function syncOtherYear() {
      var isOther = year.value === 'other';
      otherYearWrap.classList.toggle('hidden', !isOther);
      otherYearField.disabled = !isOther;
      otherYearField.required = isOther;
      if (!isOther) otherYearField.value = '';
    }

    form.addEventListener('focusout', function (event) {
      if (event.target.matches('.registration-field input, .registration-field select')) {
        event.target.dataset.touched = 'true';
        showRegistrationFieldError(form, event.target);
        updateRegistrationValidity(form);
      }
      if (event.target.id === 'register-consent') {
        event.target.dataset.touched = 'true';
        updateRegistrationValidity(form);
      }
    });
    form.addEventListener('input', function (event) {
      if (!event.target.matches('.registration-field input, .registration-field select, #register-consent')) return;
      errorAlert.classList.add('hidden');
      if (event.target.id === 'register-year') syncOtherYear();
      if (event.target.dataset.touched === 'true') showRegistrationFieldError(form, event.target);
      var confirmation = form.querySelector('#register-confirm');
      if (confirmation.dataset.touched === 'true' && event.target.id === 'register-password') {
        showRegistrationFieldError(form, confirmation);
      }
      updateRegistrationValidity(form);
    });
    form.addEventListener('change', function (event) {
      if (event.target.id === 'register-year') syncOtherYear();
      if (event.target.id === 'register-year' || event.target.id === 'register-year-other') {
        event.target.dataset.touched = 'true';
        showRegistrationFieldError(form, event.target);
      }
      updateRegistrationValidity(form);
    });
    syncOtherYear();
    updateRegistrationValidity(form);
    window.requestAnimationFrame(function () {
      form.querySelector('#register-name').focus();
    });
  }

  function renderRegistrationConfirmation(email, verificationRequired) {
    document.title = verificationRequired ? 'Verify your email | MindCare College' : 'Account created | MindCare College';
    root.innerHTML = `<main class="auth-wrap registration-shell">
      <section class="auth-side registration-side">
        <a class="brand" href="/login"><span class="brand-mark">${icon('leaf')}</span><span>MindCare<small>College support centre</small></span></a>
        <div class="registration-intro"><p class="tag">A space to pause and connect</p><h1>Support for your college journey.</h1></div>
        <p class="registration-helpline"><strong>Need urgent help?</strong> <a href="tel:14416">Tele-MANAS 14416</a><span aria-hidden="true"> · </span>Contact your college counsellor</p>
      </section>
      <section class="auth-main registration-main">
        <section class="card registration-card registration-confirmation" role="status" aria-labelledby="registration-confirmation-title">
          <span class="confirmation-mark">${icon('check')}</span>
          <p class="eyebrow">${verificationRequired ? 'ONE LAST STEP' : 'YOU ARE ALL SET'}</p>
          <h2 id="registration-confirmation-title">${verificationRequired ? 'Account created. Please verify your email' : 'Account created. You can sign in now'}</h2>
          ${verificationRequired
            ? `<p>We sent a secure verification link to <strong>${esc(email)}</strong>. Open it to finish setting up your account.</p>
              <p class="small muted">The link is valid for 24 hours. If it does not arrive shortly, check your spam folder.</p>`
            : '<p>Your account is ready. Sign in with your college email and password.</p>'}
          <a class="btn btn-primary btn-block btn-lg" href="/login">Go to sign in</a>
        </section>
      </section>
    </main>`;
  }

  function renderEmailVerification() {
    document.title = 'Verify your email | MindCare College';
    var token = new URLSearchParams(location.search).get('token') || '';
    var tokenIsValid = /^[a-fA-F0-9]{64}$/.test(token);
    history.replaceState({}, '', '/verify-email');
    root.innerHTML = `<main class="auth-wrap registration-shell">
      <section class="auth-side registration-side">
        <a class="brand" href="/login"><span class="brand-mark">${icon('leaf')}</span><span>MindCare<small>College support centre</small></span></a>
        <div class="registration-intro"><p class="tag">A space to pause and connect</p><h1>Support for your college journey.</h1></div>
        <p class="registration-helpline"><strong>Need urgent help?</strong> <a href="tel:14416">Tele-MANAS 14416</a><span aria-hidden="true"> · </span>Contact your college counsellor</p>
      </section>
      <section class="auth-main registration-main">
        <form class="card registration-card registration-confirmation" data-form="email-verification" aria-labelledby="verification-title">
          <span class="confirmation-mark">${icon('check')}</span>
          <p class="eyebrow">EMAIL VERIFICATION</p>
          <h2 id="verification-title">${tokenIsValid ? 'Verify your college email' : 'This verification link is not valid'}</h2>
          <p>${tokenIsValid ? 'Confirm your email address to activate your MindCare account.' : 'The link may have expired or already been used. Start again from the registration page.'}</p>
          <div class="alert alert-error hidden registration-server-error" data-register-error role="alert" aria-live="assertive"></div>
          ${tokenIsValid
            ? `<input type="hidden" name="token" value="${esc(token)}"><button class="btn btn-primary btn-block btn-lg" type="submit">Verify email</button>`
            : '<a class="btn btn-primary btn-block btn-lg" href="/register">Create an account</a>'}
          <p class="registration-signin">Already verified? <a href="/login">Sign in</a></p>
        </form>
      </section>
    </main>`;
  }

  function showGuestPage() {
    if (viewFromPath() === 'register') return renderRegister();
    if (location.pathname === '/verify-email') return renderEmailVerification();
    if (location.pathname === '/login' && new URLSearchParams(location.search).get('verified') === '1') {
      return renderLogin('Your email is verified. You can now sign in.');
    }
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
    var searchable = state.view === 'wellness';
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
          (searchable ? '<div class="search top-search"><svg><use href="/icons.svg#i-search"></use></svg><input class="input" type="search" data-search aria-label="Search ' + esc(state.view === 'wellness' ? 'wellness resources' : 'counsellors') + '" placeholder="Search ' + esc(state.view === 'wellness' ? 'resources' : 'counsellors') + '" value="' + esc(state.search) + '"></div>' : '<div class="topbar-spacer"></div>') +
          '<div class="row"><button class="icon-btn notification-toggle" type="button" data-action="notifications" aria-label="Notifications" aria-expanded="false" aria-controls="notification-panel">' + icon('bell') +
            (state.notifications.some(function (item) { return !item.is_read; }) ? '<span class="dot"></span>' : '') + '</button>' +
            '<div class="topbar-user"><span class="avatar avatar-teal">' + esc(initials) + '</span><div class="meta"><div class="name">' + esc(user.full_name) + '</div><div class="role">' + esc(roleDetail || roleLabels[user.role]) + '</div></div></div>' +
          '</div></header>' +
          '<main class="content" id="main" tabindex="-1"><div class="page-head"><p class="eyebrow">' + esc(roleLabels[user.role]) + ' workspace</p><h1>' + esc(titleFor(state.view)) + '</h1><p>' + esc(subtitleFor(state.view)) + '</p></div>' +
            (busy ? loadingMarkup() : content) +
          '</main></div></div>' +
        '<div class="notification-panel hidden" id="notification-panel" data-notification-panel aria-label="Notifications" aria-live="polite"></div>';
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
    if (state.view !== 'counsellors') {
      state.counsellorTopic = '';
      state.counsellorLanguage = '';
    }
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
      var phones = contact.phone ? contact.phone.split(/[\/,|;]/).map(function (phone) {
        var value = phone.trim();
        var number = value.replace(/[^\d+]/g, '');
        return number.length >= 7 ? '<a class="sidebar-emergency-phone" href="tel:' + esc(number) + '"><b>' + esc(value) + '</b></a>' : '';
      }).join('') : '';
      target.innerHTML = '<strong>' + esc(contact.name) + '</strong><span class="small">' + esc(contact.description || '') + '</span>' +
        phones + '<span class="hint">' + esc(contact.available_hours || '') + '</span>';
    } catch (_) {
      var target = document.querySelector('[data-emergency]');
      if (target) target.innerHTML = '<strong>Support directory</strong><span class="small">View current college and emergency contacts.</span><a href="/support" data-nav="support">Open directory</a>';
    }
  }

  async function showNotifications() {
    var panel = document.querySelector('[data-notification-panel]');
    var button = document.querySelector('.notification-toggle');
    if (!panel) return;
    if (!panel.classList.contains('hidden')) {
      panel.classList.add('hidden');
      if (button) button.setAttribute('aria-expanded', 'false');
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
      if (button) button.setAttribute('aria-expanded', 'true');
      updateNotificationButton();
    } catch (error) { toast(error.message, 'error'); }
  }

  function updateNotificationButton() {
    var button = document.querySelector('.notification-toggle');
    if (!button) return;
    button.innerHTML = icon('bell') + (state.notifications.some(function (item) { return !item.is_read; }) ? '<span class="dot"></span>' : '');
    var panel = document.querySelector('[data-notification-panel]');
    button.setAttribute('aria-expanded', String(!!panel && !panel.classList.contains('hidden')));
  }

  function formValues(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  async function submitForm(form) {
    var kind = form.getAttribute('data-form');
    var submit = form.querySelector('[type="submit"]');
    if (submit) {
      submit.disabled = true;
      if (kind === 'register') {
        submit.innerHTML = '<span class="button-spinner" aria-hidden="true"></span>Creating account…';
      }
    }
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
        var email = registration.email;
        if (registration.yearOfStudy === 'other') registration.yearOfStudy = registration.yearOfStudyOther;
        delete registration.confirmPassword;
        delete registration.yearOfStudyOther;
        delete registration.privacyConsent;
        var registered = await request('/api/register', { method: 'POST', body: JSON.stringify(registration) });
        renderRegistrationConfirmation(registered.email || email, registered.emailVerificationRequired === true);
        return;
      }
      if (kind === 'email-verification') {
        await request('/api/verify-email', {
          method: 'POST',
          body: JSON.stringify({ token: form.querySelector('[name="token"]').value })
        });
        history.replaceState({}, '', '/login?verified=1');
        renderLogin('Your email is verified. You can now sign in.');
        return;
      }
      if (kind === 'availability') {
        var availability = formValues(form);
        await request('/api/availability', { method: 'POST', body: JSON.stringify(availability) });
        toast('Availability published.');
        return loadView();
      }
      if (kind === 'booking-confirm') {
        var booking = formValues(form);
        var dialog = document.getElementById('booking-confirm-dialog');
        var rescheduleId = booking.rescheduleId;
        var bookingEndpoint = rescheduleId
          ? '/api/appointments/' + encodeURIComponent(rescheduleId) + '/reschedule'
          : '/api/appointments';
        var booked = await request(bookingEndpoint, {
          method: 'POST',
          body: JSON.stringify({
            availabilityId: booking.availabilityId,
            sessionType: booking.sessionType,
            studentNote: booking.studentNote
          })
        });
        if (dialog && dialog.open) dialog.close();
        toast(booked.message);
        return navigate('appointments');
      }
      if (kind === 'suggest-time') {
        var suggestion = formValues(form);
        var suggested = await request('/api/appointments/' + encodeURIComponent(suggestion.appointmentId) + '/suggest', {
          method: 'POST',
          body: JSON.stringify({
            availabilityId: suggestion.availabilityId,
            counsellorNote: suggestion.counsellorNote,
            meetingLink: suggestion.meetingLink
          })
        });
        var suggestionDialog = document.getElementById('suggest-time-dialog');
        if (suggestionDialog) suggestionDialog.remove();
        toast(suggested.message);
        return loadView();
      }
      if (kind === 'profile') {
        var profile = formValues(form);
        await request('/api/profile', { method: 'PATCH', body: JSON.stringify(profile) });
        toast('Profile saved.');
        return loadView();
      }
      if (kind === 'password') {
        var passwordValues = formValues(form);
        if (passwordValues.newPassword !== passwordValues.confirmPassword) {
          throw new Error('The new passwords do not match.');
        }
        await request('/api/password', {
          method: 'PATCH',
          body: JSON.stringify({
            currentPassword: passwordValues.currentPassword,
            newPassword: passwordValues.newPassword,
            confirmPassword: passwordValues.confirmPassword
          })
        });
        form.reset();
        toast('Password changed.');
        return;
      }
      if (kind === 'notification-preferences') {
        await request('/api/profile/notifications', {
          method: 'PATCH',
          body: JSON.stringify({
            inAppNotificationsEnabled: form.querySelector('[name="inAppNotificationsEnabled"]').checked
          })
        });
        toast('Notification preference saved.');
        return loadView();
      }
      if (kind === 'account-deletion') {
        var deletion = await request('/api/account/deletion', {
          method: 'POST',
          body: JSON.stringify(formValues(form))
        });
        window.clearTimeout(sessionExpiryTimer);
        state.user = null;
        state.csrf = null;
        state.notifications = [];
        history.replaceState({}, '', '/login');
        renderLogin(deletion.message);
        return;
      }
      if (kind === 'admin-user') {
        await request('/api/admin/users', { method: 'POST', body: JSON.stringify(formValues(form)) });
        toast('Account created.');
        return loadView();
      }
    } catch (error) {
      if (kind === 'login' || kind === 'register' || kind === 'email-verification') {
        var message = form.querySelector(kind === 'login' ? '[data-login-error]' : '[data-register-error]');
        message.textContent = error.message;
        message.classList.remove('hidden');
        message.focus();
      } else {
        toast(error.message, 'error');
      }
    } finally {
      if (submit && document.contains(submit)) {
        if (kind === 'register') {
          submit.textContent = 'Create account';
          updateRegistrationValidity(form);
        } else {
          submit.disabled = false;
        }
      }
    }
  }

  async function handleAction(button) {
    var action = button.getAttribute('data-action');
    var id = button.getAttribute('data-id');
    if (action === 'filter-counsellor-topic') {
      state.counsellorTopic = button.getAttribute('data-topic') || '';
      await loadView();
      var selectedTopic = document.querySelector('[data-counsellor-topic][aria-pressed="true"]');
      if (selectedTopic) selectedTopic.focus();
      return;
    }
    if (action === 'clear-counsellor-filters') {
      state.search = '';
      state.counsellorTopic = '';
      state.counsellorLanguage = '';
      await loadView();
      var counsellorSearch = document.querySelector('[data-search]');
      if (counsellorSearch) counsellorSearch.focus();
      return;
    }
    if (action === 'privacy-policy') {
      var privacyDialog = document.getElementById('registration-privacy');
      if (privacyDialog && !privacyDialog.open) privacyDialog.showModal();
      return;
    }
    if (action === 'close-privacy') {
      var openPrivacyDialog = document.getElementById('registration-privacy');
      if (openPrivacyDialog && openPrivacyDialog.open) openPrivacyDialog.close();
      return;
    }
    if (action === 'toggle-password') {
      var passwordInput = document.getElementById(button.getAttribute('data-target'));
      if (!passwordInput) return;
      var showPassword = passwordInput.type === 'password';
      passwordInput.type = showPassword ? 'text' : 'password';
      button.textContent = showPassword ? 'Hide' : 'Show';
      button.setAttribute('aria-label', (showPassword ? 'Hide' : 'Show') + (passwordInput.id === 'register-confirm' ? ' confirmation password' : ' password'));
      button.setAttribute('aria-pressed', String(showPassword));
      return;
    }
    if (action === 'open-account-deletion') {
      var deletionDialog = document.getElementById('account-deletion-dialog');
      if (deletionDialog && !deletionDialog.open) deletionDialog.showModal();
      return;
    }
    if (action === 'close-account-deletion') {
      var openDeletionDialog = document.getElementById('account-deletion-dialog');
      if (openDeletionDialog && openDeletionDialog.open) openDeletionDialog.close();
      return;
    }
    if (action === 'close-booking-confirm') {
      var bookingDialog = document.getElementById('booking-confirm-dialog');
      if (bookingDialog && bookingDialog.open) bookingDialog.close();
      return;
    }
    if (action === 'review-booking') {
      var detailsForm = button.closest('[data-form="booking-confirm"]');
      if (!detailsForm || !detailsForm.reportValidity()) return;
      var sessionSelect = detailsForm.querySelector('[name="sessionType"]');
      var noteText = detailsForm.querySelector('[name="studentNote"]').value.trim();
      var summary = detailsForm.querySelector('[data-booking-review-summary]');
      var initialSummary = detailsForm.querySelector('[data-booking-summary]').textContent;
      summary.textContent = initialSummary + '\nSession type: ' + sessionSelect.options[sessionSelect.selectedIndex].text
        + (noteText ? '\nNote included for your counsellor.' : '\nNo note added.');
      detailsForm.querySelector('[data-booking-details]').classList.add('hidden');
      detailsForm.querySelector('[data-booking-review]').classList.remove('hidden');
      return;
    }
    if (action === 'back-to-booking-details') {
      var reviewForm = button.closest('[data-form="booking-confirm"]');
      if (reviewForm) {
        reviewForm.querySelector('[data-booking-review]').classList.add('hidden');
        reviewForm.querySelector('[data-booking-details]').classList.remove('hidden');
      }
      return;
    }
    if (action === 'select-booking-date') {
      var bookingUrl = new URL(location.href);
      bookingUrl.searchParams.set('date', button.getAttribute('data-date'));
      history.replaceState({}, '', bookingUrl);
      return loadView();
    }
    if (action === 'filter-wellness') {
      var wellnessUrl = new URL(location.href);
      if (button.getAttribute('data-category')) wellnessUrl.searchParams.set('category', button.getAttribute('data-category'));
      else wellnessUrl.searchParams.delete('category');
      history.replaceState({}, '', wellnessUrl);
      return loadView();
    }
    if (action === 'open-resource' || action === 'close-resource') {
      var resourceDialog = document.getElementById('resource-dialog-' + button.getAttribute('data-resource-id'));
      if (!resourceDialog) return;
      if (action === 'open-resource' && !resourceDialog.open) resourceDialog.showModal();
      if (action === 'close-resource' && resourceDialog.open) resourceDialog.close();
      return;
    }
    if (action === 'download-data') {
      window.location.assign('/api/profile/export');
      return;
    }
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
      var confirmDialog = document.getElementById('booking-confirm-dialog');
      if (!confirmDialog) return;
      confirmDialog.querySelector('[name="availabilityId"]').value = id;
      confirmDialog.querySelector('[data-booking-summary]').textContent =
        button.getAttribute('data-counsellor') + ' · ' + button.getAttribute('data-date') + ' · ' + button.getAttribute('data-time');
      confirmDialog.querySelector('[data-booking-details]').classList.remove('hidden');
      confirmDialog.querySelector('[data-booking-review]').classList.add('hidden');
      confirmDialog.querySelector('[name="studentNote"]').value = '';
      confirmDialog.querySelector('[name="sessionType"]').value = 'IN_PERSON';
      confirmDialog.querySelector('[name="urgentHelp"]').checked = false;
      confirmDialog.querySelector('[data-urgent-helplines]').classList.add('hidden');
      if (!confirmDialog.open) confirmDialog.showModal();
      return;
    }
    if (action === 'reschedule-appointment') {
      if (!window.confirm('Your existing appointment time will be released when you send the new request. The new time needs counsellor approval. Continue?')) return;
      navigate('book', {
        counsellor: button.getAttribute('data-counsellor-id'),
        reschedule: id
      });
      return;
    }
    if (action === 'suggest-time') {
      button.disabled = true;
      try {
        var ownAvailability = await request('/api/availability');
        var cutoff = Date.now() + 2 * 60 * 60 * 1000;
        var options = ownAvailability.availability.filter(function (slot) {
          var start = new Date(String(slot.available_date).slice(0, 10) + 'T' + String(slot.start_time).slice(0, 5));
          return slot.is_active && !slot.is_booked && start.getTime() > cutoff;
        });
        if (!options.length) {
          toast('Publish a free future availability before suggesting another time.', 'error');
          return;
        }
        var sessionType = button.getAttribute('data-session-type');
        var optionMarkup = options.map(function (slot) {
          return '<option value="' + esc(slot.id) + '">' + esc(dateLabel(slot.available_date)) + ' · ' +
            esc(timeLabel(slot.start_time) + '–' + timeLabel(slot.end_time)) + '</option>';
        }).join('');
        var dialog = document.createElement('dialog');
        dialog.id = 'suggest-time-dialog';
        dialog.className = 'booking-dialog';
        dialog.innerHTML = '<form data-form="suggest-time"><div class="card-header"><div><p class="eyebrow">ALTERNATIVE TIME</p><h2>Suggest another time</h2></div>' +
          '<button class="icon-btn" type="button" data-action="close-suggest-time" aria-label="Close">×</button></div>' +
          '<input type="hidden" name="appointmentId" value="' + esc(id) + '"><div class="field"><label class="label" for="suggested-slot">Available time</label>' +
          '<select class="select" id="suggested-slot" name="availabilityId" required>' + optionMarkup + '</select></div>' +
          (sessionType === 'ONLINE' ? '<div class="field"><label class="label" for="suggested-meeting-link">Online meeting link</label><input class="input" id="suggested-meeting-link" name="meetingLink" type="url" maxlength="500" required placeholder="https://..."></div>' : '') +
          '<div class="field"><label class="label" for="suggested-note">Optional note</label><textarea class="textarea" id="suggested-note" name="counsellorNote" maxlength="500"></textarea></div>' +
          '<div class="row row-between"><button class="btn btn-outline" type="button" data-action="close-suggest-time">Cancel</button><button class="btn btn-primary" type="submit">Send alternative</button></div></form>';
        root.appendChild(dialog);
        dialog.showModal();
      } catch (error) {
        toast(error.message, 'error');
      } finally {
        button.disabled = false;
      }
      return;
    }
    if (action === 'close-suggest-time') {
      var suggestDialog = document.getElementById('suggest-time-dialog');
      if (suggestDialog) suggestDialog.remove();
      return;
    }
    if (action === 'send-feedback') {
      button.disabled = true;
      try {
        var feedback = await request('/api/appointments/' + encodeURIComponent(id) + '/feedback', {
          method: 'POST',
          body: JSON.stringify({ rating: Number(button.getAttribute('data-rating')) })
        });
        toast(feedback.message);
        loadView();
      } catch (error) {
        toast(error.message, 'error');
        button.disabled = false;
      }
      return;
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
      var meetingLink = null;
      if (status === 'REJECTED' && state.user.role === 'COUNSELLOR') {
        note = window.prompt('Optional note for the student (do not include sensitive clinical details):', '');
        if (note === null) return;
      }
      if (status === 'APPROVED' && state.user.role === 'COUNSELLOR'
          && button.getAttribute('data-session-type') === 'ONLINE') {
        meetingLink = window.prompt('Enter the HTTPS online meeting link for the student:', '');
        if (meetingLink === null) return;
      }
      button.disabled = true;
      try {
        await request('/api/appointments/' + encodeURIComponent(id), {
          method: 'PATCH',
          body: JSON.stringify({ status: status, counsellorNote: note, meetingLink: meetingLink })
        });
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

  document.addEventListener('click', function (event) {
    var panel = document.querySelector('[data-notification-panel]');
    var button = document.querySelector('.notification-toggle');
    if (!panel || panel.classList.contains('hidden') || panel.contains(event.target)
        || (button && button.contains(event.target))) return;
    panel.classList.add('hidden');
    if (button) button.setAttribute('aria-expanded', 'false');
  });

  root.addEventListener('submit', function (event) {
    var form = event.target.closest('[data-form]');
    if (!form) return;
    event.preventDefault();
    if (form.reportValidity()) submitForm(form);
  });

  root.addEventListener('input', function (event) {
    if (event.target.matches('[data-search]')) {
      state.search = event.target.value.trim();
      var cursor = event.target.selectionStart;
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(function () {
        loadView().then(function () {
          var search = document.querySelector('[data-search]');
          if (!search) return;
          search.focus();
          if (typeof cursor === 'number') search.setSelectionRange(cursor, cursor);
        });
      }, 250);
      return;
    }
    if (event.target.matches('[data-password-watch]')) {
      var value = event.target.value;
      var score = [
        value.length >= 12,
        value.length >= 16,
        /[a-z]/.test(value),
        /[A-Z]/.test(value),
        /\d/.test(value),
        /[^A-Za-z0-9]/.test(value)
      ].filter(Boolean).length;
      var meter = document.querySelector('[data-password-meter]');
      var strength = document.querySelector('[data-password-strength]');
      if (meter) meter.value = score;
      if (strength) strength.textContent = 'Strength: ' + (!value ? 'enter a new password.' : score < 5 ? 'weak' : score < 6 ? 'good' : 'strong');
    }
    if (event.target.name === 'newPassword' || event.target.name === 'confirmPassword') {
      var form = event.target.closest('[data-form="password"]');
      var match = form && form.querySelector('[data-password-match]');
      var password = form && form.querySelector('[name="newPassword"]').value;
      var confirmation = form && form.querySelector('[name="confirmPassword"]').value;
      if (match) {
        match.textContent = confirmation ? (password === confirmation ? 'Passwords match.' : 'Passwords do not match.') : '';
        match.classList.toggle('match-success', !!confirmation && password === confirmation);
        match.classList.toggle('match-error', !!confirmation && password !== confirmation);
      }
    }
  });

  root.addEventListener('change', function (event) {
    if (event.target.matches('[data-counsellor-language]')) {
      state.counsellorLanguage = event.target.value;
      loadView().then(function () {
        var languageSelect = document.querySelector('[data-counsellor-language]');
        if (languageSelect) languageSelect.focus();
      });
      return;
    }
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
      url.searchParams.delete('date');
      history.replaceState({}, '', url);
      loadView();
    }
    if (event.target.matches('[data-filter-booking]')) {
      var bookingFilterUrl = new URL(location.href);
      if (event.target.value) bookingFilterUrl.searchParams.set(event.target.getAttribute('data-filter-booking'), event.target.value);
      else bookingFilterUrl.searchParams.delete(event.target.getAttribute('data-filter-booking'));
      bookingFilterUrl.searchParams.delete('counsellor');
      bookingFilterUrl.searchParams.delete('date');
      history.replaceState({}, '', bookingFilterUrl);
      loadView();
    }
    if (event.target.matches('[data-urgent-help]')) {
      var helplines = document.querySelector('[data-urgent-helplines]');
      if (helplines) helplines.classList.toggle('hidden', !event.target.checked);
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
