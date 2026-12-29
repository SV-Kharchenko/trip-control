/* Переглядач екранів (таби + один великий скрін) і лайтбокс: головна, /kontrol-plus, /park-control.
   Без JS розмітка лишається звичайним списком скрінів. */
(function () {
  // Переклад: TcI18n (assets/i18n/i18n.js); без нього — український дефолт.
  var T = function (key, def) { var i = window.TcI18n; return i && i.t ? i.t(key, def) : def; };
  var each = function (list, fn) { Array.prototype.forEach.call(list, fn); };
  var box, boxImg, items = [], at = 0, onClose = null, opener = null;

  function button(cls, text, fn) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.textContent = text;
    b.addEventListener('click', fn);
    return b;
  }
  function render() {
    var src = items[at];
    boxImg.src = src.currentSrc || src.src;
    boxImg.alt = src.alt;
  }
  function step(d) {
    if (items.length < 2) return;
    at = (at + d + items.length) % items.length;
    render();
  }
  function close() {
    if (!box.open) return;
    if (box.close) box.close(); else box.removeAttribute('open');
    closed();
  }
  function closed() {
    if (!document.documentElement.classList.contains('tcr-lb-open')) return;
    document.documentElement.classList.remove('tcr-lb-open');
    if (onClose) onClose(at);
    if (opener && opener.focus) opener.focus({ preventScroll: true });
  }
  function build() {
    box = document.createElement('dialog');
    box.className = 'tcr-lb';
    boxImg = document.createElement('img');
    box.appendChild(boxImg);
    box.appendChild(button('tcr-lb-close', '×', close));
    box.appendChild(button('tcr-lb-prev', '‹', function () { step(-1); }));
    box.appendChild(button('tcr-lb-next', '›', function () { step(1); }));
    box.addEventListener('click', function (e) { if (e.target === box) close(); });
    box.addEventListener('close', closed); // Esc у нативному <dialog>
    box.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    });
    document.body.appendChild(box);
  }
  function label(name, text, hidden) {
    var b = box.querySelector('.tcr-lb-' + name);
    b.setAttribute('aria-label', text);
    b.hidden = hidden;
  }
  function open(list, index, from, done) {
    if (!box) build();
    items = list; at = index; opener = from; onClose = done || null;
    // Підписи беремо при кожному відкритті: мову могли перемкнути на сторінці.
    box.setAttribute('aria-label', T('rd.lb.label', 'Збільшений скріншот'));
    label('close', T('rd.lb.close', 'Закрити'), false);
    label('prev', T('rd.lb.prev', 'Попередній екран'), list.length < 2);
    label('next', T('rd.lb.next', 'Наступний екран'), list.length < 2);
    render();
    document.documentElement.classList.add('tcr-lb-open');
    if (box.showModal) box.showModal(); else box.setAttribute('open', '');
    box.querySelector('.tcr-lb-close').focus();
  }

  each(document.querySelectorAll('.tcr-viewer'), function (viewer, v) {
    var tabs = viewer.querySelectorAll('.tcr-tab');
    var shots = viewer.querySelectorAll('.tcr-shot');
    var imgs = viewer.querySelectorAll('.tcr-shot img');
    var hint = viewer.querySelector('.tcr-zoom-hint');
    if (!tabs.length || tabs.length !== shots.length || imgs.length !== shots.length) return;
    var current = 0, ratio = 0;
    function select(i, focus) {
      current = (i + tabs.length) % tabs.length;
      each(tabs, function (tab, n) {
        tab.setAttribute('aria-selected', String(n === current));
        tab.tabIndex = n === current ? 0 : -1;
        shots[n].classList.toggle('is-active', n === current);
      });
      if (focus) tabs[current].focus();
    }
    hint.id = 'tcr-hint-' + v;
    each(tabs, function (tab, i) {
      var img = imgs[i];
      tab.id = 'tcr-tab-' + v + '-' + i;
      shots[i].id = 'tcr-panel-' + v + '-' + i;
      shots[i].setAttribute('role', 'tabpanel');
      shots[i].setAttribute('aria-labelledby', tab.id);
      tab.setAttribute('aria-controls', shots[i].id);
      tab.addEventListener('click', function () { viewer.classList.add('is-animated'); select(i); });
      img.id = 'tcr-img-' + v + '-' + i;
      // Найвищий скрін блоку задає висоту вікна.
      var w = Number(img.getAttribute('width')), h = Number(img.getAttribute('height'));
      if (w && h && (!ratio || w / h < ratio)) ratio = w / h;
      var zoom = button('tcr-zoom', '', function () {
        open(Array.prototype.slice.call(imgs), i, zoom, function (last) {
          select(last);
          opener = shots[last].querySelector('.tcr-zoom');
        });
      });
      zoom.setAttribute('aria-labelledby', hint.id + ' ' + img.id);
      img.parentNode.appendChild(zoom);
    });
    viewer.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      viewer.classList.add('is-animated');
      var onTab = e.target.classList && e.target.classList.contains('tcr-tab');
      var onZoom = e.target.classList && e.target.classList.contains('tcr-zoom');
      select(current + (e.key === 'ArrowRight' ? 1 : -1), onTab);
      if (onZoom) shots[current].querySelector('.tcr-zoom').focus({ preventScroll: true });
    });
    if (ratio) viewer.style.setProperty('--tcr-ratio', String(ratio));
    viewer.classList.add('is-viewer');
    select(0);
  });

  each(document.querySelectorAll('.tcr-screen img'), function (img) {
    img.classList.add('tcr-zoomable');
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    var go = function () { open([img], 0, img); };
    img.addEventListener('click', go);
    img.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
})();
