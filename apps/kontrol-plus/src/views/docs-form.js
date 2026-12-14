// Створення рахунку або акта (окремі документи, кожен — зі своїм номером). З рейсу (#/docs/new/<вид>/<клієнт>/<рейс>)
// або з клієнта за період (кілька рейсів). Рядки можна правити; суми в формі — попередній показ, рахує сервер.
import { h, clear, spinner, notice, toast, svgEl } from '../ui.js';
import { fmtUiDate as fmtDate, kyivDate, monthRange } from '../lib/format.js';
import { callKpApi } from '../lib/gps-client.js';
import {
    CURRENCIES, VAT_MODES, createDocument, docErrorText, docTitle, dueDateFor, uiAmount as fmtAmount, linesPayload, previewTotals, rateProblem,
    tripRoute, tripsToLines, validateLines, docNumberText, MAX_LINES,
} from '../lib/docs.js';
import { showError } from './docs.js';
import { totalRows } from './docs-totals.js';
import { docsBackHash } from '../lib/docs-requests.js';
import { requestPicker, requestDocsNotice } from './docs-request-picker.js';
import { linkClientPanel } from './docs-link-client.js';
import { labelHint } from '../lib/field-hint.js';
import { DOC_HINTS } from '../lib/form-hints.js';
import { locale, tr } from '../lib/i18n.js';

// Смітничок «Видалити рядок» (16px, stroke = currentColor).
function trashIcon() {
    return svgEl('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
        svgEl('path', { d: 'M2.5 4h11M6 4V2.5h4V4M4 4l.7 9h6.6L12 4M6.8 6.5v4.5M9.2 6.5v4.5' }));
}

function shiftDays(iso, days) {
    return new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

export function renderDocForm(app, access, route) {
    const kind = route.kind === 'act' ? 'act' : 'invoice';
    const root = h('div', null, spinner());

    const load = async () => {
        const [req, cl] = await Promise.all([
            app.supabase.rpc('kp_requisites_get'),
            app.supabase.from('clients').select('id, name, archived_at, payment_terms_days, contract_no, contract_date').order('name', { ascending: true }).limit(2000),
        ]);
        if (req.error) return showError(app, root, req.error);
        // Адреса з заявки без клієнта (#/docs/new/act/calc/<id>): клієнт береться із заявки; якщо його немає — обирається вручну.
        if (route.calc && !route.client) {
            const link = await app.supabase.from('calculation_clients').select('client_id').eq('calculation_id', route.calc).limit(1);
            route = { ...route, client: link.data && link.data[0] ? link.data[0].client_id : null };
        }
        const requisites = (req.data || [])[0];
        if (!requisites || (!requisites.edrpou && !requisites.ipn) || (kind === 'invoice' && !requisites.iban)) {
            clear(root, notice(requisites
                ? tr('kpa.doc.need_iban', 'Для рахунку потрібен IBAN компанії, для будь-якого документа — ЄДРПОУ або ІПН. Доповніть реквізити.')
                : tr('kpa.doc.need_requisites', 'Спершу заповніть реквізити компанії — вони потрапляють у кожен документ.'), 'info'),
            access.isOwner ? h('a', { class: 'btn btn-primary', href: '#/docs/requisites' }, tr('kpa.doc.fill_requisites', 'Заповнити реквізити'))
                : h('p', { class: 'muted' }, tr('kpa.doc.director_fills', 'Реквізити заповнює директор компанії.')));
            return;
        }
        if (route.calc && !route.client) {
            clear(root, h('a', { class: 'back', href: docsBackHash(kind) }, tr('kpa.doc.back', '← До документів')),
                linkClientPanel(app, { kind, calcId: route.calc, onLinked: (client) => { route = { ...route, client }; clear(root, spinner()); load(); } }));
            return;
        }
        const clients = (cl.data || []).filter((c) => !c.archived_at);
        clear(root, buildForm(app, kind, route, requisites, clients));
    };
    load();
    return root;
}

function buildForm(app, kind, route, requisites, clients) {
    const today = kyivDate();
    const vatPayer = requisites.vat_payer === true;
    const state = { lines: [], vatMode: requisites.default_vat_mode || 'net', dueTouched: false, trips: [] };
    const message = h('div', { 'aria-live': 'polite' });

    const clientSel = h('select', { id: 'd-client', required: true },
        h('option', { value: '' }, tr('kpa.doc.pick_client', '— оберіть клієнта —')),
        clients.map((c) => h('option', { value: c.id, selected: c.id === route.client }, c.name)));
    const docDate = h('input', { type: 'date', id: 'd-date', value: today, max: shiftDays(today, 1) });
    const number = h('input', { type: 'number', id: 'd-number', min: 1, step: 1, inputmode: 'numeric', placeholder: tr('kpa.doc.auto', 'авто') });
    const numberHint = h('div', { class: 'hint', id: 'd-number-hint' });
    const currency = h('select', { id: 'd-currency' }, CURRENCIES.map((c) => h('option', { value: c, selected: c === (requisites.default_currency || 'UAH') }, c)));
    const rate = h('input', { type: 'text', id: 'd-rate', inputmode: 'decimal', placeholder: '41,234567', autocomplete: 'off' });
    const rateDate = h('input', { type: 'date', id: 'd-rate-date' });
    const rateHint = h('div', { class: 'hint', 'aria-live': 'polite' });
    const rateBtn = h('button', { type: 'button', class: 'btn btn-sm', onclick: () => fetchRate(true) }, tr('kpa.doc.refresh_rate', 'Оновити курс НБУ'));
    const rateRow = h('div', { class: 'kpd-rate' },
        h('div', { class: 'field' }, labelHint(h('label', { for: 'd-rate' }, tr('kpa.doc.rate_label', 'Курс НБУ, грн')), DOC_HINTS.rate), rate),
        h('div', { class: 'field' }, labelHint(h('label', { for: 'd-rate-date' }, tr('kpa.doc.rate_date', 'Дата курсу')), DOC_HINTS.rate_date), rateDate),
        h('div', { class: 'field kpd-rate-btn' }, h('span', { class: 'kpr-label' }, ' '), rateBtn),
        rateHint);
    const due = h('input', { type: 'date', id: 'd-due', oninput: () => { state.dueTouched = true; } });
    const parentSel = h('select', { id: 'd-parent' }, h('option', { value: '' }, tr('kpa.doc.no_invoice', '— без рахунку —')));
    const vatBox = h('div', { class: 'segmented kpd-vat', role: 'radiogroup', 'aria-label': tr('kpa.doc.vat_mode', 'Режим ПДВ') });
    const linesBox = h('div', { class: 'kpd-lines' });
    const totalsBox = h('div', { class: 'kpr-totals kpd-totals', 'aria-live': 'polite' });
    const tripsBox = h('div', { class: 'kpd-trips', 'data-no-dirty': '' }); // вибір рейсів для додавання — ще не зміна документа
    const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, kind === 'invoice' ? tr('kpa.client.new_invoice', 'Створити рахунок') : tr('kpa.client.new_act', 'Створити акт'));

    const range = route.calc ? { from: shiftDays(today, -700), to: shiftDays(today, 30) } : monthRange(today);
    const tripsFrom = h('input', { type: 'date', value: range.from, 'aria-label': tr('kpa.doc.trips_from', 'Рейси з') });
    const tripsTo = h('input', { type: 'date', value: range.to, 'aria-label': tr('kpa.doc.trips_to', 'Рейси по') });

    const clientById = (id) => clients.find((c) => c.id === id) || null;

    function drawVat() {
        clear(vatBox, VAT_MODES.map((m) => h('button', {
            type: 'button', role: 'radio', 'aria-checked': String(m.value === state.vatMode), class: m.value === state.vatMode ? 'is-on' : '',
            onclick: () => { state.vatMode = m.value; drawVat(); drawTotals(); },
        }, m.short || m.label)));
    }

    function drawTotals() {
        const t = previewTotals(state.lines, { vatPayer, vatMode: state.vatMode });
        const cur = currency.value;
        if (!Number.isFinite(t.total)) {
            clear(totalsBox, h('span', { class: 'hint hint-error' }, tr('kpa.doc.check_lines', 'Перевірте кількість і ціну в рядках')));
            return;
        }
        // Підсумки окремими рядками праворуч: підпис — значення (значення не злипається з підписом).
        clear(totalsBox,
            totalRows({ vat: vatPayer, subtotal: fmtAmount(t.subtotal, cur), vatAmount: fmtAmount(t.vat, cur), total: fmtAmount(t.total, cur) }),
            h('div', { class: 'kpd-total-note muted small' }, tr('kpa.doc.preliminary', 'Попередньо; остаточні суми рахує сервер')));
    }

    // Рядок документа — рядок таблиці (Найменування | Од. | К-сть | Ціна | Сума | смітничок); підказка про рейс — дрібним рядком під ним.
    function lineRow(line, index) {
        const amount = h('span', { class: 'mono kpd-amount' });
        const paint = () => {
            const t = previewTotals([line], { vatPayer: false });
            amount.textContent = Number.isFinite(t.total) ? fmtAmount(t.total, currency.value) : '—';
        };
        const cell = (cls, ...children) => h('td', { class: cls }, ...children);
        const field = (key, attrs) => h('input', Object.assign({
            value: line[key] === undefined || line[key] === null ? '' : String(line[key]), autocomplete: 'off',
            oninput: (event) => { line[key] = event.target.value; paint(); drawTotals(); },
        }, attrs));
        paint();
        const main = h('tr', { class: 'kpd-row' },
            cell('kpd-c-title', field('title', { type: 'text', maxlength: 500, 'aria-label': tr('kpa.doc.line_title_aria', 'Найменування, рядок {n}', { n: index + 1 }), class: 'kpd-title', placeholder: tr('kpa.doc.service_name_ph', 'Найменування послуги') })),
            cell('kpd-c-unit', field('unit', { type: 'text', maxlength: 20, 'aria-label': tr('kpa.doc.unit', 'Одиниця'), placeholder: tr('kpa.doc.unit_ph', 'послуга') })),
            cell('kpd-c-num', field('qty', { type: 'text', inputmode: 'decimal', 'aria-label': tr('kpa.doc.quantity', 'Кількість'), placeholder: '1' })),
            cell('kpd-c-num', field('price', { type: 'text', inputmode: 'decimal', 'aria-label': tr('kpa.doc.col_price', 'Ціна'), placeholder: '0,00' })),
            cell('kpd-c-sum', amount),
            cell('kpd-c-del', h('button', {
                type: 'button', class: 'btn btn-ghost kpd-del', title: tr('kpa.doc.del_line', 'Видалити рядок'), 'aria-label': tr('kpa.doc.line_del_aria', 'Видалити рядок {n}', { n: index + 1 }),
                onclick: () => { state.lines.splice(index, 1); drawLines(); },
            }, trashIcon())));
        if (!line.calculation_id) return [main];
        return [main, h('tr', { class: 'kpd-line-hint' },
            h('td', { colspan: 6 }, h('span', { class: 'hint kpd-link-hint' }, tr('kpa.doc.line_linked', 'Рядок повʼязаний з рейсом (рейс не потрапить в інший активний документ цього типу)'))))];
    }

    function drawLines() {
        clear(linesBox,
            state.lines.length ? h('div', { class: 'table-wrap kpd-lines-wrap' }, h('table', { class: 'table kpd-lines-table' },
                h('thead', null, h('tr', { class: 'kpd-line-head' },
                    h('th', { class: 'kpd-c-title' }, tr('kpa.doc.col_name', 'Найменування')), h('th', { class: 'kpd-c-unit' }, tr('kpa.doc.col_unit', 'Од.')), h('th', { class: 'kpd-c-num' }, tr('kpa.doc.col_qty', 'К-сть')),
                    h('th', { class: 'kpd-c-num' }, tr('kpa.doc.col_price', 'Ціна')), h('th', { class: 'kpd-c-sum' }, tr('kpa.client.col_sum', 'Сума')), h('th', { class: 'kpd-c-del', 'aria-label': tr('kpa.doc.actions', 'Дії') }))),
                h('tbody', null, state.lines.flatMap(lineRow))))
                : h('p', { class: 'muted' }, tr('kpa.doc.no_lines', 'Рядків ще немає — додайте рейси нижче або рядок вручну.')),
            h('button', {
                type: 'button', class: 'btn btn-sm', disabled: state.lines.length >= MAX_LINES,
                onclick: () => { state.lines.push({ title: '', unit: 'послуга', qty: '1', price: '' }); // i18n-keep: одиниця в документі
                    drawLines(); },
            }, tr('kpa.doc.plus_line', '+ Рядок')));
        drawTotals();
    }

    function updateDue() {
        if (kind !== 'invoice' || state.dueTouched) return;
        const c = clientById(clientSel.value);
        due.value = dueDateFor(docDate.value, c ? c.payment_terms_days : null);
    }

    async function loadNextNumber() {
        const { data, error } = await app.supabase.rpc('kp_doc_next_number', { p_kind: kind, p_doc_date: docDate.value || today });
        numberHint.textContent = error ? '' : tr('kpa.doc.number_auto', 'Порожньо — автоматичний номер (наступний: {next}). Можна вказати свій, якщо він вільний.', { next: (requisites[kind + '_prefix'] || '') + data });
    }

    async function fetchRate(manual) {
        const cur = currency.value;
        rateRow.hidden = cur === 'UAH';
        drawTotals();
        if (cur === 'UAH') return;
        const date = docDate.value && docDate.value <= today ? docDate.value : today;
        rateHint.className = 'hint';
        rateHint.textContent = tr('kpa.doc.rate_loading', 'Завантажуємо курс НБУ…');
        const out = await callKpApi(app, '/api/docs/rate', { currency: cur, date });
        if (cur !== currency.value) return;
        if (!out.ok) {
            rateHint.className = 'hint hint-warn';
            rateHint.textContent = ((locale().startsWith('uk') && out.error) || tr('kpa.doc.rate_unavailable', 'Курс НБУ недоступний')) + tr('kpa.doc.rate_manual', ' Введіть курс і дату вручну.');
            return;
        }
        rate.value = String(out.rate).replace('.', ',');
        rateDate.value = out.rate_date || date;
        rateHint.textContent = tr('kpa.doc.rate_on', 'Курс НБУ на {date}: 1 {cur} = {rate} грн{updated}. Можна виправити вручну.', { date: fmtDate(rateDate.value), cur, rate: rate.value, updated: manual ? tr('kpa.doc.rate_updated', ' (оновлено)') : '' });
    }

    async function loadParents() {
        if (kind !== 'act') return;
        clear(parentSel, h('option', { value: '' }, tr('kpa.doc.no_invoice', '— без рахунку —')));
        if (!clientSel.value) return;
        const { data } = await app.supabase.rpc('kp_doc_list', {
            p_kind: 'invoice', p_from: shiftDays(today, -700), p_to: shiftDays(today, 1), p_client: clientSel.value, p_status: null,
        });
        for (const d of (data || []).filter((x) => x.status === 'issued')) {
            parentSel.append(h('option', { value: d.id }, tr('kpa.doc.parent_option', '№ {number} від {date} — {sum}', { number: docNumberText(d), date: fmtDate(d.doc_date), sum: fmtAmount(d.total, d.currency) })));
        }
    }

    async function copyFromParent() {
        if (!parentSel.value || state.lines.length) return;
        const { data, error } = await app.supabase.rpc('kp_doc_get', { p_doc: parentSel.value });
        if (error || !data) return;
        state.lines = (data.lines || []).map((l) => ({ title: l.title, unit: l.unit, qty: String(l.qty), price: String(l.price), calculation_id: l.calculation_id }));
        if (CURRENCIES.includes(data.currency) && data.currency !== currency.value) {
            currency.value = data.currency;
            fetchRate(false);
        }
        drawLines();
        toast(tr('kpa.doc.lines_copied', 'Рядки скопійовано з рахунку'));
    }

    async function loadTrips() {
        if (!clientSel.value) {
            clear(tripsBox, h('p', { class: 'muted' }, tr('kpa.doc.pick_client_trips', 'Оберіть клієнта, щоб побачити його рейси.')));
            return;
        }
        clear(tripsBox, spinner(tr('kpa.doc.searching_trips', 'Шукаємо рейси клієнта…')));
        const { data, error } = await app.supabase.rpc('kp_doc_trips_for_client', {
            p_client: clientSel.value, p_from: tripsFrom.value, p_to: tripsTo.value, p_kind: kind,
        });
        if (error) return clear(tripsBox, notice(docErrorText(error)));
        state.trips = data || [];
        drawTrips();
        if (route.calc && !state.calcUsed) {
            state.calcUsed = true;
            const trip = state.trips.find((t) => t.calculation_id === route.calc);
            if (trip) addTrips([trip]);
            else clear(message, notice(tr('kpa.doc.trip_taken', 'Цей рейс уже є в активному документі такого типу або не належить клієнту.'), 'info'));
        }
    }

    // Ціни рейсів — у гривні; для документа у валюті перераховуємо за курсом із форми (його можна виправити).
    function addTrips(trips) {
        const have = new Set(state.lines.map((l) => l.calculation_id).filter(Boolean));
        const fresh = trips.filter((t) => !have.has(t.calculation_id));
        const cur = currency.value;
        const r = Number(rate.value.replace(',', '.'));
        const convert = cur !== 'UAH' && r > 0;
        if (cur !== 'UAH' && fresh.length) {
            toast(convert ? tr('kpa.doc.prices_converted', 'Ціни рейсів перераховано з гривні за курсом {rate}', { rate: rate.value }) : tr('kpa.doc.prices_uah', 'Ціни рейсів у гривні — вкажіть курс або виправте ціни'), convert ? 'ok' : 'error');
        }
        state.lines.push(...tripsToLines(fresh).map((l) => ({
            ...l, qty: String(l.qty), price: String(convert ? Math.round((l.price / r) * 100) / 100 : l.price),
        })));
        drawLines();
        drawTrips();
    }

    function drawTrips() {
        const used = new Set(state.lines.map((l) => l.calculation_id).filter(Boolean));
        const rows = state.trips.filter((t) => !used.has(t.calculation_id));
        if (!state.trips.length) {
            clear(tripsBox, h('p', { class: 'muted' }, kind === 'act' ? tr('kpa.doc.no_trips_act', 'За цей період немає рейсів клієнта, ще не включених у акт.') : tr('kpa.doc.no_trips_invoice', 'За цей період немає рейсів клієнта, ще не включених у рахунок.')));
            return;
        }
        if (!rows.length) {
            clear(tripsBox, h('p', { class: 'muted' }, tr('kpa.doc.all_in_lines', 'Усі рейси періоду вже в рядках документа.')));
            return;
        }
        const boxes = new Map();
        const addBtn = h('button', { type: 'button', class: 'btn btn-sm btn-primary', disabled: true }, tr('kpa.doc.add_selected', 'Додати вибрані'));
        const sync = () => {
            const n = [...boxes.values()].filter((b) => b.checked).length;
            addBtn.disabled = n === 0;
            addBtn.textContent = n ? tr('kpa.doc.add_selected_n', 'Додати вибрані ({n})', { n }) : tr('kpa.doc.add_selected', 'Додати вибрані');
        };
        addBtn.addEventListener('click', () => addTrips(rows.filter((t) => boxes.get(t.calculation_id).checked)));
        const all = h('input', { type: 'checkbox', 'aria-label': tr('kpa.doc.select_all', 'Вибрати всі рейси'), onchange: (e) => { for (const b of boxes.values()) b.checked = e.target.checked; sync(); } });
        clear(tripsBox,
            h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table' },
                h('thead', null, h('tr', null, h('th', null, all), h('th', null, tr('kpa.common.date', 'Дата')), h('th', null, tr('kpa.doc.route', 'Маршрут')), h('th', null, tr('kpa.doc.col_price', 'Ціна')), h('th', null, tr('kpa.doc.source', 'Джерело')))),
                h('tbody', null, rows.map((t) => {
                    const box = h('input', { type: 'checkbox', 'aria-label': tr('kpa.doc.trip_aria', 'Рейс {route} {date}', { route: tripRoute(t, tr), date: fmtDate(t.trip_date) }), onchange: sync });
                    boxes.set(t.calculation_id, box);
                    return h('tr', null,
                        h('td', { 'data-label': '' }, h('label', { class: 'check' }, box, tr('kpa.doc.select', ' Вибрати'))),
                        h('td', { 'data-label': tr('kpa.common.date', 'Дата') }, fmtDate(t.trip_date)),
                        h('td', { 'data-label': tr('kpa.doc.route', 'Маршрут') }, tripRoute(t, tr)),
                        h('td', { 'data-label': tr('kpa.doc.col_price', 'Ціна'), class: 'mono' }, fmtAmount(t.price, 'UAH')),
                        h('td', { 'data-label': tr('kpa.doc.source', 'Джерело') }, t.price_source === 'fact' ? tr('kpa.doc.src_fact', 'факт') : tr('kpa.doc.src_plan', 'план')));
                })))),
            h('div', { class: 'actions' }, addBtn));
        sync();
    }

    const form = h('form', {
        class: 'card kpd-form', novalidate: true,
        onsubmit: async (event) => {
            event.preventDefault();
            clear(message);
            if (!clientSel.value) return clear(message, notice(tr('kpa.doc.choose_client', 'Оберіть клієнта.')));
            const lineErrors = validateLines(state.lines);
            if (Object.keys(lineErrors).length) {
                const first = Object.entries(lineErrors)[0];
                return clear(message, notice(first[0] === 'all' ? first[1] : tr('kpa.doc.line_error', 'Рядок {n}: {text}', { n: Number(first[0]) + 1, text: first[1] })));
            }
            const cur = currency.value;
            const rateText = rate.value.replace(',', '.').trim();
            const problem = rateProblem(cur, rateText, rateDate.value, docDate.value);
            if (problem) return clear(message, notice(problem));
            if (number.value && !(Number(number.value) >= 1 && Number.isInteger(Number(number.value)))) return clear(message, notice(tr('kpa.doc.e_bad_number', 'Номер — ціле число від 1.')));
            submit.disabled = true;
            const { id, errorText } = await createDocument(app, {
                p_kind: kind,
                p_client: clientSel.value,
                p_doc_date: docDate.value,
                p_currency: cur,
                p_number: number.value ? Number(number.value) : null,
                p_lines: linesPayload(state.lines),
                p_parent: kind === 'act' && parentSel.value ? parentSel.value : null,
                p_due_date: kind === 'invoice' && state.dueTouched && due.value ? due.value : null,
                p_vat_mode: vatPayer ? state.vatMode : null,
                p_rate: cur === 'UAH' ? null : Number(rateText),
                p_rate_date: cur === 'UAH' ? null : rateDate.value,
            }, callKpApi);
            submit.disabled = false;
            if (errorText) return clear(message, notice(errorText));
            toast(kind === 'invoice' ? tr('kpa.doc.invoice_created', 'Рахунок створено') : tr('kpa.doc.act_created', 'Акт створено'));
            app.go('#/docs/' + id);
        },
    },
    h('div', { class: 'field kpr-wide' }, requestPicker(app, kind, { current: route.calc }), requestDocsNotice(app, kind, route.calc)),
    h('div', { class: 'kpd-grid' },
        h('div', { class: 'field kpr-wide' }, labelHint(h('label', { for: 'd-client' }, tr('kpa.common.client', 'Клієнт'), h('span', { class: 'req', 'aria-hidden': 'true' }, ' *')), DOC_HINTS.client), clientSel),
        h('div', { class: 'field' }, labelHint(h('label', { for: 'd-date' }, tr('kpa.doc.date', 'Дата документа')), DOC_HINTS.date), docDate),
        h('div', { class: 'field' }, labelHint(h('label', { for: 'd-number' }, tr('kpa.ts.f_number', 'Номер')), DOC_HINTS.number), number, numberHint),
        h('div', { class: 'field' }, labelHint(h('label', { for: 'd-currency' }, tr('kpa.debt.currency', 'Валюта')), DOC_HINTS.currency), currency),
        kind === 'invoice'
            ? h('div', { class: 'field' }, labelHint(h('label', { for: 'd-due' }, tr('kpa.doc.pay_until', 'Оплатити до')), DOC_HINTS.due), due, h('div', { class: 'hint' }, tr('kpa.doc.due_hint', 'За замовчуванням — строк оплати клієнта (5 днів, якщо не вказано).')))
            : h('div', { class: 'field' }, labelHint(h('label', { for: 'd-parent' }, tr('kpa.doc.parent_label', 'До рахунку (необовʼязково)')), DOC_HINTS.parent), parentSel)),
    rateRow,
    vatPayer ? h('div', { class: 'field kpd-vat-field' }, h('span', { class: 'kpr-label' }, tr('kpa.doc.vat20', 'ПДВ 20 %')), vatBox) : h('p', { class: 'muted small' }, tr('kpa.doc.not_vat_payer', 'Компанія не є платником ПДВ — документ без ПДВ.')),
    h('h2', { class: 'form-section' }, tr('kpa.doc.lines_title', 'Рядки документа')),
    linesBox,
    totalsBox,
    h('h2', { class: 'form-section' }, tr('kpa.doc.client_trips', 'Рейси клієнта')),
    h('div', { class: 'toolbar kpd-trips-filter', 'data-no-dirty': '' },
        h('label', { class: 'kpd-f' }, tr('kpa.doc.range_from', 'з'), tripsFrom), h('label', { class: 'kpd-f' }, tr('kpa.doc.range_to', 'по'), tripsTo),
        h('button', { type: 'button', class: 'btn btn-sm', onclick: loadTrips }, tr('kpa.doc.show_trips', 'Показати рейси'))),
    tripsBox,
    message,
    h('div', { class: 'actions kpr-sticky' }, submit, h('a', { class: 'btn btn-ghost', href: docsBackHash(kind) }, tr('kpa.common.cancel', 'Скасувати'))));

    clientSel.addEventListener('change', () => { updateDue(); loadTrips(); loadParents(); });
    docDate.addEventListener('change', () => { updateDue(); loadNextNumber(); fetchRate(false); });
    currency.addEventListener('change', () => { drawLines(); fetchRate(false); });
    parentSel.addEventListener('change', copyFromParent);

    drawVat();
    drawLines();
    updateDue();
    loadNextNumber();
    fetchRate(false);
    loadTrips();
    loadParents();
    return h('div', null,
        h('a', { class: 'back', href: docsBackHash(kind) }, tr('kpa.doc.back', '← До документів')),
        h('h2', null, tr('kpa.doc.new_heading', '{title} — новий', { title: docTitle(kind, tr) || tr('kpa.doc.document', 'Документ') })),
        form);
}
