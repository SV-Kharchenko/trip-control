import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { stripAllI18n } from './helpers/i18n-strip.mjs';

const html = stripAllI18n(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));

function sliceBetween(source, startMark, endMark) {
    const start = source.indexOf(startMark);
    const end = source.indexOf(endMark, start + startMark.length);
    assert.ok(start !== -1 && end !== -1, startMark + ' … ' + endMark);
    return source.slice(start, end);
}

test('owner role label in the UI is Директор', () => {
    const fn = sliceBetween(html, 'function roleLabel(role)', 'const UI_VIEW_KEY');
    assert.match(fn, /Директор/);
    assert.equal(fn.includes('Власник'), false);
    assert.match(html, /Директор — окремо/);
    assert.equal(html.includes('Власник — окремо'), false);
    assert.match(html, /доступне директору/);
});

test('header keeps live rates and moves actions into the avatar menu', () => {
    const top = sliceBetween(html, 'class="tc-topbar"', 'id="demo-banner"');
    assert.match(top, /id="studio-nav-calc"/);
    assert.match(top, /id="studio-nav-overview"/);
    assert.equal(top.includes('id="studio-nav-company"'), false);
    assert.equal(top.includes('>Компанія<'), false);
    assert.match(top, /id="rate-usd"/);
    assert.match(top, /id="rate-eur"/);
    assert.match(top, /id="conv-amount"/);
    assert.match(top, /onclick="cycleTheme\(\)"/);
    assert.match(top, /id="theme-label"/);
    assert.match(top, /id="tc-view-switch"/);
    assert.match(top, /Директор/);
    assert.match(top, /Логіст/);
    assert.match(top, /id="tc-avatar-btn"/);
    assert.match(top, /aria-haspopup="menu"/);
    assert.match(top, /aria-controls="tc-user-menu"/);
    assert.match(top, /id="tc-user-menu"/);
    assert.match(top, /Особистий кабінет/);
    // «Компанія і реквізити» і «Команда» переїхали у вкладки єдиного кабінету (tests/director-cabinet-ui.test.mjs).
    assert.equal(top.includes('Компанія і реквізити'), false);
    assert.equal(top.includes('id="tc-menu-team"'), false);
    assert.match(top, /id="tc-menu-unread"/);
    assert.doesNotMatch(top, /menuGo\('fleet'\)/, 'Автопарк лише в лівому меню кабінету Контроль+');
    assert.doesNotMatch(top, />Автопарк</);
    assert.doesNotMatch(top, /menuGo\('company'\)/, 'Реквізити — вкладка єдиного кабінету, окремого пункту меню немає');
    assert.match(top, /Заявки і шаблони/);
    assert.doesNotMatch(top, /Значення за замовчуванням/, 'сторінку прибрано з меню профілю');
    assert.match(top, /id="admin-crm-btn"/);
    assert.match(top, /Клієнтська база/);
    assert.match(top, /Довідка і підтримка/);
    assert.match(top, /onclick="menuGo\('logout'\)"/);
    assert.match(top, /href="\/offer"/);
    assert.match(top, /href="\/privacy"/);
    assert.match(top, /class="tc-logo-trip"/);
    assert.equal(top.includes('tc-action-btn'), false);
    assert.equal(top.includes('logo-compass'), false);
    assert.equal(top.includes('openAdminCrm()'), false);
    const auth = sliceBetween(html, 'id="auth-screen"', 'id="auth-form"');
    assert.match(auth, /class="tc-logo-trip"/);
    assert.equal(auth.includes('logo-compass'), false);
});

test('nothing looks up the removed header Company button', () => {
    assert.equal(html.includes('studio-nav-company'), false);
    const sync = sliceBetween(html, 'function syncCompanyNav(on)', "document.addEventListener('click'");
    assert.match(sync, /calcBtn\.classList\.remove\('on'\)/);
    assert.match(sync, /overBtn\.classList\.remove\('on'\)/);
    const theme = sliceBetween(html, 'function applyTheme(next)', "localStorage.setItem('tc_theme', next)");
    assert.match(theme, /if \(body\.getAttribute\('data-studio-view'\) !== 'overview'\) \{/);
});

test('view switch is display-only and does not rewrite the org role', () => {
    const fn = sliceBetween(html, 'function setUiView(view)', 'function menuItems()');
    assert.match(html, /const UI_VIEW_KEY = 'tc_ui_view'/);
    assert.match(fn, /localStorage\.setItem\(UI_VIEW_KEY, uiView\)/);
    assert.match(fn, /currentOrgRole !== 'owner'/);
    assert.equal(fn.includes('currentOrgRole ='), false);
    assert.equal(fn.includes('teamApi'), false);
    assert.match(html, /body:not\(\.org-owner\) #tc-view-switch \{ display: none !important; \}/);
    assert.match(html, /body\.view-logist #studio-nav-overview \{ display: none; \}/);
    assert.equal(html.includes('#tc-menu-team'), false, 'пункт меню «Команда» прибрано');
    assert.match(html, /body:not\(\.org-owner\) \.tc-menu-badge \{ display: none !important; \}/);
});

test('avatar menu closes from Escape and an outside click, and does not calculate', () => {
    const menu = sliceBetween(html, 'function menuGo(action)', 'function openCabinetTab(');
    assert.equal(menu.includes('calculate('), false);
    assert.match(menu, /action === 'help'\) openHelpModal\(\)/);
    assert.equal(menu.includes('mailto:support@trip-control.com'), false);
    assert.match(menu, /openCabinetTab\('requisites'\)/);
    assert.match(menu, /switchCabTab\('docs'\)/);
    assert.doesNotMatch(menu, /switchCabTab\('costs'\)|'defaults'/);
    assert.match(menu, /setStudioView\('history'\)/);
    assert.equal(menu.includes("switchCabTab('s0')"), false);
    assert.match(menu, /openAdminCrm\(\)/);
    assert.match(menu, /handleLogout\(\)/);
    assert.match(html, /event\.key === 'Escape'/);
    assert.match(html, /event\.key === 'ArrowDown'/);
    assert.match(html, /event\.key === 'ArrowUp'/);
    assert.match(html, /if \(menu\.contains\(event\.target\)\) return;/);
    assert.match(html, /#admin-crm-btn \{ display: none; \}/);
    assert.match(html, /body\.is-admin #admin-crm-btn \{ display: inline-flex; \}/);
    assert.match(html, /body\.is-admin #tc-user-menu #admin-crm-btn \{ display: flex; \}/);
});

test('a long menu email ellipsizes and is not repeated without a company', () => {
    assert.match(html, /\.tc-menu-who \{ min-width: 0; \}/);
    const clip = sliceBetween(html, '.tc-menu-name, .tc-menu-email {', '.tc-menu-demo');
    assert.match(clip, /overflow: hidden;/);
    assert.match(clip, /text-overflow: ellipsis;/);
    assert.match(clip, /white-space: nowrap;/);
    const sync = sliceBetween(html, 'const shownName = company || email', 'const teamBtn');
    assert.match(sync, /nameEl\.title = shownName/);
    assert.match(sync, /const showEmail = !!\(company && email\)/);
    assert.match(sync, /emailEl\.title = email/);
});
