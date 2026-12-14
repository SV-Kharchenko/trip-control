// Підсумки документа окремими рядками праворуч: «Без ПДВ / ПДВ 20 % / Всього» (підпис і значення не злипаються).
import { h } from '../ui.js';
import { tr } from '../lib/i18n.js';

export function totalRow(label, value, cls) {
    return h('div', { class: 'kpd-total-row' + (cls ? ' ' + cls : '') }, h('span', { class: 'kpd-total-label' }, label), h('b', { class: 'kpd-total-value' }, value));
}

// vat — документ з ПДВ; vatLabel — підпис рядка ПДВ (напр. «ПДВ 20 %»).
export function totalRows({ vat, subtotal, vatAmount, total, vatLabel = tr('kpa.doc.vat20', 'ПДВ 20 %') }) {
    return [
        totalRow(vat ? tr('kpa.doc.without_vat', 'Без ПДВ') : tr('kpa.doc.total_plain', 'Разом'), subtotal),
        vat ? totalRow(vatLabel, vatAmount) : h('div', { class: 'kpd-total-row muted' }, h('span', { class: 'kpd-total-label' }, tr('kpa.doc.without_vat', 'Без ПДВ'))),
        totalRow(tr('kpa.doc.total_grand', 'Всього'), total, 'is-grand'),
    ];
}
