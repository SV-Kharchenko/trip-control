// «Власний парк» (етап 1): точка входу lazy-чанку. Підключається з bridge.js лише коли own_fleet_context() повернув доступ
// (прапорець own_fleet в організації), тому в організацій без прапорця цей код навіть не завантажується.
import '../../kp-own-fleet.css';
import { h, notice } from '../../ui.js';
import { tr } from '../../lib/i18n.js';
import { OWN_FLEET_ROLE_LABELS } from '../../lib/own-fleet.js';
import { ownFleetAccess } from '../../lib/own-fleet-gate.js';
import { renderBoard, renderRequesterList } from './board.js';
import { renderRequestCard, renderRequestForm } from './request-card.js';
import { renderPointCard, renderPointsList, renderUnitCard, renderUnitsList } from './units.js';
import { renderRequestersBlock } from './requesters.js';
import { renderTelematics } from './telematics.js';

// Блок «Замовники підрозділів» для вкладки «Команда» кабінету (bridge.js вставляє його лише директору / менеджеру з прапорцем own_fleet).
export { renderRequestersBlock };

const TABS = [
    { sub: 'board', hash: '#/own-fleet', get label() { return tr('kpa.of.tab_board', 'Дошка'); } },
    { sub: 'list', hash: '#/own-fleet/list', get label() { return tr('kpa.nav.history', 'Заявки'); } },
    { sub: 'units', hash: '#/own-fleet/units', get label() { return tr('kpa.of.tab_units', 'Підрозділи'); } },
    { sub: 'points', hash: '#/own-fleet/points', get label() { return tr('kpa.of.tab_points', 'Поля й точки'); } },
    { sub: 'telematics', hash: '#/own-fleet/telematics', get label() { return tr('kpa.term.telematics', 'Телематика'); } },
];

function tabs(sub) {
    return h('nav', { class: 'kpr-tabs', 'aria-label': tr('kpa.of.tabs_label', 'Розділи «Власного парку»') }, TABS.map((t) =>
        h('a', { href: t.hash, class: 'kpr-tab' + (t.sub === sub ? ' on' : ''), 'aria-current': t.sub === sub ? 'page' : null }, t.label)));
}

function appWithAccess(app) {
    return { access: ownFleetAccess(app.ownFleet), app };
}

// Розділ (сторінка): дошка / список / підрозділи / точки; замовник підрозділу — лише свої заявки. Картки на вузькому екрані — теж сторінкою.
export function renderOwnFleet(app, route) {
    const { access } = appWithAccess(app);
    if (!access.enabled) return h('section', { class: 'page' }, notice(tr('kpa.gate.own_fleet_off', 'Розділ «Власний парк» не ввімкнено для вашої компанії.'), 'info'));
    if (route.view === 'own-fleet-card') {
        return h('section', { class: 'page kpof kpr-page kpg-page' }, h('a', { class: 'back', href: route.kind === 'unit' ? '#/own-fleet/units' : route.kind === 'point' ? '#/own-fleet/points' : '#/own-fleet' }, tr('kpa.shell.back', '← Назад')),
            renderOwnFleetCard({ ...app, closeWindow: undefined }, route.kind, route.id));
    }
    const title = h('div', { class: 'kpof-title-row' }, h('h1', { class: 'kpof-h1' }, tr('kpa.term.own_fleet', 'Власний парк')), h('span', { class: 'badge kpof-role' }, OWN_FLEET_ROLE_LABELS[access.role]));
    if (access.isRequester) return h('section', { class: 'page kpof' }, title, h('h2', { class: 'kpof-sub' }, tr('kpa.nav.history', 'Заявки')), renderRequesterList(app, access));
    const sub = route.sub || 'board';
    let body;
    if (sub === 'units') body = renderUnitsList(app);
    else if (sub === 'points') body = renderPointsList(app);
    else if (sub === 'telematics') body = renderTelematics(app);
    else body = renderBoard(app, access, sub === 'list' ? 'list' : 'board');
    return h('section', { class: 'page kpof' }, title, tabs(sub), body);
}

// Картка у вікні (kind: request | unit | point; id null — створення).
export function renderOwnFleetCard(app, kind, id) {
    const access = ownFleetAccess(app.ownFleet);
    const wrap = (child) => h('div', { class: 'kpof kpof-card-wrap' }, child);
    if (!access.enabled) return wrap(notice(tr('kpa.gate.own_fleet_off', 'Розділ «Власний парк» не ввімкнено для вашої компанії.'), 'info'));
    if (kind === 'request') return wrap(id ? renderRequestCard(app, access, id) : renderRequestForm(app, access));
    if (!access.canManage) return wrap(notice(tr('kpa.of.no_manage', 'Підрозділи й точки редагують директор, менеджер і логіст.'), 'info'));
    if (kind === 'unit') return wrap(renderUnitCard(app, id));
    if (kind === 'point') return wrap(renderPointCard(app, id));
    return wrap(notice(tr('kpa.of.card_fail', 'Не вдалося відкрити картку.')));
}

