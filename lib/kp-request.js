// Запит із Контроль+ (застосунок і Android TWA): тексти відмов там без оплати й тарифів (політика Google Play).
// Ознаки без змін схеми: заголовок X-TC-App, адреса app.* (rewrite /api зберігає Origin/Referer) або реєстрація з Контроль+ (user_metadata.signup_app).
export const KP_TRIAL_EXPIRED_TEXT = 'Пробний період завершено — доступ лише для перегляду.'; // srv.err.trial.expired_kp

function appHost(value) {
    try { return new URL(String(value || '')).hostname.startsWith('app.'); } catch { return false; }
}

export function isKpRequest(req, user) {
    const headers = (req && req.headers) || {};
    if (headers['x-tc-app'] === 'kp') return true;
    if (appHost(headers.origin) || appHost(headers.referer)) return true;
    return !!(user && user.user_metadata && user.user_metadata.signup_app === 'kp');
}
