// Збірка Android TWA «Контроль+» (пакет com.tripcontrol.app) — єдине джерело правди для пейволу, підказок і футерів.
// Детекцію робить public/kp-entry.js ДО першої навігації: sessionStorage['kp-android-app'] = '1' + html[data-android-app="1"]
// (referrer android-app://com.tripcontrol.app або ?source=twa). Тут лише читання прапорця. НЕ ознаки: display-mode: standalone і ?source=pwa (це веб-PWA).
// У TWA заборонено цифрову оплату поза Play Billing: жодних кнопок «купити», цін і посилань на оплату / лендинг із цінами.
export const ANDROID_APP_PACKAGE = 'com.tripcontrol.app';
export const ANDROID_APP_STORAGE_KEY = 'kp-android-app';

export function isAndroidApp(root) {
    const el = root || (typeof document !== 'undefined' ? document.documentElement : null);
    return Boolean(el && typeof el.getAttribute === 'function' && el.getAttribute('data-android-app') === '1');
}
