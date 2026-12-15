// «Відповідальні» (лише директор і Менеджер): призначені логісти й відповідальні за ремонти, запрошення менеджера
// за посиланням (до 2 місць разом з чинними запрошеннями). Посилання бачить лише той, хто запрошує, і лише коли лист
// не надіслано (немає Resend у проєкті).
import { h, clear, spinner, notice, toast, confirmButton } from '../ui.js';
import { fmtUiDate } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import { callKpApi } from '../lib/gps-client.js';
import { repairErrorText, INVITE_STATUS_LABELS, seatsText, REPAIR_ROLE_LABELS } from '../lib/repairs.js';

function invitesApi(app, body) {
    return callKpApi(app, '/api/repairs/invites', body);
}

export function renderHandlers(app) {
    const handlersBox = h('div', { class: 'list' }, spinner());
    const invitesBox = h('div', { class: 'list' }, spinner());
    const seats = h('p', { class: 'muted small', 'aria-live': 'polite' });
    const message = h('div', { 'aria-live': 'polite' });
    const linkBox = h('div', { 'aria-live': 'polite' });
    const candidate = h('select', { id: 'kpr-h-logist', 'aria-label': tr('kpa.request.dispatcher', 'Логіст') }, h('option', { value: '' }, tr('kpa.handlers.logist_ph', '— активний логіст —')));
    const email = h('input', { id: 'kpr-h-email', type: 'email', autocomplete: 'off', maxlength: '254', placeholder: tr('kpa.handlers.email_ph', 'пошта відповідального за ремонти') });

    const fail = (text) => clear(message, notice(text));

    function showLink(out) {
        if (out.mail_sent) {
            clear(linkBox, notice(tr('kpa.handlers.mail_sent', 'Лист із запрошенням надіслано на {email}.', { email: out.invite.email }), 'info'));
            return;
        }
        const input = h('input', { type: 'text', readonly: true, value: out.link, class: 'mono', 'aria-label': tr('kpa.handlers.link_aria', 'Посилання-запрошення') });
        clear(linkBox, h('div', { class: 'notice notice-info' },
            h('p', null, tr('kpa.handlers.no_mail', 'Пошту для запрошень не налаштовано — передайте посилання відповідальному самі (діє 7 днів):')),
            h('div', { class: 'toolbar' }, input, h('button', { type: 'button', class: 'btn btn-sm', onclick: async () => {
                try {
                    await navigator.clipboard.writeText(out.link);
                    toast(tr('kpa.handlers.link_copied', 'Посилання скопійовано'));
                } catch {
                    input.select();
                }
            } }, tr('kpa.handlers.copy_link', 'Скопіювати посилання')))));
    }

    async function loadHandlers() {
        const [list, cands] = await Promise.all([app.supabase.rpc('kp_repair_handlers_list'), app.supabase.rpc('kp_repair_logist_candidates')]);
        if (list.error) return clear(handlersBox, notice(repairErrorText(list.error)));
        clear(candidate, h('option', { value: '' }, tr('kpa.handlers.logist_ph', '— активний логіст —')), (cands.data || []).map((c) => h('option', { value: c.user_id }, c.email)));
        const rows = list.data || [];
        clear(handlersBox, rows.length ? h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, [tr('kpa.handlers.col_who', 'Хто'), tr('kpa.handlers.col_role', 'Роль'), tr('kpa.handlers.col_email', 'Пошта'), tr('kpa.handlers.col_since', 'З'), ''].map((t) => h('th', null, t)))),
            h('tbody', null, rows.map((r) => h('tr', null,
                h('td', { 'data-label': tr('kpa.handlers.col_who', 'Хто') }, r.name || '—'),
                h('td', { 'data-label': tr('kpa.handlers.col_role', 'Роль') }, REPAIR_ROLE_LABELS[r.kind] || r.kind),
                h('td', { 'data-label': tr('kpa.handlers.col_email', 'Пошта') }, r.email || '—'),
                h('td', { 'data-label': tr('kpa.handlers.col_since', 'З') }, fmtUiDate(r.created_at)),
                h('td', { 'data-label': '' }, confirmButton(tr('kpa.handlers.remove', 'Прибрати'), tr('kpa.handlers.remove_confirm', 'Точно прибрати?'), async () => {
                    const { error } = await app.supabase.rpc('kp_repair_handler_remove', { p_user: r.user_id });
                    if (error) fail(repairErrorText(error));
                    else {
                        toast(tr('kpa.handlers.removed', 'Прибрано'));
                        await Promise.all([loadHandlers(), loadInvites()]);
                    }
                }, 'btn btn-sm btn-danger'))))))) : h('p', { class: 'muted' }, tr('kpa.handlers.none', 'Відповідальних ще немає. Директор і менеджер вносять ремонти завжди.')));
    }

    async function loadInvites() {
        const out = await invitesApi(app, { action: 'list' });
        if (!out.ok) {
            clear(invitesBox, notice(out.error));
            seats.textContent = '';
            return;
        }
        seats.textContent = seatsText(out.seats);
        const rows = out.invites || [];
        clear(invitesBox, rows.length ? h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, [tr('kpa.handlers.col_email', 'Пошта'), tr('kpa.common.status', 'Статус'), tr('kpa.common.valid_until', 'Діє до'), ''].map((t) => h('th', null, t)))),
            h('tbody', null, rows.map((i) => h('tr', { class: i.status === 'sent' ? '' : 'is-archived' },
                h('td', { 'data-label': tr('kpa.handlers.col_email', 'Пошта') }, i.email),
                h('td', { 'data-label': tr('kpa.common.status', 'Статус') }, h('span', { class: 'tag kpr-invite-' + i.status }, INVITE_STATUS_LABELS[i.status] || i.status)),
                h('td', { 'data-label': tr('kpa.common.valid_until', 'Діє до') }, fmtUiDate(i.expires_at)),
                h('td', { 'data-label': '' }, i.status === 'sent' || i.status === 'expired' ? h('div', { class: 'actions' },
                    h('button', { type: 'button', class: 'btn btn-sm', onclick: async () => {
                        const res = await invitesApi(app, { action: 'resend', id: i.id });
                        if (!res.ok) return fail(res.error);
                        showLink(res);
                        await loadInvites();
                    } }, tr('kpa.handlers.resend', 'Надіслати ще раз')),
                    i.status === 'sent' ? confirmButton(tr('kpa.common.cancel', 'Скасувати'), tr('kpa.handlers.revoke_confirm', 'Точно скасувати?'), async () => {
                        const res = await invitesApi(app, { action: 'revoke', id: i.id });
                        if (!res.ok) return fail(res.error);
                        toast(tr('kpa.handlers.revoked', 'Запрошення скасовано'));
                        await loadInvites();
                    }, 'btn btn-sm btn-danger') : null) : null)))))) : h('p', { class: 'muted' }, tr('kpa.handlers.no_invites', 'Запрошень ще не було.')));
    }

    loadHandlers();
    loadInvites();

    return h('div', null,
        message,
        h('h2', { class: 'section-title' }, tr('kpa.handlers.title', 'Відповідальні за ремонти')),
        h('div', { class: 'toolbar' }, candidate, h('button', { type: 'button', class: 'btn', onclick: async () => {
            if (!candidate.value) return fail(tr('kpa.handlers.pick_logist', 'Оберіть логіста.'));
            const { error } = await app.supabase.rpc('kp_repair_handler_add', { p_user: candidate.value, p_kind: 'logist' });
            if (error) fail(repairErrorText(error));
            else {
                clear(message);
                toast(tr('kpa.handlers.assigned', 'Логіста призначено'));
                await loadHandlers();
            }
        } }, tr('kpa.handlers.assign', 'Призначити логіста'))),
        handlersBox,
        h('h2', { class: 'section-title' }, tr('kpa.handlers.title', 'Відповідальні за ремонти')),
        h('p', { class: 'muted small' }, tr('kpa.handlers.about_1', 'Відповідальний за ремонти — людина поза командою (не займає місця логіста): бачить лише «Ремонти і склад» вашої компанії. ') +
            tr('kpa.handlers.about_2', 'До 2 відповідальних за ремонти; запрошення, що очікує, теж займає місце.')),
        seats,
        h('form', { class: 'toolbar', onsubmit: async (e) => {
            e.preventDefault();
            const out = await invitesApi(app, { action: 'create', email: email.value });
            if (!out.ok) return fail(out.error);
            clear(message);
            email.value = '';
            showLink(out);
            await loadInvites();
        } }, email, h('button', { type: 'submit', class: 'btn btn-primary' }, tr('kpa.handlers.invite', 'Запросити відповідального за ремонти'))),
        linkBox,
        invitesBox);
}
