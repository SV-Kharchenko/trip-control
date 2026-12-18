// Digital Asset Links для Android TWA «Контроль+»: файл валідний, пакет і відбиток — ті, що в Play Console; на проді віддається статикою з application/json.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const FINGERPRINT = '36:26:1B:43:39:D0:92:5C:B7:71:6C:42:79:64:D4:02:D4:B2:B5:E0:CB:5A:5F:45:18:11:18:24:6A:4C:6E:AC';

test('assetlinks.json: valid JSON, package com.tripcontrol.app, exactly the given SHA-256 fingerprint, no placeholder', () => {
    const raw = read('public/.well-known/assetlinks.json');
    assert.equal(/REPLACE_WITH/.test(raw), false);
    const json = JSON.parse(raw);
    assert.deepEqual(json, [{
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: 'com.tripcontrol.app', sha256_cert_fingerprints: [FINGERPRINT] },
    }]);
});

test('vercel.json: .well-known is served as a static file — no catch-all / SPA rewrite swallows it, and it has Content-Type application/json', () => {
    const cfg = JSON.parse(read('vercel.json'));
    for (const r of cfg.rewrites || []) {
        assert.equal(/^\/\(?[.*(]|^\/:path\*|^\/\(\.\*\)/.test(r.source), false, 'a catch-all rewrite: ' + r.source);
        assert.equal(r.source.startsWith('/.well-known'), false);
        // Єдиний виняток: англійська версія того самого застосунку (точні шляхи, не catch-all).
        if (!['/en', '/en/', '/ru', '/ru/'].includes(r.source)) assert.notEqual(r.destination, '/index.html', r.source);
    }
    assert.deepEqual((cfg.redirects || []).map((r) => r.source), ['/delete-account'], 'only the /delete-account redirect: the file must answer 200 directly');
    const rule = (cfg.headers || []).find((h) => h.source === '/.well-known/assetlinks.json');
    assert.ok(rule, 'a headers rule for the file');
    assert.equal(rule.headers.find((x) => x.key === 'Content-Type').value, 'application/json');
    assert.equal(/\.well-known/.test(read('.vercelignore')), false, 'the folder is not ignored on deploy');
});
