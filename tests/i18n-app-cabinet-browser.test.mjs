// Браузер (?preview=1): кабінет, білінг, команда, автопарк, сповіщення англійською на 390 / 1024 / 1366 / 1920 (light і dark):
// без горизонтального скролу й обрізаних кнопок, без кирилиці у видимому тексті (крім даних фікстур); зміна мови при відкритому кабінеті
// не стирає незбережені поля, активну вкладку, відкриту картку авто та стан підтвердження.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());
const SIZES = [[390, 844], [1024, 768], [1366, 768], [1920, 1080]];
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
// Дозволене українське: юридичні документи (назви лишаються українськими), дані фікстур, значення option, що йдуть у БД.
const ALLOWED = /^$/;

async function withApp(t, fn) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = new URL(req.url, 'http://x').pathname;
        if (p === '/') p = '/index.html';
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        res.end(f.endsWith('index.html') ? localizeHtml(readFileSync(f, 'utf8')) : readFileSync(f));
    });
    const contexts = [];
    const open = async (w, h, { lang = null, theme = 'light' } = {}) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, locale: 'uk-UA' });
        contexts.push(ctx);
        await ctx.addInitScript(([l, th]) => { try { if (l) localStorage.setItem('tc_lang', l); localStorage.setItem('tc_theme', th); } catch (e) { /* приватний режим */ } }, [lang, theme]);
        const p = await ctx.newPage();
        await fixture.goto(p, origin + '/?preview=1', { waitUntil: 'load' });
        await p.waitForFunction(() => typeof openCabinet === 'function' && document.getElementById('tc-user-menu') && typeof renderTeamPanel === 'function');
        return p;
    };
    try { await fn(open); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}
const settled = (p, lang) => p.waitForFunction((l) => document.documentElement.lang === l && !document.documentElement.classList.contains('i18n-loading'), lang);

// Відкриває кабінет директора в режимі команди з фікстурами (команда, сповіщення, автопарк).
const prepare = (p) => p.evaluate(async () => {
    currentOrgRole = 'owner';
    currentWorkMode = 'team';
    isKP = () => false;
    resetCabinet();
    teamState = {
        seats: { used: 1, limit: 3 }, active_owner_count: 1, logists_see_all: true, approval_mode: 'owner_only',
        members: [{ id: 'u1', email: 'director@example.com', org_role: 'owner', member_status: 'active', last_sign_in_at: '2026-12-01T10:00:00Z' },
            { id: 'u2', email: 'dispatcher@example.com', org_role: 'logist', member_status: 'active', last_sign_in_at: null, permissions: { fleet: true, accept: false } }],
        invites: [{ id: 'i1', email: 'new@example.com', org_role: 'logist', expires_at: new Date(Date.now() + 5 * 3600 * 1000).toISOString(), created_at: new Date().toISOString(), invite_url: 'https://example.com/i1' }]
    };
    openCabinet();
    notesState = { loaded: true, unread: 1, items: [
        { id: 'n1', kind: 'approval_decided', created_at: '2026-12-01T10:00:00Z', actor_email: 'director@example.com', meta: { decision: 'rejected', registry_no: '12', name: 'Kyiv - Lviv', reason: 'Too low' }, ref_kind: 'calculation', read_at: null },
        { id: 'n2', kind: 'trial_day5', created_at: '2026-12-01T10:00:00Z', meta: { days_left: 2 }, read_at: '2026-12-02T10:00:00Z' }
    ] };
    // openCabinet() у режимі команди запитує loadTeamState: без сервера він пише помилку в список, тож чекаємо й малюємо ще раз.
    await new Promise((r) => setTimeout(r, 400));
    renderNotifications();
    renderTeamPanel();
    renderFleetDocs();
});
const tabIds = (p) => p.evaluate(() => [...document.querySelectorAll('#cabinet-screen .cab-tab')].map((b) => b.dataset.tab));
const visibleCyrillic = (p, rootSel) => p.evaluate(([sel, cyr]) => {
    const re = new RegExp(cyr);
    const out = [];
    const root = document.querySelector(sel);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
        const t = n.textContent.trim();
        const el = n.parentElement;
        if (!t || !re.test(t) || el.closest('script,style,option,.tc-lang-list')) continue;
        if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue; // схований
        out.push(t);
    }
    return out;
}, [rootSel, CYR.source]);
const layout = (p) => p.evaluate(() => {
    const bad = [];
    document.querySelectorAll('#cabinet-screen button, #tc-billing-modal button').forEach((b) => {
        if (!b.offsetParent) return;
        const r = b.getBoundingClientRect();
        if (r.width === 0) return;
        if (r.right > innerWidth + 1 || r.left < -1) bad.push((b.id || b.className || b.textContent).toString().slice(0, 40) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
        if (r.width > innerWidth * 0.95 && innerWidth > 500) bad.push('розтягнута: ' + (b.id || b.className));
        if (b.scrollWidth > b.clientWidth + 2) bad.push('обрізаний: ' + b.textContent.trim().slice(0, 30));
    });
    const cab = document.getElementById('cabinet-screen');
    return { over: document.documentElement.scrollWidth - innerWidth, cabOver: cab.scrollWidth - cab.clientWidth, bad };
});

test('браузер: кабінет англійською на 390 / 1024 / 1366 / 1920 (light і dark): усі вкладки, команда, автопарк, сповіщення — без скролу вбік, обрізаних кнопок і кирилиці', async (t) => {
    await withApp(t, async (open) => {
        for (const [w, h] of SIZES) {
            for (const theme of ['light', 'dark']) {
                const p = await open(w, h, { lang: 'en', theme });
                await settled(p, 'en');
                await prepare(p);
                await p.waitForTimeout(250);
                const label = w + ' ' + theme;
                const tabs = await tabIds(p);
                assert.ok(tabs.length >= 4, 'вкладки кабінету ' + label + ': ' + tabs);
                for (const id of tabs) {
                    await p.evaluate((x) => switchCabTab(x), id);
                    await p.waitForTimeout(80);
                    const m = await layout(p);
                    assert.ok(m.over <= 0, 'без горизонтального скролу ' + label + ' ' + id);
                    assert.ok(m.cabOver <= 1, 'кабінет без горизонтального скролу ' + label + ' ' + id);
                    assert.deepEqual(m.bad, [], 'кнопки не обрізані й не розтягнуті ' + label + ' ' + id);
                    const left = (await visibleCyrillic(p, '#cabinet-screen')).filter((x) => !ALLOWED.test(x));
                    assert.deepEqual(left, [], 'кирилиця у видимому тексті ' + label + ' ' + id);
                }
                await p.context().close();
            }
        }
    });
});

test('браузер: модалка білінгу англійською на 390 / 1024 / 1366 / 1920: суми в UAH, без обрізання й кирилиці', async (t) => {
    await withApp(t, async (open) => {
        for (const [w, h] of SIZES) {
            const p = await open(w, h, { lang: 'en' });
            await settled(p, 'en');
            await p.evaluate(async () => { currentOrgRole = 'owner'; isKP = () => false; billingEnabled = true; await openBillingModal(); });
            await p.waitForTimeout(250);
            const m = await layout(p);
            assert.ok(m.over <= 0, 'без горизонтального скролу ' + w);
            assert.deepEqual(m.bad, [], 'кнопки модалки ' + w);
            const text = await p.evaluate(() => document.getElementById('tc-billing-modal').innerText);
            assert.match(text, /Plan and payment/);
            assert.match(text, /UAH/);
            const left = (await visibleCyrillic(p, '#tc-billing-modal')).filter((x) => !ALLOWED.test(x));
            assert.deepEqual(left, [], 'кирилиця в модалці білінгу ' + w);
            await p.context().close();
        }
    });
});

test('браузер: зміна мови при відкритому кабінеті не стирає незбережені правки, активну вкладку, відкриту картку авто й стан підтвердження', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await prepare(p);
        await p.evaluate(() => {
            document.getElementById('cab-name').value = 'Draft Co';
            document.getElementById('team-invite-email').value = 'typed@example.com';
            const id = fleetVehicles[0].id;
            setFleetCardOpen(id, true);
            renderFleetDocs();
            document.querySelector('#fleet-card-' + id + ' [data-norm="make_model"]').value = 'Typed make';
            switchCabTab('costs');
            document.getElementById('cab-toCost').value = '1234';
            // стан підтвердження видалення авто й відключення учасника
            fleetDeleteId = id;
            renderFleetDocs();
            document.querySelector('#fleet-card-' + id + ' [data-norm="make_model"]').value = 'Typed make';
            const disable = document.querySelector('#team-members-list button.bad[onclick^="disableTeamMember"]');
            if (disable) { disable.dataset.confirm = '1'; disable.textContent = TcI18n.t('app.team.confirm_disabling', 'Підтвердити відключення'); }
        });
        const before = await p.evaluate(() => ({ tab: document.getElementById('cabinet-screen').dataset.cabTab }));
        assert.equal(before.tab, 'costs');
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        await p.waitForTimeout(300);
        const after = await p.evaluate(() => {
            const id = fleetVehicles[0].id;
            const del = document.querySelector('#fleet-card-' + id + ' button.is-danger');
            const disable = document.querySelector('#team-members-list button.bad[onclick^="disableTeamMember"]');
            return {
                name: document.getElementById('cab-name').value,
                email: document.getElementById('team-invite-email').value,
                make: document.querySelector('#fleet-card-' + id + ' [data-norm="make_model"]').value,
                cost: document.getElementById('cab-toCost').value,
                tab: document.getElementById('cabinet-screen').dataset.cabTab,
                body: !document.querySelector('#fleet-body-' + id).hidden,
                del: del && del.textContent,
                disable: disable && disable.textContent,
                title: document.querySelector('#cabinet-screen .cab-sub').textContent,
                saveBtn: document.getElementById('cab-save-btn').textContent
            };
        });
        assert.equal(after.name, 'Draft Co');
        assert.equal(after.email, 'typed@example.com');
        assert.equal(after.make, 'Typed make');
        assert.equal(after.cost, '1234');
        assert.equal(after.tab, 'costs');
        assert.equal(after.body, true, 'картка авто лишилась відкритою');
        assert.equal(after.del, 'Confirm', 'підтвердження видалення збережене');
        assert.equal(after.disable, 'Confirm disabling', 'підтвердження відключення збережене');
        assert.equal(after.title, 'Account');
        assert.equal(after.saveBtn, 'Save');
    });
});

test('браузер: небезпечні параметри в команді, сповіщеннях і автопарку не стають тегами (email, назва заявки, номер авто)', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768, { lang: 'en' });
        await settled(p, 'en');
        await prepare(p);
        const evil = '<img src=x onerror=window.__pwned=1>';
        await p.evaluate((x) => {
            teamState.members[1].email = x;
            teamState.invites[0].email = x;
            renderTeamPanel();
            notesState.items[0].meta.name = x;
            notesState.items[0].actor_email = x;
            renderNotifications();
            fleetVehicles[0].label = x;
            fleetVehicles[0].make_model = x;
            renderFleetDocs();
        }, evil);
        await p.waitForTimeout(150);
        const found = await p.evaluate(() => ({ pwned: window.__pwned === 1, img: document.querySelectorAll('#team-members-list img, #cab-notes-list img, #fleet-list img').length }));
        assert.equal(found.pwned, false);
        assert.equal(found.img, 0);
        const aria = await p.evaluate(() => [...document.querySelectorAll('#team-members-list [aria-label]')].map((e) => e.getAttribute('aria-label')).join('|'));
        assert.match(aria, /Role of <img src=x onerror=window\.__pwned=1>|Role of &lt;img/);
    });
});
