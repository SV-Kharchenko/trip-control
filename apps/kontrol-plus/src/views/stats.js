// «Статистика»: KPI-плитки за період (рейси, дохід, прибуток, км, дохід на км) і графік по місяцях з уже збережених
// розрахунків (статуси «Прийнята» / «Виконана»), у межах прав доступу користувача. Нових таблиць і RPC немає.
import { h, clear, spinner, notice, svgEl } from '../ui.js';
import { locale, tr, uiDecimal } from '../lib/i18n.js';
import { fmtMoney, kyivDate, monthRange } from '../lib/format.js';
import { errorText } from '../lib/errors.js';
import { CHART, byMonth, countedRows, monthsChartShapes, summarize } from '../lib/stats.js';

const COLUMNS = 'trip_date, created_at, distance_km, revenue, profit, status';

function tile(label, value, note) {
    return h('div', { class: 'card kps-tile' }, h('small', null, label), h('b', { class: 'mono' }, value), note ? h('span', { class: 'muted small' }, note) : null);
}

export function renderStats(app) {
    const range = monthRange(kyivDate());
    const from = h('input', { type: 'date', id: 'kps-from', value: range.from, 'aria-label': tr('kpa.contract.period_from', 'Період з') });
    const to = h('input', { type: 'date', id: 'kps-to', value: range.to, 'aria-label': tr('kpa.contract.period_to_label', 'Період по') });
    const body = h('div', null, spinner());
    let rows = [];
    let chartBox = null;
    let currentMonths = [];

    // Висота фіксована (~240), ширина — контейнера; шрифти не масштабуються.
    function drawChart() {
        if (!chartBox) return;
        const w = Math.max(320, Math.round(chartBox.clientWidth || CHART.w));
        clear(chartBox, svgEl('svg', { width: w, height: CHART.h, viewBox: '0 0 ' + w + ' ' + CHART.h, role: 'img', 'aria-label': tr('kpa.stats.chart_aria', 'Дохід і прибуток по місяцях') },
            monthsChartShapes(currentMonths, w, CHART.h).map(([tag, attrs, text]) => svgEl(tag, attrs, text))));
    }

    function draw() {
        if (!from.value || !to.value || from.value > to.value) {
            clear(body, notice(tr('kpa.contract.period_check', 'Перевірте період: «з» не пізніше «по».')));
            return;
        }
        const sum = summarize(countedRows(rows, from.value, to.value));
        const months = byMonth(rows, to.value, 6);
        const chart = h('div', { class: 'kps-chart' });
        currentMonths = months;
        chartBox = chart;
        clear(body,
            h('div', { class: 'kps-tiles' },
                tile(tr('kpa.stats.trips', 'Рейси'), String(sum.trips)),
                tile(tr('kpa.stats.revenue', 'Дохід'), fmtMoney(sum.revenue)),
                tile(tr('kpa.stats.profit', 'Прибуток'), fmtMoney(sum.profit)),
                tile(tr('kpa.stats.km', 'Кілометри'), sum.km ? tr('kpa.common.km_value', '{n} км', { n: Math.round(sum.km).toLocaleString(locale()) }) : '—'),
                tile(tr('kpa.stats.per_km', 'Дохід на км'), sum.revenuePerKm === null ? '—' : tr('kpa.stats.per_km_value', '{n} грн/км', { n: uiDecimal(sum.revenuePerKm) }))),
            h('div', { class: 'card kps-card' },
                h('h3', null, tr('kpa.stats.chart_aria', 'Дохід і прибуток по місяцях')),
                chart,
                h('p', { class: 'kps-legend' }, h('span', null, h('i', { class: 'kps-dot kps-gold' }), tr('kpa.stats.legend_revenue', ' Дохід')), h('span', null, h('i', { class: 'kps-dot kps-green' }), tr('kpa.stats.legend_profit', ' Прибуток')), h('span', { class: 'muted' }, tr('kpa.stats.last6', 'останні 6 місяців до кінця періоду')))),
            h('p', { class: 'muted small' }, tr('kpa.stats.note', 'Враховано розрахунки зі статусом «Прийнята» або «Виконана». Кілометри — з розрахунку (відстань), без подачі.')));
        drawChart();
    }

    async function load() {
        clear(body, spinner());
        const since = new Date(Date.UTC(Number(to.value.slice(0, 4)) || new Date().getUTCFullYear(), (Number(to.value.slice(5, 7)) || 1) - 7, 1)).toISOString().slice(0, 10);
        const { data, error } = await app.supabase.from('calculations').select(COLUMNS).gte('created_at', since).order('created_at', { ascending: false }).limit(5000);
        if (error) {
            clear(body, notice(errorText(error)));
            return;
        }
        rows = data || [];
        draw();
    }

    if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('resize', drawChart);
        if (app.onCleanup) app.onCleanup(() => window.removeEventListener('resize', drawChart));
    }
    from.addEventListener('change', draw);
    to.addEventListener('change', load);
    load();

    return h('section', { class: 'page kpr-page' },
        h('div', { class: 'page-head' }, h('h1', null, tr('kpa.nav.stats', 'Статистика'))),
        h('div', { class: 'toolbar kps-period' }, h('label', { for: 'kps-from' }, tr('kpa.doc.range_from', 'з')), from, h('label', { for: 'kps-to' }, tr('kpa.contract.to', 'по')), to),
        body);
}
