// Підказки «?» до полів форм Контроль+ (крім ТТН, її словник у ttn-hints.js): рахунки й акти, подорожній лист, ремонти, реквізити, «Інші документи».
// Один словник на форму; ключ — службовий ключ поля. Тексти короткі; поля без підказки (очевидні) просто не мають «?».
// Картки авто, причепа й водія беруть підказки з `hint` у специфікаціях полів (lib/registry.js).
import { tr } from './i18n.js';

export const DOC_HINTS = {
    get client() { return tr('kpa.hint.doc_client', 'Клієнт, на якого виписується документ. Його реквізити підставляться в PDF.'); },
    get date() { return tr('kpa.hint.doc_date', 'Дата документа.'); },
    get number() { return tr('kpa.hint.doc_number', 'Порожньо — номер присвоїться автоматично з префіксом із «Реквізитів». Власний номер можна вказати, якщо він вільний.'); },
    get currency() { return tr('kpa.hint.doc_currency', 'Валюта документа. Якщо не гривня — вкажіть курс НБУ.'); },
    get due() { return tr('kpa.hint.doc_due', 'Дата, до якої клієнт має оплатити рахунок.'); },
    get parent() { return tr('kpa.hint.doc_parent', 'Рахунок, за яким складається акт. Необовʼязково.'); },
    get rate() { return tr('kpa.hint.doc_rate', 'Офіційний курс НБУ: скільки гривень за 1 одиницю обраної валюти. Підставляється автоматично, його можна виправити.'); },
    get rate_date() { return tr('kpa.hint.doc_rate_date', 'Дата, на яку взято курс НБУ.'); },
};

export const TS_HINTS = {
    get doc_date() { return tr('kpa.hint.ts_doc_date', 'Дата видачі подорожнього листа.'); },
    get number() { return tr('kpa.hint.ts_number', 'Порожньо — номер присвоїться автоматично. Власний номер можна вказати, якщо він вільний.'); },
    get series() { return tr('kpa.hint.ts_series', 'Серія бланка подорожнього листа, якщо вона є.'); },
    get valid_from() { return tr('kpa.hint.ts_valid_from', 'З якої дати лист дійсний.'); },
    get valid_to() { return tr('kpa.hint.ts_valid_to', 'По яку дату лист дійсний.'); },
    get 'driver.tab_no'() { return tr('kpa.hint.ts_driver_tab_no', 'Табельний номер водія в компанії, якщо є.'); },
    get 'vehicle.garage_no'() { return tr('kpa.hint.ts_vehicle_garage_no', 'Внутрішній гаражний номер авто, якщо є.'); },
    get 'vehicle.fuel_load'() { return tr('kpa.hint.ts_vehicle_fuel_load', 'Норма витрати пального з вантажем, л на 100 км. За нею рахується нормативна витрата.'); },
    get 'vehicle.fuel_empty'() { return tr('kpa.hint.ts_vehicle_fuel_empty', 'Норма витрати пального порожнього авто, л на 100 км.'); },
    get 'task.feed_point'() { return tr('kpa.hint.ts_task_feed_point', 'Місце, куди авто подається під завантаження.'); },
    get 'task.via'() { return tr('kpa.hint.ts_task_via', 'Проміжні пункти маршруту, якщо є.'); },
    get 'task.loaded_km'() { return tr('kpa.hint.ts_task_loaded_km', 'Скільки кілометрів авто їде з вантажем. Решта пробігу рахується як порожній — це потрібно для нормативної витрати.'); },
    get 'depart.odometer'() { return tr('kpa.hint.ts_depart_odometer', 'Показання одометра на момент виїзду, км.'); },
    get 'depart.fuel_left'() { return tr('kpa.hint.ts_depart_fuel_left', 'Залишок пального в баку на момент виїзду, л.'); },
    get 'depart.fuel_issued'() { return tr('kpa.hint.ts_depart_fuel_issued', 'Скільки пального видано водієві на рейс, л.'); },
    get dispatcher() { return tr('kpa.hint.ts_dispatcher', 'ПІБ диспетчера, який відправляє авто в рейс.'); },
    get return_odometer() { return tr('kpa.hint.ts_return_odometer', 'Показання одометра після повернення, км.'); },
    get return_fuel_left() { return tr('kpa.hint.ts_return_fuel_left', 'Залишок пального в баку після повернення, л.'); },
};

export const REPAIR_HINTS = {
    get vehicle() { return tr('kpa.hint.repair_vehicle', 'Авто з автопарку, яке ремонтувалося.'); },
    get date() { return tr('kpa.hint.repair_date', 'Дата виконання ремонту.'); },
    get odometer() { return tr('kpa.hint.repair_odometer', 'Показання одометра авто на дату ремонту, км.'); },
    get works() { return tr('kpa.hint.repair_works', 'Що саме зроблено: короткий перелік робіт.'); },
    get provider() { return tr('kpa.hint.repair_provider', 'Назва СТО, де виконано ремонт.'); },
    get service() { return tr('kpa.hint.repair_service', 'Вартість робіт СТО, ₴.'); },
};

export const REQUISITES_HINTS = {
    get legal_name() { return tr('kpa.hint.requisites_legal_name', 'Повна назва юридичної особи або ПІБ ФОП, як у ЄДР.'); },
    get legal_form() { return tr('kpa.hint.requisites_legal_form', 'Організаційно-правова форма: ТОВ, ФОП тощо.'); },
    get edrpou() { return tr('kpa.hint.requisites_edrpou', 'Код ЄДРПОУ юридичної особи, 8 цифр.'); },
    get ipn() { return tr('kpa.hint.requisites_ipn', 'Для ФОП — РНОКПП, 10 цифр.'); },
    get vat_payer() { return tr('kpa.hint.requisites_vat_payer', 'Увімкніть, якщо компанія платник ПДВ: у документах буде ПДВ 20 %.'); },
    get vat_number() { return tr('kpa.hint.requisites_vat_number', 'Індивідуальний податковий номер платника ПДВ: 12 цифр (для ФОП — 10).'); },
    get iban() { return tr('kpa.hint.requisites_iban', 'Розрахунковий рахунок у форматі IBAN: UA і ще 27 цифр.'); },
    get bank_name() { return tr('kpa.hint.requisites_bank_name', 'Банк, у якому відкрито рахунок.'); },
    get legal_address() { return tr('kpa.hint.requisites_legal_address', 'Юридична адреса, як у ЄДР.'); },
    get doc_place() { return tr('kpa.hint.requisites_doc_place', 'Місто, яке вказується як місце складання актів і ТТН.'); },
    get signer_name() { return tr('kpa.hint.requisites_signer_name', 'ПІБ особи, яка підписує документи.'); },
    get signer_position() { return tr('kpa.hint.requisites_signer_position', 'Посада підписанта, напр. Директор.'); },
    get invoice_prefix() { return tr('kpa.hint.requisites_invoice_prefix', 'Додається перед номером рахунку, напр. РФ-.'); },
    get act_prefix() { return tr('kpa.hint.requisites_act_prefix', 'Додається перед номером акта, напр. АКТ-.'); },
    get ttn_prefix() { return tr('kpa.hint.requisites_ttn_prefix', 'Додається перед номером ТТН, напр. ТТН-.'); },
    get default_currency() { return tr('kpa.hint.requisites_default_currency', 'Валюта, яка підставляється в нові документи.'); },
    get default_vat_mode() { return tr('kpa.hint.requisites_default_vat_mode', 'Чи ціни в нових документах вказуються з ПДВ, чи без.'); },
};

export const OTHER_HINTS = {
    get title() { return tr('kpa.hint.other_title', 'Коротка назва, за якою документ легко знайти.'); },
    get cat() { return tr('kpa.hint.other_cat', 'Категорія для групування й пошуку.'); },
    get date() { return tr('kpa.hint.other_date', 'Дата документа.'); },
    get valid() { return tr('kpa.hint.other_valid', 'Дата, до якої документ діє, напр. строк дії договору чи поліса. Необовʼязково.'); },
    get client() { return tr('kpa.hint.other_client', 'Клієнт, до якого належить документ. Необовʼязково.'); },
    get vehicle() { return tr('kpa.hint.other_vehicle', 'Авто, до якого належить документ. Необовʼязково.'); },
    get driver() { return tr('kpa.hint.other_driver', 'Водій, до якого належить документ. Необовʼязково.'); },
    get calc() { return tr('kpa.hint.other_calc', 'Заявка, до якої належить документ. Необовʼязково.'); },
};
