// Створення ТТН (форма № 1-ТН): з рейсу (#/docs/new/ttn/<клієнт>/<рейс>), з клієнта або порожня. Підказки — kp_ttn_prefill
// (нічого не пише): замовник — клієнт, перевізник — наші реквізити, авто рейсу з габаритами й тарою, водій за
// замовчуванням, пункти маршруту. Вантажовідправник і вантажоодержувач порожні — вибір в один клік «Клієнт» /
// «Наша компанія» / «Вручну». Усе можна правити; обовʼязкові поля підсвічуються одразу, перевірка — як на сервері.
import { h, clear, spinner, notice, toast } from '../ui.js';
import { fmtUiDate as fmtDate, kyivDate } from '../lib/format.js';
import { callKpApi } from '../lib/gps-client.js';
import {
    TTN_FIELD_LABELS, TTN_MAX_LINES, TTN_REQUIRED, TTN_TRAILER_REQUIRED, createTtn, emptyLine, linesGross, massWarning, totalMass,
    ttnErrorField, ttnErrorText, ttnFromPrefill, ttnPayload, trainMasses, validateTtn,
} from '../lib/ttn.js';
import { fieldHint, withHint } from '../lib/field-hint.js';
import { ttnHint } from '../lib/ttn-hints.js';
import { changedPaths, prefillSnapshot } from '../lib/trip-sheet.js';
import { showError } from './docs.js';
import { requestPicker, requestDocsNotice } from './docs-request-picker.js';
import { linkClientPanel } from './docs-link-client.js';
import { withApprovedVariant, docsBackHash } from '../lib/docs-requests.js';
import { tr, uiDecimal } from '../lib/i18n.js';

function shiftDays(iso, days) {
    return new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
}

function setPath(obj, path, value) {
    const keys = path.split('.');
    let o = obj;
    for (const k of keys.slice(0, -1)) o = o[k] || (o[k] = {});
    o[keys[keys.length - 1]] = value;
}

const fmtT = (n) => (n === null || n === undefined || Number.isNaN(n) ? '—' : uiDecimal(n));

export function renderTtnForm(app, access, route) {
    const root = h('div', null, spinner());
    // Після привʼязки клієнта до заявки форма завантажується заново: kp_calc_doc_prefill тепер повертає клієнта.
    const load = async () => {
        const [req, cl, drv, veh, trl] = await Promise.all([
            app.supabase.rpc('kp_requisites_get'),
            app.supabase.from('clients').select('id, name, archived_at').order('name', { ascending: true }).limit(2000),
            app.supabase.rpc('kp_driver_list', { p_active_only: true }),
            app.supabase.rpc('kp_vehicles_list'),
            app.supabase.rpc('kp_trailers_list'),
        ]);
        if (req.error) return showError(app, root, req.error);
        if (drv.error) return showError(app, root, drv.error);
        const requisites = (req.data || [])[0];
        if (!requisites || (!requisites.edrpou && !requisites.ipn)) {
            clear(root, notice(tr('kpa.ttn.need_requisites', 'Спершу заповніть реквізити компанії — перевізник у ТТН завжди ваша компанія (назва і ЄДРПОУ або ІПН).'), 'info'),
                access.isOwner ? h('a', { class: 'btn btn-primary', href: '#/docs/requisites' }, tr('kpa.doc.fill_requisites', 'Заповнити реквізити'))
                    : h('p', { class: 'muted' }, tr('kpa.doc.director_fills', 'Реквізити заповнює директор компанії.')));
            return;
        }
        const clients = (cl.data || []).filter((c) => !c.archived_at);
        // ТТН з рейсу — лише з ПРИЙНЯТОЇ заявки: форма відкривається заповненою (kp_calc_doc_prefill), інакше — пояснення.
        let calcPre = null;
        if (route.calc) {
            const res = await app.supabase.rpc('kp_calc_doc_prefill', { p_calculation: route.calc });
            const back = h('a', { class: 'back', href: docsBackHash('ttn') }, tr('kpa.doc.back', '← До документів'));
            if (res.error) {
                clear(root, back, notice(/CALC_NOT_ACCEPTED/.test(String(res.error.message)) ? tr('kpa.ttn.need_accept', 'Спершу прийміть заявку: ТТН з рейсу створюється лише з прийнятої заявки.') : ttnErrorText(res.error)));
                return;
            }
            calcPre = withApprovedVariant(res.data);
            if (!route.client && calcPre.client) route = { ...route, client: calcPre.client.id };
            if (!route.client) {
                clear(root, back, linkClientPanel(app, { kind: 'ttn', calcId: route.calc, onLinked: (client) => { route = { ...route, client }; clear(root, spinner()); load(); } }));
                return;
            }
        }
        clear(root, buildForm(app, route, clients, drv.data || [], veh.error ? [] : veh.data || [], trl.error ? [] : (trl.data || []).filter((t) => t.active), calcPre));
    };
    load();
    return root;
}

function buildForm(app, route, clients, drivers, vehicles, trailers = [], calcPre = null) {
    const today = kyivDate();
    let d = ttnFromPrefill(null);
    let pre = null;
    let autoMasses = { tare: '', max: '' }; // останні підставлені з карток тара й макс. маса
    let snap = null; // значення, підставлені із заявки: за ним видно, що змінено вручну
    let tried = false;
    const touched = { gross: false, lineGross: false };
    const fields = {};
    const message = h('div', { 'aria-live': 'polite' });
    const body = h('div', { class: 'kpt-body' });
    const requiredPaths = new Set(TTN_REQUIRED.map(([p]) => p));
    const trailerPaths = new Set(TTN_TRAILER_REQUIRED.map(([p]) => p));

    const clientSel = h('select', { id: 't-client', required: true },
        h('option', { value: '' }, tr('kpa.ttn.pick_customer', '— оберіть клієнта (замовника) —')),
        clients.map((c) => h('option', { value: c.id, selected: c.id === route.client }, c.name)));
    const docDate = h('input', { type: 'date', id: 't-date', value: today, max: shiftDays(today, 1) });
    const number = h('input', { type: 'number', id: 't-number', min: 1, step: 1, inputmode: 'numeric', placeholder: tr('kpa.doc.auto', 'авто') });
    const numberHint = h('div', { class: 'hint' });
    const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, tr('kpa.docs.create_ttn', 'Створити ТТН'));
    const massBox = h('div', { class: 'kpr-totals kpt-mass', 'aria-live': 'polite' });

    const isRequired = (path) => requiredPaths.has(path) || (trailerPaths.has(path) && Boolean(d.vehicle.trailer_reg_number || d.vehicle.trailer_make_model));

    // Підсвітка: порожнє обовʼязкове — одразу (kpt-missing), текст помилки — після першої спроби створити.
    function paint() {
        const errors = validateTtn(d);
        const changed = new Set(snap ? changedPaths(d, snap) : []);
        for (const [path, f] of Object.entries(fields)) {
            if (f.mark) f.mark.hidden = !changed.has(path);
            const value = getPath(d, path);
            const missing = isRequired(path) && (value === null || value === undefined || String(value).trim() === '');
            f.wrap.classList.toggle('kpt-missing', missing);
            const err = tried ? errors[path] : null;
            f.input.toggleAttribute('aria-invalid', Boolean(err));
            f.hint.textContent = err || f.baseHint || '';
            f.hint.className = 'hint' + (err ? ' hint-error' : '');
            if (f.req) f.req.hidden = !isRequired(path);
        }
        drawMass();
        return errors;
    }

    function drawMass() {
        const total = totalMass(d.tare_t, d.cargo_gross_t);
        const warn = massWarning(d.tare_t, d.cargo_gross_t, d.max_mass_t);
        const sum = linesGross(d.lines);
        const masses = currentMasses();
        clear(massBox,
            h('span', null, tr('kpa.ttn.mass_total', 'Загальна маса з вантажем: '), h('b', null, total === null ? '—' : tr('kpa.ttn.val_t', '{value} т', { value: fmtT(total) })), h('span', { class: 'muted small' }, tr('kpa.ttn.formula', ' = тара + брутто ')), fieldHint(tr('kpa.ttn.total_mass_label', 'Загальна маса'), ttnHint('total_mass'))),
            masses.vehicleWarnings.map((text) => h('span', { class: 'hint hint-warn', role: 'status' }, text)),
            masses.warning ? h('span', { class: 'hint hint-warn', role: 'status' }, tr('kpa.ttn.mass_only_vehicle', 'Тара і макс. маса: лише авто — {warning}', { warning: masses.warning })) : null,
            sum !== null ? h('span', { class: 'muted small' }, tr('kpa.ttn.lines_gross', 'Сума брутто в рядках: {value} т', { value: fmtT(sum) })) : null,
            warn ? h('span', { class: 'hint hint-warn', role: 'status' }, tr('kpa.ttn.warn_create', '{warning} (попередження, створити можна)', { warning: warn })) : null);
    }

    // Маса автопоїзда: картка авто (kp_vehicles_list) + картка причепа (за номером), якщо причіп вибрано. Без картки авто нічого не чіпаємо.
    function vehicleCard() { return vehicles.find((v) => v.id === d.vehicle_id) || null; }
    function currentMasses() {
        const plate = String(d.vehicle.trailer_reg_number || '').trim().toLowerCase();
        const trailerCard = plate ? trailers.find((t) => String(t.plate).toLowerCase() === plate) || null : null;
        const hasTrailer = Boolean(plate || String(d.vehicle.trailer_make_model || '').trim());
        return trainMasses(vehicleCard(), trailerCard, hasTrailer);
    }
    // Тара й макс. маса = авто + причіп; ↺ («змінено») повертає саме цю суму.
    function applyMasses() {
        if (!vehicleCard()) return;
        const m = currentMasses();
        // Введене вручну не перебиваємо: перезаписуємо лише порожнє або те, що раніше підставили самі (авто / причіп змінено).
        const keep = (current, auto) => String(current ?? '').trim() !== '' && String(current) !== auto;
        if (!keep(d.tare_t, autoMasses.tare)) d.tare_t = m.tare ?? '';
        if (!keep(d.max_mass_t, autoMasses.max)) d.max_mass_t = m.max ?? '';
        autoMasses = { tare: String(m.tare ?? ''), max: String(m.max ?? '') };
        snap = Object.assign(snap || {}, { tare_t: String(d.tare_t), max_mass_t: String(d.max_mass_t) });
    }

    // Поле, привʼязане до шляху в d.
    function field(path, label, attrs = {}, opts = {}) {
        const id = 't-' + path.replace(/\./g, '-');
        const tag = opts.textarea ? 'textarea' : 'input';
        const input = h(tag, Object.assign({ id, autocomplete: 'off' }, opts.textarea ? { rows: 2 } : { type: 'text' }, attrs));
        const value = getPath(d, path);
        input.value = value === null || value === undefined ? '' : String(value);
        const hint = h('div', { class: 'hint', id: id + '-hint', 'aria-live': 'polite' });
        input.setAttribute('aria-describedby', id + '-hint');
        input.addEventListener('input', () => {
            setPath(d, path, input.value);
            if (opts.onInput) opts.onInput(input.value);
            paint();
        });
        const req = h('span', { class: 'req', 'aria-hidden': 'true' }, ' *');
        const reset = h('button', {
            type: 'button', class: 'kpts-reset', title: tr('kpa.doc.reset_value', 'Повернути значення із заявки'), 'aria-label': tr('kpa.doc.reset_aria', 'Повернути значення із заявки: {label}', { label: label || TTN_FIELD_LABELS[path] || path }),
            onclick: () => { if (!snap) return; setPath(d, path, snap[path]); input.value = snap[path]; paint(); },
        }, '↺');
        const mark = h('span', { class: 'kpts-changed', hidden: true }, tr('kpa.doc.changed', 'змінено '), reset);
        const text = label || TTN_FIELD_LABELS[path] || path;
        const tip = ttnHint(opts.hintKey || path);
        const labelEl = h('label', { for: id }, text, req);
        const wrap = h('div', { class: 'field' + (opts.wide ? ' kpr-wide' : ''), 'data-path': path }, tip ? h('div', { class: 'kp-label-row' }, labelEl, fieldHint(text, tip)) : labelEl, input, mark, hint);
        fields[path] = { input, hint, wrap, req, mark, baseHint: opts.hint || '' };
        return wrap;
    }

    function numField(path, label, opts = {}) {
        return field(path, label, { inputmode: 'decimal', placeholder: opts.placeholder || '0,000' }, opts);
    }

    // Сторона: кнопки «Клієнт» / «Наша компанія» / «Вручну» (порожні за замовчуванням).
    function partyBlock(key, title, { choices = true, note } = {}) {
        const box = h('div', { class: 'card kpt-party' });
        const draw = () => {
            const options = pre && pre.party_options ? pre.party_options : {};
            const pick = (p) => {
                d[key] = p ? { name: p.name || '', code: p.code || '', address: p.address || '' } : { name: '', code: '', address: '' };
                draw();
                paint();
            };
            clear(box,
                h('h3', { class: 'kpd-party-title' }, title),
                note ? h('p', { class: 'muted small' }, note) : null,
                choices ? h('div', { class: 'segmented kpt-choice', role: 'group', 'aria-label': tr('kpa.ttn.fill_party', '{title}: заповнити', { title }) },
                    h('button', { type: 'button', disabled: !options.client, onclick: () => pick(options.client) }, tr('kpa.common.client', 'Клієнт')),
                    h('button', { type: 'button', disabled: !options.ours, onclick: () => pick(options.ours) }, tr('kpa.ttn.our_company', 'Наша компанія')),
                    h('button', { type: 'button', onclick: () => pick(null) }, tr('kpa.ttn.manual', 'Вручну'))) : null,
                h('div', { class: 'kpd-grid' },
                    field(key + '.name', tr('kpa.ttn.full_name', 'Повне найменування / ПІБ'), { maxlength: 300 }, { wide: true }),
                    field(key + '.code', tr('kpa.ttn.code_label', 'Код ЄДРПОУ / РНОКПП / паспорт'), { maxlength: 12, class: 'mono', inputmode: 'text' }, { hint: tr('kpa.ttn.code_hint', '8 цифр — ЄДРПОУ, 10 — РНОКПП, 9 — ID-картка, 2 літери + 6 цифр — паспорт') }),
                    field(key + '.address', tr('kpa.ttn.address_label', 'Адреса / місцезнаходження'), { maxlength: 500 })));
        };
        draw();
        return box;
    }

    function carrierBlock() {
        const c = (pre && pre.carrier) || {};
        return h('div', { class: 'card kpt-party' },
            h('h3', { class: 'kpd-party-title' }, tr('kpa.ttn.carrier_title', 'Автомобільний перевізник')),
            h('p', { class: 'kpd-party-name' }, c.name || '—'),
            h('p', { class: 'small' }, [c.code ? tr('kpa.ttn.code', 'Код {code}', { code: c.code }) : null, c.address].filter(Boolean).join(', ') || '—'),
            h('p', { class: 'muted small' }, tr('kpa.ttn.carrier_note', 'Перевізник — завжди ваша компанія (реквізити). Підпис і печатка — зі знімка реквізитів на момент створення.')));
    }

    function applyVehicle(v) {
        if (!v) return;
        d.vehicle_id = v.id;
        Object.assign(d.vehicle, {
            make_model: v.make_model || '', type: v.vehicle_type || '', reg_number: v.label || '',
            trailer_make_model: v.trailer_make_model || '', trailer_type: v.trailer_type || '', trailer_reg_number: v.trailer_plate || '',
            length_m: v.length_m ?? '', width_m: v.width_m ?? '', height_m: v.height_m ?? '',
        });
        applyMasses();
        const drv = drivers.find((x) => x.id === v.default_driver_id);
        if (drv) d.driver = { id: drv.id, full_name: drv.full_name, license_no: drv.license_no || '' };
    }

    // Причіп з автопарку (fleet_trailers): підставляє марку, тип і номер у знімок ТТН; поля лишаються редагованими.
    function applyTrailer(t) {
        Object.assign(d.vehicle, {
            trailer_make_model: t ? t.make_model || '' : '', trailer_type: t ? t.type || '' : '', trailer_reg_number: t ? t.plate || '' : '',
        });
        applyMasses();
    }

    function transportSection() {
        const tripIds = new Set(((pre && pre.vehicles) || []).map((v) => v.id));
        const sorted = [...vehicles].sort((a, b) => Number(tripIds.has(b.id)) - Number(tripIds.has(a.id)));
        const vehicleSel = h('select', { id: 't-vehicle', 'aria-label': tr('kpa.doc.fleet_vehicle', 'Авто з автопарку') },
            h('option', { value: '' }, vehicles.length ? tr('kpa.doc.fleet_vehicle_pick', '— авто з автопарку (заповнить поля) —') : tr('kpa.doc.no_fleet_vehicles', 'Авто ще немає — заповніть вручну')),
            sorted.map((v) => h('option', { value: v.id, selected: v.id === d.vehicle_id }, v.label + (v.make_model ? ' · ' + v.make_model : '') + (tripIds.has(v.id) ? tr('kpa.ttn.trip_mark', ' (рейс)') : ''))));
        vehicleSel.addEventListener('change', () => {
            applyVehicle(vehicles.find((v) => v.id === vehicleSel.value));
            drawBody();
        });
        const driverSel = h('select', { id: 't-driver', 'aria-label': tr('kpa.doc.driver_dir', 'Водій з довідника') },
            h('option', { value: '' }, drivers.length ? tr('kpa.doc.driver_dir_pick', '— водій з довідника —') : tr('kpa.ttn.no_drivers_manual', 'Довідник водіїв порожній — вкажіть вручну')),
            drivers.map((x) => h('option', { value: x.id, selected: x.id === (d.driver && d.driver.id) }, x.full_name + (x.license_no ? ' · ' + x.license_no : ''))));
        driverSel.addEventListener('change', () => {
            const x = drivers.find((y) => y.id === driverSel.value);
            d.driver = x ? { id: x.id, full_name: x.full_name, license_no: x.license_no || '' } : { id: null, full_name: '', license_no: '' };
            if (x && !String(d.received_by || '').trim()) d.received_by = x.full_name + ', водій'; // i18n-keep: підпис у документі
           
            drawBody();
        });
        const picked = trailers.find((t) => d.vehicle.trailer_reg_number && String(t.plate).toLowerCase() === String(d.vehicle.trailer_reg_number).toLowerCase());
        const trailerSel = h('select', { id: 't-trailer', 'aria-label': tr('kpa.doc.fleet_trailer', 'Причіп з автопарку') },
            h('option', { value: '' }, trailers.length ? tr('kpa.ttn.trailer_pick_fill', '— причіп з автопарку (заповнить поля) —') : tr('kpa.ttn.no_trailers_manual', 'Причепів ще немає — заповніть вручну')),
            trailers.map((t) => h('option', { value: t.id, selected: Boolean(picked && picked.id === t.id) }, t.plate + (t.make_model ? ' · ' + t.make_model : ''))));
        trailerSel.addEventListener('change', () => {
            applyTrailer(trailers.find((t) => t.id === trailerSel.value));
            drawBody();
        });
        return [
            h('h2', { class: 'form-section' }, tr('kpa.ttn.section_transport', 'Транспорт і водій')),
            h('div', { class: 'kpd-grid' },
                h('div', { class: 'field' }, h('div', { class: 'kp-label-row' }, h('label', { for: 't-vehicle' }, tr('kpa.common.vehicle_short', 'Авто')), fieldHint(tr('kpa.common.vehicle_short', 'Авто'), ttnHint('vehicle_pick'))), vehicleSel, h('div', { class: 'hint' }, tr('kpa.ttn.veh_edit_note', 'Поля ТЗ редагуються в «Авто й водії» або тут лише для цієї ТТН.'))),
                h('div', { class: 'field' }, h('div', { class: 'kp-label-row' }, h('label', { for: 't-driver' }, tr('kpa.common.driver', 'Водій')), fieldHint(tr('kpa.common.driver', 'Водій'), ttnHint('driver_pick'))), driverSel),
                field('vehicle.make_model', null, { maxlength: 100, placeholder: tr('kpa.ttn.ph_model', 'напр. DAF XF 480') }),
                field('vehicle.type', null, { maxlength: 100, placeholder: tr('kpa.ttn.ph_type', 'напр. тягач сідловий') }),
                field('vehicle.reg_number', null, { maxlength: 20, class: 'mono', placeholder: tr('kpa.ttn.ph_reg', 'напр. AA0000AA') }),
                field('driver.full_name', null, { maxlength: 200 }),
                field('driver.license_no', null, { maxlength: 30, class: 'mono' }),
                h('div', { class: 'field' }, h('div', { class: 'kp-label-row' }, h('label', { for: 't-trailer' }, tr('kpa.common.trailer', 'Причіп')), fieldHint(tr('kpa.common.trailer', 'Причіп'), ttnHint('trailer_pick'))), trailerSel),
                field('vehicle.trailer_make_model', tr('kpa.ttn.trailer_make_full', 'Причіп / напівпричіп: марка, модель'), { maxlength: 100 }),
                field('vehicle.trailer_type', tr('kpa.ttn.f_trl_type', 'Причіп: тип'), { maxlength: 100, placeholder: tr('kpa.ttn.ph_trailer_type', 'напр. напівпричіп-зерновоз') }),
                field('vehicle.trailer_reg_number', tr('kpa.ttn.f_trl_reg', 'Причіп: реєстраційний номер'), { maxlength: 20, class: 'mono' }),
                numField('vehicle.length_m', null, { placeholder: tr('kpa.ttn.ph_length', 'напр. 16,5'), hint: tr('kpa.ttn.road_train', 'Автопоїзд разом') }),
                numField('vehicle.width_m', null, { placeholder: tr('kpa.ttn.ph_width', 'напр. 2,55') }),
                numField('vehicle.height_m', null, { placeholder: tr('kpa.ttn.ph_height', 'напр. 4') }),
                field('transport_kind', tr('kpa.ttn.transport_kind', 'Вид перевезень'), { maxlength: 100, placeholder: tr('kpa.ttn.ph_kind', 'напр. внутрішнє') }),
                field('vehicle_parking_place', tr('kpa.ttn.parking_star', 'Місце, де зберігається автомобіль*'), { maxlength: 500 }, { hint: tr('kpa.ttn.parking_note', '* за потреби (Положення про робочий час водіїв)') })),
        ];
    }

    function lineRow(line, index) {
        const bind = (key, attrs) => {
            const input = h('input', Object.assign({ type: 'text', autocomplete: 'off', value: line[key] === null || line[key] === undefined ? '' : String(line[key]) }, attrs));
            input.addEventListener('input', () => {
                line[key] = input.value;
                if (key === 'gross_t') touched.lineGross = true;
                paint();
            });
            return withHint(input, attrs['aria-label'].replace(/, рядок d+$/, ''), ttnHint('line.' + (key === 'cargo_name' ? 'cargo_name' : key))); // i18n-keep: шаблон підпису
        };
        const check = (key, label) => {
            const input = h('input', { type: 'checkbox', checked: Boolean(line[key]) });
            input.addEventListener('change', () => {
                line[key] = input.checked;
                if (key === 'owner_price' && input.checked) line.price = '';
                drawBody();
            });
            return h('label', { class: 'check' }, input, ' ', label, fieldHint(label, ttnHint('line.' + key)));
        };
        const n = index + 1;
        return h('div', { class: 'kpt-line', 'data-line': String(index) },
            h('div', { class: 'kpt-line-main' },
                bind('cargo_name', { maxlength: 500, 'aria-label': tr('kpa.ttn.a_cargo', 'Найменування вантажу, рядок {n}', { n }), placeholder: tr('kpa.ttn.cargo_ph', 'Найменування вантажу / № контейнера') }),
                bind('unit', { maxlength: 20, 'aria-label': tr('kpa.ttn.a_unit', 'Одиниця вимірювання (т, кг, шт), рядок {n}', { n }), placeholder: tr('kpa.ttn.unit_ph', 'од.: т, кг, шт'), title: tr('kpa.ttn.unit_title', 'Назва одиниці вимірювання: т, кг, шт. Кількість вписуйте в «місць» і «брутто, т»') }),
                bind('places', { inputmode: 'numeric', 'aria-label': tr('kpa.ttn.a_places', 'Кількість місць, рядок {n}', { n }), placeholder: tr('kpa.ttn.places_ph', 'місць') }),
                line.owner_price ? h('span', { class: 'muted small' }, tr('kpa.ttn.ocvt', 'ОЦВТ')) : bind('price', { inputmode: 'decimal', 'aria-label': tr('kpa.ttn.a_price', 'Ціна без ПДВ, рядок {n}', { n }), placeholder: tr('kpa.ttn.price_ph', 'ціна') }),
                bind('amount', { inputmode: 'decimal', 'aria-label': tr('kpa.ttn.a_amount', 'Сума з ПДВ, рядок {n}', { n }), placeholder: tr('kpa.ttn.amount_ph', 'сума') }),
                bind('packaging', { maxlength: 100, 'aria-label': tr('kpa.ttn.a_packaging', 'Вид пакування, рядок {n}', { n }), placeholder: tr('kpa.ttn.bulk_ph', 'Насипом') }),
                bind('gross_t', { inputmode: 'decimal', 'aria-label': tr('kpa.ttn.a_gross', 'Маса брутто, т, рядок {n}', { n }), placeholder: tr('kpa.ttn.gross_ph', 'брутто, т') }),
                h('button', { type: 'button', class: 'btn btn-sm btn-ghost kpt-line-del', 'aria-label': tr('kpa.ttn.a_remove', 'Прибрати рядок {n}', { n }), disabled: d.lines.length <= 1,
                    onclick: () => { d.lines.splice(index, 1); drawBody(); } }, '✕')),
            h('div', { class: 'kpt-line-extra' },
                check('owner_price', tr('kpa.ttn.owner_price', 'Облікова ціна власника (ОЦВТ)')),
                check('bulk', tr('kpa.ttn.bulk_check', 'Насип / налив (брутто = нетто)')),
                bind('docs', { maxlength: 300, 'aria-label': tr('kpa.ttn.a_docs', 'Документи з вантажем, рядок {n}', { n }), placeholder: tr('kpa.ttn.docs_ph', 'Документи з вантажем') }),
                bind('temperature', { maxlength: 50, 'aria-label': tr('kpa.ttn.a_temp', 'Температурний режим, рядок {n}', { n }), placeholder: tr('kpa.ttn.temp_ph', 'Температура***') }),
                bind('animal_id', { maxlength: 100, 'aria-label': tr('kpa.ttn.a_animal_id', 'Ідентифікаційний номер тварини, рядок {n}', { n }), placeholder: tr('kpa.ttn.animal_id_ph', 'ID тварини**') }),
                bind('animal_kind', { maxlength: 100, 'aria-label': tr('kpa.ttn.a_animal_kind', 'Вид тварини, рядок {n}', { n }), placeholder: tr('kpa.ttn.animal_kind_ph', 'Вид тварини**') })));
    }

    function cargoSection() {
        const lineErr = tried ? Object.entries(validateTtn(d)).filter(([k]) => k === 'lines' || k.startsWith('lines.')).map(([, v]) => v) : [];
        return [
            h('h2', { class: 'form-section' }, tr('kpa.ts.cargo', 'Вантаж')),
            h('div', { class: 'kpt-lines' }, d.lines.map(lineRow),
                h('button', { type: 'button', class: 'btn btn-sm', disabled: d.lines.length >= TTN_MAX_LINES,
                    onclick: () => { d.lines.push(emptyLine()); drawBody(); } }, tr('kpa.ttn.add_cargo', '+ Рядок вантажу')),
                lineErr.length ? h('div', { class: 'hint hint-error', role: 'alert' }, lineErr.join(' · ')) : null),
            h('div', { class: 'kpd-grid' },
                numField('cargo_net_t', null, { onInput: (value) => { if (!touched.gross) { d.cargo_gross_t = value; syncInput('cargo_gross_t'); } syncLineGross(); } }),
                numField('cargo_gross_t', null, { onInput: () => { touched.gross = true; syncLineGross(); }, hint: tr('kpa.ttn.hint_bulk', 'Для насипу / наливу — дорівнює нетто') }),
                numField('tare_t', null, { hint: currentMasses().tareHint || tr('kpa.ttn.hint_tare', 'З картки авто й причепа; можна виправити для цієї ТТН') }),
                numField('max_mass_t', null, { hint: currentMasses().maxHint || tr('kpa.ttn.hint_warn_only', 'Лише для попередження') }),
                field('places_count', tr('kpa.ttn.places_total', 'Кількість місць (усього)'), { inputmode: 'numeric', placeholder: '0' }, { hint: tr('kpa.ttn.places_words', 'Друкується словами') }),
                field('accompanying_docs', null, { maxlength: 500 }),
                numField('total_amount', tr('kpa.ttn.total_label', 'Усього відпущено на суму, грн (з ПДВ)'), { placeholder: '0,00', hint: tr('kpa.ttn.total_empty', 'Порожньо — «ОЦВТ», якщо ціна власника, або прочерк') }),
                numField('vat_amount', tr('kpa.ttn.vat_label', 'У тому числі ПДВ, грн'), { placeholder: '0,00' }),
                field('seal_note', tr('kpa.ttn.seal_label', 'Номер пломби (додатковий реквізит)'), { maxlength: 300 })),
            massBox,
        ];
    }

    function syncInput(path) {
        const f = fields[path];
        if (f && document.activeElement !== f.input) f.input.value = getPath(d, path) ?? '';
    }

    // Один рядок вантажу: його маса брутто йде за масою вантажу, доки користувач не змінив її сам.
    function syncLineGross() {
        if (d.lines.length === 1 && !touched.lineGross) {
            d.lines[0].gross_t = d.cargo_gross_t;
            const input = body.querySelector('[data-line="0"] input[aria-label^="' + tr('kpa.ttn.gross_label', 'Маса брутто') + '"]');
            if (input) input.value = d.cargo_gross_t ?? '';
        }
    }

    function operationsSection() {
        const row = (op, label) => {
            const o = d.operations.find((x) => x.op === op) || (d.operations[d.operations.push({ op }) - 1]);
            const bind = (key, attrs) => {
                const input = h('input', Object.assign({ type: 'text', autocomplete: 'off', value: o[key] ?? '' }, attrs));
                input.addEventListener('input', () => { o[key] = input.value; });
                const hintKey = { gross_t: 'op_gross', tare_t: 'op_tare', net_t: 'op_net', arrival: 'op_arrival', departure: 'op_departure', idle: 'op_idle' }[key];
                return withHint(input, attrs['aria-label'], ttnHint(hintKey));
            };
            return h('div', { class: 'kpt-op' },
                h('b', null, label),
                bind('gross_t', { inputmode: 'decimal', placeholder: tr('kpa.ttn.gross_ph', 'брутто, т'), 'aria-label': tr('kpa.ttn.op_gross_aria', '{label}: маса брутто, т', { label }) }),
                bind('tare_t', { inputmode: 'decimal', placeholder: tr('kpa.ttn.tare_ph', 'тара, т'), 'aria-label': tr('kpa.ttn.op_tare_aria', '{label}: тара, т', { label }) }),
                bind('net_t', { inputmode: 'decimal', placeholder: tr('kpa.ttn.net_ph', 'нетто, т'), 'aria-label': tr('kpa.ttn.op_net_aria', '{label}: нетто, т', { label }) }),
                bind('arrival', { maxlength: 20, placeholder: tr('kpa.ttn.arrival_ph', 'прибуття 08:00'), 'aria-label': tr('kpa.ttn.op_arrival_aria', '{label}: час прибуття', { label }) }),
                bind('departure', { maxlength: 20, placeholder: tr('kpa.ttn.departure_ph', 'вибуття 09:30'), 'aria-label': tr('kpa.ttn.op_departure_aria', '{label}: час вибуття', { label }) }),
                bind('idle', { maxlength: 20, placeholder: tr('kpa.ttn.idle_ph', 'простій 0 год 30 хв'), 'aria-label': tr('kpa.ttn.op_idle_aria', '{label}: час простою', { label }) }));
        };
        const fill = () => {
            const total = totalMass(d.tare_t, d.cargo_gross_t);
            const o = d.operations.find((x) => x.op === 'load');
            Object.assign(o, { gross_t: total ?? '', tare_t: d.tare_t ?? '', net_t: d.cargo_net_t || d.cargo_gross_t || '' });
            drawBody();
        };
        return [
            h('h2', { class: 'form-section' }, tr('kpa.ttn.sec_operations', 'Операції')),
            h('p', { class: 'muted small' }, tr('kpa.ttn.operations_note', 'Вантажно-розвантажувальні операції: маса брутто / тара / нетто друкується як «39,84/15,75/24,09». Можна лишити порожнім — заповнять на місці.')),
            row('load', tr('kpa.ts.load', 'Завантаження')),
            row('unload', tr('kpa.ts.unload', 'Розвантаження')),
            h('button', { type: 'button', class: 'btn btn-sm kpt-fill', onclick: fill }, tr('kpa.ttn.fill_loading', 'Заповнити завантаження масами з форми')),
        ];
    }

    function drawBody() {
        for (const key of Object.keys(fields)) delete fields[key];
        clear(body,
            h('h2', { class: 'form-section' }, tr('kpa.ttn.sec_parties', 'Сторони')),
            h('div', { class: 'grid-2 kpt-parties' },
                carrierBlock(),
                partyBlock('customer', tr('kpa.ttn.customer_payer', 'Замовник (платник)'), { choices: false, note: tr('kpa.ttn.customer_note', 'Додатковий реквізит (п. 11.1 Правил): клієнт, для якого рейс. Можна очистити.') }),
                partyBlock('shipper', tr('kpa.ttn.consignor', 'Вантажовідправник')),
                partyBlock('consignee', tr('kpa.ttn.consignee', 'Вантажоодержувач'))),
            ...transportSection(),
            h('h2', { class: 'form-section' }, tr('kpa.doc.route', 'Маршрут')),
            h('div', { class: 'kpd-grid' },
                field('place_of_issue', null, { maxlength: 200, placeholder: tr('kpa.ttn.ph_place', 'напр. м. Київ') }, { hint: tr('kpa.ttn.place_hint', 'Населений пункт, де складено ТТН') }),
                field('load_point', null, { maxlength: 500 }, { wide: false }),
                field('unload_point', null, { maxlength: 500 }),
                field('readdressing', tr('kpa.ttn.readdress_label', 'Переадресування вантажу (додатковий реквізит)'), { maxlength: 500 })),
            ...cargoSection(),
            ...operationsSection(),
            h('h2', { class: 'form-section' }, tr('kpa.ttn.signatures', 'Підписи')),
            h('div', { class: 'kpd-grid' },
                field('received_by', tr('kpa.ttn.received_label', 'Отримав водій / експедитор (ПІБ, посада)'), { maxlength: 300 }),
                field('released_by', tr('kpa.ttn.released_label', 'Здав — відповідальна особа вантажовідправника (ПІБ, посада)'), { maxlength: 300 }),
                field('accepted_by', tr('kpa.ttn.accepted_label', 'Прийняв — відповідальна особа вантажоодержувача (ПІБ, посада)'), { maxlength: 300 })));
        paint();
    }

    async function prefill() {
        if (!clientSel.value) {
            clear(body, h('p', { class: 'muted' }, tr('kpa.ttn.pick_client_prefill', 'Оберіть клієнта — підставимо замовника, авто й маршрут рейсу.')));
            return;
        }
        clear(body, spinner(tr('kpa.ttn.prefilling', 'Підставляємо дані…')));
        const { data, error } = await app.supabase.rpc('kp_ttn_prefill', {
            p_calculation: route.calc && clientSel.value === route.client ? route.calc : null, p_client: clientSel.value, p_vehicle: null,
        });
        if (error) return clear(body, notice(ttnErrorText(error)));
        pre = data;
        const keepDate = docDate.value;
        d = ttnFromPrefill(pre);
        d.doc_date = keepDate;
        touched.gross = false;
        touched.lineGross = false;
        if (!pre.vehicle && pre.vehicle_id === null && vehicles.length === 1) applyVehicle(vehicles[0]);
        snap = null;
        if (calcPre && route.calc) applyCalcExtras();
        applyMasses();
        numberHint.textContent = tr('kpa.doc.number_auto', 'Порожньо — автоматичний номер (наступний: {next}). Можна вказати свій, якщо він вільний.', { next: (pre.prefix || '') + pre.next_number });
        if (pre.calculation) {
            clear(message, notice(tr('kpa.ttn.prefilled', 'Заявку прийнято. Рейс {date}: {route}', { date: fmtDate(pre.calculation.trip_date), route: [pre.calculation.route_from, pre.calculation.route_to].filter(Boolean).join(' — ') })
                + ((pre.vehicles || []).length > 1 ? tr('kpa.ttn.many_vehicles', '. У рейсі кілька авто — на кожне можна виписати окрему ТТН (оберіть авто нижче).') : ''), 'info'));
        }
        drawBody();
        if (calcPre && route.calc) {
            snap = prefillSnapshot(d, Object.keys(fields));
            paint();
        }
    }

    // Із прийнятої заявки понад kp_ttn_prefill: причіп з fleet_trailers, тариф у рядок вантажу, дата рейсу як дата складання.
    function applyCalcExtras() {
        if (calcPre.trailer) {
            Object.assign(d.vehicle, {
                trailer_make_model: calcPre.trailer.make_model || d.vehicle.trailer_make_model || '',
                trailer_type: calcPre.trailer.type || d.vehicle.trailer_type || '',
                trailer_reg_number: calcPre.trailer.plate || d.vehicle.trailer_reg_number || '',
            });
        }
        const cargoName = calcPre.cargo && calcPre.cargo.name;
        if (d.lines[0] && cargoName && !String(d.lines[0].cargo_name || '').trim()) d.lines[0].cargo_name = String(cargoName);
        const rate = calcPre.cargo && calcPre.cargo.rate;
        if (d.lines[0] && rate !== undefined && rate !== null && !d.lines[0].owner_price && !String(d.lines[0].price || '').trim()) {
            d.lines[0].price = String(rate).replace('.', ',');
        }
        const trip = calcPre.dates && calcPre.dates.trip_date;
        if (trip && trip <= shiftDays(today, 1)) {
            d.doc_date = trip;
            docDate.value = trip;
        }
    }

    async function loadNextNumber() {
        const { data, error } = await app.supabase.rpc('kp_ttn_next_number', { p_doc_date: docDate.value || today });
        if (!error) numberHint.textContent = tr('kpa.doc.number_auto', 'Порожньо — автоматичний номер (наступний: {next}). Можна вказати свій, якщо він вільний.', { next: ((pre && pre.prefix) || '') + data });
    }

    function focusField(path) {
        const f = fields[path];
        if (f) {
            f.input.focus();
            f.wrap.scrollIntoView({ block: 'center' });
        }
    }

    const form = h('form', {
        class: 'card kpd-form kpt-form', novalidate: true,
        onsubmit: async (event) => {
            event.preventDefault();
            clear(message);
            if (!clientSel.value) return clear(message, notice(tr('kpa.ttn.choose_customer', 'Оберіть клієнта (замовника).')));
            tried = true;
            const errors = paint();
            drawBody();
            const keys = Object.keys(errors);
            if (keys.length) {
                clear(message, notice(tr('kpa.ttn.fix_errors', 'Заповніть обовʼязкові поля й виправте помилки ({n}): {list}', { n: keys.length, list: keys.slice(0, 4).map((k) => errors[k]).join('; ') + (keys.length > 4 ? '…' : '') })));
                focusField(keys.find((k) => fields[k]) || keys[0]);
                return;
            }
            if (number.value && !(Number(number.value) >= 1 && Number.isInteger(Number(number.value)))) return clear(message, notice(tr('kpa.doc.e_bad_number', 'Номер — ціле число від 1.')));
            submit.disabled = true;
            const { id, error } = await createTtn(app, {
                p_client: clientSel.value,
                p_doc_date: docDate.value,
                p_number: number.value ? Number(number.value) : null,
                p_data: ttnPayload(d),
                p_calculation: pre && pre.calculation ? pre.calculation.id : null,
            }, callKpApi);
            submit.disabled = false;
            if (error) {
                const bad = ttnErrorField(error);
                clear(message, notice(ttnErrorText(error)));
                if (bad) focusField(bad.field);
                return;
            }
            toast(tr('kpa.ttn.created', 'ТТН створено'));
            app.go('#/docs/ttn/' + id);
        },
    },
    h('div', { class: 'kpd-grid' },
        h('div', { class: 'field kpr-wide' }, h('div', { class: 'kp-label-row' }, h('label', { for: 't-client' }, tr('kpa.ttn.client_label', 'Клієнт (замовник)'), h('span', { class: 'req', 'aria-hidden': 'true' }, ' *')), fieldHint(tr('kpa.ttn.client_label', 'Клієнт (замовник)'), ttnHint('client'))), clientSel),
        h('div', { class: 'field' }, h('div', { class: 'kp-label-row' }, h('label', { for: 't-date' }, tr('kpa.ttn.doc_date_label', 'Дата складання')), fieldHint(tr('kpa.ttn.doc_date_label', 'Дата складання'), ttnHint('doc_date'))), docDate),
        h('div', { class: 'field' }, h('div', { class: 'kp-label-row' }, h('label', { for: 't-number' }, tr('kpa.ts.f_number', 'Номер')), fieldHint(tr('kpa.ts.f_number', 'Номер'), ttnHint('number'))), number, numberHint)),
    message,
    body,
    h('p', { class: 'muted small' }, h('span', { class: 'req' }, '*'), tr('kpa.ttn.required_note', ' — обовʼязкові реквізити ст. 48 Закону «Про автомобільний транспорт». Решту полів форми № 1-ТН можна лишити порожніми — у PDF буде прочерк.')),
    h('div', { class: 'actions kpr-sticky' }, submit, h('a', { class: 'btn btn-ghost', href: docsBackHash('ttn') }, tr('kpa.common.cancel', 'Скасувати'))));

    clientSel.addEventListener('change', prefill);
    docDate.addEventListener('change', loadNextNumber);
    prefill();
    return h('div', null,
        h('a', { class: 'back', href: docsBackHash('ttn') }, tr('kpa.doc.back', '← До документів')),
        h('h2', null, tr('kpa.ttn.new_heading', 'Товарно-транспортна накладна (форма № 1-ТН) — нова')),
        h('div', { class: 'card' }, requestPicker(app, 'ttn', { current: route.calc }), requestDocsNotice(app, 'ttn', route.calc)),
        form);
}
