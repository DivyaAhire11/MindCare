(function () {
  'use strict';

  var status = document.getElementById('deletion-cancel-status');
  var form = document.getElementById('deletion-cancel-form');
  var login = document.getElementById('deletion-cancel-login');
  var token = new URLSearchParams(location.hash.slice(1)).get('token');

  function showError(message) {
    status.textContent = message;
    form.hidden = true;
    login.hidden = false;
  }

  if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
    showError('This account deletion link is invalid or has expired.');
    return;
  }

  var csrfToken;
  fetch('/api/session', { credentials: 'same-origin' })
    .then(function (response) {
      if (!response.ok) throw new Error('Could not prepare a secure cancellation request.');
      return response.json();
    })
    .then(function (session) {
      csrfToken = session.csrfToken;
      status.textContent = 'Your cancellation link is ready.';
      form.hidden = false;
    })
    .catch(function (error) {
      showError(error.message);
    });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var button = form.querySelector('[type="submit"]');
    button.disabled = true;
    fetch('/api/account/deletion/cancel', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken
      },
      body: JSON.stringify({ token: token })
    })
      .then(function (response) {
        return response.json().then(function (body) {
          if (!response.ok) throw new Error(body.error || 'Could not cancel account deletion.');
          return body;
        });
      })
      .then(function (body) {
        token = null;
        history.replaceState(null, '', location.pathname);
        status.textContent = body.message;
        form.hidden = true;
        login.hidden = false;
      })
      .catch(function (error) {
        status.textContent = error.message;
        button.disabled = false;
      });
  });
})();
