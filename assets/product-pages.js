/* Сторінки /kontrol-plus і /park-control: перемикач теми та форма заявки (наявний POST /api/kp-lead).
   Атрибути форми: data-lead-endpoint — адреса, data-lead-prefix — позначка продукту на початку коментаря. */
(function () {
  // Переклад: TcI18n (assets/i18n/i18n.js); без нього — український дефолт.
  var T = function (key, def) { var i = window.TcI18n; return i && i.t ? i.t(key, def) : def; };
  var root = document.documentElement;
  var themeBtn = document.getElementById('kp-theme');
  function label() { if (themeBtn) themeBtn.textContent = root.getAttribute('data-theme') === 'dark' ? 'Light' : 'Dark'; }
  if (themeBtn) {
    label();
    themeBtn.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', next === 'dark' ? '#0E1117' : '#F4EFE4');
      try { localStorage.setItem('tc_theme', next); } catch (e) {}
      label();
    });
  }

  // Мобільне меню шапки: відкрити / закрити, Esc і вибір пункту закривають.
  var burger = document.getElementById('tcr-burger'), mnav = document.getElementById('tcr-mnav');
  function setNav(open) { burger.setAttribute('aria-expanded', String(open)); mnav.hidden = !open; }
  if (burger && mnav) {
    burger.addEventListener('click', function () { setNav(mnav.hidden); });
    mnav.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) setNav(false); });
    if (document.addEventListener) document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setNav(false); });
  }

  var form = document.getElementById('kp-form');
  if (!form) return;
  var statusEl = document.getElementById('kp-status');
  var submit = document.getElementById('kp-submit');
  var endpoint = form.getAttribute('data-lead-endpoint') || '/api/kp-lead';
  var prefix = form.getAttribute('data-lead-prefix') || '';
  function setErrors(errors) {
    form.querySelectorAll('[data-err]').forEach(function (el) { el.textContent = (errors && errors[el.getAttribute('data-err')]) || ''; });
  }
  function localErrors(d) {
    var e = {};
    if (!d.name) e.name = T('pp.err.name', 'Вкажіть ім’я.');
    if (!d.company) e.company = T('pp.err.company', 'Вкажіть компанію.');
    var digits = d.phone.replace(/\D/g, '');
    if (!d.phone || digits.length < 9 || digits.length > 15) e.phone = T('pp.err.phone', 'Вкажіть коректний телефон.');
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) e.email = T('pp.err.email', 'Некоректний email.');
    if (d.vehicles && !/^\d+$/.test(d.vehicles)) e.vehicles = T('pp.err.vehicles', 'Кількість машин — ціле число.');
    if (!d.consent) e.consent = T('pp.err.consent', 'Потрібна згода з політикою конфіденційності.');
    return e;
  }
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var f = form.elements;
    var data = {
      name: f.name.value.trim(), company: f.company.value.trim(), phone: f.phone.value.trim(), email: f.email.value.trim(),
      vehicles: f.vehicles.value.trim(), comment: f.comment.value.trim(), website: f.website.value, consent: f.consent.checked
    };
    var errors = localErrors(data);
    setErrors(errors);
    statusEl.textContent = ''; statusEl.className = 'kp-status';
    if (Object.keys(errors).length) { statusEl.textContent = T('pp.status.check', 'Перевірте виділені поля.'); statusEl.className = 'kp-status is-error'; return; }
    if (prefix) data.comment = (prefix + (data.comment ? '\n' + data.comment : '')).slice(0, 2000);
    submit.disabled = true;
    fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-TC-Lang': window.TcI18n && window.TcI18n.getLang && window.TcI18n.getLang() || 'uk' }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { ok: r.ok, status: r.status, body: b }; }); })
      .then(function (res) {
        if (res.ok) {
          form.hidden = true;
          document.getElementById('kp-thanks').hidden = false;
          return;
        }
        if (res.body && res.body.errors) setErrors(res.body.errors);
        statusEl.textContent = res.status === 429 ? T('pp.status.rate', 'Забагато спроб. Спробуйте за хвилину.') : (res.body && res.body.error) || T('pp.status.fail', 'Не вдалося надіслати. Спробуйте ще раз.');
        statusEl.className = 'kp-status is-error';
        submit.disabled = false;
      })
      .catch(function () {
        statusEl.textContent = T('pp.status.offline', 'Немає звʼязку. Спробуйте ще раз або напишіть на support@trip-control.com.');
        statusEl.className = 'kp-status is-error';
        submit.disabled = false;
      });
  });
})();
