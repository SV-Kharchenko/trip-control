// Смоук-тест каркаса на мінімальному DOM: монтаж, підсвітка, доступ, переходи, згортання, роль.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHELL_ITEMS } from '../src/shell-menu.js';
import { mountShell } from '../src/shell.js';

class FNode {}
class FEl extends FNode {
    constructor(tag, id) {
        super();
        this.tagName = String(tag).toUpperCase(); this.id = id || ''; this.attrs = {}; this.children = []; this.dataset = {}; this.className = ''; this.hidden = false;
        this.textContent = ''; this.clicks = 0; this.listeners = {}; this.parent = null;
        const set = new Set();
        this.classList = {
            add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c),
            toggle: (c, on) => ((on === undefined ? !set.has(c) : on) ? set.add(c) : set.delete(c)),
        };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'class') this.className = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
    append(...nodes) { for (const n of nodes) { if (n instanceof FNode) { n.parent = this; this.children.push(n); } else this.children.push({ text: String(n) }); } }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    click() { this.clicks += 1; (this.listeners.click || []).forEach((fn) => fn({})); }
    focus() { this.focused = true; }
    getClientRects() { return [1]; }
    walk(fn) { for (const c of this.children) if (c instanceof FEl) { fn(c); c.walk(fn); } }
    all(cls) { const out = []; this.walk((e) => { if ((' ' + e.className + ' ').includes(' ' + cls + ' ')) out.push(e); }); return out; }
    querySelectorAll(sel) { return this.all(sel.replace(/^\./, '')); }
}

function shellEnv({ role = 'owner', kp = true, ownOnly = false } = {}) {
    const byId = {};
    const reg = (el) => { if (el.id) byId[el.id] = el; return el; };
    const body = new FEl('body');
    body.classList.add('kp-nav-on');
    const make = (id, props = {}) => reg(Object.assign(new FEl('div', id), props));
    const oldNav = make('kp-nav-list');
    for (const key of ['overview', 'calc', 'clients', 'fleet', 'drivers', 'repairs', 'gps', 'docs', 'report']) {
        oldNav.append(make('kp-nav-' + key, { hidden: ownOnly || ['fleet', 'drivers', 'repairs', 'gps'].includes(key) }));
    }
    oldNav.append(make('kp-nav-own_fleet', { hidden: false })); // own_fleet в організації ввімкнено
    for (const id of ['kp-calc-tab-registry', 'kp-calc-tab-history', 'kp-calc-tab-calc']) make(id);
    make('billing-banner', { hidden: false });
    const headEnd = new FEl('div');
    headEnd.className = 'tc-head-end';
    make('tc-menu-name', { textContent: 'Іван Петренко' });
    make('tc-menu-role', { textContent: 'Директор' });
    make('tc-menu-company', { textContent: 'ТОВ Агро' });
    make('tc-menu-unread', { textContent: '3', hidden: false });
    make('registry-count', { textContent: '12 заявок' });
    make('cabinet-screen', { style: { display: 'none' } });
    const env = { view: 'calc', byId, body, headEnd };
    const doc = {
        documentElement: { dataset: kp ? { app: 'kp' } : {} }, body, listeners: {},
        getElementById: (id) => byId[id] || null,
        querySelector: (sel) => (sel === '.tc-head-end' ? headEnd : null),
        addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
    };
    body.append = (...nodes) => { FEl.prototype.append.call(body, ...nodes); for (const n of nodes) if (n.id) byId[n.id] = n; };
    body.getAttribute = (k) => (k === 'data-studio-view' ? env.view : null);
    const store = new Map();
    const timers = [];
    const win = {
        location: { hash: '' }, tcKpRole: role, tcKpOrgName: 'ТОВ Агро', listeners: {},
        addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); },
        setTimeout: (fn) => { timers.push(fn); return timers.length; },
        openCabinetTab: (id) => { win.opened = id; }, openCabinet: () => { win.opened = 'cabinet'; }, closeCabinet: () => { win.closed = true; },
    };
    Object.assign(env, { win, store, timers, flush: () => { while (timers.length) timers.shift()(); } });
    env.options = { document: doc, window: win, storage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) } };
    return env;
}

test('смоук: каркас монтується, ховає/показує пункти за старими кнопками, веде на наявні розділи, пам’ятає згортання', () => {
    const env = shellEnv();
    const saved = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), Node: Object.getOwnPropertyDescriptor(globalThis, 'Node') };
    Object.defineProperty(globalThis, 'document', { value: { createElement: (t) => new FEl(t), createTextNode: (t) => ({ text: t }) }, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'Node', { value: FNode, configurable: true, writable: true });
    try {
        const api = mountShell(env.options);
        assert.ok(api);
        assert.equal(env.body.classList.contains('kp-shell-on'), true);
        assert.equal(env.body.classList.contains('kp-nav-on'), false, 'відступи старого меню знято');
        assert.equal(env.byId['billing-banner'].parent, env.byId['kp-shell-strip'], 'банер тріалу — у смузі над панеллю');
        assert.equal(env.headEnd.parent, env.byId['kp-shell-top'], 'тема, вид і меню акаунта — у верхній панелі');
        assert.equal(env.body.classList.contains('kp-shell-strip-on'), true);
        const items = Object.fromEntries(env.byId['kp-shell-side'].all('kp-shell-item').map((b) => [b.attrs['data-key'], b]));
        assert.equal(Object.keys(items).length, SHELL_ITEMS.length);
        assert.equal(items.calc.attrs['aria-current'], 'page');
        assert.equal(items.fleet.hidden, true, 'Автопарк схований, поки схована стара кнопка (доступ рахує bridge.js)');
        assert.equal(items.contracts.hidden, false);
        assert.equal(items.dashboard, undefined, 'заглушки «Дашборд» немає');
        assert.equal(items.overview.hidden, false);
        assert.equal(items.own_fleet, undefined, '«Власний парк» прибрано з меню, хоч own_fleet увімкнено (у AGRO повніша версія)');
        assert.equal(items.registry.hidden, false, 'Реєстр заявок, Заявки лишаються');
        assert.equal(items.history.hidden, false);
        assert.equal(items.drivers.hidden, true);
        assert.equal(items.gps.hidden, true);
        // Імʼя, роль, компанія, лічильник реєстру, дзвіночок.
        const text = (cls) => env.byId['kp-shell-top'].all(cls)[0].textContent;
        assert.equal(text('kp-shell-who-name'), 'Іван Петренко');
        assert.equal(text('kp-shell-who-role'), 'Директор');
        assert.equal(text('kp-shell-company'), 'ТОВ Агро');
        assert.equal(text('kp-shell-bell-n'), '3');
        assert.equal(items.registry.all('kp-shell-count')[0].textContent, '12');
        // Переходи: hash — через location.hash, розділ сайту — через наявну кнопку, кабінет — через openCabinetTab.
        items.invoices.click();
        assert.equal(env.win.location.hash, '#/docs/tab/invoices');
        items.registry.click();
        assert.equal(env.byId['kp-calc-tab-registry'].clicks, 1);
        items.team.click();
        assert.equal(env.win.opened, 'team');
        // Кабінет відкрито: перехід в інший розділ спершу закриває кабінет, hash ставиться після нього.
        env.byId['cabinet-screen'].style.display = 'block';
        items.clients.click();
        assert.equal(env.win.closed, true);
        assert.notEqual(env.win.location.hash, '#/clients');
        env.flush();
        assert.equal(env.win.location.hash, '#/clients');
        // Згортання: стан у localStorage за ключем tc_kp_sidebar:<user> (user ще невідомий → anon).
        api.setCollapsed(true);
        assert.equal(env.body.classList.contains('kp-shell-collapsed'), true);
        assert.equal(env.store.get('tc_kp_sidebar:anon'), 'collapsed');
        // Логіст → «Логіст».
        const logist = shellEnv({ role: 'logist' });
        mountShell(logist.options);
        assert.equal(logist.byId['kp-shell-top'].all('kp-shell-who-role')[0].textContent, 'Логіст');
        // На сайті (без data-app) нічого не монтується.
        const plain = shellEnv({ kp: false });
        assert.equal(mountShell(plain.options), null);
        assert.equal(plain.body.classList.contains('kp-shell-on'), false);
        assert.equal(plain.body.classList.contains('kp-nav-on'), true);
    } finally {
        for (const [key, desc] of Object.entries(saved)) {
            if (desc) Object.defineProperty(globalThis, key, desc);
            else delete globalThis[key];
        }
    }
});

function withFakeDom(fn) {
    const saved = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), Node: Object.getOwnPropertyDescriptor(globalThis, 'Node') };
    Object.defineProperty(globalThis, 'document', { value: { createElement: (t) => new FEl(t), createTextNode: (t) => ({ text: t }) }, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'Node', { value: FNode, configurable: true, writable: true });
    try {
        return fn();
    } finally {
        for (const [key, desc] of Object.entries(saved)) {
            if (desc) Object.defineProperty(globalThis, key, desc);
            else delete globalThis[key];
        }
    }
}

const key = (over) => ({ key: 'k', ctrlKey: true, shiftKey: false, altKey: false, prevented: false, preventDefault() { this.prevented = true; }, ...over });

test('Ctrl+K: у input / textarea / select / contenteditable не перехоплюється; без поля пошуку нічого не робить; з полем — фокус і preventDefault', () => {
    const env = shellEnv();
    withFakeDom(() => {
        mountShell(env.options);
        const press = (e) => { env.options.document.listeners.keydown.forEach((fn) => fn(e)); return e; };
        const search = Object.assign(new FEl('input', 'registry-q'), { offsetParent: {} });
        search.select = () => { search.selected = true; };
        const withSearch = () => { env.options.document.querySelector = (sel) => (sel === '#registry-q' ? search : (sel === '.tc-head-end' ? env.headEnd : null)); };
        // Фокус у полі введення → не перехоплюємо навіть коли пошук є.
        withSearch();
        for (const el of [{ tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true }]) {
            env.options.document.activeElement = el;
            search.focused = false;
            const e = press(key({}));
            assert.equal(e.prevented, false, el.tagName + ': Ctrl+K не гасимо');
            assert.equal(search.focused, false);
        }
        // Фокус не в полі, поле пошуку є → фокус на нього.
        env.options.document.activeElement = { tagName: 'BODY' };
        const hit = press(key({}));
        assert.equal(hit.prevented, true);
        assert.equal(search.focused, true);
        // Поля пошуку на розділі немає → нічого не робимо: подію не гасимо, жодних кліків по вкладках (в Реєстр не перекидаємо).
        env.options.document.querySelector = (sel) => (sel === '.tc-head-end' ? env.headEnd : null);
        env.flush();
        const miss = press(key({}));
        assert.equal(miss.prevented, false);
        assert.equal(env.byId['kp-calc-tab-registry'].clicks, 0);
        assert.equal(env.timers.length, 0, 'нічого не заплановано');
        // Інші комбінації не чіпаємо.
        assert.equal(press(key({ key: 'j' })).prevented, false);
        assert.equal(press(key({ ctrlKey: false })).prevented, false);
    });
});

test('лічильник рахунків: легка RPC kp_unpaid_invoices_count при вході й після оплати; kp_doc_list не кличеться; update() з debounce', async () => {
    const env = shellEnv();
    const calls = [];
    let unpaid = 3;
    const supabase = {
        rpc(name, args) {
            calls.push(name);
            const result = name === 'kp_unpaid_invoices_count' ? { data: unpaid, error: null } : { data: [], error: null };
            const builder = { then: (ok, fail) => Promise.resolve(result).then(ok, fail) };
            return builder;
        },
        auth: { getSession: async () => ({ data: { session: null } }) },
    };
    await withFakeDom(async () => {
        const api = mountShell({ ...env.options, supabase });
        const count = () => env.byId['kp-shell-side'].all('kp-shell-item').find((b) => b.attrs['data-key'] === 'invoices').all('kp-shell-count')[0];
        assert.deepEqual(calls, [], 'до входу (немає ролі) RPC не кличемо');
        // Вхід: подія tc:kp-context → одразу лічильник, без очікування вкладки «Документи».
        env.win.listeners['tc:kp-context'].forEach((fn) => fn());
        await new Promise((r) => setImmediate(r));
        assert.deepEqual(calls, ['kp_unpaid_invoices_count']);
        assert.equal(count().textContent, '3');
        assert.equal(count().hidden, false);
        // Позначка «оплачено» (registry_doc_set_paid) → RPC лічильника ще раз, без таймера.
        unpaid = 2;
        await supabase.rpc('registry_doc_set_paid', { p_doc: 'x', p_paid: true });
        env.flush();
        await new Promise((r) => setImmediate(r));
        assert.deepEqual(calls, ['kp_unpaid_invoices_count', 'registry_doc_set_paid', 'kp_unpaid_invoices_count']);
        assert.equal(count().textContent, '2');
        // Інші RPC лічильник не чіпають; kp_doc_list не викликається ніколи.
        await supabase.rpc('kp_context');
        env.flush();
        assert.equal(calls.includes('kp_doc_list'), false);
        assert.equal(calls.filter((c) => c === 'kp_unpaid_invoices_count').length, 2);
        // Помилка доступу — лічильник лишається як був, без винятку.
        unpaid = null;
        await api.refreshUnpaid();
        assert.equal(count().textContent, '2');
        // Debounce: десять змін підряд = один запланований update() через 100 мс.
        env.timers.length = 0;
        for (let i = 0; i < 10; i += 1) api.scheduleUpdate();
        assert.equal(env.timers.length, 1, 'один відкладений update() на пачку змін');
        env.flush();
        api.scheduleUpdate();
        assert.equal(env.timers.length, 1, 'після виконання можна планувати знову');
    });
});

test('«АГРО»: кнопки в шапці й у шторці сховані, поки bridge не підтвердив доступ; клік блокує їх на час запиту й веде за url; помилка — тост без переходу', async () => {
    const env = shellEnv();
    const toastBox = new FEl('div', 'kp-toast');
    const saved = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), Node: Object.getOwnPropertyDescriptor(globalThis, 'Node') };
    Object.defineProperty(globalThis, 'document', {
        value: { createElement: (t) => new FEl(t), createTextNode: (t) => ({ text: t }), getElementById: (id) => (id === 'kp-toast' ? toastBox : null) }, configurable: true, writable: true,
    });
    Object.defineProperty(globalThis, 'Node', { value: FNode, configurable: true, writable: true });
    try {
        mountShell(env.options);
        const buttons = [...env.byId['kp-shell-top'].all('kp-shell-agro'), ...env.byId['kp-shell-side'].all('kp-shell-agro')];
        assert.equal(buttons.length, 2, 'одна в шапці, одна в шторці бургер-меню');
        assert.deepEqual(buttons.map((b) => b.attrs['aria-label']), ['Відкрити Park-Control', 'Відкрити Park-Control']);
        assert.equal(env.byId['kp-shell-top'].children.findIndex((c) => c.className === 'kp-shell-agro') < env.byId['kp-shell-top'].children.findIndex((c) => c.className === 'kp-shell-company'), true, 'у шапці — перед назвою компанії');
        assert.deepEqual(buttons.map((b) => b.hidden), [true, true], 'без підтвердженого доступу кнопки сховані');
        // bridge.js підтвердив доступ: window.tcKpAgro + подія tc-kp-agro.
        env.win.tcKpAgro = true;
        (env.win.listeners['tc-kp-agro'] || []).forEach((fn) => fn({}));
        env.flush();
        assert.deepEqual(buttons.map((b) => b.hidden), [false, false]);
        // Клік: поки запит іде, кнопки заблоковані; успіх → location.assign(url).
        let release;
        env.win.tcKpOpenAgro = () => new Promise((resolve) => { release = resolve; });
        env.win.location.assign = (url) => { env.win.assigned = url; };
        buttons[0].click();
        buttons[1].click();
        assert.deepEqual(buttons.map((b) => b.disabled), [true, true]);
        release({ ok: true, url: 'https://agro.trip-control.com/#sso=abc' });
        await new Promise((r) => setImmediate(r));
        assert.equal(env.win.assigned, 'https://agro.trip-control.com/#sso=abc');
        assert.deepEqual(buttons.map((b) => b.disabled), [false, false]);
        // Помилка сервера: тост із текстом сервера, переходу нема, кнопки знову активні.
        env.win.assigned = null;
        env.win.tcKpOpenAgro = async () => ({ ok: false, status: 403, error: 'AGRO не підключено для вашої компанії.' });
        buttons[1].click();
        await new Promise((r) => setImmediate(r));
        assert.equal(env.win.assigned, null);
        assert.equal(toastBox.textContent, 'AGRO не підключено для вашої компанії.');
        assert.match(toastBox.className, /toast-error/);
        assert.deepEqual(buttons.map((b) => b.disabled), [false, false]);
        // Доступ зник (вихід, зміна сесії) — кнопки знову сховані.
        env.win.tcKpAgro = false;
        (env.win.listeners['tc-kp-agro'] || []).forEach((fn) => fn({}));
        env.flush();
        assert.deepEqual(buttons.map((b) => b.hidden), [true, true]);
    } finally {
        for (const [key, desc] of Object.entries(saved)) {
            if (desc) Object.defineProperty(globalThis, key, desc);
            else delete globalThis[key];
        }
    }
});

test('«Власний парк» у меню немає ні в кого, і коли він єдиний доступний (замовник підрозділу без Контроль+) — теж; усі групи сховані', () => {
    const saved = { document: Object.getOwnPropertyDescriptor(globalThis, 'document'), Node: Object.getOwnPropertyDescriptor(globalThis, 'Node') };
    Object.defineProperty(globalThis, 'document', { value: { createElement: (t) => new FEl(t), createTextNode: (t) => ({ text: t }) }, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'Node', { value: FNode, configurable: true, writable: true });
    try {
        for (const ownOnly of [false, true]) {
            const env = shellEnv({ ownOnly });
            mountShell(env.options);
            const items = env.byId['kp-shell-side'].all('kp-shell-item');
            assert.equal(items.some((b) => b.attrs['data-key'] === 'own_fleet'), false, 'ownOnly=' + ownOnly);
            if (ownOnly) assert.equal(items.every((b) => b.hidden), true, 'у замовника підрозділу меню порожнє: його заміняє заглушка');
        }
    } finally {
        for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k === 'Node' ? 'Node' : 'document', d); else delete globalThis[k === 'Node' ? 'Node' : 'document']; }
    }
});

test('«Команда» і «Статистика» без кнопок у смузі кабінету: підсвічуються за #cabinet-screen[data-cab-tab], «Налаштування» — на Профілі й інших вкладках', () => {
    withFakeDom(() => {
        const env = shellEnv();
        const api = mountShell(env.options);
        const items = Object.fromEntries(env.byId['kp-shell-side'].all('kp-shell-item').map((b) => [b.attrs['data-key'], b]));
        const cab = env.byId['cabinet-screen'];
        cab.style.display = 'block';
        for (const [tab, expected] of [['team', 'team'], ['stats', 'stats'], ['company', 'settings'], ['costs', 'settings'], [undefined, 'settings']]) {
            cab.dataset = tab ? { cabTab: tab } : {};
            api.update();
            const on = Object.keys(items).filter((k) => items[k].attrs['aria-current'] === 'page');
            assert.deepEqual(on, [expected], String(tab));
        }
    });
});
