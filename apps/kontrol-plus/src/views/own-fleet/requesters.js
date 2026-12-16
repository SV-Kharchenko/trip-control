// «Власний парк»: блок «Замовники підрозділів» у вкладці «Команда» кабінету (лише директор й менеджер, лише в організації з own_fleet).
// Список замовників (ПІБ / пошта, підрозділи), відкриті запрошення (статус, повторити, скасувати), «Запросити», «Змінити підрозділи»,
// «Прибрати». Дані — RPC own_fleet_requesters_list / own_fleet_requester_set_units / own_fleet_requester_remove і API /api/own-fleet/invites.
import { h, clear, notice, spinner, toast, confirmButton, uniqueId } from '../../ui.js';
import { ownFleetErrorText } from '../../lib/own-fleet.js';
import { lazyMap, lazyPair, tr } from '../../lib/i18n.js';
import { callKpApi } from '../../lib/gps-client.js';

const INVITES = '/api/own-fleet/invites';
const STATUS_TEXT = lazyMap([lazyPair('sent', () => tr('kpa.of.inv_sent', 'очікує відповіді')), lazyPair('expired', () => tr('kpa.of.inv_expired', 'строк минув')), lazyPair('revoked', () => tr('kpa.handlers.st_revoked', 'скасовано'))]);

function chips(unitIds, units) {
    const names = (unitIds || []).map((id) => (units.find((u) => u.id === id) || {}).name).filter(Boolean);
    return h('span', { class: 'kpof-chips' }, names.length ? names.map((n) => h('span', { class: 'kpof-chip' }, n)) : h('span', { class: 'muted small' }, tr('kpa.of.no_units', 'без підрозділів')));
}

function unitChecks(units, selected, name) {
    return h('div', { class: 'kpof-checks', role: 'group', 'aria-label': tr('kpa.of.tab_units', 'Підрозділи') }, units.map((u) => {
        const id = uniqueId('kpof-chk');
        return h('label', { class: 'kpof-check', for: id }, h('input', { type: 'checkbox', id, name, value: u.id, checked: selected.includes(u.id) }), ' ', u.name);
    }));
}

const picked = (box) => [...box.querySelectorAll('input[type="checkbox"]')].filter((c) => c.checked).map((c) => c.value);

// app: { supabase, ownFleet }. Права: owner / director (UI-підказка; БД та API перевіряють самі).
export function renderRequestersBlock(app) {
    const role = app.ownFleet && app.ownFleet.role;
    if (role !== 'owner' && role !== 'director') return h('div', { hidden: true });
    const root = h('section', { class: 'kpof kpof-team cab-card', 'aria-label': tr('kpa.of.requesters', 'Замовники підрозділів') }, spinner());
    const message = h('div', { 'aria-live': 'polite' });
    let editing = null;

    async function load() {
        const [unitsRes, listRes, invitesRes] = await Promise.all([
            app.supabase.from('org_units').select('id, name, archived').order('name', { ascending: true }),
            app.supabase.rpc('own_fleet_requesters_list'),
            callKpApi({ supabase: app.supabase }, INVITES, { action: 'list' }),
        ]);
        const error = unitsRes.error || listRes.error;
        if (error) { clear(root, notice(ownFleetErrorText(error))); return; }
        paint(unitsRes.data || [], listRes.data || [], (invitesRes && invitesRes.invites) || []);
    }

    function report(out, okText) {
        if (!out.ok) { clear(message, notice(out.error || tr('kpa.contract.err_generic', 'Не вдалося виконати дію.'))); return false; }
        clear(message, out.mail_sent === false && out.link
            ? h('div', { class: 'notice notice-info' }, tr('kpa.of.mail_not_sent', 'Лист не надіслано (пошта не налаштована). Скопіюйте посилання й передайте замовнику:') + ' ', h('code', { class: 'kpof-link' }, out.link))
            : notice(okText, 'info'));
        return true;
    }

    function paint(allUnits, requesters, invites) {
        const units = allUnits.filter((u) => !u.archived);
        const pending = invites.filter((i) => i.status !== 'accepted');
        const requesterRow = (r) => {
            const slot = h('div', { class: 'kpof-slot' });
            const label = r.full_name ? r.full_name + ' · ' + r.email : r.email;
            if (editing === r.user_id) {
                const box = unitChecks(units, r.unit_ids, 'units-' + r.user_id);
                clear(slot, h('div', { class: 'kpof-panel' }, box, h('div', { class: 'actions' },
                    h('button', { type: 'button', class: 'btn btn-primary', 'data-act': 'save-units', onclick: async () => {
                        const { error } = await app.supabase.rpc('own_fleet_requester_set_units', { p_user: r.user_id, p_unit_ids: picked(box) });
                        if (error) return clear(message, notice(ownFleetErrorText(error)));
                        editing = null;
                        toast(tr('kpa.of.units_saved', 'Підрозділи замовника збережено'));
                        load();
                    } }, tr('kpa.common.save', 'Зберегти')),
                    h('button', { type: 'button', class: 'btn', onclick: () => { editing = null; load(); } }, tr('kpa.common.cancel', 'Скасувати')))));
            }
            return h('li', { class: 'kpof-req', 'data-user': r.user_id },
                h('div', { class: 'kpof-req-main' }, h('b', null, label), chips(r.unit_ids, allUnits)),
                h('div', { class: 'actions' },
                    h('button', { type: 'button', class: 'btn btn-sm', 'data-act': 'edit-units', onclick: () => { editing = r.user_id; load(); } }, tr('kpa.of.edit_units', 'Змінити підрозділи')),
                    confirmButton(tr('kpa.handlers.remove', 'Прибрати'), tr('kpa.of.remove_q', 'Точно прибрати замовника?'), async () => {
                        const { error } = await app.supabase.rpc('own_fleet_requester_remove', { p_user: r.user_id });
                        if (error) return clear(message, notice(ownFleetErrorText(error)));
                        toast(tr('kpa.of.removed', 'Замовника прибрано'));
                        load();
                    }, 'btn btn-sm btn-danger')),
                slot);
        };
        const inviteRow = (i) => h('li', { class: 'kpof-req', 'data-invite': i.id },
            h('div', { class: 'kpof-req-main' }, h('b', null, i.email), h('span', { class: 'muted small' }, ' — ' + (STATUS_TEXT[i.status] || i.status)), chips(i.unit_ids, allUnits)),
            h('div', { class: 'actions' },
                h('button', { type: 'button', class: 'btn btn-sm', 'data-act': 'resend', onclick: async () => { if (report(await callKpApi({ supabase: app.supabase }, INVITES, { action: 'resend', id: i.id }), tr('kpa.of.resent', 'Запрошення надіслано ще раз.'))) load(); } }, tr('kpa.gate.retry', 'Повторити')),
                i.status === 'sent' ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'data-act': 'revoke', onclick: async () => { if (report(await callKpApi({ supabase: app.supabase }, INVITES, { action: 'revoke', id: i.id }), tr('kpa.of.revoked', 'Запрошення скасовано.'))) load(); } }, tr('kpa.common.cancel', 'Скасувати')) : null));

        const email = h('input', { type: 'email', maxlength: 254, placeholder: tr('kpa.of.email_ph', 'пошта замовника'), 'aria-label': tr('kpa.of.email_label', 'Пошта замовника'), autocomplete: 'off' });
        const inviteUnits = unitChecks(units, [], 'invite-units');
        const invite = h('div', { class: 'kpof-panel kpof-invite' },
            h('div', { class: 'kpof-invite-row' }, email),
            units.length ? inviteUnits : h('p', { class: 'muted small' }, tr('kpa.of.add_unit_hint', 'Спершу додайте підрозділ (Власний парк → Підрозділи).')),
            h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn btn-primary', 'data-act': 'invite', disabled: !units.length, onclick: async () => {
                clear(message);
                if (!email.value.trim()) return clear(message, notice(tr('kpa.of.v_email', 'Вкажіть пошту.')));
                const ids = picked(inviteUnits);
                if (!ids.length) return clear(message, notice(tr('kpa.of.v_pick_unit', 'Оберіть хоча б один підрозділ.')));
                if (report(await callKpApi({ supabase: app.supabase }, INVITES, { action: 'create', email: email.value.trim(), unit_ids: ids }), tr('kpa.of.invited', 'Запрошення надіслано.'))) load();
            } }, tr('kpa.of.invite', 'Запросити'))));

        clear(root,
            h('div', { class: 'cab-card-head' }, h('h3', null, tr('kpa.of.requesters', 'Замовники підрозділів'))),
            h('p', { class: 'muted small' }, tr('kpa.of.req_note', 'Замовник бачить і створює заявки на рейс лише свого підрозділу; фінанси, клієнти, документи й автопарк йому недоступні. Місця логістів не займає.')),
            requesters.length ? h('ul', { class: 'kpof-reqs' }, requesters.map(requesterRow)) : h('p', { class: 'muted' }, tr('kpa.of.no_requesters', 'Замовників ще немає.')),
            pending.length ? [h('h4', { class: 'kpof-sub-h' }, tr('kpa.of.invitations', 'Запрошення')), h('ul', { class: 'kpof-reqs' }, pending.map(inviteRow))] : null,
            h('h4', { class: 'kpof-sub-h' }, tr('kpa.of.invite_requester', 'Запросити замовника')), invite, message);
    }

    load();
    return root;
}
