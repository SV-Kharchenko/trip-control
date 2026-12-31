/* TcI18n: мінімальний рантайм локалізації публічного сайту (classic script, без залежностей).
 * Українська лишається у розмітці й JS як вихідний текст (він же fallback); словників uk немає.
 * Мова en (і наступні) перекладається за ключами з assets/i18n/<код>/<простір>.js; повернення на uk відновлює оригінал.
 * Додати мову: тека assets/i18n/<код>/ (common.js, site.js) + один рядок у LANGS (code, native, short, intl, og). Інших правок коду немає (див. docs/i18n.md).
 * Статичні en/*.html (scripts/i18n-build-en.mjs, маркер tc-i18n-static): текст уже перекладений, українські оригінали беруться з uk-сторінки.
 * Правило кешу: будь-яка зміна словника піднімає I18N_VERSION тут і ?v= цього файлу у всіх HTML, що його підключають. */
(function (root) {
    'use strict';

    var I18N_VERSION = '2027-01-10';
    var LANGS = [
        { code: 'uk', native: 'Українська', short: 'UA', intl: 'uk-UA', og: 'uk_UA' },
        { code: 'en', native: 'English', short: 'EN', intl: 'en-GB', og: 'en_US' },
        { code: 'ru', native: 'Русский', short: 'RU', intl: 'ru-RU', og: 'ru_RU' }
    ];
    var NAMESPACES = ['common', 'site', 'app'];
    var KP_NAMESPACE = 'kp'; // лише Контроль+: тексти застосунку (apps/kontrol-plus/src)
    var DEFAULT_LANG = 'uk';
    var STORE_KEY = 'tc_lang';
    var TIME_ZONE = 'Europe/Kyiv';
    var FAIL_OPEN_MS = 1500;
    // Публічні сторінки, мова яких видна в URL: українська без префікса, інші з префіксом /<код>/.
    var PUBLIC_PATHS = ['/', '/kontrol-plus', '/park-control'];
    var PAGE_URLS = { index: '/', 'kontrol-plus': '/kontrol-plus', 'park-control': '/park-control' };
    var ORIGIN = 'https://trip-control.com';

    var doc = typeof root.document === 'object' && root.document ? root.document : null;
    var dicts = {};           // dicts[lang][key] = рядок | { one, few, many, other }
    var loaded = {};          // loaded[lang][ns] = true
    var listeners = [];
    var switchers = [];
    var warned = {};
    var state = { lang: DEFAULT_LANG, active: true };
    var ukSource = null;      // лише на статичній en-сторінці: { text, html, attrs, meta } з української сторінки (за ключами)
    var ukWaiting = null;     // колбеки, що чекають на той самий запит uk-сторінки (null — запиту немає)
    var bootWaiting = null;   // колбеки whenReady, доки вантажаться словники стартової мови
    var langRequest = 0;      // номер останнього setLang: пізній результат старішого запиту ігнорується
    var AUTH_KEY = 'tc_lang_auth'; // sessionStorage: екран входу, який треба відкрити знову після переходу на іншу мовну URL

    // ---------- Мови ----------
    function findLang(code) {
        for (var i = 0; i < LANGS.length; i++) if (LANGS[i].code === code) return LANGS[i];
        return null;
    }
    function supported(code) { return !!findLang(String(code || '').toLowerCase().split(/[-_]/)[0]); }
    function baseCode(tag) { return String(tag || '').toLowerCase().split(/[-_]/)[0]; }

    // Префікс мови в шляху: /en, /en/, /en/kontrol-plus → 'en'; без префікса → null.
    function pathLang(pathname) {
        var m = /^\/([a-z]{2})(?:\/|$)/.exec(String(pathname || ''));
        if (m && m[1] !== DEFAULT_LANG && findLang(m[1])) return m[1];
        return null;
    }
    function stripLangPath(pathname) {
        var lang = pathLang(pathname);
        var p = String(pathname || '/');
        if (lang) p = p.slice(lang.length + 1) || '/';
        if (p.length > 1) p = p.replace(/\/+$/, '');
        return p || '/';
    }
    function isPublicPath(pathname) { return PUBLIC_PATHS.indexOf(stripLangPath(pathname)) >= 0; }
    function localizedPath(pathname, lang) {
        var base = stripLangPath(pathname);
        if (!lang || lang === DEFAULT_LANG) return base;
        // Головна — /en без слеша в кінці: /en/ віддає 308 на /en (vercel.json).
        return base === '/' ? '/' + lang : '/' + lang + base;
    }

    // Порядок: 1) префікс шляху; 2) збережений вибір (tc_lang пише лише явний вибір); 3) uk. Мова браузера (navigator.languages) не враховується:
    // публічні шляхи без префікса завжди віддають українську (SEO, canonical).
    function resolveLang(input) {
        input = input || {};
        var fromPath = pathLang(input.path);
        if (fromPath) return fromPath;
        var stored = baseCode(input.stored);
        if (stored && findLang(stored)) return stored;
        return DEFAULT_LANG;
    }

    // ---------- Інтерполяція й множина ----------
    function interpolate(text, params) {
        if (text == null) return '';
        return String(text).replace(/\{(\w+)\}/g, function (all, name) {
            return params && params[name] != null ? String(params[name]) : all;
        });
    }
    function pluralCategory(lang, n) {
        try { return new Intl.PluralRules((findLang(lang) || findLang(DEFAULT_LANG)).intl).select(Number(n)); } catch (e) { return 'other'; }
    }
    function pickForm(forms, lang, n) {
        if (forms == null) return '';
        if (typeof forms === 'string') return forms;
        var cat = pluralCategory(lang, n);
        if (forms[cat] != null) return forms[cat];
        return forms.other != null ? forms.other : '';
    }
    function warnOnce(key) {
        if (warned[key]) return;
        warned[key] = true;
        try { if (root.console && root.console.warn) root.console.warn('[i18n] немає перекладу «' + key + '» для ' + state.lang); } catch (e) { /* консоль недоступна */ }
    }
    function lookup(key) {
        var d = dicts[state.lang];
        return d ? d[key] : undefined;
    }
    function t(key, def, params) {
        if (!state.active || state.lang === DEFAULT_LANG) return interpolate(def, params);
        var v = lookup(key);
        if (v === undefined) { warnOnce(key); return interpolate(def, params); }
        return interpolate(typeof v === 'object' ? pickForm(v, state.lang, params && params.n) : v, params);
    }
    // plural(key, n, def): def — рядок або { one, few, many, other } українською; {n} підставляється автоматично.
    function plural(key, n, def, params) {
        var p = {};
        if (params) for (var k in params) if (Object.prototype.hasOwnProperty.call(params, k)) p[k] = params[k];
        p.n = n;
        if (!state.active || state.lang === DEFAULT_LANG) return interpolate(pickForm(def, DEFAULT_LANG, n), p);
        var v = lookup(key);
        if (v === undefined) { warnOnce(key); return interpolate(pickForm(def, DEFAULT_LANG, n), p); }
        return interpolate(pickForm(v, state.lang, n), p);
    }

    // ---------- Форматери ----------
    function intlCode() { return (findLang(state.active ? state.lang : DEFAULT_LANG) || findLang(DEFAULT_LANG)).intl; }
    var fmt = {
        number: function (n, opts) { return new Intl.NumberFormat(intlCode(), opts || {}).format(n); },
        date: function (d, opts) {
            var o = { day: '2-digit', month: '2-digit', year: 'numeric' };
            if (opts) for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k)) o[k] = opts[k];
            o.timeZone = TIME_ZONE;
            return new Intl.DateTimeFormat(intlCode(), o).format(d instanceof Date ? d : new Date(d));
        },
        // Гроші: число + підпис валюти зі словника common (грн → UAH).
        money: function (n, opts) {
            return fmt.number(n, opts || { maximumFractionDigits: 0 }) + ' ' + t('units.uah', 'грн');
        }
    };

    // ---------- Безпечний html (whitelist: b, i, br, a[href]) ----------
    function escapeHtml(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function escapeText(s) {
        // Наявні сутності (&nbsp; &amp; &#171;) лишаються; одинокий & екранується.
        return String(s).replace(/&(?!#?\w+;)/g, '&amp;').replace(/>/g, '&gt;');
    }
    function safeHref(href) {
        href = String(href || '').trim();
        return /^(https?:\/\/|\/|#|mailto:|tel:)/i.test(href) && !/^\/[\\\/]/.test(href) ? href : null;
    }
    function sanitizeHtml(html) {
        var out = '';
        var re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^<>]*?)?)\s*(\/?)>/g;
        var last = 0;
        var m;
        html = String(html == null ? '' : html);
        while ((m = re.exec(html))) {
            out += escapeText(html.slice(last, m.index)).replace(/</g, '&lt;');
            last = re.lastIndex;
            var closing = m[1] === '/';
            var tag = m[2].toLowerCase();
            if (tag === 'b' || tag === 'i') out += closing ? '</' + tag + '>' : '<' + tag + '>';
            else if (tag === 'br') { if (!closing) out += '<br>'; }
            else if (tag === 'a') {
                if (closing) out += '</a>';
                else {
                    var hm = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[3] || '');
                    var href = hm ? safeHref(hm[1] != null ? hm[1] : hm[2]) : null;
                    var blank = /\starget\s*=\s*["']_blank["']/i.test(m[3] || '');
                    out += href ? '<a href="' + escapeHtml(href) + '"' + (blank ? ' target="_blank" rel="noopener"' : '') + '>' : '<a>';
                }
            }
            // решта тегів відкидається (їхній текст лишається)
        }
        out += escapeText(html.slice(last)).replace(/</g, '&lt;');
        return out;
    }
    // tHtml: параметри екрануються ДО підстановки, результат проходить whitelist.
    function tHtml(key, def, params) {
        var safe = {};
        if (params) for (var k in params) if (Object.prototype.hasOwnProperty.call(params, k)) safe[k] = escapeHtml(params[k]);
        return sanitizeHtml(t(key, def, safe));
    }

    // ---------- DOM ----------
    // Контроль+ (html[data-app="kp"] у збірці; його legal-сторінки без атрибута впізнаємо за хостом app.*): той самий рантайм плюс словник kp.
    function isKP() {
        if (!doc || !doc.documentElement) return false;
        if (doc.documentElement.getAttribute('data-app') === 'kp') return true;
        var l = root.location;
        return !!(l && /^app\./.test(String(l.hostname || '')));
    }
    function namespaces() { return isKP() ? NAMESPACES.concat(KP_NAMESPACE) : NAMESPACES; }
    // Юридичні документи лише українською: <html lang> лишається uk, але перемикач і примітка працюють.
    function pageLang() {
        var marker = doc && doc.querySelector('meta[name="tc-i18n-page"]');
        return marker && marker.getAttribute('content') === 'legal' ? DEFAULT_LANG : state.lang;
    }
    function remember(el) {
        if (!el.__tcI18n) el.__tcI18n = { attrs: {} };
        return el.__tcI18n;
    }
    function parseAttrSpec(spec) {
        var out = [];
        String(spec || '').split(';').forEach(function (part) {
            var i = part.indexOf(':');
            if (i > 0) out.push([part.slice(0, i).trim(), part.slice(i + 1).trim()]);
        });
        return out;
    }
    function translating() { return state.active && state.lang !== DEFAULT_LANG; }

    function applyEl(el) {
        var keyT = el.getAttribute('data-i18n');
        var keyH = el.getAttribute('data-i18n-html');
        var attrs = parseAttrSpec(el.getAttribute('data-i18n-attr'));
        var mem = remember(el);
        var on = translating();
        if (keyT) {
            if (mem.text === undefined) mem.text = el.textContent;
            var text = ukOriginal('text', keyT, mem.text);
            el.textContent = on ? t(keyT, text) : text;
        }
        if (keyH) {
            if (mem.html === undefined) mem.html = el.innerHTML;
            var html = ukOriginal('html', keyH, mem.html);
            el.innerHTML = on && lookup(keyH) !== undefined ? tHtml(keyH, html) : html;
            if (on && lookup(keyH) === undefined) warnOnce(keyH);
        }
        attrs.forEach(function (pair) {
            var name = pair[0];
            if (!(name in mem.attrs)) mem.attrs[name] = el.getAttribute(name);
            if (mem.attrs[name] == null) return;
            var orig = ukOriginal('attrs', pair[1], mem.attrs[name]);
            el.setAttribute(name, on ? t(pair[1], orig) : orig);
        });
    }
    // Внутрішні посилання на публічні сторінки: не-uk мова веде на /<код>/…; uk відновлює оригінал.
    var INTERNAL_LINKS = { '/': 1, '/kontrol-plus': 1, '/park-control': 1 };
    function applyLinks(scope) {
        if (isKP()) return; // лендингів /kontrol-plus і /park-control у Контроль+ немає: посилання не чіпаємо
        var links = scope.querySelectorAll('a[href^="/"]');
        for (var i = 0; i < links.length; i++) {
            var a = links[i], mem = remember(a);
            if (mem.href === undefined) {
                var cur = a.getAttribute('href') || '', at = cur.indexOf('#'), tail = at < 0 ? '' : cur.slice(at); // «/#pricing»: якір не заважає локалізації
                if (at >= 0) cur = cur.slice(0, at);
                if (staticLang()) cur = stripLangPath(cur); // у статичній сторінці посилання вже з /en/
                if (!INTERNAL_LINKS[cur]) continue;
                mem.href = cur;
                mem.tail = tail;
            }
            a.setAttribute('href', (translating() ? localizedPath(mem.href, state.lang) : mem.href) + mem.tail);
        }
    }
    function apply(scope) {
        if (!doc) return;
        scope = scope || doc;
        applyLinks(scope);
        if (scope.nodeType === 1 && (scope.hasAttribute('data-i18n') || scope.hasAttribute('data-i18n-html') || scope.hasAttribute('data-i18n-attr'))) applyEl(scope);
        var nodes = scope.querySelectorAll('[data-i18n],[data-i18n-html],[data-i18n-attr]');
        for (var i = 0; i < nodes.length; i++) applyEl(nodes[i]);
    }

    // Вузли, які JS створює один раз (поля калькулятора, меню, KPI-смуга): bind / bindAttr ставлять data-i18n* і запам'ятовують УКРАЇНСЬКИЙ дефолт,
    // тож apply() при зміні мови перекладає їх у будь-який бік без перемальовування й без втрати введених даних.
    // ref(key, def) — «назва + дефолт» для функцій-будівельників: String(ref) дає текст поточної мови.
    function ref(key, def) { return { key: key, def: def, toString: function () { return t(key, def); } }; }
    function bind(el, key, def) {
        if (!el) return el;
        el.setAttribute('data-i18n', key);
        remember(el).text = def;
        el.textContent = translating() ? t(key, def) : def;
        return el;
    }
    function bindAttr(el, name, key, def) {
        if (!el) return el;
        var specs = parseAttrSpec(el.getAttribute('data-i18n-attr')).filter(function (pair) { return pair[0] !== name; });
        specs.push([name, key]);
        el.setAttribute('data-i18n-attr', specs.map(function (pair) { return pair[0] + ':' + pair[1]; }).join(';'));
        remember(el).attrs[name] = def;
        el.setAttribute(name, translating() ? t(key, def) : def);
        return el;
    }

    // Мета-теги сторінки: <meta name="tc-i18n-page" content="index|kontrol-plus|park-control">; значення — ключі meta.<сторінка>.*
    var META_FIELDS = [
        ['title', null, 'title'], ['meta[name="description"]', 'content', 'description'],
        ['meta[property="og:title"]', 'content', 'ogTitle'], ['meta[property="og:description"]', 'content', 'ogDescription'],
        ['meta[name="twitter:title"]', 'content', 'ogTitle'], ['meta[name="twitter:description"]', 'content', 'ogDescription'],
        ['meta[property="og:image:alt"]', 'content', 'ogImageAlt']
    ];
    var metaOrig = null;
    var META_URL_SPECS = ['link[rel="canonical"]:href', 'meta[property="og:url"]:content', 'meta[property="og:locale"]:content'];
    function snapshotMeta(from) {
        var out = {};
        META_FIELDS.forEach(function (f) {
            var el = from.querySelector(f[0]);
            out[f[0]] = el ? (f[1] ? el.getAttribute(f[1]) : el.textContent) : null;
        });
        META_URL_SPECS.forEach(function (spec) {
            var p = spec.split(':'), el = from.querySelector(p[0]);
            out[spec] = el ? el.getAttribute(p[1]) : null;
        });
        return out;
    }
    function applyMeta() {
        if (!doc) return;
        var marker = doc.querySelector('meta[name="tc-i18n-page"]');
        if (!marker) return;
        var page = marker.getAttribute('content');
        var on = translating();
        if (!metaOrig) metaOrig = snapshotMeta(doc);
        if (ukSource) metaOrig = ukSource.meta;
        META_FIELDS.forEach(function (f) {
            var el = doc.querySelector(f[0]);
            if (!el || metaOrig[f[0]] == null) return;
            var value = on ? t('meta.' + page + '.' + f[2], metaOrig[f[0]]) : metaOrig[f[0]];
            if (f[1]) el.setAttribute(f[1], value); else el.textContent = value;
        });
        var url = on ? ORIGIN + localizedPath(PAGE_URLS[page] || '/', state.lang) : metaOrig['meta[property="og:url"]:content'];
        var canonical = doc.querySelector('link[rel="canonical"]');
        var ogUrl = doc.querySelector('meta[property="og:url"]');
        var ogLocale = doc.querySelector('meta[property="og:locale"]');
        if (canonical && metaOrig['link[rel="canonical"]:href']) canonical.setAttribute('href', on ? url : metaOrig['link[rel="canonical"]:href']);
        if (ogUrl && url) ogUrl.setAttribute('content', url);
        if (ogLocale) ogLocale.setAttribute('content', on ? (findLang(state.lang).og || findLang(state.lang).intl.replace('-', '_')) : (metaOrig['meta[property="og:locale"]:content'] || 'uk_UA'));
    }

    // ---------- Статична en-сторінка ----------
    function staticLang() {
        var m = doc && doc.querySelector('meta[name="tc-i18n-static"]');
        return m ? m.getAttribute('content') : '';
    }
    function ukOriginal(kind, key, fallback) {
        return ukSource && ukSource[kind][key] !== undefined ? ukSource[kind][key] : fallback;
    }
    // Українського тексту в en-файлі немає, а застосунок міняє мову на місці (без перезавантаження): оригінали беремо з uk-сторінки.
    // Паралельні виклики чекають на один запит; після помилки наступний виклик пробує знову.
    function loadUkSource(done) {
        if (ukSource) { done(true); return; }
        if (ukWaiting) { ukWaiting.push(done); return; }
        ukWaiting = [done];
        fetchUkSource(function (ok) {
            var waiting = ukWaiting;
            ukWaiting = null;
            waiting.forEach(function (fn) { fn(ok); });
        });
    }
    function fetchUkSource(done) {
        var marker = doc.querySelector('meta[name="tc-i18n-page"]');
        var url = PAGE_URLS[marker && marker.getAttribute('content')];
        if (!url || !root.fetch || !root.DOMParser) { done(false); return; }
        root.fetch(url).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.text();
        }).then(function (source) {
            var uk = new root.DOMParser().parseFromString(source, 'text/html');
            var found = { text: {}, html: {}, attrs: {}, meta: snapshotMeta(uk) };
            var nodes = uk.querySelectorAll('[data-i18n],[data-i18n-html],[data-i18n-attr]');
            Array.prototype.forEach.call(nodes, function (el) {
                var keyT = el.getAttribute('data-i18n'), keyH = el.getAttribute('data-i18n-html');
                if (keyT) found.text[keyT] = el.textContent;
                // Та сама санітизація, що в tHtml; <em> у whitelist немає, тому спершу <i> (стиль у CSS однаковий).
                if (keyH) found.html[keyH] = sanitizeHtml(el.innerHTML.replace(/<(\/?)em>/g, '<$1i>'));
                parseAttrSpec(el.getAttribute('data-i18n-attr')).forEach(function (pair) {
                    if (el.hasAttribute(pair[0])) found.attrs[pair[1]] = el.getAttribute(pair[0]);
                });
            });
            ukSource = found;
        }).then(function () { done(true); }, function () { done(false); });
    }

    // ---------- Завантаження словників ----------
    function loadLang(code, done) {
        if (code === DEFAULT_LANG || !doc) { if (done) done(); return; }
        loaded[code] = loaded[code] || {};
        var pending = 0;
        var finished = false;
        function finish() { if (!finished && pending === 0) { finished = true; if (done) done(); } }
        namespaces().forEach(function (ns) {
            if (loaded[code][ns]) return;
            pending++;
            var s = doc.createElement('script');
            s.src = '/assets/i18n/' + code + '/' + ns + '.js?v=' + I18N_VERSION;
            s.async = true;
            var settle = function () { loaded[code][ns] = true; pending--; finish(); };
            s.onload = settle;
            s.onerror = settle; // немає словника: лишається українська (fail-open)
            (doc.head || doc.documentElement).appendChild(s);
        });
        finish();
    }
    function register(code, ns, dict) {
        dicts[code] = dicts[code] || {};
        for (var k in dict) if (Object.prototype.hasOwnProperty.call(dict, k)) dicts[code][k] = dict[k];
        loaded[code] = loaded[code] || {};
        loaded[code][ns] = true;
    }

    // ---------- Мова сторінки ----------
    // Глобали беремо з window, а за його відсутності (тестове середовище) — зі свого простору імен.
    function storage() { try { return root.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null); } catch (e) { return null; } }
    function loc() { return root.location || (typeof location !== 'undefined' ? location : null); }
    function readStored() { try { return storage().getItem(STORE_KEY); } catch (e) { return null; } }
    function writeStored(code) { try { storage().setItem(STORE_KEY, code); } catch (e) { /* приватний режим */ } }
    function detect() {
        var l = loc();
        return resolveLang({ path: l && l.pathname, stored: readStored() });
    }
    function unhide() { if (doc && doc.documentElement) doc.documentElement.classList.remove('i18n-loading'); }

    function render() {
        if (!doc) return;
        doc.documentElement.lang = state.active ? pageLang() : DEFAULT_LANG;
        apply(doc);
        applyMeta();
        syncFooters();
        switchers.forEach(function (s) { s.update(); });
    }
    function emit(info) {
        listeners.slice().forEach(function (fn) { try { fn(state.lang, info || {}); } catch (e) { /* слухач не ламає мову */ } });
    }
    function syncUrl() {
        var l = loc();
        if (!l || !root.history || !root.history.replaceState || !isPublicPath(l.pathname)) return;
        var next = localizedPath(l.pathname, state.lang);
        if (next !== l.pathname && next + '/' !== l.pathname) {
            try { root.history.replaceState(root.history.state, '', next + (l.search || '') + (l.hash || '')); } catch (e) { /* file:// */ }
        }
    }
    // Публічний перемикач на публічній URL: інша мова — це інша сторінка (повне завантаження). У застосунку (data-entry="app") URL не міняємо.
    function navigates(code) {
        var l = loc();
        if (!l || !l.assign || !isPublicPath(l.pathname)) return false;
        if (doc && doc.documentElement.getAttribute('data-entry') === 'app') return false;
        return (pathLang(l.pathname) || DEFAULT_LANG) !== code;
    }
    function navigate(code) {
        var l = loc();
        rememberAuthScreen();
        l.assign(localizedPath(l.pathname, code) + (l.search || '') + (l.hash || ''));
    }
    function rememberAuthScreen() {
        var screen = doc && doc.getElementById && doc.getElementById('auth-screen');
        if (!screen || !screen.style || screen.style.display !== 'flex') return;
        var signup = doc.getElementById('auth-tab-signup');
        var email = doc.getElementById('auth-email');
        // Пароль не зберігаємо ніколи.
        var saved = { tab: signup && signup.getAttribute('aria-selected') === 'true' ? 'signup' : 'login', email: (email && email.value) || '' };
        try { root.sessionStorage.setItem(AUTH_KEY, JSON.stringify(saved)); } catch (e) { /* приватний режим */ }
    }
    function restoreAuthScreen() {
        var saved = null;
        try {
            var raw = root.sessionStorage.getItem(AUTH_KEY);
            if (raw) { root.sessionStorage.removeItem(AUTH_KEY); saved = JSON.parse(raw); } // одразу прибираємо: email не затримується
        } catch (e) { /* приватний режим або зіпсоване значення */ }
        if (!saved || typeof root.openAuthFromLanding !== 'function' || doc.documentElement.getAttribute('data-entry') !== 'landing') return;
        root.openAuthFromLanding(saved.tab);
        var email = doc.getElementById('auth-email');
        if (email && saved.email) email.value = saved.email;
    }
    // Лендинг гостя або сторінка продукту: перезавантаження нічого незбереженого не губить.
    function onPublicLanding() {
        if (doc.documentElement.getAttribute('data-entry') === 'app') return false;
        var landing = doc.getElementById('landing-screen');
        return landing ? !landing.hidden : true;
    }
    // setLang: explicit — вибір користувача (пишемо tc_lang; на публічній сторінці переходимо на мовну URL).
    function setLang(code, opts) {
        opts = opts || {};
        code = baseCode(code);
        if (!findLang(code) || !state.active) return false;
        if (opts.explicit && !opts.noUrl && navigates(code)) {
            writeStored(code);
            navigate(code);
            return true;
        }
        var request = ++langRequest;
        // Статична en-сторінка → uk: спершу оригінали. Доки їх немає, мова не міняється; без мережі лишається англійська.
        if (code === DEFAULT_LANG && staticLang() && !ukSource) {
            if (opts.explicit || opts.store) writeStored(code);
            loadUkSource(function (ok) {
                if (request !== langRequest) return;
                if (ok) { state.lang = code; unhide(); render(); emit(opts); return; }
                var l = loc();
                if (l && l.assign && onPublicLanding()) l.assign(localizedPath(l.pathname, code) + (l.search || '') + (l.hash || ''));
            });
            return true;
        }
        state.lang = code;
        // explicit — вибір користувача (пишемо tc_lang); store — застосувати й запам'ятати мову з профілю; noUrl — усередині застосунку URL не чіпаємо.
        if (opts.explicit || opts.store) writeStored(code);
        if (opts.explicit && !opts.noUrl) syncUrl();
        if (code === DEFAULT_LANG) { unhide(); render(); emit(opts); return true; }
        if (doc && doc.documentElement) doc.documentElement.classList.add('i18n-loading');
        var timer = root.setTimeout ? root.setTimeout(unhide, FAIL_OPEN_MS) : null;
        loadLang(code, function () {
            if (timer && root.clearTimeout) root.clearTimeout(timer);
            if (!dicts[code]) state.lang = DEFAULT_LANG; // словник не завантажився: лишається українська (fail-open)
            if (state.lang === code || !dicts[code]) { render(); emit(opts); }
            unhide();
        });
        return true;
    }
    // Locale для Intl і локалізований шлях публічної сторінки (/, /kontrol-plus, /park-control).
    function locale() { return intlCode(); }
    function href(path) { return translating() ? localizedPath(path, state.lang) : localizedPath(path, DEFAULT_LANG); }
    function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }
    // Колбек, щойно словники стартової мови зареєстровані (для uk і статичних сторінок — одразу). Потрібен коду, що будує DOM сам (Контроль+).
    function whenReady(fn) { if (bootWaiting) bootWaiting.push(fn); else fn(); }

    // ---------- Перемикач мови ----------
    var CSS = [
        '.tc-lang{position:relative;display:inline-block;width:auto;max-width:100%;font:inherit;line-height:1}',
        '.tc-lang-btn{display:inline-flex;align-items:center;gap:6px;width:auto;min-height:36px !important;padding:0 10px !important;border:1px solid var(--border,rgba(128,128,128,.4));border-radius:10px !important;background:var(--surface,transparent);color:var(--text,var(--text-main,inherit));font:inherit;font-size:13px;font-weight:700;letter-spacing:.02em;cursor:pointer;white-space:nowrap}',
        '.tc-lang-btn:hover{border-color:var(--text,var(--text-main,currentColor))}',
        '.tc-lang-btn:focus-visible,.tc-lang-opt:focus-visible{outline:2px solid var(--accent,currentColor);outline-offset:2px}',
        '.tc-lang-caret{font-size:9px;opacity:.7}',
        '.tc-lang-list{position:absolute;z-index:1200;top:calc(100% + 6px);left:0;margin:0 !important;padding:4px !important;list-style:none !important;min-width:max-content;max-width:calc(100vw - 24px);border:1px solid var(--border,rgba(128,128,128,.4));border-radius:12px !important;background:var(--surface,#fff);color:var(--text,var(--text-main,#111));box-shadow:0 10px 30px rgba(0,0,0,.18)}',
        '.tc-lang-list[hidden]{display:none}',
        '.tc-lang--end .tc-lang-list{left:auto;right:0}',
        '.tc-lang--up .tc-lang-list{top:auto;bottom:calc(100% + 6px)}',
        '.tc-lang-opt{display:block;width:auto;min-width:100%;padding:8px 12px !important;border:0;border-radius:8px !important;background:transparent;color:inherit;font:inherit;font-size:14px;text-align:left;white-space:nowrap;cursor:pointer}',
        '.tc-lang-opt:hover,.tc-lang-opt[aria-selected="true"]{background:var(--border-soft,rgba(128,128,128,.16))}',
        '.tc-lang-opt[aria-selected="true"]{font-weight:700}',
        'html.i18n-loading #landing-screen,html.i18n-loading #auth-screen,html.i18n-loading #main-app{visibility:hidden}',
        'html.i18n-loading[data-i18n-page]:not([data-i18n-page="index"]):not([data-i18n-page="legal"]) body{visibility:hidden}',
        '.tc-legal-footer__lang{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 14px;margin-top:10px}',
        '.tc-legal-note{margin:0;font-size:12px;line-height:1.4;opacity:.8}',
        '.tc-legal-note[hidden]{display:none}'
    ].join('');
    function injectCss() {
        if (!doc || doc.getElementById('tc-i18n-style')) return;
        var st = doc.createElement('style');
        st.id = 'tc-i18n-style';
        st.textContent = CSS;
        (doc.head || doc.documentElement).appendChild(st);
    }
    function mountSwitcher(el, opts) {
        if (!doc || !el || el.__tcLang) return null;
        opts = opts || {};
        injectCss();
        var id = 'tc-lang-' + (switchers.length + 1);
        var wrap = doc.createElement('div');
        wrap.className = 'tc-lang' + (opts.align === 'end' ? ' tc-lang--end' : '') + (opts.up ? ' tc-lang--up' : '');
        var btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'tc-lang-btn';
        btn.setAttribute('aria-haspopup', 'listbox');
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-controls', id);
        var label = doc.createElement('span');
        var caret = doc.createElement('span');
        caret.className = 'tc-lang-caret';
        caret.setAttribute('aria-hidden', 'true');
        caret.textContent = '▾';
        btn.appendChild(label);
        btn.appendChild(caret);
        var list = doc.createElement('ul');
        list.className = 'tc-lang-list';
        list.id = id;
        list.setAttribute('role', 'listbox');
        list.hidden = true;
        var opts_ = LANGS.map(function (lang) {
            var li = doc.createElement('li');
            li.setAttribute('role', 'presentation');
            var b = doc.createElement('button');
            b.type = 'button';
            b.className = 'tc-lang-opt';
            b.setAttribute('role', 'option');
            b.setAttribute('lang', lang.code);
            b.setAttribute('data-lang', lang.code);
            b.tabIndex = -1;
            b.textContent = lang.native;
            li.appendChild(b);
            list.appendChild(li);
            return b;
        });
        wrap.appendChild(btn);
        wrap.appendChild(list);
        el.appendChild(wrap);
        el.__tcLang = true;

        var index = 0;
        // Усередині меню з прокруткою (overflow) список не повинен обрізатися: позиціонуємо його від вікна (fixed).
        var floating = !!(wrap.closest && wrap.closest('.tc-user-menu'));
        function placeFixed() {
            var b = btn.getBoundingClientRect(), vw = root.innerWidth || doc.documentElement.clientWidth, vh = root.innerHeight || doc.documentElement.clientHeight;
            list.style.position = 'fixed';
            list.style.right = 'auto';
            list.style.bottom = 'auto';
            var lr = list.getBoundingClientRect();
            var left = Math.max(8, Math.min(b.left, vw - lr.width - 8));
            var top = b.bottom + 6;
            if (top + lr.height > vh - 8) top = Math.max(8, b.top - lr.height - 6);
            list.style.left = left + 'px';
            list.style.top = top + 'px';
        }
        function unplaceFixed() { list.style.position = list.style.left = list.style.top = list.style.right = list.style.bottom = ''; }
        function place() {
            if (floating) { placeFixed(); return; }
            wrap.classList.remove('tc-lang--end', 'tc-lang--up');
            if (opts.align === 'end') wrap.classList.add('tc-lang--end');
            if (opts.up) wrap.classList.add('tc-lang--up');
            var r = list.getBoundingClientRect();
            var vw = root.innerWidth || doc.documentElement.clientWidth;
            if (r.right > vw - 8) wrap.classList.add('tc-lang--end');
            else if (r.left < 8) wrap.classList.remove('tc-lang--end');
        }
        function focusOpt(i) {
            index = (i + opts_.length) % opts_.length;
            opts_[index].focus();
        }
        function open() {
            list.hidden = false;
            btn.setAttribute('aria-expanded', 'true');
            place();
            var cur = 0;
            LANGS.forEach(function (l, i) { if (l.code === state.lang) cur = i; });
            focusOpt(cur);
        }
        function close(refocus) {
            list.hidden = true;
            if (floating) unplaceFixed();
            btn.setAttribute('aria-expanded', 'false');
            if (refocus) btn.focus();
        }
        function choose(code) {
            close(true);
            setLang(code, { explicit: true, noUrl: !!opts.noUrl });
        }
        btn.addEventListener('click', function () { if (list.hidden) open(); else close(false); });
        btn.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open(); }
            else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); close(true); }
        });
        list.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown') { e.preventDefault(); focusOpt(index + 1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); focusOpt(index - 1); }
            else if (e.key === 'Home') { e.preventDefault(); focusOpt(0); }
            else if (e.key === 'End') { e.preventDefault(); focusOpt(opts_.length - 1); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
            else if (e.key === 'Tab') close(false);
        });
        opts_.forEach(function (b) {
            b.addEventListener('click', function () { choose(b.getAttribute('data-lang')); });
        });
        doc.addEventListener('click', function (e) { if (!list.hidden && !wrap.contains(e.target)) close(false); });
        function update() {
            var cur = findLang(state.lang) || findLang(DEFAULT_LANG);
            label.textContent = cur.short;
            btn.setAttribute('aria-label', t('lang.switch_label', 'Мова інтерфейсу: {lang}', { lang: cur.native }));
            btn.setAttribute('title', cur.native);
            opts_.forEach(function (b) { b.setAttribute('aria-selected', b.getAttribute('data-lang') === cur.code ? 'true' : 'false'); });
        }
        var api = { update: update, el: wrap };
        switchers.push(api);
        update();
        return api;
    }
    // Футери з юридичними посиланнями: перемикач мови (крім екрана входу) і примітка «лише українською» в англійському режимі.
    function syncFooters() {
        if (!doc) return;
        var marker = doc.querySelector('meta[name="tc-i18n-page"]');
        var page = marker ? marker.getAttribute('content') : '';
        var footers = doc.querySelectorAll('.tc-legal-footer');
        for (var i = 0; i < footers.length; i++) {
            var f = footers[i];
            var inLanding = !!(f.closest && f.closest('#landing-screen'));
            var inAuth = !!(f.closest && f.closest('#auth-screen'));
            var inApp = !!(f.closest && f.closest('#main-app, #cabinet-screen, #tc-user-menu, #tc-billing-modal'));
            if (page === 'index' ? !(inLanding || inAuth || inApp) : !page) continue;
            var row = f.querySelector('.tc-legal-footer__lang');
            if (!row) {
                row = doc.createElement('div');
                row.className = 'tc-legal-footer__lang';
                var note = doc.createElement('p');
                note.className = 'tc-legal-note';
                row.appendChild(note);
                f.appendChild(row);
                if (!inAuth && !inApp) {
                    var slot = doc.createElement('span');
                    row.insertBefore(slot, note);
                    mountSwitcher(slot, { up: true });
                }
            }
            var n = row.querySelector('.tc-legal-note');
            n.hidden = !translating();
            n.textContent = t('legal.note', 'Юридичні документи доступні лише українською.');
        }
    }
    // Усі контейнери [data-lang-switch] на сторінці (опції: data-lang-align="end", data-lang-up).
    function mountAll(scope) {
        if (!doc) return;
        var nodes = (scope || doc).querySelectorAll('[data-lang-switch]');
        for (var i = 0; i < nodes.length; i++) {
            mountSwitcher(nodes[i], { align: nodes[i].getAttribute('data-lang-align') === 'end' ? 'end' : '', up: nodes[i].hasAttribute('data-lang-up'), noUrl: nodes[i].hasAttribute('data-lang-nourl') });
        }
    }

    // ---------- Старт ----------
    function init() {
        if (!doc) return;
        var fixed = staticLang();
        var lang = fixed || detect();
        state.lang = lang;
        var marker = doc.querySelector('meta[name="tc-i18n-page"]');
        if (marker) doc.documentElement.setAttribute('data-i18n-page', marker.getAttribute('content'));
        if (lang === DEFAULT_LANG) { unhide(); return; }
        injectCss();
        if (fixed) {
            // Текст уже англійський і словники підключені тегами одразу після рантайму: нічого не ховаємо.
            var start = function () { loadLang(lang, function () { render(); emit({ initial: true }); }); };
            if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
            return;
        }
        doc.documentElement.lang = pageLang();
        doc.documentElement.classList.add('i18n-loading');
        var timer = root.setTimeout ? root.setTimeout(unhide, FAIL_OPEN_MS) : null;
        bootWaiting = [];
        loadLang(lang, function () {
            if (timer && root.clearTimeout) root.clearTimeout(timer);
            if (!dicts[lang]) state.lang = DEFAULT_LANG; // словник не завантажився: лишається українська (fail-open)
            var waiting = bootWaiting;
            bootWaiting = null;
            waiting.forEach(function (fn) { fn(); });
            var go = function () { render(); unhide(); emit({ initial: true }); };
            if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', go); else go();
        });
    }

    var api = {
        version: I18N_VERSION, LANGS: LANGS, NAMESPACES: NAMESPACES, DEFAULT_LANG: DEFAULT_LANG,
        resolveLang: resolveLang, pathLang: pathLang, stripLangPath: stripLangPath, localizedPath: localizedPath, isPublicPath: isPublicPath,
        t: t, ref: ref, bind: bind, bindAttr: bindAttr, plural: plural, tHtml: tHtml, sanitizeHtml: sanitizeHtml, interpolate: interpolate, fmt: fmt,
        register: register, apply: apply, applyMeta: applyMeta, setLang: setLang, onChange: onChange, whenReady: whenReady, loadLang: loadLang,
        mountSwitcher: mountSwitcher, mountAll: mountAll, locale: locale, href: href, readStored: readStored,
        getLang: function () { return state.lang; },
        isActive: function () { return state.active; },
        supported: supported
    };
    root.TcI18n = api;

    if (doc) {
        init();
        var boot = function () { mountAll(doc); syncFooters(); };
        if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
        if (root.addEventListener) root.addEventListener('load', function () { root.setTimeout(restoreAuthScreen, 0); });
    }
})(typeof window !== 'undefined' ? window : this);
