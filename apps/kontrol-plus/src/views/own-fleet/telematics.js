// «Власний парк → Телематика» (етап 2): звіти Агроконтролю лише для читання — пробіг, пальне, простої, заправки / зливи.
// Власного контролю пального тут немає: показуємо те, що прийшло зі звітів (файл або тестові дані), і підсвічуємо зливи.
// Доступ: owner / director / logist компанії з прапорцем own_fleet. Читання таблиць — через RLS, запис — лише RPC tm_*.
import { h, clear, notice, spinner, toast } from '../../ui.js';
import { locale, tr, trn } from '../../lib/i18n.js';
import { loadResources } from './data.js';
import { SOURCE_KINDS, canSyncMock, createAdapter } from '../../lib/telematics/adapter.js';
import { fmtMinutes, fmtNum, isoDaysAgo, summaryRow, telematicsErrorText } from '../../lib/telematics/summary.js';
import { renderTelematicsImport } from './telematics-import.js';

const SYNC_DAYS = 30;
const KYIV_TZ = 'Europe/Kyiv'; // усі дати й часи телематики — київські
const CHUNK = 4000;
const MODES = [
    { key: 'overview', get label() { return tr('kpa.nav.overview', 'Огляд'); } },
    { key: 'import', get label() { return tr('kpa.tm.mode_import', 'Імпорт'); } },
    { key: 'mapping', get label() { return tr('kpa.tm.mode_mapping', 'Зіставлення'); } },
];

// Дата й час за Києвом мовою інтерфейсу (uk — «17.11.26, 10:30»).
const whenText = (value) => new Date(value).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short', timeZone: KYIV_TZ });
const litersText = (n) => tr('kpa.tm.liters_value', '{n} л', { n: fmtNum(n, 1) });

export function renderTelematics(app) {
    const sb = app.supabase;
    const orgId = app.ownFleet && app.ownFleet.org_id;
    const root = h('div', { class: 'kpt' }, spinner());
    const today = isoDaysAgo(0);
    let importNode = null;
    const state = {
        mode: 'overview', from: isoDaysAgo(29), to: today, unit: '', vehicle: '', showMock: false,
        sources: [], templates: [], units: [], vehicles: [], vehicleUnits: [], summary: [], drains: [], unmapped: [], busy: false,
    };

    async function loadBase() {
        const [sources, templates, units, resources, vehicleUnits] = await Promise.all([
            sb.from('telematics_sources').select('id, kind, name, status, last_sync_at').order('created_at', { ascending: true }),
            sb.from('telematics_templates').select('kind, mapping'),
            sb.from('org_units').select('id, name, archived').order('name', { ascending: true }).limit(500),
            loadResources(app),
            sb.from('telematics_vehicle_units').select('vehicle_id, unit_id'),
        ]);
        const error = sources.error || templates.error || units.error || resources.error || vehicleUnits.error;
        if (error) return error;
        state.sources = sources.data || [];
        state.templates = templates.data || [];
        state.units = (units.data || []).filter((u) => !u.archived);
        state.vehicles = resources.vehicles;
        state.vehicleUnits = vehicleUnits.data || [];
        return null;
    }

    async function loadOverview() {
        // Тестові й реальні дані не змішуємо: p_mock вибирає одне з двох. Межі періоду для подій рахує база по київській добі.
        const args = { p_from: state.from, p_to: state.to, p_unit: state.unit || null, p_vehicle: state.vehicle || null, p_mock: state.showMock };
        const [summary, drains] = await Promise.all([
            sb.rpc('tm_summary', args),
            sb.rpc('tm_drains', { p_from: state.from, p_to: state.to, p_mock: state.showMock }),
        ]);
        const error = summary.error || drains.error;
        if (error) return error;
        state.summary = (summary.data || []).map((r) => summaryRow(r, state.vehicles, state.units));
        state.drains = drains.data || [];
        return null;
    }

    async function loadUnmapped() {
        const [reports, events] = await Promise.all([
            sb.from('telematics_reports').select('external_vehicle_ref, date').is('vehicle_id', null).limit(5000),
            sb.from('telematics_fuel_events').select('external_vehicle_ref, ts').is('vehicle_id', null).limit(5000),
        ]);
        const error = reports.error || events.error;
        if (error) return error;
        const byRef = new Map();
        for (const r of reports.data || []) {
            const e = byRef.get(r.external_vehicle_ref) || { ref: r.external_vehicle_ref, days: new Set(), events: 0 };
            e.days.add(r.date);
            byRef.set(r.external_vehicle_ref, e);
        }
        for (const r of events.data || []) {
            const e = byRef.get(r.external_vehicle_ref) || { ref: r.external_vehicle_ref, days: new Set(), events: 0 };
            e.events += 1;
            byRef.set(r.external_vehicle_ref, e);
        }
        state.unmapped = [...byRef.values()].sort((a, b) => a.ref.localeCompare(b.ref)).map((e) => ({ ref: e.ref, days: e.days.size, events: e.events }));
        return null;
    }

    async function reload() {
        const error = (await loadBase()) || (await Promise.all([loadOverview(), loadUnmapped()]).then((r) => r[0] || r[1]));
        if (error) { clear(root, notice(telematicsErrorText(error))); return; }
        paint();
    }

    async function ensureSource(kind) {
        const { data, error } = await sb.rpc('tm_ensure_source', { p_kind: kind });
        if (error) { toast(telematicsErrorText(error), 'error'); return null; }
        if (!state.sources.some((s) => s.id === data)) await loadBase();
        return data;
    }

    // ---------- Джерела й синхронізація тестових даних ----------
    async function connectMock() {
        state.busy = true;
        paint();
        await ensureSource('agrocontrol_mock');
        state.busy = false;
        await reload();
    }

    async function syncMock(source) {
        if (!canSyncMock(source)) return;
        if (!state.vehicles.length) { toast(tr('kpa.tm.no_cars', 'Спочатку додайте авто в «Автопарк» — тестові дані створюються для вашої техніки.'), 'error'); return; }
        state.busy = true;
        paint();
        try {
            const adapter = createAdapter(source.kind, { orgId, vehicles: state.vehicles.map((v) => ({ id: v.id, label: v.label.split(' · ')[0] })) });
            const range = { from: isoDaysAgo(SYNC_DAYS - 1), to: today };
            const [reports, events] = [await adapter.fetchReports(range), await adapter.fetchFuelEvents(range)];
            let failed = null;
            for (let i = 0; i < reports.length && !failed; i += CHUNK) {
                failed = (await sb.rpc('tm_import_reports', { p_source: source.id, p_rows: reports.slice(i, i + CHUNK) })).error;
            }
            for (let i = 0; i < events.length && !failed; i += CHUNK) {
                failed = (await sb.rpc('tm_import_fuel_events', { p_source: source.id, p_rows: events.slice(i, i + CHUNK) })).error;
            }
            if (failed) toast(telematicsErrorText(failed), 'error');
            else toast(tr('kpa.tm.sync_done', 'Тестові дані за {n} днів оновлено. Щоб побачити їх, увімкніть «Показати тестові дані».', { n: SYNC_DAYS }));
        } catch (e) {
            toast(telematicsErrorText(e), 'error');
        }
        state.busy = false;
        await reload();
    }

    async function clearMock() {
        const answer = typeof window !== 'undefined' && typeof window.tcModal === 'function'
            ? await window.tcModal({ title: tr('kpa.tm.clear_title', 'Видалити тестові дані?'), text: tr('kpa.tm.clear_text', 'Буде видалено лише тестові звіти й події Агроконтролю (mock) вашої компанії. Реальні дані з файлів не зачіпаються.'), confirmText: tr('kpa.common.delete', 'Видалити'), danger: true })
            : { ok: false };
        if (!answer || !answer.ok) return;
        const { data, error } = await sb.rpc('tm_clear_mock');
        if (error) { toast(telematicsErrorText(error), 'error'); return; }
        toast(tr('kpa.tm.cleared', 'Видалено тестових даних: звітів {reports}, подій {events}', { reports: data.reports, events: data.events }));
        await reload();
    }

    function sourcesBlock() {
        const mock = state.sources.find((s) => s.kind === 'agrocontrol_mock');
        const api = state.sources.find((s) => s.kind === 'agrocontrol_api');
        const canClear = Boolean(app.ownFleet && (app.ownFleet.role === 'owner' || app.ownFleet.role === 'director')); // логіст не видаляє (сервер теж відмовить)
        const rows = state.sources.map((s) => h('li', { class: 'kpt-source', 'data-kind': s.kind },
            h('span', { class: 'kpt-source-name' }, s.name || SOURCE_KINDS[s.kind]),
            h('span', { class: 'muted small' }, s.last_sync_at ? tr('kpa.tm.updated', 'оновлено {when}', { when: whenText(s.last_sync_at) }) : tr('kpa.tm.no_sync_yet', 'даних ще не було')),
            canSyncMock(s) ? h('button', { type: 'button', class: 'btn btn-sm', 'data-act': 'sync-mock', disabled: state.busy, onclick: () => syncMock(s) }, tr('kpa.tm.sync_mock', 'Синхронізувати (тестові дані)')) : null));
        return h('div', { class: 'kpt-sources' },
            state.sources.length ? h('ul', { class: 'kpt-source-list' }, rows) : h('p', { class: 'muted' }, tr('kpa.tm.no_sources', 'Джерел даних ще немає. Завантажте файл звіту у вкладці «Імпорт» або підключіть тестові дані.')),
            api ? h('p', { class: 'muted small' }, tr('kpa.tm.api_not_connected', 'API Агроконтролю ще не підключено.')) : null,
            mock && canClear ? h('button', { type: 'button', class: 'btn btn-sm btn-danger', 'data-act': 'clear-mock', disabled: state.busy, onclick: clearMock }, tr('kpa.tm.delete_mock', 'Видалити тестові дані')) : null,
            mock ? null : h('button', { type: 'button', class: 'btn', 'data-act': 'connect-mock', disabled: state.busy, onclick: connectMock }, tr('kpa.tm.connect_mock', 'Підключити тестові дані (Агроконтроль)')));
    }

    // ---------- Огляд ----------
    function filtersBlock() {
        const change = (key) => async (e) => { state[key] = e.target.value; await refreshOverview(); };
        return h('div', { class: 'kpof-filters kpt-filters' },
            h('input', { type: 'date', 'aria-label': tr('kpa.contract.period_from', 'Період з'), value: state.from, max: state.to, onchange: change('from') }),
            h('input', { type: 'date', 'aria-label': tr('kpa.contract.period_to_label', 'Період по'), value: state.to, min: state.from, onchange: change('to') }),
            h('select', { 'aria-label': tr('kpa.wintitle.of_unit', 'Підрозділ'), onchange: change('unit') }, h('option', { value: '' }, tr('kpa.of.all_units', 'Усі підрозділи')),
                state.units.map((u) => h('option', { value: u.id, selected: u.id === state.unit }, u.name))),
            h('select', { 'aria-label': tr('kpa.term.vehicle', 'Авто'), onchange: change('vehicle') }, h('option', { value: '' }, tr('kpa.repair.all_cars', 'Усі авто')),
                state.vehicles.map((v) => h('option', { value: v.id, selected: v.id === state.vehicle }, v.label))),
            h('label', { class: 'kpt-mock-toggle' },
                h('input', { type: 'checkbox', id: 'kpt-show-mock', checked: state.showMock, onchange: async (e) => { state.showMock = e.target.checked; await refreshOverview(); } }),
                ' ' + tr('kpa.tm.show_mock', 'Показати тестові дані')));
    }

    async function refreshOverview() {
        if (!state.from || !state.to || state.from > state.to) { toast(tr('kpa.tm.bad_period', 'Перевірте період: «з» має бути не пізніше за «по».'), 'error'); return; }
        const error = await loadOverview();
        if (error) { toast(telematicsErrorText(error), 'error'); return; }
        paint();
    }

    const mockBadge = (title = tr('kpa.tm.mock_title', 'Тестові дані (Агроконтроль, mock)')) => h('span', { class: 'kpof-badge kpt-mock', title }, tr('kpa.tm.mock_badge', 'тестові дані'));

    function overviewBlock() {
        const drainTotal = state.summary.reduce((n, r) => n + r.drainCount, 0);
        const cols = [
            { label: tr('kpa.term.vehicle', 'Авто'), cell: (r) => h('span', null, r.label, state.showMock ? [' ', mockBadge()] : null, r.mapped ? null : [' ', h('span', { class: 'kpof-badge kpof-late', title: tr('kpa.tm.unmapped_title', 'Не зіставлено з авто автопарку') }, tr('kpa.tm.unmapped_badge', 'не зіставлено'))]) },
            { label: tr('kpa.wintitle.of_unit', 'Підрозділ'), cell: (r) => r.unit || '—' },
            { label: tr('kpa.tm.col_mileage', 'Пробіг, км'), cell: (r) => fmtNum(r.mileage, 1) },
            { label: tr('kpa.tm.col_fuel', 'Пальне, л'), cell: (r) => fmtNum(r.fuel, 1) },
            { label: tr('kpa.tm.col_l100', 'л/100 км'), cell: (r) => fmtNum(r.l100, 1) },
            { label: tr('kpa.tm.f_idle', 'Простій'), cell: (r) => fmtMinutes(r.idle) },
            { label: tr('kpa.tm.col_drains', 'Зливи'), cell: (r) => (r.drainCount ? h('span', { class: 'kpt-drain', 'data-drain': String(r.drainCount) }, r.drainCount + ' · ' + litersText(r.drainL)) : '0') },
        ];
        return h('div', null,
            filtersBlock(),
            h('div', { class: 'kpof-stats kpt-total' }, state.showMock ? mockBadge(tr('kpa.tm.only_mock', 'Лише тестові дані — у реальних звітах їх немає')) : null, h('span', { class: 'kpof-stat on' + (drainTotal ? ' kpof-stat-late' : '') }, h('b', null, String(drainTotal)), ' ' + trn('kpa.tm.drains_period', drainTotal, { one: 'злив за період', few: 'зливи за період', many: 'зливів за період', other: 'зливів за період' }))),
            state.summary.length
                ? h('div', { class: 'table-wrap' }, h('table', { class: 'table kpof-table kpt-table', 'aria-label': tr('kpa.tm.table_label', 'Телематика по авто') },
                    h('thead', null, h('tr', null, cols.map((c) => h('th', null, c.label)))),
                    h('tbody', null, state.summary.map((r) => h('tr', { class: r.drainCount ? 'kpt-row-drain' : '', 'data-ref': r.ref }, cols.map((c) => h('td', { 'data-label': c.label }, c.cell(r))))))))
                : h('p', { class: 'muted' }, tr('kpa.tm.empty_period', 'За цей період даних немає. Завантажте файл звіту або синхронізуйте тестові дані.')),
            state.drains.length ? drainsBlock() : null);
    }

    function drainsBlock() {
        const label = (d) => {
            const v = d.vehicle_id ? state.vehicles.find((x) => x.id === d.vehicle_id) : null;
            return v ? v.label : d.ref;
        };
        return h('div', { class: 'kpt-drains' },
            h('h3', { class: 'kpof-sub-h' }, tr('kpa.tm.drains_title', 'Зливи за період')),
            h('ul', { class: 'kpt-drain-list' }, state.drains.map((d) => h('li', { class: 'kpt-drain-item' },
                h('b', null, label(d)), ' · ', whenText(d.ts), ' · ', h('span', { class: 'kpt-drain' }, litersText(d.liters)), state.showMock ? [' ', mockBadge()] : null,
                d.location ? h('span', { class: 'muted' }, ' · ' + d.location) : null))));
    }

    // ---------- Зіставлення ----------
    async function mapRef(ref, vehicleId) {
        if (!vehicleId) { toast(tr('kpa.repair.err_vehicle', 'Оберіть авто.'), 'error'); return; }
        const { error } = await sb.rpc('tm_set_vehicle_map', { p_ref: ref, p_vehicle: vehicleId });
        if (error) { toast(telematicsErrorText(error), 'error'); return; }
        toast(tr('kpa.tm.mapped', 'Зіставлено'));
        await reload();
    }

    async function setUnit(vehicleId, unitId) {
        const { error } = await sb.rpc('tm_set_vehicle_unit', { p_vehicle: vehicleId, p_unit: unitId || null });
        if (error) { toast(telematicsErrorText(error), 'error'); return; }
        toast(tr('kpa.client.saved', 'Збережено'));
        const rest = state.vehicleUnits.filter((x) => x.vehicle_id !== vehicleId);
        state.vehicleUnits = unitId ? [...rest, { vehicle_id: vehicleId, unit_id: unitId }] : rest;
        const err = await loadOverview();
        if (err) { toast(telematicsErrorText(err), 'error'); return; }
        paint();
    }

    function mappingBlock() {
        const unmapped = state.unmapped.length
            ? h('div', { class: 'table-wrap' }, h('table', { class: 'table kpof-table kpt-table', 'aria-label': tr('kpa.tm.unmapped_labels', 'Незмеплені позначки') },
                h('thead', null, h('tr', null, [tr('kpa.tm.label_from_report', 'Позначка зі звіту'), tr('kpa.tm.in_reports', 'У звітах'), tr('kpa.tm.fleet_car', 'Авто автопарку'), ''].map((t) => h('th', null, t)))),
                h('tbody', null, state.unmapped.map((u) => {
                    const sel = h('select', { 'aria-label': tr('kpa.tm.car_for', 'Авто для {ref}', { ref: u.ref }) },
                        h('option', { value: '' }, tr('kpa.repair.pick_vehicle', '— оберіть авто —')), state.vehicles.map((v) => h('option', { value: v.id }, v.label)));
                    return h('tr', { 'data-ref': u.ref },
                        h('td', { 'data-label': tr('kpa.tm.label_from_report', 'Позначка зі звіту') }, h('b', null, u.ref)),
                        h('td', { 'data-label': tr('kpa.tm.in_reports', 'У звітах') }, trn('kpa.tm.days', u.days, { one: '{n} день', few: '{n} дні', many: '{n} днів', other: '{n} днів' }) + (u.events ? ', ' + trn('kpa.tm.events', u.events, { one: '{n} подія', few: '{n} події', many: '{n} подій', other: '{n} подій' }) : '')),
                        h('td', { 'data-label': tr('kpa.tm.fleet_car', 'Авто автопарку') }, sel),
                        h('td', { 'data-label': '' }, h('button', { type: 'button', class: 'btn btn-sm', 'data-act': 'map', onclick: () => mapRef(u.ref, sel.value) }, tr('kpa.tm.match', 'Зіставити'))));
                }))))
            : h('p', { class: 'muted' }, tr('kpa.tm.no_unmapped', 'Незмепленої техніки немає: усі позначки зі звітів збіглися з держномерами автопарку.'));
        const unitOf = (vid) => (state.vehicleUnits.find((x) => x.vehicle_id === vid) || {}).unit_id || '';
        const units = state.vehicles.length
            ? h('div', { class: 'table-wrap' }, h('table', { class: 'table kpof-table kpt-table', 'aria-label': tr('kpa.tm.car_units', 'Підрозділи авто') },
                h('thead', null, h('tr', null, [tr('kpa.term.vehicle', 'Авто'), tr('kpa.wintitle.of_unit', 'Підрозділ')].map((t) => h('th', null, t)))),
                h('tbody', null, state.vehicles.map((v) => h('tr', null,
                    h('td', { 'data-label': tr('kpa.term.vehicle', 'Авто') }, v.label),
                    h('td', { 'data-label': tr('kpa.wintitle.of_unit', 'Підрозділ') }, h('select', { 'aria-label': tr('kpa.tm.unit_for', 'Підрозділ для {car}', { car: v.label }), onchange: (e) => setUnit(v.id, e.target.value) },
                        h('option', { value: '' }, tr('kpa.tm.no_unit_opt', '— без підрозділу —')), state.units.map((u) => h('option', { value: u.id, selected: u.id === unitOf(v.id) }, u.name)))))))))
            : h('p', { class: 'muted' }, tr('kpa.maint.no_cars', 'В автопарку ще немає авто.'));
        return h('div', null,
            h('h3', { class: 'kpof-sub-h' }, tr('kpa.tm.unmapped_cars', 'Незмеплені авто')),
            h('p', { class: 'muted small' }, tr('kpa.tm.map_hint', 'Позначка зі звіту (держномер або ID) зіставляється з автопарком автоматично за номером: літери {pairs} однакові, пробіли й дефіси не враховуються. Решту оберіть вручну.', { pairs: 'А/A, В/B, Е/E, І/I, К/K, М/M, Н/H, О/O, Р/P, С/C, Т/T, Х/X' })), // i18n-keep: пари кирилиця/латиниця — приклад для користувача, не текст інтерфейсу
            unmapped,
            h('h3', { class: 'kpof-sub-h' }, tr('kpa.tm.car_units', 'Підрозділи авто')),
            h('p', { class: 'muted small' }, tr('kpa.tm.needed_for_filter', 'Потрібні для фільтра «Підрозділ» в огляді.')),
            units);
    }

    function paint() {
        const modeBtn = (m) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(state.mode === m.key), class: state.mode === m.key ? 'is-on' : '', 'data-mode': m.key,
            onclick: () => { if (state.mode === m.key) return; state.mode = m.key; paint(); } }, m.label + (m.key === 'mapping' && state.unmapped.length ? ' (' + state.unmapped.length + ')' : ''));
        let content;
        if (state.mode === 'import') {
            // Панель імпорту створюється один раз: перемальовування огляду не скидає вибраний файл і звіт.
            if (!importNode) importNode = renderTelematicsImport(app, { get templates() { return state.templates; }, ensureSource, onImported: () => { reload(); } });
            content = importNode;
        } else if (state.mode === 'mapping') content = mappingBlock();
        else content = overviewBlock();
        clear(root,
            h('div', { class: 'kpof-head' }, h('h2', { class: 'kpof-sub' }, tr('kpa.tm.title', 'Телематика (Агроконтроль)')),
                h('div', { class: 'kpof-actions' }, h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': tr('kpa.tm.sections', 'Розділ телематики') }, MODES.map(modeBtn)),
                    h('button', { type: 'button', class: 'btn', onclick: reload }, tr('kpa.common.refresh', 'Оновити')))),
            sourcesBlock(), content);
    }

    reload();
    return root;
}
