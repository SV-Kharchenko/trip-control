// Розмітка публічних сторінок несе атрибути data-i18n*: старі тести перевіряють українську розмітку як вона була,
// тож вони читають HTML через stripI18n() і бачать ті самі рядки, що й раніше. Переклади перевіряють tests/i18n-*.test.mjs.
export function stripI18n(html) {
    return String(html).replace(/ data-i18n(?:-html|-attr)?="[^"]*"/g, '');
}
