// Масштаб інтерфейсу Контроль+ (DOM): застосування до <html> і контрол у шапці «−  100%  +» з поповером (повзунок, «Авто», «Скинути»).
// Логіка вибору значення — у lib/ui-scale.js. Лише Контроль+; на телефоні (< 768) контрола немає (ховає CSS), масштаб 100%.
import { h } from './ui.js';
import { createBinder, hint, tr } from './lib/i18n.js';
import { SCALE_MAX, SCALE_MIN, SCALE_STEP, autoPref, autoScale, effectiveScale, manualPref, readPref, stepScale, writePref } from './lib/ui-scale.js';

export const RESIZE_DEBOUNCE_MS = 150;

// Один спосіб масштабування: змінна + базовий розмір шрифту. Друк у @media print примусово повертає 16px (kp-shell.css).
export function applyScale(doc, percent) {
    const root = doc.documentElement;
    root.style.setProperty('--ui-scale', String(percent / 100));
    root.style.fontSize = 'calc(16px * var(--ui-scale))';
    root.setAttribute('data-ui-scale', String(percent));
}

// env: { document, window, storage } — для тестів.
export function mountUiScale(env = {}) {
    const doc = env.document || document;
    const win = env.window || window;
    const storage = env.storage || win.localStorage;
    let pref = readPref(storage);
    let current = null;
    let timer = 0;
    let raf = 0;

    const widthNow = () => win.innerWidth;
    const bind = createBinder();
    const zoomLabel = () => tr('kpa.scale.title', 'Масштаб інтерфейсу');
    const minus = h('button', { type: 'button', class: 'kp-scale-btn kp-scale-minus', onclick: () => setManual(stepScale(current, -1)) }, '−');
    const plus = h('button', { type: 'button', class: 'kp-scale-btn kp-scale-plus', onclick: () => setManual(stepScale(current, 1)) }, '+');
    const pct = h('button', { type: 'button', class: 'kp-scale-btn kp-scale-pct', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => setOpen(pop.hidden) }, '100%');
    const slider = h('input', { type: 'range', class: 'kp-scale-range', min: SCALE_MIN, max: SCALE_MAX, step: SCALE_STEP, value: 100, oninput: () => setManual(Number(slider.value)) });
    const autoBtn = h('button', { type: 'button', class: 'kp-scale-btn kp-scale-auto', onclick: () => { setPref(autoPref(widthNow())); } });
    const resetBtn = h('button', { type: 'button', class: 'kp-scale-btn kp-scale-reset', onclick: () => setManual(100) });
    const pop = h('div', { class: 'kp-scale-pop', role: 'dialog', hidden: true },
        h('div', { class: 'kp-scale-pop-row' }, h('span', { class: 'kp-scale-min' }, SCALE_MIN + '%'), slider, h('span', { class: 'kp-scale-max' }, SCALE_MAX + '%')),
        h('div', { class: 'kp-scale-pop-row kp-scale-pop-btns' }, autoBtn, resetBtn));
    const el = h('div', { class: 'kp-scale', role: 'group' }, minus, pct, plus, pop);
    bind(minus, (node) => hint(node, tr('kpa.scale.minus', 'Зменшити масштаб')));
    bind(plus, (node) => hint(node, tr('kpa.scale.plus', 'Збільшити масштаб')));
    bind(pct, (node) => hint(node, zoomLabel()));
    bind(slider, (node) => hint(node, zoomLabel()));
    bind(resetBtn, (node) => { node.textContent = tr('kpa.scale.reset', 'Скинути (100%)'); });
    for (const node of [pop, el]) bind(node, (box) => box.setAttribute('aria-label', zoomLabel()));

    function render() {
        pct.textContent = current + '%';
        slider.value = String(current);
        minus.disabled = current <= SCALE_MIN;
        plus.disabled = current >= SCALE_MAX;
        autoBtn.textContent = tr('kpa.scale.auto', 'Авто ({pct}%)', { pct: autoScale(widthNow()) });
        autoBtn.classList.toggle('is-on', pref.mode === 'auto');
        autoBtn.setAttribute('aria-pressed', pref.mode === 'auto' ? 'true' : 'false');
        el.dataset.mode = pref.mode;
    }

    // Карти (Google Maps сайту, Leaflet у GPS) перемальовуються на window resize.
    function notifyMaps() {
        win.cancelAnimationFrame(raf);
        raf = win.requestAnimationFrame(() => win.dispatchEvent(new win.Event('resize')));
    }

    function refresh(notify) {
        const next = effectiveScale(pref, widthNow());
        const changed = next !== current;
        current = next;
        applyScale(doc, current);
        render();
        if (changed && notify) notifyMaps();
    }

    function setPref(next) {
        pref = writePref(storage, next);
        refresh(true);
    }
    function setManual(value) { setPref(manualPref(value)); }

    function setOpen(open) {
        pop.hidden = !open;
        pct.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) render();
    }

    doc.addEventListener('click', (event) => { if (!pop.hidden && !el.contains(event.target)) setOpen(false); });
    doc.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !pop.hidden) { setOpen(false); pct.focus(); } });
    win.addEventListener('resize', () => {
        win.clearTimeout(timer);
        timer = win.setTimeout(() => refresh(true), RESIZE_DEBOUNCE_MS);
    });

    refresh(false);
    return { el, repaint: () => { bind.repaint(); render(); }, refresh: () => refresh(true), get value() { return current; }, get pref() { return { ...pref }; } };
}
