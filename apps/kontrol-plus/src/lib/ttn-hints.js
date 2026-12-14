// Підказки «?» до полів форми ТТН: один словник, українською, 1–2 речення. Ключ — шлях поля в формі (або службовий ключ).
const party = (who) => ({
    get [who + '.name']() { return tr('kpa.ttn.h_party_name', 'Повне найменування юридичної особи або ПІБ фізичної особи, як у реквізитах.'); },
    get [who + '.code']() { return tr('kpa.ttn.h_party_code', 'Код ЄДРПОУ (8 цифр), РНОКПП (10 цифр) або паспорт. Без пробілів.'); },
    get [who + '.address']() { return tr('kpa.ttn.h_party_address', 'Юридична адреса або місцезнаходження сторони.'); },
});
// Копіює властивості разом із геттерами (spread обчислив би підказки один раз, під час завантаження).
const merge = (target, ...sources) => sources.reduce((acc, src) => Object.defineProperties(acc, Object.getOwnPropertyDescriptors(src)), target);
import { tr } from './i18n.js';

export const TTN_HINTS = merge({
    // Шапка
    get client() { return tr('kpa.ttn.h_client', 'Клієнт, для якого виписується ТТН. З нього підставляються замовник і дані рейсу.'); },
    get doc_date() { return tr('kpa.ttn.h_doc_date', 'Дата складання ТТН. Не пізніше завтрашнього дня.'); },
    get number() { return tr('kpa.ttn.h_number', 'Порожньо — номер присвоїться автоматично. Власний номер можна вказати, якщо він вільний.'); },
    // Транспорт і водій
    get vehicle_pick() { return tr('kpa.ttn.h_vehicle_pick', 'Авто з автопарку: підставить марку, номер, габарити та масу. Далі поля можна виправити для цієї ТТН.'); },
    get driver_pick() { return tr('kpa.ttn.h_driver_pick', 'Водій із довідника: підставить ПІБ і посвідчення.'); },
    get trailer_pick() { return tr('kpa.ttn.h_trailer_pick', 'Причіп з автопарку: підставить марку, тип, номер і масу причепа, якщо вона є в картці.'); },
    get 'vehicle.make_model'() { return tr('kpa.ttn.h_make', 'Марка і модель автомобіля, напр. DAF XF 480.'); },
    get 'vehicle.type'() { return tr('kpa.ttn.h_type', 'Тип транспортного засобу: тягач сідловий, бортовий, рефрижератор.'); },
    get 'vehicle.reg_number'() { return tr('kpa.ttn.h_reg', 'Державний номер автомобіля, як у техпаспорті.'); },
    get 'driver.full_name'() { return tr('kpa.ttn.h_driver_name', 'ПІБ водія повністю.'); },
    get 'driver.license_no'() { return tr('kpa.ttn.h_license', 'Серія і номер посвідчення водія.'); },
    get 'vehicle.trailer_make_model'() { return tr('kpa.ttn.h_trl_make', 'Марка і модель причепа або напівпричепа. Порожньо, якщо їдете без причепа.'); },
    get 'vehicle.trailer_type'() { return tr('kpa.ttn.h_trl_type', 'Тип причепа: напівпричіп-зерновоз, шторний, рефрижераторний.'); },
    get 'vehicle.trailer_reg_number'() { return tr('kpa.ttn.h_trl_reg', 'Державний номер причепа. Обов’язковий, якщо причіп вказано.'); },
    get 'vehicle.length_m'() { return tr('kpa.ttn.h_length', 'Довжина автопоїзда разом з причепом, у метрах.'); },
    get 'vehicle.width_m'() { return tr('kpa.ttn.h_width', 'Ширина автопоїзда, у метрах.'); },
    get 'vehicle.height_m'() { return tr('kpa.ttn.h_height', 'Висота автопоїзда разом із вантажем, у метрах.'); },
    get transport_kind() { return tr('kpa.ttn.h_transport_kind', 'Вид перевезень: внутрішнє, міжнародне.'); },
    get vehicle_parking_place() { return tr('kpa.ttn.h_parking', 'Місце, де зберігається автомобіль. Лише за потреби (Положення про робочий час водіїв).'); },
    // Маршрут
    get place_of_issue() { return tr('kpa.ttn.h_place', 'Населений пункт, де складено ТТН.'); },
    get load_point() { return tr('kpa.ttn.h_load', 'Адреса пункту навантаження.'); },
    get unload_point() { return tr('kpa.ttn.h_unload', 'Адреса пункту розвантаження.'); },
    get readdressing() { return tr('kpa.ttn.h_readdress', 'Заповнюється, якщо вантаж переадресовано: новий вантажоодержувач і адреса.'); },
    // Вантаж, рядок
    get 'line.cargo_name'() { return tr('kpa.ttn.h_cargo', 'Що везете, конкретно: культура/товар, клас, тара. Напр. «Пшениця 3 клас у біг-бегах».'); },
    get 'line.unit'() { return tr('kpa.ttn.h_unit', 'Одиниця виміру кількості: т, кг, шт, м³.'); },
    get 'line.places'() { return tr('kpa.ttn.h_places', 'Скільки окремих місць (бегів, палет, коробок). Для насипу — 1 або порожньо.'); },
    get 'line.price'() { return tr('kpa.ttn.h_price', 'Ціна за ОДНУ одиницю без ПДВ, не за весь вантаж.'); },
    get 'line.amount'() { return tr('kpa.ttn.h_amount', 'Рахується автоматично: кількість × ціна.'); },
    get 'line.packaging'() { return tr('kpa.ttn.h_packaging', 'Вид тари: насипом, біг-беги, мішки, палети, коробки.'); },
    get 'line.gross_t'() { return tr('kpa.ttn.h_gross_line', 'Скільки одиниць вантажу.'); },
    get 'line.owner_price'() { return tr('kpa.ttn.h_owner_price', 'Ставте, якщо ціна — облікова вартість власника вантажу, а не ціна продажу.'); },
    get 'line.bulk'() { return tr('kpa.ttn.h_bulk', 'Тільки для вантажу без тари: тоді брутто дорівнює нетто.'); },
    get 'line.docs'() { return tr('kpa.ttn.h_docs', 'Що їде з вантажем: сертифікат якості, карантинний, ветеринарний тощо, з номерами.'); },
    get 'line.temperature'() { return tr('kpa.ttn.h_temp', 'Лише для вантажів, що псуються (рефрижератор). Інакше порожньо.'); },
    get 'line.animal_id'() { return tr('kpa.ttn.h_animal', 'Лише при перевезенні тварин. Інакше порожньо.'); },
    get 'line.animal_kind'() { return tr('kpa.ttn.h_animal', 'Лише при перевезенні тварин. Інакше порожньо.'); },
    // Вантаж, разом
    get cargo_net_t() { return tr('kpa.ttn.h_net', 'Маса вантажу нетто, у тоннах: без тари і без маси авто.'); },
    get cargo_gross_t() { return tr('kpa.ttn.h_gross', 'Маса вантажу брутто (з упаковкою), у тоннах. Для насипу дорівнює нетто.'); },
    get tare_t() { return tr('kpa.ttn.h_tare', 'Маса порожнього авто + причепа, з карток. Можна виправити для цієї ТТН.'); },
    get max_mass_t() { return tr('kpa.ttn.h_max_mass', 'Сума дозволених мас авто і причепа. Лише для попередження.'); },
    get total_mass() { return tr('kpa.ttn.h_total_mass', 'Тара + брутто вантажу.'); },
    get places_count() { return tr('kpa.ttn.h_places_count', 'Скільки місць усього. Друкується словами.'); },
    get accompanying_docs() { return tr('kpa.ttn.h_accompanying', 'Документи, що супроводжують вантаж: рахунок, сертифікати, довідки.'); },
    get total_amount() { return tr('kpa.ttn.h_total_amount', 'Загальна сума відпущеного вантажу з ПДВ. Порожньо — «ОЦВТ» для ціни власника або прочерк.'); },
    get vat_amount() { return tr('kpa.ttn.h_vat_amount', 'Сума ПДВ у загальній сумі, у гривнях.'); },
    get seal_note() { return tr('kpa.ttn.h_seal', 'Номер пломби, якщо вантаж опломбовано.'); },
    // Операції
    get op_gross() { return tr('kpa.ttn.h_op_gross', 'Маса брутто на цій операції: тара + вантаж, у тоннах.'); },
    get op_tare() { return tr('kpa.ttn.h_op_tare', 'Маса автопоїзда без вантажу, у тоннах.'); },
    get op_net() { return tr('kpa.ttn.h_op_net', 'Маса вантажу нетто, у тоннах.'); },
    get op_arrival() { return tr('kpa.ttn.h_op_arrival', 'Час прибуття на пункт, напр. 08:00.'); },
    get op_departure() { return tr('kpa.ttn.h_op_departure', 'Час вибуття з пункту, напр. 09:30.'); },
    get op_idle() { return tr('kpa.ttn.h_op_idle', 'Тривалість простою, напр. «0 год 30 хв».'); },
    // Підписи
    get received_by() { return tr('kpa.ttn.h_received', 'Хто прийняв вантаж до перевезення: водій або експедитор, ПІБ і посада.'); },
    get released_by() { return tr('kpa.ttn.h_released', 'Відповідальна особа вантажовідправника, яка здала вантаж: ПІБ і посада.'); },
    get accepted_by() { return tr('kpa.ttn.h_accepted', 'Відповідальна особа вантажоодержувача, яка прийняла вантаж: ПІБ і посада.'); },
}, party('customer'), party('shipper'), party('consignee'));

export function ttnHint(key) {
    return TTN_HINTS[key] || '';
}
