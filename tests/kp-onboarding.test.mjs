// Відвал нового користувача Контроль+: лист підтвердження веде в застосунок, повторний лист, кінець тріалу в Android TWA без слів про оплату,
// заявка через POST /api/kp-lead, нейтральні відмови сервера й листи про тріал для КП-компаній.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { isKpRequest, KP_TRIAL_EXPIRED_TEXT } from '../lib/kp-request.js';
import { buildTrialEmail } from '../lib/billing/mail.js';
import { createBillingHandler } from '../lib/billing/service.js';
import { baseEnv, fakeNet, memoryStore, NOW, ORG, request, response, DAY } from './billing-fakes.mjs';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const PAY_WORDS = /оплат|оплач|підписк|передплат|тариф|₴|грн\s*\/\s*міс|payment|subscription/i;

test('сервер: запит із Контроль+ розпізнається за заголовком, адресою app.* або реєстрацією; текст без оплати', () => {
    assert.equal(isKpRequest({ headers: { 'x-tc-app': 'kp' } }), true);
    assert.equal(isKpRequest({ headers: { origin: 'https://app.trip-control.com' } }), true);
    assert.equal(isKpRequest({ headers: {} }, { user_metadata: { signup_app: 'kp' } }), true);
    assert.equal(isKpRequest({ headers: { origin: 'https://trip-control.com' } }, { user_metadata: {} }), false);
    assert.equal(KP_TRIAL_EXPIRED_TEXT, 'Пробний період завершено — доступ лише для перегляду.');
    assert.doesNotMatch(KP_TRIAL_EXPIRED_TEXT, PAY_WORDS);
});

test('лист про тріал для КП: без цін, оплати карткою й посилань на оплату', () => {
    for (const day of [5, 7]) {
        const mail = buildTrialEmail({ day, daysLeft: day === 5 ? 3 : 1, baseUrl: 'https://trip-control.com', orgName: 'ТОВ', kp: true });
        const all = mail.subject + mail.text + mail.html;
        assert.doesNotMatch(all, /грн|₴|billing=pay|payment-refund|[Оо]плат/);
        assert.match(all, /Замовити договір/);
    }
});

test('cron: компанія на plan = company, зареєстрована через Контроль+, отримує договірний лист', async () => {
    const clock = { now: NOW };
    const net = fakeNet({});
    const store = memoryStore(clock);
    store.signedUpViaKp = async (orgId) => orgId === ORG;
    store.db.subs[ORG] = { org_id: ORG, paid_until: null, trial_ends_at: new Date(NOW + 2 * DAY).toISOString(), trial_notified_d5: null, trial_notified_d7: null };
    const handler = createBillingHandler({ store, fetch: net.fetch, env: baseEnv(), now: () => clock.now });
    await handler(request('GET', 'cron', { headers: { authorization: 'Bearer cron-test-secret' } }), response());
    const mails = net.calls.filter((c) => c.url === 'https://api.resend.com/emails').map((c) => JSON.parse(c.body));
    assert.ok(mails.length > 0);
    for (const mail of mails) assert.doesNotMatch(mail.text + mail.html, /грн|billing=pay|payment-refund/);
});

// ---------- браузер ----------

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const fixture = createBrowserFixture();
const leads = [];
before(() => fixture.warmUp());
after(() => fixture.close());

function serve(req, res) {
    if (handleFakeConfig(req, res)) return;
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/kp-lead') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', () => { leads.push(JSON.parse(body)); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); });
        return;
    }
    const file = join(root, url.pathname);
    if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const ext = extname(file);
    res.writeHead(200, { 'content-type': (TYPES[ext] || 'text/html') + '; charset=utf-8' });
    if (ext !== '.html') { res.end(readFileSync(file)); return; }
    let html = localizeHtml(readFileSync(file, 'utf8'));
    const attrs = (url.searchParams.get('kp') ? ' data-app="kp"' : '') + (url.searchParams.get('twa') ? ' data-android-app="1"' : '');
    res.end(html.replace('<html lang="uk">', '<html lang="uk"' + attrs + '>'));
}

async function withPage(t, query, fn, width = 390) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', serve);
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    try {
        await fixture.goto(page, origin + '/index.html?theme=light' + query);
        await page.waitForFunction(() => typeof window.resendConfirmation === 'function' && window.TcI18n);
        await page.waitForTimeout(300);
        await fn(page, origin);
    } finally {
        await page.close();
    }
}

// Підміна клієнта Supabase у сторінці: фіксує виклики signUp / signIn / resend.
const stubAuth = () => {
    window.__calls = { signUp: [], resend: [] };
    window.__resendError = null;
    const auth = window.eval('supabaseClient').auth;
    auth.signUp = async (args) => { window.__calls.signUp.push(args); return { data: { user: { id: 'u1', identities: [{}] }, session: null }, error: null }; };
    auth.signInWithPassword = async () => ({ error: { message: 'Email not confirmed', code: 'email_not_confirmed' } });
    auth.resend = async (args) => { window.__calls.resend.push(args); return { error: window.__resendError }; };
};

async function fillSignup(page) {
    await page.evaluate(() => {
        document.getElementById('auth-screen').style.display = 'flex';
        document.documentElement.setAttribute('data-entry', 'app');
        window.showSignupMode();
        const set = (id, v) => { document.getElementById(id).value = v; };
        set('auth-email', 'new@example.com');
        set('auth-password', 'abcdef12345');
        set('auth-password2', 'abcdef12345');
        set('auth-company', 'ТОВ Тест');
        document.querySelector('input[name="work-mode"][value="solo"]').checked = true;
        document.getElementById('auth-consent').checked = true;
    });
}

for (const kp of [false, true]) {
    test('реєстрація власника' + (kp ? ' (Контроль+)' : '') + ': emailRedirectTo = origin; потім «Надіслати лист ще раз» із таймером', async (t) => {
        await withPage(t, kp ? '&kp=1' : '', async (page, origin) => {
            await page.evaluate(stubAuth);
            await fillSignup(page);
            await page.evaluate(() => window.handleAuth('signup'));
            const [signUp] = await page.evaluate(() => window.__calls.signUp);
            assert.equal(signUp.options.emailRedirectTo, origin + '/');
            assert.equal(signUp.options.data.signup_app, kp ? 'kp' : undefined);
            const btn = page.locator('#auth-resend-btn');
            assert.equal(await btn.isVisible(), true);
            assert.equal(await btn.isDisabled(), true);
            assert.match(await btn.textContent(), /\((60|59) с\)/);
            assert.ok((await btn.boundingBox()).width < 320, 'content-sized button');
        });
    });
}

test('вхід із непідтвердженим email: resend з тим самим redirect, статус, таймер і ліміт людською мовою', async (t) => {
    await withPage(t, '&kp=1', async (page, origin) => {
        await page.evaluate(stubAuth);
        await page.evaluate(async () => {
            document.getElementById('auth-screen').style.display = 'flex';
            document.documentElement.setAttribute('data-entry', 'app');
            document.getElementById('auth-email').value = 'new@example.com';
            document.getElementById('auth-password').value = 'abcdef12345';
            await window.handleAuth('login');
        });
        const btn = page.locator('#auth-resend-btn');
        assert.equal(await btn.isDisabled(), false);
        await btn.click();
        const [call] = await page.evaluate(() => window.__calls.resend);
        assert.deepEqual(call, { type: 'signup', email: 'new@example.com', options: { emailRedirectTo: origin + '/' } });
        assert.match(await page.textContent('#auth-resend-status'), /Лист надіслано на new@example\.com/);
        assert.equal(await btn.isDisabled(), true);
        // Повторний виклик під час таймера нічого не надсилає.
        await page.evaluate(() => window.resendConfirmation());
        assert.equal(await page.evaluate(() => window.__calls.resend.length), 1);
        // Після таймера — ліміт Supabase.
        await page.evaluate(() => {
            window.__resendError = { message: 'email rate limit exceeded', code: 'over_email_send_rate_limit', status: 429 };
            window.eval('resendReadyAt = 0');
            window.paintResend();
        });
        await btn.click();
        const status = await page.textContent('#auth-resend-status');
        assert.match(status, /надто часто/);
        assert.doesNotMatch(status, /rate limit/i);
    });
});

for (const width of [390, 1024, 1366, 1920]) {
    test('Android TWA після тріалу (' + width + '): без слів про оплату, «Залишити заявку» і форма шле POST /api/kp-lead', async (t) => {
        await withPage(t, '&preview=1&kp=1&twa=1', async (page) => {
            await page.evaluate(() => {
                window.eval('billingTrialEndsAt = new Date(Date.now() - 86400000).toISOString(); billingOrgReadOnly = true; billingManualAccess = false; currentOrgRole = "owner"');
                document.body.classList.add('demo-mode');
                window.syncBillingBanner();
            });
            const banner = page.locator('#billing-banner');
            assert.equal(await banner.isVisible(), true);
            assert.match(await banner.textContent(), /Пробний період завершено\. Дані збережені й доступні для перегляду\./);
            assert.equal(await page.locator('#billing-banner-btn').textContent(), 'Залишити заявку');
            // Видимий текст без поля «Тариф» самого калькулятора (це ставка за перевезення, а не тариф сервісу).
            const visible = await page.evaluate(() => {
                const hidden = ['tc-op', 'tc-kpi-bar'].map((id) => document.getElementById(id)).filter(Boolean);
                hidden.forEach((el) => { el.style.display = 'none'; });
                const text = document.body.innerText;
                hidden.forEach((el) => { el.style.display = ''; });
                return text;
            });
            assert.doesNotMatch(visible, PAY_WORDS);
            const demoOnly = await page.evaluate(() => [...document.querySelectorAll('.demo-only')].map((el) => el.textContent).join(' '));
            assert.doesNotMatch(demoOnly, /[Оо]плат|[Пп]ідписк/);

            leads.length = 0;
            await page.click('#billing-banner-btn');
            const form = page.locator('#tc-lead-form');
            assert.equal(await form.isVisible(), true);
            assert.doesNotMatch(await page.locator('#tc-lead-modal').innerText(), PAY_WORDS);
            await page.fill('#tc-lead-form [name="name"]', 'Іван');
            await page.fill('#tc-lead-form [name="phone"]', '+380501112233');
            await page.fill('#tc-lead-form [name="company"]', 'ТОВ Тест');
            await page.check('#tc-lead-form [name="consent"]');
            await page.click('#tc-lead-form [type="submit"]');
            await page.waitForFunction(() => document.getElementById('tc-lead-status').textContent === 'Заявку надіслано');
            assert.equal(leads.length, 1);
            assert.deepEqual([leads[0].name, leads[0].phone, leads[0].company, leads[0].consent], ['Іван', '+380501112233', 'ТОВ Тест', true]);
        }, width);
    });
}
