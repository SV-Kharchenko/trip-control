// Контроль+: гість одразу бачить форму входу, а не лендинг trip-control.com.
// Inline-скрипт сайту на початку <body> ставить html[data-entry="landing"]; спостерігач (мікрозадача — до наступного
// скрипту й до першого кадру) міняє його на "app", тож checkUserAccess() сайту показує #auth-screen. Код сайту не змінюється.
(function () {
    'use strict';
    var root = document.documentElement;

    // Android TWA (пакет com.tripcontrol.app): прапорець ставимо найпершим — до коду оплати в index.html і до першої навігації.
    // Правила по черзі: 1) прапорець цієї сесії в sessionStorage; 2) ?source=twa; 3) document.referrer = android-app://com.tripcontrol.app.
    // НЕ ознаки: display-mode: standalone і ?source=pwa (start_url веб-маніфесту). Лише sessionStorage (localStorage «залипав» би в мобільному Chrome).
    var ANDROID_KEY = 'kp-android-app';
    var ANDROID_REFERRER = 'android-app://com.tripcontrol.app';
    function detectAndroidApp() {
        var stored = false;
        try { stored = window.sessionStorage.getItem(ANDROID_KEY) === '1'; } catch (e) { stored = false; }
        if (stored) return true;
        var twa = false;
        try { twa = new URLSearchParams(window.location.search).get('source') === 'twa'; } catch (e) { twa = false; }
        if (!twa) {
            var ref = String(document.referrer || '');
            twa = ref === ANDROID_REFERRER || ref.indexOf(ANDROID_REFERRER + '/') === 0;
        }
        if (twa) { try { window.sessionStorage.setItem(ANDROID_KEY, '1'); } catch (e) { /* сховище недоступне: прапорець лише на цій сторінці */ } }
        return twa;
    }
    if (detectAndroidApp()) root.setAttribute('data-android-app', '1');

    // Масштаб інтерфейсу (kp.uiScale): застосовуємо до першого кадру, щоб при завантаженні не було стрибка. Та сама логіка, що в
    // src/lib/ui-scale.js (тест tests/ui-scale.test.mjs перевіряє збіг на всіх порогах). < 768 — завжди 100%.
    try { (function () {
        var pref = { mode: 'auto', value: 100 };
        try {
            var data = JSON.parse(window.localStorage.getItem('kp.uiScale') || 'null');
            if (data && (data.mode === 'auto' || data.mode === 'manual')) pref = { mode: data.mode, value: Number(data.value) };
        } catch (e) { /* нове або зіпсоване значення: авто */ }
        var w = window.innerWidth;
        var pct = 100;
        if (w >= 768) {
            if (pref.mode === 'manual') {
                var n = pref.value === null || pref.value === '' ? NaN : Math.round(pref.value / 5) * 5;
                pct = isFinite(n) ? Math.min(130, Math.max(80, n)) : 100;
            } else {
                pct = w >= 2800 ? 120 : w >= 2200 ? 110 : w >= 1800 ? 100 : w >= 1440 ? 95 : w >= 1280 ? 90 : 85;
            }
        }
        root.style.setProperty('--ui-scale', String(pct / 100));
        root.style.fontSize = 'calc(16px * var(--ui-scale))';
        root.setAttribute('data-ui-scale', String(pct));
    })(); } catch (e) { /* масштаб не застосовано: інтерфейс лишається 100% */ }

    // Префікс мови (/en, /ru) у шляху: застосунок живе на «/». Inline-скрипт сайту знімає його лише при data-entry="app", а гість спершу
    // отримує "landing" і лише цим спостерігачем — "app", тож без цього /en без сесії лишався б у адресному рядку. Мову вже визначив
    // рантайм i18n (читає шлях у head), тут лише прибираємо префікс; ?query і #hash зберігаються.
    function stripLangPrefix() {
        var path = window.location.pathname;
        var lang = window.TcI18n && window.TcI18n.pathLang ? window.TcI18n.pathLang(path) : (/^\/(?:en|ru)(?:\/|$)/.test(path) ? 'x' : null);
        if (!lang) return;
        try { window.history.replaceState(window.history.state, '', '/' + window.location.search + window.location.hash); } catch (e) { /* file:// */ }
    }
    var observer = new MutationObserver(function () {
        if (root.getAttribute('data-entry') !== 'landing') return;
        root.setAttribute('data-entry', 'app');
        root.removeAttribute('data-screen');
        stripLangPrefix();
        observer.disconnect();
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-entry'] });
    document.addEventListener('DOMContentLoaded', function () { observer.disconnect(); });
})();
