import { tr } from '../lib/i18n.js';
import { h, clear, spinner, notice, toast } from '../ui.js';
import { errorText, isPlanError } from '../lib/errors.js';
import { CONTRACT_KEYS, LEGAL_FORMS, validateClient } from '../lib/validate.js';

const FIELDS = [
    { get section() { return tr('kpa.client.sec_main', 'Основне'); } },
    { key: 'name', get label() { return tr('kpa.client.f_name', 'Назва (як у списку)'); }, required: true, maxlength: 200 },
    { key: 'legal_form', get label() { return tr('kpa.common.form', 'Форма'); }, type: 'select' },
    { key: 'legal_name', get label() { return tr('kpa.client.f_legal_name', 'Повна юридична назва'); }, get placeholder() { return tr('kpa.client.f_legal_name_ph', 'ТОВ «Зерно Трейд» / ФОП Петренко Іван Іванович'); } },
    { get section() { return tr('kpa.client.sec_codes', 'Коди та податки'); } },
    { key: 'edrpou', get label() { return tr('kpa.term.edrpou_tov', 'ЄДРПОУ (ТОВ)'); }, inputmode: 'numeric', maxlength: 8, mono: true, forms: ['tov', 'other', ''] },
    { key: 'ipn', get label() { return tr('kpa.term.ipn_fop', 'ІПН / РНОКПП (ФОП)'); }, inputmode: 'numeric', maxlength: 10, mono: true, forms: ['fop', 'other', ''] },
    { key: 'vat_payer', get label() { return tr('kpa.client.vat_yes', 'Платник ПДВ'); }, type: 'checkbox' },
    { key: 'vat_number', get label() { return tr('kpa.term.vat_ipn', 'ІПН платника ПДВ'); }, inputmode: 'numeric', maxlength: 12, mono: true },
    { get section() { return tr('kpa.client.sec_bank', 'Банк'); } },
    { key: 'iban', get label() { return tr('kpa.term.iban', 'IBAN'); }, placeholder: 'UA00 0000 0000 0000 0000 0000 0000 0', maxlength: 40, mono: true },
    { key: 'bank_name', get label() { return tr('kpa.common.bank', 'Банк'); } },
    { get section() { return tr('kpa.client.sec_address', 'Адреси'); } },
    { key: 'legal_address', get label() { return tr('kpa.common.legal_address', 'Юридична адреса'); }, type: 'textarea' },
    { key: 'postal_address', get label() { return tr('kpa.common.postal_address', 'Поштова адреса'); }, type: 'textarea' },
    { get section() { return tr('kpa.client.sec_signer', 'Підписант і контакт'); } },
    { key: 'signer_name', get label() { return tr('kpa.client.f_signer', 'Підписант (ПІБ)'); } },
    { key: 'signer_position', get label() { return tr('kpa.client.f_signer_position', 'Посада підписанта'); }, get placeholder() { return tr('kpa.common.director_title', 'Директор'); } },
    { key: 'contact_name', get label() { return tr('kpa.client.contact_person', 'Контактна особа'); } },
    { key: 'phone', get label() { return tr('kpa.common.phone', 'Телефон'); }, type: 'tel', autocomplete: 'off' },
    { key: 'email', label: 'Email', type: 'email', autocomplete: 'off' },
    { get section() { return tr('kpa.client.sec_contract', 'Договір і оплата'); }, contract: true },
    { key: 'contract_no', get label() { return tr('kpa.client.f_contract_no', 'Договір №'); }, maxlength: 100, contract: true },
    { key: 'contract_date', get label() { return tr('kpa.client.f_contract_date', 'Дата договору'); }, type: 'date', contract: true },
    { key: 'payment_terms_days', get label() { return tr('kpa.client.f_terms', 'Строк оплати рахунків, днів'); }, type: 'number', inputmode: 'numeric', placeholder: '5', contract: true },
    { get section() { return tr('kpa.client.notes', 'Нотатки'); } },
    { key: 'notes', get label() { return tr('kpa.client.notes', 'Нотатки'); }, type: 'textarea', maxlength: 4000 },
];


export function renderClientForm(app, clientId) {
    const body = h('div', null, spinner());
    const page = h('section', { class: 'page narrow' },
        h('a', { class: 'back', href: clientId ? '#/clients/' + clientId : '#/clients' }, tr('kpa.client.back', '← Назад')),
        h('h1', null, clientId ? tr('kpa.client.edit_title', 'Редагувати клієнта') : tr('kpa.client.new_title', 'Новий клієнт')),
        body);

    if (!app.canWrite) {
        clear(body, notice(tr('kpa.client.manager_view', 'Менеджер має доступ лише на перегляд.'), 'info'));
        return page;
    }
    if (!clientId) {
        clear(body, buildForm(app, null, {}));
        return page;
    }
    // select('*'): до міграції документів (етап 4a) колонок договору ще немає — форма працює й без них.
    app.supabase.from('clients').select('*').eq('id', clientId).maybeSingle().then(({ data, error }) => {
        if (error && isPlanError(error)) return app.onPlanLost();
        if (error || !data) {
            clear(body, notice(error ? errorText(error) : tr('kpa.client.not_found', 'Клієнта не знайдено.')));
            return;
        }
        clear(body, buildForm(app, clientId, data));
    });
    return page;
}

// Нового клієнта з порожнім договором зберігаємо без цих ключів; наявного — лише якщо база вже має ці колонки.
export function clientPayload(data, clientId, initial) {
    const out = { ...data };
    for (const key of CONTRACT_KEYS) {
        const known = clientId ? Object.prototype.hasOwnProperty.call(initial || {}, key) : out[key] !== null;
        if (!known) delete out[key];
    }
    return out;
}

function buildForm(app, clientId, initial) {
    const inputs = {};
    // Наявний клієнт без колонок договору (міграцію 4a ще не застосовано) — без розділу «Договір і оплата».
    const contractReady = !clientId || Object.prototype.hasOwnProperty.call(initial, 'contract_no');
    const hints = {};
    const message = h('div', { 'aria-live': 'polite' });
    const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, clientId ? tr('kpa.common.save', 'Зберегти') : tr('kpa.client.add_submit', 'Додати клієнта'));

    const rows = FIELDS.filter((f) => contractReady || !f.contract).map((f) => {
        if (f.section) return h('h2', { class: 'form-section' }, f.section);
        const id = 'f-' + f.key;
        let input;
        if (f.type === 'select') {
            input = h('select', { id, name: f.key },
                h('option', { value: '' }, '—'),
                LEGAL_FORMS.map((o) => h('option', { value: o.value, selected: initial[f.key] === o.value }, o.label)));
        } else if (f.type === 'textarea') {
            input = h('textarea', { id, name: f.key, rows: 2, maxlength: f.maxlength });
            input.value = initial[f.key] || '';
        } else if (f.type === 'checkbox') {
            input = h('input', { id, name: f.key, type: 'checkbox', checked: Boolean(initial[f.key]) });
        } else {
            input = h('input', {
                id, name: f.key, type: f.type || 'text', required: f.required, maxlength: f.maxlength,
                inputmode: f.inputmode, placeholder: f.placeholder, autocomplete: f.autocomplete || 'off',
                class: f.mono ? 'mono' : null, value: initial[f.key] === null || initial[f.key] === undefined ? '' : String(initial[f.key]),
            });
        }
        inputs[f.key] = input;
        hints[f.key] = h('div', { class: 'hint', id: id + '-hint', 'aria-live': 'polite' });
        input.setAttribute('aria-describedby', id + '-hint');
        if (f.type === 'checkbox') {
            return h('div', { class: 'field field-check', dataset: { key: f.key } }, h('label', { for: id }, input, ' ', f.label), hints[f.key]);
        }
        return h('div', { class: 'field', dataset: { key: f.key } },
            h('label', { for: id }, f.label, f.required ? h('span', { class: 'req', 'aria-hidden': 'true' }, ' *') : null),
            input, hints[f.key]);
    });

    function values() {
        const out = {};
        for (const [key, input] of Object.entries(inputs)) out[key] = input.type === 'checkbox' ? input.checked : input.value;
        return out;
    }

    function showChecks(result) {
        for (const key of Object.keys(hints)) {
            const text = result.errors[key] || result.warnings[key] || '';
            hints[key].textContent = text;
            hints[key].className = 'hint' + (result.errors[key] ? ' hint-error' : result.warnings[key] ? ' hint-warn' : '');
            inputs[key].toggleAttribute('aria-invalid', Boolean(result.errors[key]));
        }
    }

    // Поля ЄДРПОУ / ІПН — підказкою за формою (обидва лишаються доступними для «Інша форма»).
    function syncForm() {
        const form = inputs.legal_form.value;
        for (const f of FIELDS) {
            if (!f.forms) continue;
            const row = rowsByKey[f.key];
            row.classList.toggle('is-dim', !f.forms.includes(form) && !inputs[f.key].value);
        }
        rowsByKey.vat_number.classList.toggle('is-dim', !inputs.vat_payer.checked && !inputs.vat_number.value);
    }

    const form = h('form', {
        class: 'card form', novalidate: true,
        oninput: () => { showChecks(validateClient(values())); syncForm(); },
        onsubmit: async (event) => {
            event.preventDefault();
            message.replaceChildren();
            const result = validateClient(values());
            showChecks(result);
            if (Object.keys(result.errors).length) {
                message.append(notice(tr('kpa.common.fix_red', 'Виправте поля, позначені червоним.')));
                const first = Object.keys(result.errors)[0];
                if (inputs[first]) inputs[first].focus();
                return;
            }
            submit.disabled = true;
            const payload = clientPayload(result.data, clientId, initial);
            const query = clientId
                ? app.supabase.from('clients').update(payload).eq('id', clientId).select('id')
                : app.supabase.from('clients').insert(Object.assign({ org_id: app.context.org_id }, payload)).select('id');
            const { data, error } = await query;
            submit.disabled = false;
            if (error) {
                if (isPlanError(error)) return app.onPlanLost();
                message.append(notice(errorText(error)));
                return;
            }
            if (!data || !data.length) {
                message.append(notice(tr('kpa.client.not_saved', 'Зміни не збережено: недостатньо прав.')));
                return;
            }
            toast(clientId ? tr('kpa.client.saved', 'Збережено') : tr('kpa.client.added_toast', 'Клієнта додано'));
            app.go('#/clients/' + data[0].id);
        },
    }, rows, message, h('div', { class: 'actions' }, submit,
        h('a', { class: 'btn btn-ghost', href: clientId ? '#/clients/' + clientId : '#/clients' }, tr('kpa.common.cancel', 'Скасувати'))));

    const rowsByKey = Object.fromEntries([...form.querySelectorAll('.field')].map((row) => [row.dataset.key, row]));
    syncForm();
    if (clientId) showChecks(validateClient(values()));
    return form;
}
