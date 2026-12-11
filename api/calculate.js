import { enforceRateLimit } from '../lib/rate-limit.js';
import { createClient } from '@supabase/supabase-js';
import { USER_BLOCKED_ERROR, userIsBlocked } from '../lib/account-block.js';
import { localizeResponse, requestLang } from '../lib/i18n-server.js';
import { isKpRequest, KP_TRIAL_EXPIRED_TEXT } from '../lib/kp-request.js';
import { isDemoAccess, isOrgReadOnly, loadOrgContract, loadPaidUntil, withManualAccess } from '../lib/billing/access.js';

const TRIAL_EXPIRED_TEXT = 'Тріал закінчився: акаунт у режимі «лише читання». Оплатіть тариф, щоб створювати розрахунки.'; // srv.err.calc.trial_expired_pay
const CONTRACT_EXPIRED_TEXT = 'Тріал закінчився: акаунт у режимі «лише читання». Замовте договір, щоб створювати розрахунки.'; // srv.err.calc.trial_expired_contract
async function trialExpiredText(supabase, orgId, req, user) {
    if (isKpRequest(req, user)) return KP_TRIAL_EXPIRED_TEXT;
    return (await loadOrgContract(supabase, orgId)) === null ? TRIAL_EXPIRED_TEXT : CONTRACT_EXPIRED_TEXT;
}
import { composeTripFact } from '../lib/trip-fact.js';

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Скільки розрахунків на добу дозволено в демо-режимі (акаунт без схвалення адміністратором)
const DEMO_DAILY_LIMIT = 5;

// AdBlue «Є», а норма чи ціна порожні: беремо типові значення, а не 0.
export const DEFAULT_ADBLUE_RATE = 2.5;   // л/100 км
export const DEFAULT_ADBLUE_PRICE = 18;   // грн/л

// Необов'язкові статті: порожньо чи 0 → стаття рахується як 0, і про це
// повертаємо попередження. Типових значень тут не підставляємо.
const OPTIONAL_COSTS = [
    // i18n-uk-source:start мітки статей витрат для тексту результату: канон у даних, переклад на клієнті в 1d
    { key: 'amort', label: 'Амортизація' },
    { key: 'admin', label: 'Адміністративні витрати' },
    { key: 'otherOperating', label: 'Інші операційні витрати' },
    { key: 'otherExpenses', label: 'Інші витрати' },
    { key: 'repair', label: 'Ремонти та інші оп. витрати' },
    { key: 'fin', label: 'Фінансові витрати (кредити)' },
    { key: 'driverRateLoad', label: 'Ставка водія з вантажем', when: b => (b.driverPayMode || 'km') === 'km' },
    { key: 'driverRateEmpty', label: 'Ставка водія порожнім', when: b => (b.driverPayMode || 'km') === 'km' },
    { key: 'driverPctVal', label: 'Відсоток водія від фрахту', when: b => b.driverPayMode === 'pct' },
    { key: 'perDiem', label: 'Добові' },
    { key: 'toCost', label: 'Вартість ТО' },
    { key: 'tireCost', label: 'Ціна однієї шини' },
    { key: 'tireCount', label: 'Кількість шин' },
    { key: 'washCost', label: 'Вартість промивки цистерни', when: b => (b.trailerType || 'зерновоз') === 'цистерна' },
    { key: 'washFreq', label: 'Промивок на рік', when: b => (b.trailerType || 'зерновоз') === 'цистерна' },
    { key: 'refFuelRate', label: 'Витрата пального рефрижератора', when: b => (b.trailerType || 'зерновоз') === 'рефрижератор' },
    { key: 'refHours', label: 'Години роботи рефрижератора', when: b => (b.trailerType || 'зерновоз') === 'рефрижератор' }
    // i18n-uk-source:end
];

export function emptyCostWarnings(body) {
    body = body || {};
    return OPTIONAL_COSTS
        .filter(item => !item.when || item.when(body))
        .filter(item => !(parseFloat(body[item.key]) > 0))
        .map(item => ({ key: item.key, label: item.label }));
}

// Чистий розрахунок рейсу. Арифметика та сама, що віддає POST /api/calculate.
// Авторизація, демо-ліміт і поле demo лишаються в handler.
// Публічний результат округлюється як і раніше. Незаокруглені маржа, EBITDA
// й амортизація лишаються лише для суми кількох авто.
export function calculateTrip(body) {
    const computed = computeTrip(body);
    if (!computed || computed.status) return computed;
    return computed.public;
}

// fact (лише calculateTripFact, lib/trip-fact.js): фактичні км, доби на ходку, оплачений простій і
// незаплановані витрати замість планових. Без fact — рівно той самий розрахунок, що й раніше.
function computeTrip(body, fact) {
    body = body || {};

    // 1. Вхідні параметри
    const calcType = body.calcType || 'фоп'; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const returnMode = body.returnMode || 'циклічний'; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const trailerType = body.trailerType || 'зерновоз'; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const roadQuality = parseFloat(body.roadQuality) || 1.0;
    const dist = parseFloat(body.dist);
    const podachaDist = parseFloat(body.podachaDist) || 0;
    const contractVolume = parseFloat(body.volume) || 0; // у разовому рейсі обсяг не використовується (норма × авто)
    const normWeight = parseFloat(body.normWeight);
    const carsCount = parseFloat(body.carsCount);
    const daysPerTrip = parseFloat(body.daysPerTrip);
    const idleDays = parseFloat(body.idleDays) || 0;
    // Валюта контракту: розцінка, простій, зворотний вантаж і супутні витрати
    // приходять у ній. Пальне, ТО і накладні лишаються в гривні, тому суми
    // контракту переводимо в грн за курсом, який клієнт взяв з НБУ.
    const contractCurrency = String(body.contractCurrency || 'UAH').toUpperCase();
    let fxRate = 1;
    if (contractCurrency === 'USD' || contractCurrency === 'EUR') {
        fxRate = parseFloat(body.fxRate);
        if (!(fxRate >= 10 && fxRate <= 200)) {
            return {
                status: 400,
                code: 'BAD_FX',
                error: 'Немає курсу НБУ для валюти контракту. Оновіть сторінку.' // srv.err.calc.bad_fx
            };
        }
    } else if (contractCurrency !== 'UAH') {
        return { status: 400, code: 'BAD_CCY', error: 'Валюта контракту: гривня, долар або євро.' }; // srv.err.calc.bad_currency
    }
    const idleRate = (parseFloat(body.idleRate) || 0) * fxRate;
    const rate = parseFloat(body.rate) * fxRate;

    // ПДВ-кредит на вхідні витрати отримує лише платник ПДВ (безготівковий розрахунок).
    // ФОП і готівка платять повну ціну — тому дільник застосовуємо умовно, а не завжди.
    const vatDivisor = calcType === 'безготівковий' ? 1.2 : 1.0; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)

    // 2. Пальне та AdBlue
    const season = body.season || 'стандарт'; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    let seasonCoeff = 1.0;
    if (season === 'літо') seasonCoeff = 1.05; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    else if (season === 'зима') seasonCoeff = 1.10; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)

    const fuelLoadRate = parseFloat(body.fuelLoad) * seasonCoeff * roadQuality;
    const fuelEmptyRate = parseFloat(body.fuelEmpty) * seasonCoeff * roadQuality;
    const fuelPrice = parseFloat(body.fuelPrice);

    const useAdblue = body.useAdblue !== false; // за замовчуванням увімкнено, якщо не передано інше
    const adblueRate = useAdblue ? (parseFloat(body.adblueConsumption) || DEFAULT_ADBLUE_RATE) : 0;
    const adbluePrice = useAdblue ? (parseFloat(body.adbluePrice) || DEFAULT_ADBLUE_PRICE) : 0;

    // 3. Зарплата та добові
    const driverPayMode = body.driverPayMode || 'km';
    const driverRateLoad = parseFloat(body.driverRateLoad) || 0;
    const driverRateEmpty = parseFloat(body.driverRateEmpty) || 0;
    const driverPctVal = parseFloat(body.driverPctVal) || 0;
    const perDiem = parseFloat(body.perDiem) || 0;

    // 4. ТО, Шини, спецвитрати причепа
    const toCost = parseFloat(body.toCost) || 0;
    const toPeriod = parseFloat(body.toPeriod);
    const tireCost = parseFloat(body.tireCost) || 0;
    const tireCount = parseFloat(body.tireCount) || 0;
    const tireMileage = parseFloat(body.tireMileage);

    const washCost = parseFloat(body.washCost) || 0;      // цистерна: промивка
    const washFreq = parseFloat(body.washFreq) || 0;      // раз/рік
    const refFuelRate = parseFloat(body.refFuelRate) || 0; // рефрижератор: л/год
    const refHours = parseFloat(body.refHours) || 0;       // годин/рейс

    // 4б. Супутні витрати (платні дороги, кордон, брокер, страховка, паром) — за рейс/ходку
    const useExtras = body.useExtras === true;
    const tollCost = useExtras ? (parseFloat(body.tollCost) || 0) * fxRate : 0;
    const borderCost = useExtras ? (parseFloat(body.borderCost) || 0) * fxRate : 0;
    const brokerCost = useExtras ? (parseFloat(body.brokerCost) || 0) * fxRate : 0;
    const greenCardCost = useExtras ? (parseFloat(body.greenCardCost) || 0) * fxRate : 0;
    const ferryCost = useExtras ? (parseFloat(body.ferryCost) || 0) * fxRate : 0;

    // 5. Накладні витрати (амортизація/фін. витрати — не VAT-товар, ремонт — VAT-товар)
    const amortYear = parseFloat(body.amort) || 0;
    const adminYear = parseFloat(body.admin) || 0;
    const otherOpYear = parseFloat(body.otherOperating) || 0;   // "Інші операційні витрати"
    const otherExpYear = parseFloat(body.otherExpenses) || 0;   // "Накладні витрати. Інші витрати"
    const repairYear = parseFloat(body.repair) || 0;
    const finYear = parseFloat(body.fin) || 0;
    const totalFleet = parseFloat(body.totalFleet);
    const workDaysYear = 365;

    // --- ХОДКИ ТА ПРОБІГИ ---
    let tripsCount = 0;
    let actualVolume = contractVolume;
    let totalLoadedKm = 0;
    let totalEmptyKm = 0;
    const totalPodachaKm = podachaDist * carsCount;

    if (returnMode === 'разовий') { // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
        tripsCount = carsCount;
        actualVolume = normWeight * carsCount;
        totalLoadedKm = dist * carsCount;
        totalEmptyKm = 0;
    } else {
        tripsCount = normWeight > 0 ? Math.ceil(contractVolume / normWeight) : 0;
        actualVolume = contractVolume;
        totalLoadedKm = dist * tripsCount;
        totalEmptyKm = dist * Math.max(0, tripsCount - carsCount);
    }

    // --- КРУГОРЕЙС: B→C (порожнім) → C→D (вантаженим) → D→A (порожнім) ---
    // Після розвантаження в B авто їде порожнім до C, вантаженим до D і порожнім назад в A.
    // Доступні зворотні ходки: разовий — по одній на авто (порожнього повернення в розрахунку
    // немає, тож контур — нові км); циклічний — усі ходки: наявні порожні повернення B→A
    // замінюються контуром, а останнє повернення кожного авто теж може бути завантаженим.
    // Використано = min(доступні, ceil(обсяг зворотного / норма)); неповна ходка — з фактичними тоннами.
    const isRoundTrip = body.isRoundTrip === true;
    const rtTransferDist = isRoundTrip ? (parseFloat(body.rtTransferDist) || 0) : 0;
    const rtBackhaulDist = isRoundTrip ? (parseFloat(body.rtBackhaulDist) || 0) : 0;
    const rtReturnDist = isRoundTrip ? (parseFloat(body.rtReturnDist) || 0) : 0;
    const rtTotalVolumeAvailable = isRoundTrip ? (parseFloat(body.rtTotalVolume) || 0) : 0;
    const rtRate = isRoundTrip ? ((parseFloat(body.rtRate) || 0) * fxRate) : 0;
    if (isRoundTrip) {
        const rtMissing = missingRoundTripFields(body);
        if (rtMissing.length) {
            return {
                status: 400,
                code: 'MISSING_FIELDS',
                error: 'Заповніть: ' + rtMissing.map((key) => REQUIRED_FIELD_LABELS[key]).join(', '), // srv.err.calc.fill_in
                fields: rtMissing
            };
        }
    }

    const emptyReturnsInPlan = returnMode === 'разовий' ? 0 : Math.max(0, tripsCount - carsCount); // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const numReturnLegs = returnMode === 'разовий' ? carsCount : tripsCount; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const legsByVolume = normWeight > 0 ? Math.ceil(rtTotalVolumeAvailable / normWeight - 1e-9) : 0;
    const rtLegsUsed = isRoundTrip ? Math.min(numReturnLegs, legsByVolume) : 0;
    const rtVolumeTotal = Math.min(rtTotalVolumeAvailable, rtLegsUsed * normWeight);
    const rtIncome = rtVolumeTotal * rtRate;

    // Дні контуру: та сама швидкість, що в основному рейсі (км з вантажем + порожні) / (ходки × діб на ходку).
    const baseRunKm = totalLoadedKm + totalEmptyKm;
    const baseRunDays = tripsCount * daysPerTrip;
    const kmPerDay = baseRunDays > 0 ? baseRunKm / baseRunDays : 0;
    const rtLoopKm = rtTransferDist + rtBackhaulDist + rtReturnDist;
    const rtReplacedLegs = Math.min(rtLegsUsed, emptyReturnsInPlan);
    const rtNewLegs = rtLegsUsed - rtReplacedLegs;
    let rtExtraKm = 0;
    if (rtLegsUsed > 0) {
        totalEmptyKm = Math.max(0, totalEmptyKm - rtReplacedLegs * dist + rtLegsUsed * (rtTransferDist + rtReturnDist));
        totalLoadedKm += rtLegsUsed * rtBackhaulDist;
        rtExtraKm = rtReplacedLegs * (rtLoopKm - dist) + rtNewLegs * rtLoopKm;
    }
    const rtExtraDays = kmPerDay > 0 ? Math.max(0, rtExtraKm / kmPerDay) : 0;

    // Факт: пробіг на все замовлення (з вантажем / порожнім, уже з кругорейсом). Подача лишається плановою.
    const planLoadedKm = totalLoadedKm;
    const planEmptyKm = totalEmptyKm;
    // null — «як у плані»: плановий пробіг без жодного перерахунку (факт = план до копійки).
    if (fact) {
        if (fact.loadedKm !== null) totalLoadedKm = fact.loadedKm;
        if (fact.emptyKm !== null) totalEmptyKm = fact.emptyKm;
    }

    // --- ДОХІД ---
    // Факт: компенсація лише за оплачений простій (плановий простій не переноситься), ставка — у валюті контракту.
    const idleCompensationTotal = (fact ? fact.paidIdleDays * (fact.idleRate * fxRate) : idleDays * idleRate) * (returnMode === 'разовий' ? carsCount : tripsCount); // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const grossIncome = (actualVolume * rate) + rtIncome + idleCompensationTotal;

    // --- ПДВ і "Чистий дохід" ---
    // Для безготівкового доходу база для маржі/прибутку — це дохід БЕЗ ПДВ (gross/1.2),
    // так само як витрати рахуються без ПДВ (vatDivisor вище). ПДВ тут не окрема "витрата" —
    // це податок, що йде транзитом державі, і його просто виключають з бази, а не віднімають
    // окремим рядком (інакше він списався б двічі: і тут, і в taxesTotal нижче).
    let netIncome = grossIncome;
    if (calcType === 'безготівковий') { // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
        netIncome = grossIncome / 1.2;
    }

    // --- ПОДАТКИ ФОП (рахуються один раз, після EBITDA) ---
    // Для безготівкового тут 0: ПДВ уже виключений вище через netIncome, а не через цю статтю.
    let taxesTotal = 0;
    if (calcType === 'фоп') { // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
        taxesTotal = grossIncome * 0.06; // 5% ЄП + 1% ВЗ
    }
    // 'готівка' і 'безготівковий' — податок тут не рахуємо (для 'готівка' його й немає)

    // --- ПРЯМІ ВИТРАТИ ---
    const fuelLoadCost = (totalLoadedKm * fuelLoadRate / 100) * (fuelPrice / vatDivisor);
    const fuelEmptyCost = (totalEmptyKm * fuelEmptyRate / 100) * (fuelPrice / vatDivisor);
    const fuelPodachaCost = (totalPodachaKm * fuelEmptyRate / 100) * (fuelPrice / vatDivisor);

    let refFuelCost = 0;
    if (trailerType === 'рефрижератор' && refFuelRate > 0) { // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
        refFuelCost = refFuelRate * refHours * (fuelPrice / vatDivisor) * (returnMode === 'разовий' ? carsCount : tripsCount); // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
        if (rtLegsUsed > 0 && dist > 0) {
            refFuelCost += refFuelRate * refHours * (rtBackhaulDist / dist) * (fuelPrice / vatDivisor) * rtLegsUsed;
        }
    }

    const fuelTotal = fuelLoadCost + fuelEmptyCost + fuelPodachaCost + refFuelCost;
    const totalAllKm = totalLoadedKm + totalEmptyKm + totalPodachaKm;

    let adblueTotal = 0;
    if (useAdblue) {
        adblueTotal = (totalAllKm * adblueRate / 100) * (adbluePrice / vatDivisor);
    }

    let salaryTotal = 0;
    if (driverPayMode === 'km') {
        salaryTotal = (totalLoadedKm * driverRateLoad) + ((totalEmptyKm + totalPodachaKm) * driverRateEmpty);
    } else {
        salaryTotal = grossIncome * (driverPctVal / 100);
    }
    const esvTotal = salaryTotal * 0.22;

    // Загальна кількість "діб у рейсі" по всьому парку разом, з урахуванням простою
    const planTripDays = tripsCount * (daysPerTrip + idleDays) + rtExtraDays;
    // Факт: фактичні доби на ходку × ходки; контур кругорейсу й простій уже всередині фактичного часу.
    // null — «як у плані»: рівно планові доби (з контуром кругорейсу), без ділення й множення на ходки.
    const totalTripDays = fact && fact.tripDays !== null ? tripsCount * fact.tripDays : planTripDays;
    const perDiemTotal = totalTripDays * perDiem;
    const driverTotal = salaryTotal + esvTotal + perDiemTotal;

    const toCostAdj = toCost * (1 + (roadQuality - 1) * 0.5);
    const tireCostAdj = tireCost * (1 + (roadQuality - 1) * 0.5);

    const toPerKm = (toCostAdj / vatDivisor) / toPeriod;
    const tirePerKm = (tireCostAdj / vatDivisor) * tireCount / tireMileage;
    const toTotal = totalAllKm * toPerKm;
    const tireTotal = totalAllKm * tirePerKm;

    let tankWashTotal = 0;
    if (trailerType === 'цистерна' && washCost > 0) { // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
        // Промивка — витрата всього парку за рік, розподіляємо на цей рейс пропорційно дням
        const annualTankWash = (washCost * washFreq) / vatDivisor;
        tankWashTotal = (annualTankWash / totalFleet / workDaysYear) * totalTripDays;
    }

    const repairDaily = (repairYear / vatDivisor) / (totalFleet * workDaysYear);
    const repairTotal = repairDaily * totalTripDays;

    const maintenanceTotal = toTotal + tireTotal + repairTotal + tankWashTotal;

    // Супутні витрати — разові на рейс/ходку (платні дороги, кордон, брокер, зелена карта, паром)
    const extrasPerTrip = tollCost + borderCost + brokerCost + greenCardCost + ferryCost;
    // Дороги, кордон, паром прив'язані до маршруту A→B — на C→D не копіюємо. Зелена карта —
    // періодний поліс авто: на зворотну ходку того самого авто НЕ множиться (greenCardCost лише в extrasPerTrip).
    // Брокер (документи на партію вантажу) — на кожну завантажену зворотну ходку.
    const extrasTotal = extrasPerTrip * (returnMode === 'разовий' ? carsCount : tripsCount) + brokerCost * rtLegsUsed; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)

    const directCostsBase = fuelTotal + adblueTotal + driverTotal + maintenanceTotal + extrasTotal;
    // Факт: незаплановані витрати (грн) — як супутні витрати вище: без дільника ПДВ і без курсу.
    const directCostsTotal = fact ? directCostsBase + fact.extraCosts : directCostsBase;
    const marginalIncome = netIncome - directCostsTotal;

    // --- НАКЛАДНІ ВИТРАТИ ---
    // EBITDA за визначенням — прибуток ДО амортизації й фінансових витрат, тому вони
    // не повинні зменшувати EBITDA; віднімаються лише на етапі netProfit (як і в Excel:
    // I41=I36-SUM(адмін,інші_оп,інші_витрати), I44=I41-SUM(амортизація,фін.витрати)).
    const dailyAdmin = adminYear / (totalFleet * workDaysYear);
    const dailyOtherOp = otherOpYear / (totalFleet * workDaysYear);
    const dailyOtherExp = otherExpYear / (totalFleet * workDaysYear);
    const dailyAmort = amortYear / (totalFleet * workDaysYear);
    const dailyFin = finYear / (totalFleet * workDaysYear);

    const ebitdaOverheadTotal = (dailyAdmin + dailyOtherOp + dailyOtherExp) * totalTripDays;
    const postEbitdaTotal = (dailyAmort + dailyFin) * totalTripDays;
    const overheadTotal = ebitdaOverheadTotal + postEbitdaTotal; // повна сума, для беззбитковості й діаграми

    const ebitda = marginalIncome - ebitdaOverheadTotal;
    const netProfit = ebitda - postEbitdaTotal - taxesTotal; // тепер амортизація/фін віднімаються тут, а не в EBITDA

    const profitabilityPct = netIncome > 0 ? (netProfit / netIncome) * 100 : 0;

    // --- Точка беззбитковості: розцінка (грн/т, у тих же одиницях, що вводить користувач —
    // з ПДВ для безготівкового), при якій відповідний показник дорівнює нулю. ---
    // Дохід залежить від розцінки R: gross(R) = R*об'єм + фіксований дохід (зворотний вантаж, простій).
    // База для маржі: gross/1.2 (безготівковий) або gross. Податок ФОП = 6% від gross.
    // Якщо ЗП водія у % від фрахту — вона теж залежить від R (ЗП + ЄСВ = 1.22*pct*gross).
    const vatFactor = calcType === 'безготівковий' ? 1.2 : 1.0; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const taxRate = calcType === 'фоп' ? 0.06 : 0; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const driverPctK = driverPayMode === 'pct' ? 1.22 * driverPctVal / 100 : 0;
    const nonRateDirect = directCostsTotal - (driverPayMode === 'pct' ? salaryTotal + esvTotal : 0);
    const fixedIncome = rtIncome + idleCompensationTotal;

    const breakevenRate = (costBase, extraCoef) => {
        const k = 1 / vatFactor - driverPctK - extraCoef; // частка кожної гривні брудного доходу, що лишається після ПДВ/ЗП%/податку
        if (actualVolume <= 0 || k <= 0) return null;     // за такої схеми беззбитковість недосяжна
        return Math.max(0, (costBase / k - fixedIncome) / actualVolume);
    };
    const beMargin = breakevenRate(nonRateDirect, 0);
    const beEbitda = breakevenRate(nonRateDirect + ebitdaOverheadTotal, 0);
    const beFull = breakevenRate(nonRateDirect + ebitdaOverheadTotal + postEbitdaTotal, taxRate);

    const roundOrNull = v => (v === null ? null : Math.round(v));
    const breakevenMarginPerTon = roundOrNull(beMargin);
    const breakevenEbitdaPerTon = roundOrNull(beEbitda);
    const breakevenFullPerTon = roundOrNull(beFull);
    const breakevenGapPerTon = beFull === null ? null : Math.round(rate - beFull);           // >0 запас, <0 дефіцит
    const breakevenExVatPerTon = (calcType === 'безготівковий' && beFull !== null) ? Math.round(beFull / 1.2) : null; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const rateExVatPerTon = Math.round(rate / 1.2);

    const detailedRows = [
        // i18n-uk-source:start текст результату розрахунку: канон у даних (історія, експорти, пошук підрядків на клієнті), переклад на клієнті в 1d
        { name: '⛽ Пальне (ДП завантажений + порожній + подача' + (refFuelCost > 0 ? ' + реф' : '') + ')', val: Math.round(fuelTotal) },
        { name: useAdblue ? '💧 Рідина AdBlue' : '💧 Рідина AdBlue (вимкнено)', val: Math.round(adblueTotal) },
        { name: '👨‍✈️ Зарплата екіпажу + ЄСВ (22%) + Добові', val: Math.round(driverTotal) },
        { name: '🔧 ТО, Шини та Ремонти' + (tankWashTotal > 0 ? ' + промивка цистерни' : ''), val: Math.round(maintenanceTotal) },
        ...(useExtras ? [{ name: '🌍 Супутні витрати (дороги, кордон, брокер, страховка, паром)', val: Math.round(extrasTotal) }] : []),
        ...(fact && fact.extraCosts > 0 ? [{ name: '🧾 Незаплановані витрати (факт)', val: Math.round(fact.extraCosts) }] : []),
        { name: '🏢 Накладні до EBITDA (адмін + інші операційні + інші витрати)', val: Math.round(ebitdaOverheadTotal) },
        { name: '📉 Амортизація та фінансові витрати (після EBITDA)', val: Math.round(postEbitdaTotal) },
        { name: '🏛️ Податки (ФОП / ПДВ)', val: Math.round(taxesTotal) }
    ];

    const isOneOffMode = returnMode === 'разовий';
    let tripVolumeText = isOneOffMode
        ? `Об'єм разового рейсу: ${actualVolume.toFixed(1)} т (${carsCount} авто по ${normWeight} т)`
        : `Об'єм вивозу: ${tripsCount} ходок (${actualVolume} т)`;

    // Чесна підказка, якщо зворотного вантажу більше, ніж можна довезти цими авто.
    const rtWarning = isRoundTrip && rtTotalVolumeAvailable - rtVolumeTotal > 0.0005
        ? `Зворотний вантаж: враховано ${formatCalcTons(rtVolumeTotal)} з ${formatCalcTons(rtTotalVolumeAvailable)} т — на решту не вистачає авто`
        : '';

    if (isRoundTrip) {
        tripVolumeText += ` | 🔄 Кругорейс: ${rtLegsUsed} з ${numReturnLegs} зворотних ходок (${formatCalcTons(rtVolumeTotal)} т)`;
    }

    // Без кругорейсу текст лишається колишнім (golden-результати не змінюються).
    const rtInfoText = isRoundTrip
        ? `Зворотних ходок: ${rtLegsUsed} з ${numReturnLegs} доступних, ${formatCalcTons(rtVolumeTotal)} т` + (rtWarning ? ' | ⚠️ ' + rtWarning : '')
        : (emptyReturnsInPlan > 0 ? `Доступно зворотних ходок: ${emptyReturnsInPlan} | Використано: 0 (обмежено обсягом вантажу)` : '');

    const podachaText = totalPodachaKm > 0
        ? `Витрати на подачу: ${Math.round(fuelPodachaCost)} грн (${totalPodachaKm} км)`
        : '';

    const fuelSummaryText = `⛽ Пальне: заг. пробіг ${totalAllKm} км | Витрати: ${Math.round(fuelTotal)} грн`;
    const adblueSummaryText = useAdblue
        ? `💧 AdBlue: витрати ${Math.round(adblueTotal)} грн`
        : '💧 AdBlue: не використовується';
        // i18n-uk-source:end

    // Структуровані дані результату (адитивно): клієнт малює текст екрана мовою інтерфейсу (PR 1d). Лише коди, числа й параметри.
    // Старі текстові поля вище лишаються без змін (канон у даних, golden, історія).
    const rowKeys = [
        ['fuel', refFuelCost > 0 ? { ref: true } : {}],
        ['adblue', useAdblue ? {} : { disabled: true }],
        ['crew', {}],
        ['maintenance', tankWashTotal > 0 ? { wash: true } : {}],
        ...(useExtras ? [['extras', {}]] : []),
        ...(fact && fact.extraCosts > 0 ? [['fact_extra', {}]] : []),
        ['overhead', {}],
        ['amort', {}],
        ['taxes', {}]
    ];
    const view = {
        rows: detailedRows.map((row, i) => ({ key: rowKeys[i][0], flags: rowKeys[i][1], val: row.val })),
        volume: isOneOffMode
            ? { kind: 'one_off', volume: actualVolume, carsCount, normWeight }
            : { kind: 'export', volume: actualVolume, tripsCount },
        rtInfo: isRoundTrip
            ? { kind: 'round_trip', used: rtLegsUsed, total: numReturnLegs, tons: rtVolumeTotal, ...(rtWarning ? { warning: { used: rtVolumeTotal, all: rtTotalVolumeAvailable } } : {}) }
            : (emptyReturnsInPlan > 0 ? { kind: 'available_unused', n: emptyReturnsInPlan } : null),
        podacha: totalPodachaKm > 0 ? { kind: 'single', cost: Math.round(fuelPodachaCost), km: totalPodachaKm } : null,
        fuel: { kind: 'single', km: totalAllKm, cost: Math.round(fuelTotal) },
        adblue: { used: !!useAdblue, cost: Math.round(adblueTotal) },
        warnings: emptyCostWarnings(body).map((item) => item.key)
    };
    if (isRoundTrip) view.volume.roundTrip = { used: rtLegsUsed, total: numReturnLegs, tons: rtVolumeTotal };

    return {
        public: {
            contractCurrency,
            fxRate,
            grossIncome: Math.round(grossIncome),
            netIncome: Math.round(netIncome),
            marginalIncome: Math.round(marginalIncome),
            marginPerTon: actualVolume > 0 ? Math.round(marginalIncome / actualVolume) : 0,
            ebitda: Math.round(ebitda),
            ebitdaPerTon: actualVolume > 0 ? Math.round(ebitda / actualVolume) : 0,
            netProfit: Math.round(netProfit),
            profitabilityPct,
            breakevenMarginPerTon,
            breakevenEbitdaPerTon,
            breakevenFullPerTon,
            breakevenGapPerTon,
            breakevenExVatPerTon,
            rateExVatPerTon,
            fuelAndAdblueTotal: Math.round(fuelTotal + adblueTotal),
            driverTotal: Math.round(driverTotal),
            toTotal: Math.round(maintenanceTotal),
            extrasTotal: Math.round(extrasTotal),
            overheadTotal: Math.round(overheadTotal),
            taxesTotal: Math.round(taxesTotal),
            detailedRows,
            warnings: emptyCostWarnings(body),

            tripVolumeText,
            rtInfoText,
            ...(isRoundTrip ? { rtWarning, rtVolumeUsed: Math.round(rtVolumeTotal * 1000) / 1000 } : {}),
            podachaText,
            fuelSummaryText,
            adblueSummaryText,
            view
        },
        raw: {
            fuelKm: totalAllKm,
            rtVolumeTotal,
            rtVolumeAvailable: rtTotalVolumeAvailable,
            marginalIncome,
            ebitda,
            postEbitdaTotal,
            // План рейсу для редактора факту (lib/trip-fact.js); у публічний результат не потрапляє.
            tripsCount,
            planLoadedKm,
            planEmptyKm,
            podachaKm: totalPodachaKm,
            planTripDays,
            rtExtraDays,
            daysPerTrip,
            idleDays
        }
    };
}

const VEHICLE_TRAILERS = ['зерновоз', 'рефрижератор', 'тент', 'цистерна']; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)

function formatCalcTons(value) {
    const n = Math.round(Number(value) * 1000) / 1000;
    return Number.isFinite(n) ? String(n) : '0';
}

function positiveCalcNumber(value) {
    const n = Number(value);
    return n > 0 ? n : null;
}

// Тонни в тисячних: остання частка забирає залишок, тож сума дорівнює обсягу.
export function splitTonnageShares(totalTons, weights) {
    const count = Array.isArray(weights) ? weights.length : 0;
    const total = Math.round(Number(totalTons) * 1000);
    if (!(count > 0) || !(total > 0)) return [];
    const clean = weights.map(function (weight) {
        const n = Number(weight);
        return n > 0 ? n : 0;
    });
    const sumWeights = clean.reduce(function (sum, n) { return sum + n; }, 0);
    const even = !(sumWeights > 0);
    const shares = [];
    let used = 0;
    for (let i = 0; i < count; i++) {
        if (i === count - 1) {
            shares.push((total - used) / 1000);
            break;
        }
        const share = even
            ? Math.floor(total / count)
            : Math.floor(total * clean[i] / sumWeights);
        used += share;
        shares.push(share / 1000);
    }
    return shares;
}

// Зворотний вантаж між авто: жадібно, авто за авто, до місткості його зворотних ходок
// (доступні ходки × норма: разовий — 1 ходка, циклічний — усі ходки авто). Так немає напівпорожніх
// контурів на кількох авто й хибного «враховано X з Y т», коли все влазить. Решта — нерозподілена.
function returnCargoShares(base, assignments) {
    let left = Math.round((parseFloat(base.rtTotalVolume) || 0) * 1000);
    return assignments.map(function (assignment) {
        const slice = vehicleSlicePayload(base, assignment);
        const norm = parseFloat(slice.normWeight);
        const legs = !(norm > 0) ? 0
            : (String(slice.returnMode) === 'разовий' ? 1 : Math.ceil((parseFloat(slice.volume) || 0) / norm)); // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
        const capacity = Math.round(legs * norm * 1000);
        const share = Math.max(0, Math.min(left, capacity));
        left -= share;
        return share / 1000;
    });
}

function vehicleSlicePayload(base, assignment, rtShare) {
    const slice = {};
    Object.keys(base || {}).forEach(function (key) {
        if (key !== 'vehicles' && key !== 'vehicleSplitMode') slice[key] = base[key];
    });
    slice.carsCount = 1;
    const tons = Number(assignment.tonnage);
    if (String(slice.returnMode) === 'разовий') slice.normWeight = tons; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    else slice.volume = tons;
    const fuelLoad = positiveCalcNumber(assignment.fuelLoad);
    const fuelEmpty = positiveCalcNumber(assignment.fuelEmpty);
    if (fuelLoad !== null) slice.fuelLoad = fuelLoad;
    if (fuelEmpty !== null) slice.fuelEmpty = fuelEmpty;
    if (assignment.useAdblue === false) {
        slice.useAdblue = false;
        slice.adblueConsumption = 0;
    } else if (assignment.useAdblue === true) {
        slice.useAdblue = true;
        const rate = positiveCalcNumber(assignment.adblueConsumption);
        if (rate !== null) slice.adblueConsumption = rate;
    }
    if (VEHICLE_TRAILERS.indexOf(assignment.trailerType) >= 0) slice.trailerType = assignment.trailerType;
    if (String(slice.returnMode) !== 'разовий') { // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
        const capacity = positiveCalcNumber(assignment.payloadTons);
        if (capacity !== null) slice.normWeight = capacity;
    }
    // Зворотний вантаж ділиться між авто (див. sumVehicleTrips), а не дається кожному повністю.
    if (slice.isRoundTrip === true && rtShare !== undefined) {
        if (rtShare > 0) slice.rtTotalVolume = rtShare;
        else slice.isRoundTrip = false; // цьому авто зворотного вантажу не дісталось
    }
    return slice;
}

function vehicleSlicePayloads(base, assignments, rtShares) {
    return assignments.map(function (assignment, index) {
        return vehicleSlicePayload(base, assignment, base && base.isRoundTrip === true ? (rtShares[index] || 0) : undefined);
    });
}

// Факт на все замовлення → частки авто. Км — пропорційно плановим км авто (план 0 — пропорційно ходкам),
// незаплановані витрати — пропорційно ходкам; доби на ходку, оплачений простій і ставка — однакові для всіх.
// Факт = план → кожне авто отримує рівно свій плановий пробіг. null («як у плані») лишається null для кожного
// авто: тоді авто рахує власні планові км і доби, а не частку середнього.
function vehicleFactShares(payloads, fact) {
    const plans = [];
    for (let i = 0; i < payloads.length; i++) {
        const computed = computeTrip(payloads[i]);
        if (computed.status) return computed;
        plans.push(computed.raw);
    }
    const trips = plans.map(function (raw) { return raw.tripsCount; });
    const loaded = fact.loadedKm === null ? trips.map(function () { return null; })
        : shareAmong(fact.loadedKm, plans.map(function (raw) { return raw.planLoadedKm; }), trips);
    const empty = fact.emptyKm === null ? trips.map(function () { return null; })
        : shareAmong(fact.emptyKm, plans.map(function (raw) { return raw.planEmptyKm; }), trips);
    const extra = shareAmong(fact.extraCosts, trips, trips);
    return plans.map(function (raw, i) {
        return {
            tripDays: fact.tripDays,
            paidIdleDays: fact.paidIdleDays,
            idleRate: fact.idleRate,
            loadedKm: loaded[i],
            emptyKm: empty[i],
            extraCosts: extra[i]
        };
    });
}

function shareAmong(total, weights, fallback) {
    const sumOf = function (list) { return list.reduce(function (sum, n) { return sum + n; }, 0); };
    if (total === sumOf(weights)) return weights.slice();
    let basis = weights;
    if (!(sumOf(basis) > 0)) basis = fallback;
    if (!(sumOf(basis) > 0)) basis = weights.map(function () { return 1; });
    const basisSum = sumOf(basis);
    let used = 0;
    return basis.map(function (weight, i) {
        if (i === basis.length - 1) return total - used;
        const part = total * weight / basisSum;
        used += part;
        return part;
    });
}

function vehicleRowValue(result, needle) {
    return (result.detailedRows || [])
        .filter(function (row) { return String(row.name).indexOf(needle) !== -1; })
        .reduce(function (sum, row) { return sum + row.val; }, 0);
}

function weightedVehicleRate(parts, key) {
    if (parts.some(function (part) { return part.result[key] === null || part.result[key] === undefined; })) return null;
    const weight = parts.reduce(function (sum, part) { return sum + Number(part.assignment.tonnage); }, 0);
    if (!(weight > 0)) return null;
    const acc = parts.reduce(function (sum, part) { return sum + part.result[key] * Number(part.assignment.tonnage); }, 0);
    return Math.round(acc / weight);
}

// Кожне авто — окремий розрахунок. Одне авто лишає округлення calculateTrip.
// Для двох і більше маржа, EBITDA й амортизація сумуються з незаокруглених
// часток і округлюються один раз, тож EBITDA − податок − амортизація = прибуток.
// Останній рядок розбивки підганяється під цей підсумок.
// Порожній список сюди не приходить: рейс без авто лишає calculateTrip без змін.
// fact (лише calculateTripFact): факт на все замовлення ділиться між авто (vehicleFactShares).
export function sumVehicleTrips(base, assignments, fact) {
    if (!Array.isArray(assignments) || !assignments.length) return null;
    const rtShares = base && base.isRoundTrip === true ? returnCargoShares(base, assignments) : [];
    const payloads = vehicleSlicePayloads(base, assignments, rtShares);
    const partFacts = fact ? vehicleFactShares(payloads, fact) : null;
    if (partFacts && !Array.isArray(partFacts)) return partFacts;
    const parts = assignments.map(function (assignment, index) {
        const payload = payloads[index];
        const computed = computeTrip(payload, partFacts ? partFacts[index] : undefined);
        if (computed && computed.status) {
            return { assignment: assignment, payload: payload, result: computed, raw: null };
        }
        return { assignment: assignment, payload: payload, result: computed.public, raw: computed.raw };
    });
    const failed = parts.find(function (part) { return part.result && part.result.status; });
    if (failed) return failed.result;

    const moneyKeys = ['grossIncome', 'netIncome', 'marginalIncome', 'ebitda', 'netProfit', 'fuelAndAdblueTotal', 'driverTotal', 'toTotal', 'extrasTotal', 'overheadTotal', 'taxesTotal'];
    const combined = {
        contractCurrency: parts[0].result.contractCurrency,
        fxRate: parts[0].result.fxRate
    };
    moneyKeys.forEach(function (key) {
        combined[key] = parts.reduce(function (sum, part) { return sum + part.result[key]; }, 0);
    });
    const assigned = parts.reduce(function (sum, part) { return sum + Number(part.assignment.tonnage); }, 0);
    combined.assignedTonnage = Math.round(assigned * 1000) / 1000;
    combined.marginPerTon = assigned > 0 ? Math.round(combined.marginalIncome / assigned) : 0;
    combined.ebitdaPerTon = assigned > 0 ? Math.round(combined.ebitda / assigned) : 0;
    combined.breakevenMarginPerTon = weightedVehicleRate(parts, 'breakevenMarginPerTon');
    combined.breakevenEbitdaPerTon = weightedVehicleRate(parts, 'breakevenEbitdaPerTon');
    combined.breakevenFullPerTon = weightedVehicleRate(parts, 'breakevenFullPerTon');
    combined.breakevenGapPerTon = weightedVehicleRate(parts, 'breakevenGapPerTon');
    combined.breakevenExVatPerTon = weightedVehicleRate(parts, 'breakevenExVatPerTon');
    combined.rateExVatPerTon = parts[0].result.rateExVatPerTon;

    const rowOrder = [];
    const rowValues = {};
    parts.forEach(function (part) {
        (part.result.detailedRows || []).forEach(function (row) {
            if (!Object.prototype.hasOwnProperty.call(rowValues, row.name)) {
                rowValues[row.name] = 0;
                rowOrder.push(row.name);
            }
            rowValues[row.name] += row.val;
        });
    });
    const warningKeys = {};
    combined.warnings = [];
    parts.forEach(function (part) {
        (part.result.warnings || []).forEach(function (item) {
            if (warningKeys[item.key]) return;
            warningKeys[item.key] = true;
            combined.warnings.push(item);
        });
    });
    combined.detailedRows = rowOrder.map(function (name) { return { name: name, val: rowValues[name] }; });
    let breakdownProfitAdjust = 0;
    let breakdownCostAdjust = 0;
    if (parts.length >= 2) {
        const rawMargin = parts.reduce(function (sum, part) { return sum + part.raw.marginalIncome; }, 0);
        const rawEbitda = parts.reduce(function (sum, part) { return sum + part.raw.ebitda; }, 0);
        const rawAmort = parts.reduce(function (sum, part) { return sum + part.raw.postEbitdaTotal; }, 0);
        combined.marginalIncome = Math.round(rawMargin);
        combined.ebitda = Math.round(rawEbitda);
        const amort = Math.round(rawAmort);
        // i18n-uk-source:start текст результату розрахунку для кількох авто: канон у даних, переклад на клієнті в 1d
        const summedAmort = vehicleRowValue(combined, 'Амортизація');
        combined.detailedRows.forEach(function (row) {
            if (String(row.name).indexOf('Амортизація') !== -1) row.val = amort;
        });
        combined.marginPerTon = assigned > 0 ? Math.round(combined.marginalIncome / assigned) : 0;
        combined.ebitdaPerTon = assigned > 0 ? Math.round(combined.ebitda / assigned) : 0;
        const summedNet = combined.netProfit;
        let fleetTaxDelta = 0;
        if (String(base && base.calcType) === 'фоп') {
            const onceTax = Math.round(combined.grossIncome * 0.06);
            fleetTaxDelta = onceTax - combined.taxesTotal;
            combined.taxesTotal = onceTax;
            combined.detailedRows.forEach(function (row) {
                if (String(row.name).indexOf('Податки') !== -1) row.val = onceTax;
            });
        }
        combined.netProfit = combined.ebitda - combined.taxesTotal - amort;
        breakdownProfitAdjust = combined.netProfit - summedNet;
        breakdownCostAdjust = (amort - summedAmort) + fleetTaxDelta;
    }
    combined.profitabilityPct = combined.netIncome > 0 ? (combined.netProfit / combined.netIncome) * 100 : 0;

    let viewRoundTrip = null;
    const labels = parts.map(function (part) {
        return (part.assignment.label || 'Авто') + ' ' + formatCalcTons(part.assignment.tonnage) + ' т';
    });
    combined.tripVolumeText = 'По авто: ' + labels.join(' · ') + ' | разом ' + formatCalcTons(assigned) + ' т';
    const contractVolume = parseFloat(base && base.volume);
    const viewContractShown = String(base && base.returnMode) !== 'разовий' && contractVolume > 0 && Math.abs(contractVolume - assigned) > 0.0005;
    if (viewContractShown) {
        combined.tripVolumeText += ' | розкладено ' + formatCalcTons(assigned) + ' з ' + formatCalcTons(contractVolume) + ' т';
    }
    if (base && base.isRoundTrip === true) {
        // Лише авто з часткою зворотного вантажу: у решти контуру немає й тексту «Використано: 0» теж.
        const rtUsed = parts.reduce(function (sum, part) { return sum + (part.raw ? part.raw.rtVolumeTotal : 0); }, 0);
        const rtAll = parseFloat(base.rtTotalVolume) || 0;
        combined.rtWarning = rtAll - rtUsed > 0.0005
            ? 'Зворотний вантаж: враховано ' + formatCalcTons(rtUsed) + ' з ' + formatCalcTons(rtAll) + ' т — на решту не вистачає авто'
            : '';
        combined.rtVolumeUsed = Math.round(rtUsed * 1000) / 1000;
        viewRoundTrip = { used: rtUsed, all: rtAll };
        combined.rtInfoText = parts
            .filter(function (part, index) { return rtShares[index] > 0; })
            .map(function (part) { return (part.assignment.label || 'Авто') + ': ' + part.result.rtInfoText; })
            .join(' | ') + (combined.rtWarning ? ' | ⚠️ ' + combined.rtWarning : '');
        combined.tripVolumeText += ' | 🔄 Кругорейс: ' + formatCalcTons(rtUsed) + ' т';
    } else {
        combined.rtInfoText = parts.map(function (part) { return part.result.rtInfoText; }).filter(Boolean).join(' | ');
    }
    combined.podachaText = parts.map(function (part) { return part.result.podachaText; }).filter(Boolean).join(' · ');
    const diesel = vehicleRowValue(combined, 'Пальне');
    const adblue = vehicleRowValue(combined, 'AdBlue');
    const km = parts.reduce(function (sum, part) {
        const text = String(part.result.fuelSummaryText || '');
        const match = text.match(/(\d+)\s*км/);
        return sum + (match ? Number(match[1]) : 0);
    }, 0);
    combined.fuelSummaryText = '⛽ Пальне: ' + parts.length + ' авто, пробіг ' + km + ' км | Витрати: ' + diesel + ' грн';
    combined.adblueSummaryText = adblue > 0
        ? '💧 AdBlue: витрати ' + adblue + ' грн'
        : '💧 AdBlue: не використовується';

    combined.vehicleBreakdown = parts.map(function (part, index) {
        const fuel = vehicleRowValue(part.result, 'Пальне');
        const adblueCost = vehicleRowValue(part.result, 'AdBlue');
        const costAdjust = index === parts.length - 1 ? breakdownCostAdjust : 0;
        const profitAdjust = index === parts.length - 1 ? breakdownProfitAdjust : 0;
        const costs = (part.result.detailedRows || []).reduce(function (sum, row) {
            if (String(row.name).indexOf('Пальне') !== -1 || String(row.name).indexOf('AdBlue') !== -1) return sum;
            return sum + row.val;
        }, 0) + costAdjust;
        return {
            id: part.assignment.id || null,
            label: part.assignment.label || 'Авто',
        // i18n-uk-source:end
            tonnage: Number(part.assignment.tonnage),
            fuel: fuel,
            adblue: adblueCost,
            costs: costs,
            profit: part.result.netProfit + profitAdjust
        };
    });
    // Структуровані дані результату для кількох авто (адитивно, PR 1d): ті самі правила складання, що й у текстах вище.
    const rowMeta = {};
    parts.forEach(function (part) {
        const rows = (part.result.detailedRows || []);
        const viewRows = (part.result.view && part.result.view.rows) || [];
        rows.forEach(function (row, i) {
            if (!Object.prototype.hasOwnProperty.call(rowMeta, row.name) && viewRows[i]) rowMeta[row.name] = viewRows[i];
        });
    });
    const viewKm = parts.reduce(function (sum, part) { return sum + Number(part.raw && part.raw.fuelKm || 0); }, 0);
    const rtParts = parts.filter(function (part, index) { return rtShares[index] > 0; });
    combined.view = {
        rows: combined.detailedRows.map(function (row) {
            const meta = rowMeta[row.name] || { key: null, flags: {} };
            return { key: meta.key, flags: meta.flags, val: row.val };
        }),
        volume: {
            kind: 'vehicles',
            vehicles: parts.map(function (part) { return { label: part.assignment.label || '', tons: part.assignment.tonnage }; }),
            assigned: assigned,
            ...(viewContractShown ? { contract: { assigned: assigned, contract: contractVolume } } : {}),
            ...(viewRoundTrip ? { roundTripTons: viewRoundTrip.used } : {})
        },
        rtInfo: viewRoundTrip
            ? { kind: 'vehicles_round_trip', parts: rtParts.map(function (part) { return { label: part.assignment.label || '', rtInfo: part.result.view.rtInfo }; }), ...(viewRoundTrip.all - viewRoundTrip.used > 0.0005 ? { warning: { used: viewRoundTrip.used, all: viewRoundTrip.all } } : {}) }
            : (parts.some(function (part) { return part.result.view.rtInfo; }) ? { kind: 'vehicles_plain', parts: parts.map(function (part) { return part.result.view.rtInfo; }).filter(Boolean) } : null),
        podacha: parts.some(function (part) { return part.result.view.podacha; })
            ? { kind: 'vehicles', parts: parts.map(function (part) { return part.result.view.podacha; }).filter(Boolean) }
            : null,
        fuel: { kind: 'vehicles', count: parts.length, km: viewKm, cost: diesel },
        adblue: { used: adblue > 0, cost: adblue },
        warnings: combined.warnings.map(function (item) { return item.key; })
    };
    return combined;
}

function vehicleAssignmentsFromBody(body) {
    const raw = body && body.vehicles;
    if (!Array.isArray(raw) || !raw.length) return null;
    const list = [];
    for (let i = 0; i < raw.length; i++) {
        const item = raw[i];
        if (!item || typeof item !== 'object' || !(Number(item.tonnage) > 0)) {
            return {
                error: {
                    status: 400,
                    code: 'BAD_TONNAGE',
                    error: 'Вкажи тоннаж кожного обраного авто.' // srv.err.calc.bad_tonnage
                }
            };
        }
        list.push(item);
    }
    return { list: list };
}

// План рейсу для редактора факту (lib/trip-fact.js): ходки, км і доби з того самого розрахунку,
// що й POST /api/calculate (з розбиттям по авто, якщо воно є).
export function tripFactBasis(body) {
    const b = body || {};
    const missing = missingRequiredFields(b);
    if (missing.length) {
        return {
            status: 400,
            code: 'MISSING_FIELDS',
            error: 'Заповніть: ' + missing.map(k => REQUIRED_FIELD_LABELS[k]).join(', '), // srv.err.calc.fill_in
            fields: missing
        };
    }
    const split = vehicleAssignmentsFromBody(b);
    if (split && split.error) return split.error;
    const payloads = split
        ? vehicleSlicePayloads(b, split.list, b.isRoundTrip === true ? returnCargoShares(b, split.list) : [])
        : [b];
    const raws = [];
    let currency = null;
    for (let i = 0; i < payloads.length; i++) {
        const computed = computeTrip(payloads[i]);
        if (computed.status) return computed;
        raws.push(computed.raw);
        if (!currency) currency = { contractCurrency: computed.public.contractCurrency, fxRate: computed.public.fxRate };
    }
    const sum = function (key) { return raws.reduce(function (acc, raw) { return acc + raw[key]; }, 0); };
    const tripsCount = sum('tripsCount');
    const planDays = sum('planTripDays');
    const daysPerTrip = raws[0].daysPerTrip;
    const idleDays = raws[0].idleDays;
    const withLoop = raws.some(function (raw) { return raw.rtExtraDays > 0; });
    return {
        vehicles: split ? split.list.length : 0,
        returnMode: b.returnMode || 'циклічний', // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
        isRoundTrip: b.isRoundTrip === true,
        contractCurrency: currency.contractCurrency,
        fxRate: currency.fxRate,
        tripsCount,
        loadedKm: sum('planLoadedKm'),
        emptyKm: sum('planEmptyKm'),
        podachaKm: sum('podachaKm'),
        planDays,
        daysPerTrip,
        idleDays,
        // Типові доби на ходку для факту: план (з простоєм); кругорейс — ще й контур, рівномірно на ходку.
        // Без округлення: поле показує округлене, а незмінене значення означає «як у плані» (lib/trip-fact.js).
        tripDays: withLoop && tripsCount > 0 ? planDays / tripsCount : daysPerTrip + idleDays,
        idleRate: parseFloat(b.idleRate) || 0
    };
}

// Факт рейсу: той самий розрахунок, що й POST /api/calculate, з фактичними км, добами на ходку,
// оплаченим простоєм і незапланованими витратами. fact — перевірений lib/trip-fact.js;
// tripDays / loadedKm / emptyKm = null — «як у плані» (рівно планові доби й пробіг кожного авто).
// Без fact — рівно результат розрахунку рейсу для цих вхідних даних.
export function calculateTripFact(body, fact) {
    const b = body || {};
    const split = vehicleAssignmentsFromBody(b);
    if (split && split.error) return split.error;
    if (split) return sumVehicleTrips(b, split.list, fact);
    const computed = computeTrip(b, fact);
    return computed.status ? computed : computed.public;
}

// План / факт для редактора «Факт» і рядок trip_actuals (lib/trip-fact.js).
export function buildTripFact(inputs, input, stored) {
    return composeTripFact({ tripFactBasis, calculateTripFact }, inputs, input, stored);
}

const TRIP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/calculate?mode=fact  { calculationId, fact: { tripDays, loadedKm, emptyKm, paidIdleDays, idleRate,
// extraCosts, extraCostsNote } } — факт збереженого рейсу. Вхідні дані беремо лише з calculations.inputs,
// не з запиту, тож це не обхід демо-ліміту розрахунку рейсу (його лічильник не чіпаємо). Нічого не пише:
// рядок trip_actuals зберігає клієнт під RLS і тригером trip_actuals_guard.
async function tripFactRequest(req, res) {
    const L = { lang: requestLang(req) };
    localizeResponse(res, () => L.lang);
    const fail = (status, code, error, extra) => res.status(status).json(Object.assign({ code, error }, extra || {}));
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) return fail(401, 'AUTH_REQUIRED', 'Необхідна авторизація.'); // srv.err.auth.required
        const token = authHeader.split(' ')[1];
        const { data: { user }, error: authError } = await supabase.auth.getUser(token);
        if (authError || !user) return fail(401, 'BAD_TOKEN', 'Недійсний токен.'); // srv.err.auth.bad_token
        L.lang = requestLang(req, user);
        if (userIsBlocked(user)) return res.status(403).json(USER_BLOCKED_ERROR);

        const body = req.body || {};
        const calculationId = String(body.calculationId || '');
        if (!TRIP_ID.test(calculationId)) return fail(400, 'BAD_TRIP', 'Рейс не знайдено.'); // srv.err.calc.trip_not_found

        const { data: profile } = await supabase
            .from('profiles')
            .select('org_id, org_role, member_status, is_approved, organizations(status, plan)')
            .eq('id', user.id)
            .single();
        L.lang = requestLang(req, user, { plan: profile && profile.organizations && profile.organizations.plan });
        if (!profile || !profile.org_id) return fail(403, 'NO_PROFILE', 'Профіль користувача не знайдено.'); // srv.err.auth.no_profile
        if (profile.member_status === 'disabled') return fail(403, 'MEMBER_DISABLED', 'Доступ до компанії відключено.'); // srv.err.auth.member_disabled
        if (!profile.organizations || profile.organizations.status === 'blocked') {
            return fail(403, 'ORG_BLOCKED', 'Доступ компанії заблоковано адміністратором.'); // srv.err.auth.org_blocked_admin
        }

        if (await isOrgReadOnly(supabase, profile.org_id, profile)) return fail(403, 'TRIAL_EXPIRED', await trialExpiredText(supabase, profile.org_id, req, user));

        const { data: calc, error: calcError } = await supabase
            .from('calculations')
            .select('id, org_id, user_id, status, inputs, results, revenue, profit')
            .eq('id', calculationId)
            .maybeSingle();
        if (calcError) throw calcError;
        // Ті самі правила, що й у trip_actuals_guard: своя компанія, автор або власник, прийнятий / виконаний рейс.
        if (!calc || calc.org_id !== profile.org_id) return fail(404, 'BAD_TRIP', 'Рейс не знайдено.'); // srv.err.calc.trip_not_found
        if (profile.org_role !== 'owner' && calc.user_id !== user.id) {
            return fail(403, 'FACT_FORBIDDEN', 'Цей факт може змінити автор або власник.'); // srv.err.calc.fact_forbidden
        }
        if (calc.status !== 'accepted' && calc.status !== 'done') {
            return fail(409, 'FACT_STATUS', 'Факт можна внести лише для прийнятого або виконаного рейсу.'); // srv.err.calc.fact_status
        }

        const results = calc.results || {};
        const stored = {
            revenue: calc.revenue !== null && calc.revenue !== undefined ? calc.revenue : results.grossIncome,
            profit: calc.profit !== null && calc.profit !== undefined ? calc.profit : results.netProfit
        };
        const built = buildTripFact(calc.inputs || {}, body.fact, stored);
        if (built.status) {
            const message = built.code === 'NO_INPUTS'
                ? 'У рейсі немає збережених даних розрахунку рейсу. Новий факт порахувати не можна.' // srv.err.calc.fact_no_inputs
                : built.error;
            return fail(built.status, built.code, message, built.fields ? { fields: built.fields } : null);
        }
        return res.status(200).json(built);
    } catch (err) {
        console.error('Trip fact error:', err);
        return res.status(500).json({ error: 'Не вдалося порахувати факт.' }); // srv.err.calc.fact_failed
    }
}

// Обов'язкові поля: без них результат був би вигаданим. Разовий рейс: «Обсяг» не потрібен
// (обсяг = норма × авто). Увімкнений кругорейс: обсяг і розцінка зворотного вантажу та плече C→D.
// Варіанти маршруту Google (до ROUTE_VARIANT_MAX): той самий розрахунок з км кожного варіанта. Формули не змінюються —
// лише викликається calculateTrip / sumVehicleTrips із підміненими dist і podachaDist. Результат іде в заявку, щоб директор
// міг вибрати варіант і бачити прибуток без нового запиту.
export const ROUTE_VARIANT_MAX = 3;
export const ROUTE_VARIANT_KEYS = ['grossIncome', 'marginalIncome', 'ebitda', 'netProfit', 'profitabilityPct', 'fuelAndAdblueTotal'];
export function routeVariantResults(body, vehicleList) {
    const asked = body && Array.isArray(body.routeVariantKm) ? body.routeVariantKm.slice(0, ROUTE_VARIANT_MAX) : [];
    const out = [];
    for (const item of asked) {
        const dist = Number(item && item.dist);
        const podachaDist = Number(item && item.podachaDist) || 0;
        const index = Number(item && item.index);
        if (!(dist > 0) || !Number.isInteger(index) || index < 0 || index >= ROUTE_VARIANT_MAX) continue;
        const variantBody = { ...body, dist, podachaDist };
        delete variantBody.routeVariantKm;
        const computed = vehicleList ? sumVehicleTrips(variantBody, vehicleList) : calculateTrip(variantBody);
        if (!computed || computed.status) continue;
        const row = { index, dist, podachaDist };
        for (const key of ROUTE_VARIANT_KEYS) row[key] = computed[key];
        out.push(row);
    }
    return out;
}

// Повний розрахунок заявки тими самими функціями, що й POST /api/calculate (обов'язкові поля, розбиття по авто,
// calculateTrip / sumVehicleTrips). Для сервера, який перераховує заявку без довіри до цифр клієнта (api/team.js).
// Повертає { result } або { status, code, error }.
export function recalculateRequest(body, vehicles) {
    const input = { ...(body || {}) };
    delete input.routeVariantKm;
    if (Array.isArray(vehicles) && vehicles.length) input.vehicles = vehicles;
    const missing = missingRequiredFields(input);
    if (missing.length) {
        return { status: 400, code: 'MISSING_FIELDS', error: 'Заповніть: ' + missing.map(k => REQUIRED_FIELD_LABELS[k]).join(', '), fields: missing }; // srv.err.calc.fill_in
    }
    const split = vehicleAssignmentsFromBody(input);
    if (split && split.error) return split.error;
    const computed = split ? sumVehicleTrips(input, split.list) : calculateTrip(input);
    if (!computed || computed.status) return computed || { status: 400, code: 'CALC_FAILED', error: 'Не вдалося порахувати.' }; // srv.err.calc.failed
    return { result: computed };
}

// i18n-uk-source:start українські мітки полів: джерело srv.field.* (lib/i18n/uk-bodies.js), використовуються в «Заповніть: …»
export const REQUIRED_FIELD_LABELS = {
    dist: 'Відстань', volume: 'Обсяг', normWeight: 'Норма завантаження', carsCount: 'Кількість авто',
    daysPerTrip: 'Днів на рейс', rate: 'Ставка', fuelLoad: 'Витрата з вантажем', fuelEmpty: 'Витрата порожнім',
    fuelPrice: 'Ціна палива', totalFleet: 'Авто в парку', toPeriod: 'Пробіг між ТО', tireMileage: 'Ресурс шин',
    rtTotalVolume: 'Обсяг зворотного вантажу', rtRate: 'Розцінка зворотного вантажу', rtBackhaulDist: 'Плече C→D',
    rtTransferDist: 'Плече B→C', rtReturnDist: 'Плече D→A'
// i18n-uk-source:end
};
const BASE_REQUIRED = ['dist', 'volume', 'normWeight', 'carsCount', 'daysPerTrip', 'rate', 'fuelLoad', 'fuelEmpty',
    'fuelPrice', 'totalFleet', 'toPeriod', 'tireMileage'];
const ROUND_TRIP_REQUIRED = ['rtTotalVolume', 'rtRate', 'rtBackhaulDist'];
// B→C і D→A можуть бути 0 (C = B, D = A), але порожнє поле — це не 0, а невведене значення.
const ROUND_TRIP_ZERO_OK = ['rtTransferDist', 'rtReturnDist'];

function isBlankField(value) {
    return value === undefined || value === null || String(value).trim() === '';
}

function missingRoundTripFields(body) {
    const b = body || {};
    return ROUND_TRIP_REQUIRED.filter((k) => !(parseFloat(b[k]) > 0))
        .concat(ROUND_TRIP_ZERO_OK.filter((k) => isBlankField(b[k]) || !(parseFloat(b[k]) >= 0)));
}

export function missingRequiredFields(body) {
    const b = body || {};
    const isOneOff = b.returnMode === 'разовий'; // i18n-keep: канон: доменні значення в даних (calcType, returnMode, trailerType, season)
    const keys = BASE_REQUIRED.filter((k) => !(isOneOff && k === 'volume'));
    const missing = keys.filter((k) => !(parseFloat(b[k]) > 0));
    return b.isRoundTrip === true ? missing.concat(missingRoundTripFields(b)) : missing;
}

export default async function handler(req, res) {
    const L = { lang: requestLang(req) };
    localizeResponse(res, () => L.lang);
    if (!(await enforceRateLimit(req, res, 'calculate'))) return;
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
    }
    // Факт рейсу (редактор «Факт»): окремий шлях, розрахунок рейсу нижче не змінюється.
    if (req.query && req.query.mode === 'fact') return tripFactRequest(req, res);

    try {
        // --- Перевірка авторизації та схвалення акаунта ---
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ error: 'Необхідна авторизація.' }); // srv.err.auth.required
        }
        const token = authHeader.split(' ')[1];
        const { data: { user }, error: authError } = await supabase.auth.getUser(token);
        if (authError || !user) {
            return res.status(401).json({ error: 'Недійсний токен.' }); // srv.err.auth.bad_token
        }
        L.lang = requestLang(req, user);
        if (userIsBlocked(user)) {
            return res.status(403).json(USER_BLOCKED_ERROR);
        }
        const { data: profile } = await supabase
            .from('profiles')
            .select('is_approved, org_id, member_status, organizations(status, plan)')
            .eq('id', user.id)
            .single();
        L.lang = requestLang(req, user, { plan: profile && profile.organizations && profile.organizations.plan });
        if (!profile || !profile.org_id) {
            return res.status(403).json({ code: 'NO_PROFILE', error: 'Профіль користувача не знайдено.' }); // srv.err.auth.no_profile
        }
        if (profile.member_status === 'disabled') {
            return res.status(403).json({ code: 'MEMBER_DISABLED', error: 'Доступ до компанії відключено.' }); // srv.err.auth.member_disabled
        }
        if (!profile.organizations || profile.organizations.status === 'blocked') {
            return res.status(403).json({ code: 'ORG_BLOCKED', error: 'Доступ компанії заблоковано адміністратором.' }); // srv.err.auth.org_blocked_admin
        }

        // --- Обов'язкові поля: без них результат був би вигаданим, тому відхиляємо ДО зарахування в ліміт демо ---
        const reqBody = req.body || {};
        const missingFields = missingRequiredFields(reqBody);
        if (missingFields.length) {
            return res.status(400).json({
                code: 'MISSING_FIELDS',
                error: 'Заповніть: ' + missingFields.map(k => REQUIRED_FIELD_LABELS[k]).join(', '), // srv.err.calc.fill_in
                fields: missingFields
            });
        }

        // Курс перевіряємо до ліміту демо, щоб зіпсований запит не з'їдав розрахунок.
        const contractCurrencyEarly = String(reqBody.contractCurrency || 'UAH').toUpperCase();
        if (contractCurrencyEarly === 'USD' || contractCurrencyEarly === 'EUR') {
            const fxEarly = parseFloat(reqBody.fxRate);
            if (!(fxEarly >= 10 && fxEarly <= 200)) {
                return res.status(400).json({
                    code: 'BAD_FX',
                    error: 'Немає курсу НБУ для валюти контракту. Оновіть сторінку.' // srv.err.calc.bad_fx
                });
            }
        } else if (contractCurrencyEarly !== 'UAH') {
            return res.status(400).json({ code: 'BAD_CCY', error: 'Валюта контракту: гривня, долар або євро.' }); // srv.err.calc.bad_currency
        }

        const vehicleSplit = vehicleAssignmentsFromBody(reqBody);
        if (vehicleSplit && vehicleSplit.error) {
            return res.status(vehicleSplit.error.status).json({
                code: vehicleSplit.error.code,
                error: vehicleSplit.error.error
            });
        }

        // --- Демо-режим: ручне схвалення (is_approved) або оплачена компанія (org_subscriptions.paid_until). ---
        // Клієнтський isDemo / ?preview ігнорується. Без таблиці оплат (міграція не застосована) — як раніше.
        // Тріал скінчився без оплати — лише читання: новий розрахунок не робимо (те саме в БД: 42501 TRIAL_EXPIRED).
        if (await isOrgReadOnly(supabase, profile.org_id, profile)) {
            return res.status(403).json({ code: 'TRIAL_EXPIRED', error: await trialExpiredText(supabase, profile.org_id, req, user) });
        }
        Object.assign(profile, await withManualAccess(supabase, profile.org_id, profile)); // Контроль+: ручний доступ = договір
        const isDemo = isDemoAccess(profile, profile.is_approved ? null : await loadPaidUntil(supabase, profile.org_id));
        let demoInfo = null;
        if (isDemo) {
            // Лічильник атомарний на рівні бази (RPC bump_calc_usage); паралельними запитами ліміт не обійти
            const { data: allowed, error: bumpError } = await supabase.rpc('bump_calc_usage', {
                p_org: profile.org_id,
                p_limit: DEMO_DAILY_LIMIT
            });
            if (bumpError) {
                console.error('bump_calc_usage error:', bumpError);
                return res.status(500).json({ error: 'Не вдалося перевірити ліміт демо-режиму.' }); // srv.err.calc.demo_check_failed
            }
            // Найсвіжіший рядок лічильника — це сьогоднішній (щойно оновлений у bump_calc_usage)
            const { data: usage } = await supabase
                .from('usage_counters')
                .select('calc_count')
                .eq('org_id', profile.org_id)
                .order('day', { ascending: false })
                .limit(1)
                .maybeSingle();
            const used = usage ? usage.calc_count : (allowed ? 1 : DEMO_DAILY_LIMIT);
            demoInfo = { used, limit: DEMO_DAILY_LIMIT };
            if (!allowed) {
                return res.status(429).json({
                    code: 'DEMO_LIMIT',
                    error: `Ліміт демо-режиму вичерпано: ${DEMO_DAILY_LIMIT} розрахунків на добу. Спробуйте завтра або отримайте повний доступ.`, // srv.err.calc.demo_limit
                    used: DEMO_DAILY_LIMIT,
                    limit: DEMO_DAILY_LIMIT
                });
            }
        }

        const computed = vehicleSplit
            ? sumVehicleTrips(req.body || {}, vehicleSplit.list)
            : calculateTrip(req.body || {});
        if (computed.status) {
            return res.status(computed.status).json({ code: computed.code, error: computed.error });
        }
        const response = {
            demo: demoInfo, // null для повного доступу, {used, limit} для демо
            ...computed
        };
        if (Array.isArray(reqBody.routeVariantKm) && reqBody.routeVariantKm.length) {
            response.variantResults = routeVariantResults(reqBody, vehicleSplit ? vehicleSplit.list : null);
        }
        return res.status(200).json(response);

    } catch (err) {
        console.error('Calculation error:', err);
        return res.status(500).json({ error: err.message });
    }
}
