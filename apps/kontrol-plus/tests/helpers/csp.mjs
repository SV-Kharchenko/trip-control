// CSP-рядки vercel.json; шляхи `support` (PR store-pwa) і «en», «ru» (інші мови того самого index.html) прибираємо, щоб порівнювати з origin/main лише самі політики.
export const withoutSupport = (source) => source.replace('support$|', '').replace('|support', '');
const withoutEn = (source) => source.replace('en/?$|', '').replace('en/?|', '').replace('ru/?$|', '').replace('ru/?|', ''); // ru — та сама сторінка, що en (ru-3a)
export const cspLines = (cfg) => cfg.headers.flatMap((b) => b.headers
    .filter((x) => x.key === 'Content-Security-Policy').map((x) => withoutEn(withoutSupport(b.source)) + ' => ' + x.value));
