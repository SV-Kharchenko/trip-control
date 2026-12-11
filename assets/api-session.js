/* Один fetch для наших /api/* із токеном сесії: на 401 — оновити сесію Supabase і повторити запит один раз.
   Якщо не допомогло, повідомляє один раз (onExpired) і далі такі запити на сервер не шле: відповідає 401 сам.
   Запити без «Authorization: Bearer» (гостьові: invite_info, poi geocode, форми заявок) проходять без змін.
   Тексти й екран входу — в index.html; тут лише логіка, щоб її можна було перевірити без браузера. */
(function (root) {
  'use strict';

  function bearerOf(init) {
    var headers = (init && init.headers) || {};
    return String(headers.Authorization || headers.authorization || '');
  }

  // options: fetch(url, init), auth() → supabase.auth, onToken(token), onExpired(), message() → текст для відповіді після закінчення сесії.
  function create(options) {
    var expired = false;
    var refreshing = null;

    function doFetch(url, init) { return (options.fetch || root.fetch)(url, init); }

    // Паралельні 401 чекають на один спільний refresh.
    function refresh() {
      if (!refreshing) {
        refreshing = Promise.resolve()
          .then(function () { return options.auth().refreshSession(); })
          .then(function (out) {
            var session = out && !out.error && out.data && out.data.session;
            return (session && session.access_token) || '';
          })
          .catch(function () { return ''; })
          .then(function (token) { refreshing = null; return token; });
      }
      return refreshing;
    }

    function expiredResponse() {
      var body = { error: options.message ? options.message() : 'Session expired', code: 'SESSION_EXPIRED' };
      return new root.Response(JSON.stringify(body), { status: 401, headers: { 'Content-Type': 'application/json' } });
    }

    function expire() {
      if (expired) return;
      expired = true;
      if (options.onExpired) options.onExpired();
    }

    return async function apiFetch(url, init) {
      if (!/^Bearer /.test(bearerOf(init))) return doFetch(url, init);
      if (expired) return expiredResponse();
      var response = await doFetch(url, init);
      if (response.status !== 401) return response;
      var token = await refresh();
      if (token) {
        if (options.onToken) options.onToken(token);
        var headers = Object.assign({}, init.headers);
        delete headers.authorization;
        headers.Authorization = 'Bearer ' + token;
        response = await doFetch(url, Object.assign({}, init, { headers: headers }));
        if (response.status !== 401) return response;
      }
      expire();
      return response;
    };
  }

  root.TcApiSession = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
