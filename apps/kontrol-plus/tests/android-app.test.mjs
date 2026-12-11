// Android TWA «Контроль+» (com.tripcontrol.app): детекція в public/kp-entry.js (до першої навігації), прапорець html[data-android-app="1"],
// пейвол без кнопки «купити» і лінка, підказка без згадки сайту, веб без змін.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { isAndroidApp } from '../src/lib/android-app.js';

const entrySource = fs.readFileSync(new URL('../public/kp-entry.js', import.meta.url), 'utf8');

// Запуск kp-entry.js у «браузері»: referrer, адреса, sessionStorage (або без нього), media (standalone не повинен впливати).
function boot({ referrer = '', search = '', stored = null, storageBroken = false, standalone = false } = {}) {
    const attrs = new Map();
    const store = new Map(stored === null ? [] : [['kp-android-app', stored]]);
    const sessionStorage = storageBroken
        ? { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }
        : { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); } };
    const root = { setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), removeAttribute: (k) => attrs.delete(k) };
    const document = { documentElement: root, referrer, addEventListener() {} };
    const window = { sessionStorage, location: { search }, matchMedia: (q) => ({ matches: standalone && /standalone/.test(q) }) };
    vm.runInNewContext(entrySource, { document, window, MutationObserver: class { observe() {} disconnect() {} }, URLSearchParams, String });
    return { root, attrs, store, android: isAndroidApp(root) };
}

test('детекція: referrer android-app://com.tripcontrol.app → так, прапорець зберігається в sessionStorage і ставиться html[data-android-app="1"]', () => {
    const r = boot({ referrer: 'android-app://com.tripcontrol.app' });
    assert.equal(r.android, true);
    assert.equal(r.attrs.get('data-android-app'), '1');
    assert.equal(r.store.get('kp-android-app'), '1');
    assert.equal(boot({ referrer: 'android-app://com.tripcontrol.app/' }).android, true);
});

test('детекція: збережений прапорець сесії → так (навігація всередині сесії вже без referrer)', () => {
    const r = boot({ stored: '1' });
    assert.equal(r.android, true);
    assert.equal(r.attrs.get('data-android-app'), '1');
});

test('детекція: ?source=twa → так і зберігається (start_url маніфесту цим PR не змінюється)', () => {
    const r = boot({ search: '?source=twa' });
    assert.equal(r.android, true);
    assert.equal(r.store.get('kp-android-app'), '1');
    assert.equal(boot({ search: '?x=1&source=twa' }).android, true);
});

test('детекція: негативні кейси — порожній referrer, ?source=pwa, standalone, інший пакет, схожий пакет, сайт без прапорця', () => {
    for (const opts of [
        {},
        { referrer: '' },
        { search: '?source=pwa' },
        { standalone: true },
        { standalone: true, search: '?source=pwa' },
        { referrer: 'android-app://com.other.app' },
        { referrer: 'android-app://com.tripcontrol.app.evil' },
        { referrer: 'https://trip-control.com/' },
        { referrer: 'https://www.google.com/', search: '?source=twitter' },
        { stored: '0' },
    ]) {
        const r = boot(opts);
        assert.equal(r.android, false, JSON.stringify(opts));
        assert.equal(r.attrs.has('data-android-app'), false, JSON.stringify(opts));
        assert.equal(r.store.has('kp-android-app') && r.store.get('kp-android-app') === '1', false, JSON.stringify(opts));
    }
});

test('детекція: sessionStorage недоступний — прапорець лише на цій сторінці, без винятку; localStorage не використовується', () => {
    const r = boot({ referrer: 'android-app://com.tripcontrol.app', storageBroken: true });
    assert.equal(r.android, true);
    // Детекція TWA — до блоку масштабу (kp.uiScale читає localStorage, але до прапорця не причетний).
    assert.equal(/localStorage/.test(entrySource.split('// Масштаб інтерфейсу')[0].replace(/\/\/.*$/gm, '')), false);
});

test('kp-entry.js: стара поведінка (landing → app) збережена, скрипт підключається в <head> збірки', () => {
    assert.match(entrySource, /root\.getAttribute\('data-entry'\) !== 'landing'/);
    assert.match(entrySource, /root\.setAttribute\('data-entry', 'app'\)/);
    assert.match(fs.readFileSync(new URL('../scripts/site-html.mjs', import.meta.url), 'utf8'), /<script src="\/kp-entry\.js"><\/script>/);
});

// Пейвол і підказка (у вебі — як було).
// Мінімальний DOM для ui.h(): вузли з атрибутами, дітьми й простим querySelector (тег, [href]).
class FakeNode {
    constructor(tag, text = null) { this.tag = tag; this.attrs = {}; this.children = []; this.text = text; this.className = ''; this.dataset = {}; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    addEventListener() {}
    append(...kids) { this.children.push(...kids); }
    get textContent() { return this.text !== null ? this.text : this.children.map((c) => c.textContent).join(''); }
    all() { return this.children.flatMap((c) => (c instanceof FakeNode ? [c, ...c.all()] : [])); }
    querySelector(sel) {
        const m = /^([a-z0-9]+)(?:\[href="([^"]+)"\])?$/.exec(sel);
        return this.all().find((n) => n.tag === m[1] && (!m[2] || n.attrs.href === m[2])) || null;
    }
}

test('пейвол: у вебі лінк «Дізнатися більше на trip-control.com», у TWA — без лінка, кнопки «купити», цін і посилань на оплату', async () => {
    globalThis.Node = FakeNode;
    globalThis.document = { createElement: (tag) => new FakeNode(tag), createTextNode: (t) => new FakeNode('#text', t) };
    const { renderPaywall } = await import('../src/views/paywall.js');
    const web = renderPaywall({ context: { org_name: 'Агро' }, siteUrl: 'https://trip-control.com', android: false });
    const link = web.querySelector('a[href="https://trip-control.com/"]');
    assert.ok(link);
    assert.equal(link.textContent, 'Дізнатися більше на trip-control.com');
    assert.match(web.querySelector('h1').textContent, /доступний у тарифі Контроль\+/);
    const twa = renderPaywall({ context: { org_name: 'Агро' }, siteUrl: 'https://trip-control.com', android: true });
    assert.equal(twa.querySelector('a'), null);
    assert.equal(twa.querySelector('button').textContent, 'Залишити заявку'); // заявка на підключення, не оплата
    assert.equal(/trip-control|грн|₴|купит|оплат|замовит/i.test(twa.textContent), false);
    assert.match(twa.querySelector('h1').textContent, /недоступний/);
    assert.ok(twa.className.includes('paywall-android'));
    // Без явного параметра paywall читає прапорець html (у тесті його немає — веб).
    assert.ok(renderPaywall({ context: null, siteUrl: 'https://trip-control.com' }).querySelector('a'));
    delete globalThis.document;
    delete globalThis.Node;
});

test('підказка READ_ONLY_HINT: у вебі згадує trip-control.com, у TWA — без сайту й тарифу', async () => {
    const { readOnlyHint, READ_ONLY_HINT } = await import('../src/views/dashboard.js');
    assert.match(readOnlyHint(false), /Тариф — на trip-control\.com\./);
    assert.equal(READ_ONLY_HINT, readOnlyHint(false), 'у тестах (без TWA) — веб-варіант');
    assert.equal(/trip-control|Тариф|грн/.test(readOnlyHint(true)), false);
    assert.match(readOnlyHint(true), /^Лише перегляд: ваша роль або тариф не дозволяють створювати\.$/);
});

test('маніфест, assetlinks і пакет не змінені цим PR; helper читає лише прапорець', () => {
    const manifest = JSON.parse(fs.readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
    assert.equal(manifest.start_url, '/?source=pwa');
    const links = JSON.parse(fs.readFileSync(new URL('../public/.well-known/assetlinks.json', import.meta.url), 'utf8'));
    assert.equal(links[0].target.package_name, 'com.tripcontrol.app');
    assert.equal(isAndroidApp({ getAttribute: (n) => (n === 'data-android-app' ? '1' : null) }), true);
    assert.equal(isAndroidApp({ getAttribute: () => null }), false);
    assert.equal(isAndroidApp(null), false);
});
