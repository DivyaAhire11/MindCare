/* MindCare College | shared UI helpers (no dependencies) */
(function () {
  'use strict';

  /* Mobile sidebar */
  function setupSidebar() {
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
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') set(false); });
  }

  /* Modal: <button data-modal-open="id"> ... <div class="modal-backdrop" id="id"> */
  function setupModals() {
    var lastFocus = null;
    function open(id) {
      var m = document.getElementById(id);
      if (!m) return;
      lastFocus = document.activeElement;
      m.classList.add('open');
      var f = m.querySelector('input, select, textarea, button');
      if (f) f.focus();
    }
    function close(m) {
      m.classList.remove('open');
      if (lastFocus) lastFocus.focus();
    }
    document.addEventListener('click', function (e) {
      var o = e.target.closest('[data-modal-open]');
      if (o) { open(o.getAttribute('data-modal-open')); return; }
      var c = e.target.closest('[data-modal-close]');
      if (c) { close(c.closest('.modal-backdrop')); return; }
      if (e.target.classList.contains('modal-backdrop')) close(e.target);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var m = document.querySelector('.modal-backdrop.open');
      if (m) close(m);
    });
  }

  /* Toast: MindCare.toast('Saved', 'success' | 'error') */
  function toast(message, type) {
    var region = document.querySelector('.toast-region');
    if (!region) {
      region = document.createElement('div');
      region.className = 'toast-region';
      region.setAttribute('role', 'status');
      region.setAttribute('aria-live', 'polite');
      document.body.appendChild(region);
    }
    var t = document.createElement('div');
    t.className = 'toast' + (type === 'error' ? ' error' : '');
    t.textContent = message;
    region.appendChild(t);
    setTimeout(function () { t.remove(); }, 4000);
  }

  /* Tabs: <div role="tablist"> <button role="tab" aria-controls="panel-id"> */
  function setupTabs() {
    document.querySelectorAll('[role="tablist"]').forEach(function (list) {
      var tabs = list.querySelectorAll('[role="tab"]');
      tabs.forEach(function (tab) {
        tab.addEventListener('click', function () {
          tabs.forEach(function (t) {
            var on = t === tab;
            t.setAttribute('aria-selected', String(on));
            var p = document.getElementById(t.getAttribute('aria-controls'));
            if (p) p.hidden = !on;
          });
        });
      });
    });
  }

  /* Single-choice groups (date chips, slot buttons, filter pills): aria-pressed */
  function setupChoiceGroups() {
    document.querySelectorAll('[data-choice-group]').forEach(function (group) {
      group.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b || b.disabled) return;
        group.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      });
    });
  }

  /* Format helpers shared by every page */
  var fmt = {
    date: function (iso) {
      return new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    },
    time: function (hhmm) {
      var p = hhmm.split(':'), h = +p[0], m = p[1], ap = h >= 12 ? 'PM' : 'AM';
      return ((h % 12) || 12) + ':' + m + ' ' + ap;
    },
    status: function (s) {
      return { PENDING: 'Pending', APPROVED: 'Approved', REJECTED: 'Rejected', COMPLETED: 'Completed', NO_SHOW: 'No-show', CANCELLED: 'Cancelled' }[s] || s;
    },
    initials: function (name) {
      return name.replace(/^(Dr|Mr|Ms|Mrs)\.?\s+/i, '').split(/\s+/).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase();
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    setupSidebar(); setupModals(); setupTabs(); setupChoiceGroups();
  });

  window.MindCare = { toast: toast, fmt: fmt };
})();
