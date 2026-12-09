// Weekly digest built from saved history. No calculator, no network.
// Модуль працює й у браузері (index.html імпортує його), тому НЕ імпортує інших файлів: переклад приходить залежністю
// options.i18n = { t(key, ukDefault, params), plural(key, n, ukForms, params), money(n) } (lib/i18n-server.js → mailI18n(lang)).
// Без i18n — українська: дефолти нижче вербатим.

const STATUSES = ['draft', 'proposed', 'pending', 'accepted', 'rejected', 'done', 'cancelled'];

function fill(text, params) {
    return String(text).replace(/\{(\w+)\}/g, (all, name) => (params && params[name] != null ? String(params[name]) : all));
}
function ukCategory(n) {
    const abs = Math.abs(Number(n)) % 100;
    const last = abs % 10;
    if (abs >= 11 && abs <= 14) return 'many';
    if (last === 1) return 'one';
    if (last >= 2 && last <= 4) return 'few';
    return 'many';
}
const UK_I18N = {
    lang: 'uk',
    t: (key, def, params) => fill(def, params),
    plural: (key, n, forms, params) => fill(forms[ukCategory(n)] || forms.other, Object.assign({ n }, params)),
    money: (value) => formatUah(value)
};
function statusLabel(i18n, status) {
    // i18n-uk-source:start підписи статусів у звіті: український дефолт, переклад — ключі srv.mail.weekly.status_*
    if (status === 'draft') return i18n.t('srv.mail.weekly.status_draft', 'Чернетка');
    if (status === 'proposed') return i18n.t('srv.mail.weekly.status_proposed', 'Запропоновано');
    if (status === 'pending') return i18n.t('srv.mail.weekly.status_pending', 'На погодженні');
    if (status === 'accepted') return i18n.t('srv.mail.weekly.status_accepted', 'Прийнято');
    if (status === 'rejected') return i18n.t('srv.mail.weekly.status_rejected', 'Відхилено');
    if (status === 'done') return i18n.t('srv.mail.weekly.status_done', 'Виконано');
    if (status === 'cancelled') return i18n.t('srv.mail.weekly.status_cancelled', 'Скасовано');
    return i18n.t('srv.mail.weekly.status_draft', 'Чернетка');
    // i18n-uk-source:end
}

const LIST_LIMIT = 40;

export function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
}

export function validFrom(value) {
    const text = String(value || '').trim();
    if (!text || /[\r\n]/.test(text)) return false;
    const named = text.match(/^([^<>\r\n]{1,80})<([^<>]+)>$/);
    return validEmail(named ? named[2] : text);
}

export function reportRecipient(reportEmail, ownerEmail) {
    const report = String(reportEmail || '').trim();
    if (validEmail(report)) return report;
    const owner = String(ownerEmail || '').trim();
    if (validEmail(owner)) return owner;
    return '';
}

export function normalizeAlertPct(value) {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : 10;
}

export function factDeltaPct(actual, planned) {
    const a = Number(actual);
    const p = Number(planned);
    if (!Number.isFinite(a) || !Number.isFinite(p) || p === 0) return null;
    return (a - p) / Math.abs(p) * 100;
}

export function factIsAlert(actual, planned, threshold) {
    const a = Number(actual);
    const p = Number(planned);
    if (!Number.isFinite(a) || !Number.isFinite(p)) return false;
    const limit = normalizeAlertPct(threshold);
    if (p === 0) return a !== 0;
    return Math.abs((a - p) / Math.abs(p) * 100) > limit;
}

function kyivYmd(date) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Kyiv',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(date);
    const pick = (type) => parts.find((part) => part.type === type).value;
    return pick('year') + '-' + pick('month') + '-' + pick('day');
}

function shiftYmd(ymd, days) {
    const [year, month, day] = String(ymd).split('-').map(Number);
    const utc = new Date(Date.UTC(year, month - 1, day));
    utc.setUTCDate(utc.getUTCDate() + days);
    const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(utc.getUTCDate()).padStart(2, '0');
    return utc.getUTCFullYear() + '-' + mm + '-' + dd;
}

function weekdayMonday1(ymd) {
    const [year, month, day] = String(ymd).split('-').map(Number);
    const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return dow === 0 ? 7 : dow;
}

// Previous Monday–Sunday in Europe/Kyiv. Monday morning still reports the week that just ended.
export function previousWeekRange(now = new Date()) {
    const today = kyivYmd(now instanceof Date ? now : new Date(now));
    const thisMonday = shiftYmd(today, -(weekdayMonday1(today) - 1));
    const start = shiftYmd(thisMonday, -7);
    return { start, end: shiftYmd(start, 6) };
}

export function formatUah(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    const text = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 }).format(Math.round(n));
    return text.replace(/[\u00a0\u202f]/g, ' ') + ' грн'; // i18n-keep: канон: formatUah — гривня в звіті uk вербатим (en бере i18n.money)
}

function formatDay(ymd) {
    const match = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return '—';
    return match[3] + '.' + match[2] + '.' + match[1];
}

function formatPct(value) {
    if (!Number.isFinite(value)) return '';
    const rounded = Math.round(value);
    const sign = rounded > 0 ? '+' : '';
    return sign + String(rounded).replace('-', '−') + '%';
}

function oneLine(value) {
    return String(value || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function finite(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function routeLabel(trip, i18n) {
    const from = oneLine(trip.routeFrom);
    const to = oneLine(trip.routeTo);
    if (from && to) return from + ' → ' + to;
    return oneLine(trip.name) || i18n.t('srv.mail.weekly.trip_fallback', 'Рейс');
}

function normalizeTrip(trip, i18n) {
    const actual = trip.actualProfit == null || trip.actualProfit === '' ? null : finite(trip.actualProfit);
    return {
        tripDate: String(trip.tripDate || '').slice(0, 10),
        route: routeLabel(trip, i18n),
        client: oneLine(trip.clientName),
        status: STATUSES.includes(trip.status) ? trip.status : 'draft',
        revenue: finite(trip.revenue),
        profit: finite(trip.profit),
        actualProfit: actual
    };
}

function factNote(trip, threshold, i18n) {
    if (trip.actualProfit == null) return i18n.t('srv.mail.weekly.fact_none', 'факт —');
    let note = i18n.t('srv.mail.weekly.fact_value', 'факт {value}', { value: i18n.money(trip.actualProfit) });
    const pct = factDeltaPct(trip.actualProfit, trip.profit);
    if (pct != null) note += ' (' + formatPct(pct) + ')';
    else if (trip.profit === 0) note += ' ' + i18n.t('srv.mail.weekly.plan_zero', '(план 0)');
    if (factIsAlert(trip.actualProfit, trip.profit, threshold)) note += ', ' + i18n.t('srv.mail.weekly.deviation_flag', 'відхилення');
    return note;
}

function tripLine(trip, threshold, i18n) {
    const bits = [
        formatDay(trip.tripDate),
        trip.route,
        trip.client,
        statusLabel(i18n, trip.status),
        i18n.t('srv.mail.weekly.plan_value', 'план {value}', { value: i18n.money(trip.profit) }),
        factNote(trip, threshold, i18n)
    ].filter(Boolean);
    return bits.join(' · ');
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function renderHtml(orgName, periodStart, periodEnd, summary, lines, threshold, i18n) {
    const items = lines.map((line) => '<li>' + escapeHtml(line) + '</li>').join('');
    const empty = summary.tripCount
        ? '<ul>' + items + '</ul>'
        : '<p>' + escapeHtml(i18n.t('srv.mail.weekly.no_trips', 'За цей тиждень збережених рейсів немає.')) + '</p>';
    return '<div style="font-family:sans-serif;font-size:14px;line-height:1.45;color:#14221f">' +
        '<p><b>' + escapeHtml(i18n.t('srv.mail.weekly.title', 'TRIP-CONTROL · тижневий звіт')) + '</b><br>' +
        escapeHtml(oneLine(orgName) || i18n.t('srv.mail.weekly.company_fallback', 'Компанія')) + '<br>' +
        escapeHtml(formatDay(periodStart) + '–' + formatDay(periodEnd)) +
        ' ' + escapeHtml(i18n.t('srv.mail.weekly.period_note', '(понеділок–неділя, Київ)')) + '</p>' +
        '<p>' + escapeHtml(i18n.t('srv.mail.weekly.trips_count', 'Рейсів: {n}', { n: summary.tripCount })) + '<br>' +
        escapeHtml(i18n.t('srv.mail.weekly.plan_line', 'План: дохід {revenue}, прибуток {profit}', { revenue: i18n.money(summary.plannedRevenue), profit: i18n.money(summary.plannedProfit) })) + '<br>' +
        escapeHtml(i18n.t('srv.mail.weekly.fact_line', 'Факт внесено: {count}. Фактичний прибуток: {profit}', { count: summary.factCount, profit: summary.factCount ? i18n.money(summary.actualProfit) : '—' })) + '<br>' +
        escapeHtml(i18n.t('srv.mail.weekly.deviation_line', 'Відхилення понад {pct}%: {n}', { pct: threshold, n: summary.alertCount })) + '</p>' +
        empty +
        '<p>' + escapeHtml(i18n.t('srv.mail.weekly.footer', 'Звіт зібрано зі збереженої історії. Рейси заново не перераховувались.')) + '</p></div>';
}

export function buildWeeklyReport({ orgName, periodStart, periodEnd, trips, alertPct, i18n: injected } = {}) {
    const i18n = injected || UK_I18N;
    const threshold = normalizeAlertPct(alertPct);
    const rows = (Array.isArray(trips) ? trips : [])
        .map((trip) => normalizeTrip(trip, i18n))
        .sort((a, b) => (a.tripDate + a.route).localeCompare(b.tripDate + b.route));
    // Скасовані заявки лишаються в переліку зі статусом «Скасовано», але не входять у кількість і суми.
    const counted = rows.filter((trip) => trip.status !== 'cancelled');
    const summary = {
        tripCount: counted.length,
        plannedRevenue: 0,
        plannedProfit: 0,
        factCount: 0,
        actualProfit: 0,
        alertCount: 0
    };
    counted.forEach((trip) => {
        if (trip.revenue != null) summary.plannedRevenue += trip.revenue;
        if (trip.profit != null) summary.plannedProfit += trip.profit;
        if (trip.actualProfit != null) {
            summary.factCount += 1;
            summary.actualProfit += trip.actualProfit;
            if (factIsAlert(trip.actualProfit, trip.profit, threshold)) summary.alertCount += 1;
        }
    });
    const listed = rows.slice(0, LIST_LIMIT);
    const lines = listed.map((trip) => tripLine(trip, threshold, i18n));
    const hidden = rows.length - listed.length;
    const range = formatDay(periodStart) + '–' + formatDay(periodEnd);
    const header = [
        i18n.t('srv.mail.weekly.title', 'TRIP-CONTROL · тижневий звіт'),
        i18n.t('srv.mail.weekly.company_line', 'Компанія: {name}', { name: oneLine(orgName) || i18n.t('srv.mail.weekly.company_fallback', 'Компанія') }),
        i18n.t('srv.mail.weekly.period_line', 'Період: {range} (понеділок–неділя, Київ)', { range }),
        '',
        i18n.t('srv.mail.weekly.trips_count', 'Рейсів: {n}', { n: summary.tripCount }),
        i18n.t('srv.mail.weekly.plan_line', 'План: дохід {revenue}, прибуток {profit}', { revenue: i18n.money(summary.plannedRevenue), profit: i18n.money(summary.plannedProfit) }),
        i18n.t('srv.mail.weekly.fact_line', 'Факт внесено: {count}. Фактичний прибуток: {profit}', { count: summary.factCount, profit: summary.factCount ? i18n.money(summary.actualProfit) : '—' }),
        i18n.t('srv.mail.weekly.deviation_line', 'Відхилення понад {pct}%: {n}', { pct: threshold, n: summary.alertCount }),
        '',
        i18n.t('srv.mail.weekly.trips_heading', 'Рейси')
    ];
    if (!rows.length) header.push(i18n.t('srv.mail.weekly.no_trips', 'За цей тиждень збережених рейсів немає.'));
    const moreLine = i18n.plural('srv.mail.weekly.more_trips', hidden, { one: 'І ще {n} рейс.', few: 'І ще {n} рейси.', many: 'І ще {n} рейсів.', other: 'І ще {n} рейсів.' });
    const text = header.concat(lines).concat(hidden ? [moreLine] : []
    ).concat(['', i18n.t('srv.mail.weekly.footer', 'Звіт зібрано зі збереженої історії. Рейси заново не перераховувались.')]).join('\n');
    const subject = oneLine(i18n.t('srv.mail.weekly.subject', 'TRIP-CONTROL: тиждень {range}', { range })).slice(0, 180);
    return {
        subject,
        text,
        html: renderHtml(orgName, periodStart, periodEnd, summary, lines.concat(hidden ? [moreLine] : []), threshold, i18n),
        summary,
        period: { start: periodStart, end: periodEnd },
        alertPct: threshold
    };
}

export function mailProvider(env) {
    const source = env || (typeof process !== 'undefined' ? process.env : {});
    const apiKey = String(source.RESEND_API_KEY || '').trim();
    const from = String(source.REPORT_FROM_EMAIL || '').trim();
    if (!apiKey || !validFrom(from)) return null;
    return { apiKey, from };
}

export function cronAuthorized(header, secret) {
    const expected = String(secret || '');
    const value = String(header || '');
    const got = value.startsWith('Bearer ') ? value.slice('Bearer '.length) : '';
    if (!expected || got.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i += 1) {
        diff |= expected.charCodeAt(i) ^ got.charCodeAt(i);
    }
    return diff === 0;
}

export async function deliverReport(message, options = {}) {
    // i18n-uk-source:start внутрішні помилки пошти (error.code): користувач бачить текст за кодом у api/weekly-report.js
    const provider = mailProvider(options.env);
    if (!provider) {
        const error = new Error('Пошта для звітів не налаштована.');
        error.code = 'REPORT_MAIL_UNCONFIGURED';
        throw error;
    }
    const to = String(message && message.to || '').trim();
    if (!validEmail(to) || /[\r\n]/.test(to)) {
        const error = new Error('Немає адреси для звіту.');
        error.code = 'NO_RECIPIENT';
        throw error;
    }
    if (typeof options.fetch !== 'function') {
        const error = new Error('Пошта для звітів не налаштована.');
        error.code = 'REPORT_MAIL_UNCONFIGURED';
        throw error;
    }
    const response = await options.fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            Authorization: 'Bearer ' + provider.apiKey,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            from: provider.from,
            to: [to],
            subject: oneLine(message.subject).slice(0, 180),
            text: String(message.text || ''),
            html: String(message.html || '')
        })
    });
    if (!response.ok) {
        const error = new Error('Пошта не прийняла лист.'); // srv.err.report.mail_failed
    // i18n-uk-source:end
        error.code = 'REPORT_MAIL_FAILED';
        error.status = response.status;
        throw error;
    }
    if (typeof response.json === 'function') return response.json().catch(() => ({}));
    return {};
}
