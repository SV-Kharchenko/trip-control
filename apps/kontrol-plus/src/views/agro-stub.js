// Заглушка замість порожнього меню й порожнього екрана: у користувача (наприклад, «Замовник підрозділу» без власного Контроль+) не лишилось жодного пункту,
// бо «Власний парк» із меню прибрано (повніша версія — в AGRO). Кнопка веде тим самим SSO-переходом, що й кнопка «АГРО» в шапці (window.tcKpOpenAgro);
// якщо AGRO вимкнений для користувача чи компанії (window.tcKpAgro !== true) — кнопки немає, лише текст.
import { h, toast } from '../ui.js';
import { tr } from '../lib/i18n.js';

const stubText = () => tr('kpa.agro.text', 'Перевезення між компаніями холдингу тепер в Park-Control');
const stubButton = () => tr('kpa.agro.button', 'Перейти в Park-Control');
const stubOff = () => tr('kpa.agro.off', 'Зверніться до директора за доступом до Park-Control');
export const AGRO_STUB_TEXT = stubText();
export const AGRO_STUB_BUTTON = stubButton();
export const AGRO_STUB_OFF = stubOff();

export function renderAgroStub(win = window) {
    let busy = false;
    const action = h('div', { class: 'kp-agro-stub-action' });
    async function open() {
        const call = win.tcKpOpenAgro;
        if (busy || typeof call !== 'function') return;
        busy = true;
        for (const btn of action.querySelectorAll('button')) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
        try {
            const out = await call();
            if (out && out.ok && typeof out.url === 'string') win.location.assign(out.url);
            else toast((out && out.error) || tr('kpa.shell.park_failed', 'Не вдалося відкрити Park-Control. Спробуйте ще раз.'), 'error');
        } catch {
            toast(tr('kpa.shell.park_failed', 'Не вдалося відкрити Park-Control. Спробуйте ще раз.'), 'error');
        } finally {
            busy = false;
            for (const btn of action.querySelectorAll('button')) { btn.disabled = false; btn.removeAttribute('aria-busy'); }
        }
    }
    const section = h('section', { class: 'page kp-agro-stub' }, h('p', { class: 'kp-agro-stub-text' }, stubText()), action);
    function paint() {
        action.replaceChildren(win.tcKpAgro === true
            ? h('button', { type: 'button', class: 'btn btn-primary kp-agro-stub-btn', onclick: open }, stubButton())
            : h('p', { class: 'muted kp-agro-stub-off' }, stubOff()));
    }
    paint();
    // Доступ до AGRO підтверджується асинхронно (bridge.js): перемальовуємо, доки заглушка на екрані.
    const onAgro = () => { if (section.isConnected === false) win.removeEventListener('tc-kp-agro', onAgro); else paint(); };
    if (typeof win.addEventListener === 'function') win.addEventListener('tc-kp-agro', onAgro);
    return section;
}
