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

    var observer = new MutationObserver(function () {
        if (root.getAttribute('data-entry') !== 'landing') return;
        root.setAttribute('data-entry', 'app');
        root.removeAttribute('data-screen');
        observer.disconnect();
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-entry'] });
    document.addEventListener('DOMContentLoaded', function () { observer.disconnect(); });
})();
