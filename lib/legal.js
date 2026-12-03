// Редакція юридичних документів (дата редакції в legal/offer.html і legal/privacy.html).
// Та сама константа є в index.html (LEGAL_VERSION) і в дозволеному списку
// public.record_signup_consent() (міграція 20261203090000_legal_version_2026_12_03.sql). Оновлюйте всі три разом — див. docs/LEGAL.md.

export const LEGAL_VERSION = '2026-12-03';

// Короткі адреси документів (vercel.json rewrites → legal/*.html).
export const LEGAL_URLS = Object.freeze({
    offer: '/offer',
    privacy: '/privacy',
    paymentRefund: '/payment-refund'
});

// Версії, з якими приймаємо згоду. Для нової редакції додайте дату сюди і в міграцію.
export const ACCEPTED_LEGAL_VERSIONS = Object.freeze(['2026-10-18', '2026-10-20', '2026-11-09', LEGAL_VERSION]);

export function isAcceptedLegalVersion(version) {
    return ACCEPTED_LEGAL_VERSIONS.includes(String(version || ''));
}
