import { h, clear, spinner, notice, toast, confirmButton } from '../ui.js';
import { errorText, isPlanError } from '../lib/errors.js';
import { LEGAL_FORMS } from '../lib/validate.js';
import { emailControl } from './doc-email.js';
import { renderContracts } from './contracts.js';
import { fmtMoney, fmtNumber, fmtUiDate, num, STATUS_LABELS, kyivDate, monthRange } from '../lib/format.js';
import { DOC_KIND_LABELS, PAY_STATUS_LABELS, calcAccepted, docNumberText, fmtAmount, isMissingFeature } from '../lib/docs.js';
import { locale, tr, trn } from '../lib/i18n.js';

// Підпис форми — на момент малювання (мова могла змінитися).
const formLabel = (value) => (LEGAL_FORMS.find((f) => f.value === value) || {}).label;

// Реквізити текстом — для договору / рахунку (кнопка «Скопіювати реквізити»).
export function requisitesText(c) {
    const lines = [
        c.legal_name || c.name,
        c.edrpou ? 'ЄДРПОУ ' + c.edrpou : null, // i18n-keep: текст реквізитів для документів
        c.ipn ? 'ІПН ' + c.ipn : null, // i18n-keep: текст реквізитів для документів
        c.vat_payer ? 'ІПН платника ПДВ ' + (c.vat_number || '—') : 'Не є платником ПДВ', // i18n-keep: текст реквізитів для документів
        c.iban ? 'IBAN ' + c.iban + (c.bank_name ? ', ' + c.bank_name : '') : null,
        c.legal_address ? 'Юридична адреса: ' + c.legal_address : null, // i18n-keep: текст реквізитів для документів
        c.postal_address ? 'Поштова адреса: ' + c.postal_address : null, // i18n-keep: текст реквізитів для документів
        c.signer_name ? 'Підписант: ' + [c.signer_position, c.signer_name].filter(Boolean).join(' ') : null, // i18n-keep: текст реквізитів для документів
        c.phone ? 'Тел.: ' + c.phone : null, // i18n-keep: текст реквізитів для документів
        c.email ? 'Email: ' + c.email : null,
    ];
    return lines.filter(Boolean).join('\n');
}

// Підписи документів і оплати з lib/docs.js (перекладається у 2b-2) — тут власні ключі для цього екрана.
const kindLabel = (kind) => ({
    invoice: () => tr('kpa.common.invoice', 'Рахунок'), act: () => tr('kpa.common.act', 'Акт'), ttn: () => tr('kpa.term.ttn', 'ТТН'), trip_sheet: () => tr('kpa.doc_kind.trip_sheet', 'Подорожній'),
}[kind] || (() => DOC_KIND_LABELS[kind] || kind))();
const payLabel = (status) => ({
    issued: () => tr('kpa.pay.issued', 'Виставлено'), partial: () => tr('kpa.pay.partial', 'Частково оплачено'), paid: () => tr('kpa.pay.paid', 'Оплачено'), overdue: () => tr('kpa.pay.overdue', 'Прострочено'), cancelled: () => tr('kpa.pay.cancelled', 'Анульовано'),
}[status] || (() => PAY_STATUS_LABELS[status] || status))();
// Сума документа: українською — як у документах (грн), інакше — Intl за мовою інтерфейсу з ₴.
function amount(value, currency = 'UAH') {
    const n = Number(value);
    if (locale().startsWith('uk') || value === null || value === undefined || value === '' || !Number.isFinite(n)) return fmtAmount(value, currency);
    return new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' ' + (currency === 'UAH' ? '₴' : currency);
}

function ibanGroups(iban) {
    return iban ? iban.replace(/(.{4})/g, '$1 ').trim() : null;
}

export function renderClientCard(app, clientId) {
    const head = h('div', null, spinner());
    const history = h('div', null);
    const docs = h('div', { class: 'kpk-docs' });
    const contracts = h('div', null);
    const linker = h('div', null);
    const page = h('section', { class: 'page' }, h('a', { class: 'back', href: '#/clients' }, tr('kpa.client.all', '← Усі клієнти')), head, docs, contracts, history, linker);

    async function load() {
        const { data, error } = await app.supabase.from('clients').select('*').eq('id', clientId).maybeSingle();
        if (error && isPlanError(error)) return app.onPlanLost();
        if (error || !data) {
            clear(head, notice(error ? errorText(error) : tr('kpa.client.not_found', 'Клієнта не знайдено.')));
            return;
        }
        drawHead(data);
        clear(contracts, renderContracts(app, data));
        loadDocs(data);
        loadHistory();
        if (app.canWrite && !data.archived_at) drawLinker();
    }

    function drawHead(c) {
        const row = (label, value, mono) => h('div', { class: 'kv' }, h('dt', null, label), h('dd', { class: mono ? 'mono' : null }, value || '—'));
        const archive = async (archivedAt) => {
            const { data, error } = await app.supabase.from('clients').update({ archived_at: archivedAt }).eq('id', clientId).select('id');
            if (error || !data || !data.length) return toast(error ? errorText(error) : tr('kpa.client.no_rights', 'Недостатньо прав'), 'error');
            toast(archivedAt ? tr('kpa.client.archived_toast', 'Клієнта перенесено в архів') : tr('kpa.client.restored_toast', 'Клієнта повернуто з архіву'));
            load();
        };
        const remove = async () => {
            const { data, error } = await app.supabase.from('clients').delete().eq('id', clientId).select('id');
            if (error || !data || !data.length) return toast(error ? errorText(error) : tr('kpa.client.delete_director', 'Видаляти клієнтів може лише директор'), 'error');
            toast(tr('kpa.client.deleted', 'Клієнта видалено'));
            app.go('#/clients');
        };
        const copy = async () => {
            try {
                await navigator.clipboard.writeText(requisitesText(c));
                toast(tr('kpa.client.copied', 'Реквізити скопійовано'));
            } catch {
                toast(tr('kpa.client.copy_failed', 'Не вдалося скопіювати'), 'error');
            }
        };

        clear(head,
            h('div', { class: 'page-head' },
                h('div', null,
                    h('h1', null, c.name, c.archived_at ? h('span', { class: 'tag' }, tr('kpa.client.archive_tag', 'архів')) : null),
                    h('p', { class: 'muted' }, [formLabel(c.legal_form), c.legal_name].filter(Boolean).join(' · ') || tr('kpa.client.form_missing', 'Форму не вказано'))),
                h('div', { class: 'actions' },
                    app.canWrite && !c.archived_at ? h('a', { class: 'btn btn-primary', href: '#/docs/new/invoice/' + c.id }, tr('kpa.client.new_invoice', 'Створити рахунок')) : null,
                    app.canWrite && !c.archived_at ? h('a', { class: 'btn', href: '#/docs/new/act/' + c.id }, tr('kpa.client.new_act', 'Створити акт')) : null,
                    app.canWrite && !c.archived_at ? h('a', { class: 'btn', href: '#/docs/new/ttn/' + c.id }, tr('kpa.client.new_ttn', 'Створити ТТН')) : null,
                    h('button', { type: 'button', class: 'btn', onclick: copy }, tr('kpa.client.copy_details', 'Скопіювати реквізити')),
                    app.canWrite ? h('a', { class: 'btn', href: '#/clients/' + c.id + '/edit' }, tr('kpa.client.edit', 'Редагувати')) : null,
                    // Основна дія одна («Створити рахунок»); «В архів» і «Видалити» — окремо, праворуч.
                    app.canWrite || app.canDelete ? h('span', { class: 'kp-act-end' },
                        app.canWrite ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => archive(c.archived_at ? null : new Date().toISOString()) },
                            c.archived_at ? tr('kpa.client.unarchive', 'Повернути з архіву') : tr('kpa.client.archive', 'В архів')) : null,
                        app.canDelete ? confirmButton(tr('kpa.common.delete', 'Видалити'), tr('kpa.common.confirm_delete', 'Точно видалити?'), remove) : null) : null)),
            h('div', { class: 'grid-2' },
                h('div', { class: 'card' }, h('h2', null, tr('kpa.client.details', 'Реквізити')), h('dl', null,
                    row(c.legal_form === 'fop' ? tr('kpa.client.full_or_person', 'ПІБ / назва') : tr('kpa.client.full_name', 'Повна назва'), c.legal_name),
                    row(tr('kpa.term.edrpou', 'ЄДРПОУ'), c.edrpou, true),
                    row(tr('kpa.term.ipn', 'ІПН / РНОКПП'), c.ipn, true),
                    row(tr('kpa.term.vat', 'ПДВ'), c.vat_payer ? (c.vat_number ? tr('kpa.client.vat_yes_ipn', 'Платник ПДВ, ІПН {ipn}', { ipn: c.vat_number }) : tr('kpa.client.vat_yes', 'Платник ПДВ')) : tr('kpa.client.vat_no', 'Не платник')),
                    row(tr('kpa.term.iban', 'IBAN'), ibanGroups(c.iban), true),
                    row(tr('kpa.common.bank', 'Банк'), c.bank_name),
                    row(tr('kpa.common.legal_address', 'Юридична адреса'), c.legal_address),
                    row(tr('kpa.common.postal_address', 'Поштова адреса'), c.postal_address),
                    row(tr('kpa.common.signatory', 'Підписант'), [c.signer_position, c.signer_name].filter(Boolean).join(', ')),
                    'contract_no' in c ? row(tr('kpa.common.contract', 'Договір'), c.contract_no ? (c.contract_date ? tr('kpa.client.contract_of', '№ {number} від {date}', { number: c.contract_no, date: fmtUiDate(c.contract_date) }) : tr('kpa.client.contract_no_only', '№ {number}', { number: c.contract_no })) : null) : null,
                    'payment_terms_days' in c ? row(tr('kpa.client.terms', 'Строк оплати'), trn('kpa.client.days', c.payment_terms_days ?? 5, { one: '{n} дн.', few: '{n} дн.', many: '{n} дн.', other: '{n} дн.' }) + (c.payment_terms_days === null ? ' ' + tr('kpa.client.default', '(за замовчуванням)') : '')) : null)),
                h('div', { class: 'card' }, h('h2', null, tr('kpa.client.contact', 'Контакт')), h('dl', null,
                    row(tr('kpa.client.contact_person', 'Контактна особа'), c.contact_name),
                    row(tr('kpa.common.phone', 'Телефон'), c.phone ? h('a', { href: 'tel:' + c.phone.replace(/[^\d+]/g, '') }, c.phone) : null),
                    row('Email', c.email ? h('a', { href: 'mailto:' + c.email }, c.email) : null),
                    row(tr('kpa.client.notes', 'Нотатки'), c.notes ? h('span', { class: 'pre' }, c.notes) : null),
                    row(tr('kpa.client.added', 'Додано'), fmtUiDate(c.created_at))))));
    }

    // Документи клієнта за два роки і борг (етап 4a). Без міграції документів — розділу просто немає.
    async function loadDocs(client) {
        const today = kyivDate();
        const from = new Date(Date.parse(today + 'T00:00:00Z') - 720 * 86400000).toISOString().slice(0, 10);
        const [list, debts] = await Promise.all([
            app.supabase.rpc('kp_doc_list', { p_kind: null, p_from: from, p_to: today, p_client: clientId, p_status: null }),
            app.supabase.rpc('kp_client_debts', { p_on: null }),
        ]);
        if (list.error || debts.error) {
            if (!isMissingFeature(list.error || debts.error)) clear(docs, h('h2', { class: 'section-title' }, tr('kpa.common.documents', 'Документи')), notice(errorText(list.error || debts.error)));
            return;
        }
        const rows = list.data || [];
        const mailable = rows.filter((d) => (d.kind === 'act' || d.kind === 'invoice') && d.status !== 'cancelled').slice(0, 20).map((d) => ({ ...d, checked: false }));
        const mail = app.canWrite && mailable.length
            ? emailControl(app, { docs: mailable, to: client.email || '', clientName: client.name, orgName: (app.context && app.context.org_name) || '', label: tr('kpa.client.email_docs', 'Надіслати на пошту') }) : null;
        const mine = (debts.data || []).filter((d) => d.client_id === clientId);
        clear(docs, h('h2', { class: 'section-title' }, tr('kpa.client.docs_and_debt', 'Документи і борг')),
            mail ? h('div', { class: 'actions' }, mail.button) : null, mail ? mail.panel : null,
            mine.length ? h('div', { class: 'stats' }, mine.map((d) => [
                stat(tr('kpa.client.debt', 'Борг, {currency}', { currency: d.currency }), amount(d.debt, d.currency)),
                stat(tr('kpa.client.overdue', 'Прострочено, {currency}', { currency: d.currency }), Number(d.overdue) > 0 ? amount(d.overdue, d.currency) + ' (' + trn('kpa.client.overdue_days', d.overdue_days, { one: '{n} дн.', few: '{n} дн.', many: '{n} дн.', other: '{n} дн.' }) + ')' : '—')])) : null,
            rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table table-num' },
                h('thead', null, h('tr', null, h('th', null, tr('kpa.common.date', 'Дата')), h('th', null, '№'), h('th', null, tr('kpa.client.col_type', 'Тип')), h('th', null, tr('kpa.client.col_sum', 'Сума')), h('th', null, tr('kpa.client.col_debt', 'Борг')), h('th', null, tr('kpa.common.status', 'Статус')))),
                h('tbody', null, rows.slice(0, 50).map((d) => h('tr', { class: d.status === 'cancelled' ? 'is-archived' : '' },
                    h('td', null, fmtUiDate(d.doc_date)),
                    h('td', { class: 'text' }, h('a', { href: '#/docs/' + d.id }, docNumberText(d))),
                    h('td', { class: 'text' }, kindLabel(d.kind)),
                    h('td', null, amount(d.total, d.currency)),
                    h('td', null, d.debt === null || d.debt === undefined ? '—' : amount(d.debt, d.currency)),
                    h('td', { class: 'text' }, payLabel(d.pay_status)))))))
                : h('p', { class: 'muted' }, tr('kpa.client.no_docs', 'Документів ще немає.') + (app.canWrite && !client.archived_at ? tr('kpa.client.no_docs_hint', ' Створіть рахунок або акт кнопками вгорі.') : '')));
    }

    async function loadHistory() {
        clear(history, h('h2', { class: 'section-title' }, tr('kpa.client.history', 'Історія рейсів і ставок')), spinner());
        const { data, error } = await app.supabase.rpc('client_history', { p_client: clientId });
        if (error) {
            if (isPlanError(error)) return app.onPlanLost();
            clear(history, h('h2', { class: 'section-title' }, tr('kpa.client.history', 'Історія рейсів і ставок')), notice(errorText(error)));
            return;
        }
        drawHistory(data || []);
    }

    function drawHistory(rows) {
        const title = h('h2', { class: 'section-title' }, tr('kpa.client.history', 'Історія рейсів і ставок'));
        if (!rows.length) {
            clear(history, title, h('p', { class: 'muted' }, app.canWrite
                ? tr('kpa.client.history_empty_write', 'Рейсів ще немає. Привʼяжіть збережені на trip-control.com рейси нижче.')
                : tr('kpa.client.history_empty', 'Рейсів ще немає.')));
            return;
        }
        const sum = (key) => rows.reduce((s, r) => s + (num(r[key]) || 0), 0);
        const withFact = rows.filter((r) => r.fact_profit !== null);
        const rates = rows.map((r) => num(r.rate)).filter((v) => v !== null);
        const unlink = async (calcId) => {
            const { data, error } = await app.supabase.from('calculation_clients').delete().eq('calculation_id', calcId).select('calculation_id');
            if (error || !data || !data.length) return toast(error ? errorText(error) : tr('kpa.client.unlink_own', 'Відвʼязати можна лише власний рейс'), 'error');
            toast(tr('kpa.client.unlinked', 'Рейс відвʼязано'));
            loadHistory();
            if (linker.firstChild) drawLinker();
        };
        clear(history, title,
            h('div', { class: 'stats' },
                stat(tr('kpa.client.stat_trips', 'Рейсів'), rows.length),
                stat(tr('kpa.client.stat_rev_plan', 'Дохід план'), fmtMoney(sum('plan_revenue'))),
                stat(tr('kpa.client.stat_profit_plan', 'Прибуток план'), fmtMoney(sum('plan_profit'))),
                stat(tr('kpa.client.stat_profit_fact', 'Прибуток факт'), withFact.length ? fmtMoney(withFact.reduce((s, r) => s + num(r.fact_profit), 0)) + ` (${withFact.length})` : '—'),
                stat(tr('kpa.client.stat_rate', 'Ставка: остання / середня'), rates.length ? `${fmtNumber(rates[0])} / ${fmtNumber(rates.reduce((a, b) => a + b, 0) / rates.length)}` : '—')),
            h('div', { class: 'table-wrap' }, h('table', { class: 'table table-num' },
                h('thead', null, h('tr', null,
                    h('th', null, tr('kpa.common.date', 'Дата')), h('th', null, tr('kpa.common.trip', 'Рейс')), h('th', null, tr('kpa.common.status', 'Статус')), h('th', null, tr('kpa.client.col_rate', 'Ставка')),
                    h('th', null, tr('kpa.common.km', 'Км')), h('th', null, tr('kpa.client.col_tonnage', 'Т')), h('th', null, tr('kpa.client.stat_rev_plan', 'Дохід план')), h('th', null, tr('kpa.client.stat_profit_plan', 'Прибуток план')),
                    h('th', null, tr('kpa.client.col_rev_fact', 'Дохід факт')), h('th', null, tr('kpa.client.stat_profit_fact', 'Прибуток факт')), h('th', null, tr('kpa.client.col_author', 'Автор')), app.canWrite ? h('th', null, tr('kpa.client.col_document', 'Документ')) : null, app.canWrite ? h('th', null, '') : null)),
                h('tbody', null, rows.map((r) => h('tr', null,
                    h('td', null, fmtUiDate(r.trip_date)),
                    h('td', { class: 'text' }, r.name || [r.route_from, r.route_to].filter(Boolean).join(' — ') || '—'),
                    h('td', { class: 'text' }, h('span', { class: 'status status-' + r.status }, STATUS_LABELS[r.status] || r.status)),
                    h('td', null, fmtNumber(r.rate)),
                    h('td', null, fmtNumber(r.distance_km)),
                    h('td', null, fmtNumber(r.tonnage)),
                    h('td', null, fmtMoney(r.plan_revenue)),
                    h('td', null, fmtMoney(r.plan_profit)),
                    h('td', null, fmtMoney(r.fact_revenue)),
                    h('td', { class: deltaClass(r.fact_profit, r.plan_profit) }, fmtMoney(r.fact_profit)),
                    h('td', { class: 'text small' }, r.author_email || '—'),
                    app.canWrite ? h('td', { class: 'text small' }, h('a', { href: '#/docs/new/invoice/' + clientId + '/' + r.calculation_id }, tr('kpa.common.invoice', 'Рахунок')), ' · ',
                        h('a', { href: '#/docs/new/act/' + clientId + '/' + r.calculation_id }, tr('kpa.common.act', 'Акт')), ' · ',
                        calcAccepted(r.status)
                            ? h('a', { href: '#/docs/new/ttn/' + clientId + '/' + r.calculation_id }, tr('kpa.term.ttn', 'ТТН'))
                            : h('span', { class: 'muted', title: tr('kpa.doc_kind.accept_first', 'Спершу прийміть заявку'), 'aria-disabled': 'true' }, tr('kpa.term.ttn', 'ТТН'))) : null,
                    app.canWrite ? h('td', null, confirmButton(tr('kpa.client.unlink', 'Відвʼязати'), tr('kpa.client.sure', 'Точно?'), () => unlink(r.calculation_id), 'btn btn-ghost btn-sm')) : null))))));
    }

    function drawLinker() {
        const range = monthRange(kyivDate());
        const from = h('input', { type: 'date', value: range.from, 'aria-label': tr('kpa.client.trips_from', 'Рейси з') });
        const to = h('input', { type: 'date', value: range.to, 'aria-label': tr('kpa.client.trips_to', 'Рейси по') });
        const list = h('div', null);
        const load = async () => {
            clear(list, spinner());
            const { data, error } = await app.supabase.rpc('kp_trips', { p_from: from.value, p_to: to.value, p_only_unlinked: true });
            if (error) return clear(list, notice(errorText(error)));
            const rows = (data || []).filter((r) => r.can_link);
            if (!rows.length) return clear(list, h('p', { class: 'muted' }, tr('kpa.client.no_unlinked', 'За цей період немає непривʼязаних рейсів, доступних вам.')));
            clear(list, h('div', { class: 'table-wrap' }, h('table', { class: 'table table-num' },
                h('thead', null, h('tr', null, h('th', null, tr('kpa.common.date', 'Дата')), h('th', null, tr('kpa.common.trip', 'Рейс')), h('th', null, tr('kpa.common.status', 'Статус')),
                    h('th', null, tr('kpa.client.stat_rev_plan', 'Дохід план')), h('th', null, tr('kpa.client.stat_profit_plan', 'Прибуток план')), h('th', null, ''))),
                h('tbody', null, rows.map((r) => h('tr', null,
                    h('td', null, fmtUiDate(r.trip_date)),
                    h('td', { class: 'text' }, r.name || [r.route_from, r.route_to].filter(Boolean).join(' — ') || '—'),
                    h('td', { class: 'text' }, STATUS_LABELS[r.status] || r.status),
                    h('td', null, fmtMoney(r.plan_revenue)),
                    h('td', null, fmtMoney(r.plan_profit)),
                    h('td', null, h('button', {
                        type: 'button', class: 'btn btn-sm',
                        onclick: async (event) => {
                            const button = event.currentTarget;
                            button.disabled = true;
                            const { error: linkError } = await app.supabase.from('calculation_clients')
                                .insert({ calculation_id: r.calculation_id, client_id: clientId });
                            if (linkError) {
                                button.disabled = false;
                                return toast(errorText(linkError), 'error');
                            }
                            toast(tr('kpa.client.linked', 'Рейс привʼязано'));
                            loadHistory();
                            load();
                        },
                    }, tr('kpa.client.link', 'Привʼязати')))))))));
        };
        clear(linker,
            h('h2', { class: 'section-title' }, tr('kpa.client.link_title', 'Привʼязати рейси')),
            h('p', { class: 'muted small' }, tr('kpa.client.link_hint', 'Рейси, збережені на trip-control.com. Логіст привʼязує свої рейси, директор — будь-які рейси організації.')),
            h('div', { class: 'toolbar' }, h('label', null, tr('kpa.client.from', 'З '), from), h('label', null, tr('kpa.client.to', 'по '), to),
                h('button', { type: 'button', class: 'btn', onclick: load }, tr('kpa.client.show', 'Показати'))),
            list);
        load();
    }

    load();
    return page;
}

function stat(label, value) {
    return h('div', { class: 'stat' }, h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value' }, String(value)));
}

function deltaClass(fact, plan) {
    const f = num(fact);
    const p = num(plan);
    if (f === null || p === null) return null;
    return f >= p ? 'pos' : 'neg';
}
