import { tr } from './i18n.js';
// Виклик власних функцій Контроль+ (/api/gps/<route>, /api/repairs/<route>) з JWT сесії сайту. Нічого не зберігає
// в браузері. Відповідь з помилкою повертається повністю (у 429 карти — ще й дані з кешу).
export function callGpsApi(app, route, body) {
    return callKpApi(app, '/api/gps/' + route, body);
}

export async function callKpApi(app, path, body, method = 'POST') {
    const { data } = await app.supabase.auth.getSession();
    const jwt = data && data.session && data.session.access_token;
    if (!jwt) return { ok: false, status: 401, error: tr('kpa.err.session', 'Сесія завершилась — увійдіть ще раз.') };
    let res;
    try {
        // Спільний fetch сайту (assets/api-session.js): 401 → оновити сесію й повторити, далі «Сесія закінчилась».
        res = await (globalThis.tcApiFetch || fetch)(path, {
            method,
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + jwt },
            body: method === 'GET' ? undefined : JSON.stringify(body || {}),
            cache: 'no-store',
        });
    } catch {
        return { ok: false, status: 0, network: true, error: tr('kpa.err.network', 'Немає зʼєднання з сервером. Перевірте інтернет.') };
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ...json, ok: false, status: res.status, error: json.error || tr('kpa.err.generic', 'Не вдалося виконати дію. Спробуйте ще раз.') };
    return { ok: true, status: res.status, ...json };
}
