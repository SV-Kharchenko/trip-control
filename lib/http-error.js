// Спільна помилка API: { status, code, message } + необов'язковий i18n: { key, params }.
// message — український текст (дефолт, лишається вербатимним для логів і тестів); на межі хендлера
// localizeError(lang, error) з lib/i18n-server.js підставляє переклад за ключем.
export class HttpError extends Error {
    constructor(status, code, message, i18n) {
        super(message);
        this.status = status;
        this.code = code;
        if (i18n) this.i18n = i18n;
    }
}
