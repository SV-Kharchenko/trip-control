// Сценарії для золотого знімка тексту результату (PR 1d): входи розрахунку; виходи з main лежать у tests/fixtures/i18n-calc-view-uk-golden.json.
import { readFileSync } from 'node:fs';

const golden = JSON.parse(readFileSync(new URL('../fixtures/calc-golden.json', import.meta.url), 'utf8'));
const BASE = golden['0'].payload;
const rt = { isRoundTrip: true, rtRate: 700, rtTransferDist: 30, rtBackhaulDist: 400, rtReturnDist: 30 };
const veh = (label, tonnage, extra) => Object.assign({ id: 'v-' + String(label || 'x').slice(0, 6), label, tonnage }, extra || {});

export const SCENARIOS = {};
for (const k of ['0', '1', '2', '3']) SCENARIOS['golden_' + k] = { kind: 'single', body: golden[k].payload };
Object.assign(SCENARIOS, {
    one_off: { kind: 'single', body: { ...BASE, returnMode: 'разовий', carsCount: 2, normWeight: 22 } },
    one_off_fraction: { kind: 'single', body: { ...BASE, returnMode: 'разовий', carsCount: 3, normWeight: 21.5 } },
    round_trip: { kind: 'single', body: { ...BASE, ...rt, rtTotalVolume: 40 } },
    round_trip_warning: { kind: 'single', body: { ...BASE, ...rt, rtTotalVolume: 500 } },
    refrigerator: { kind: 'single', body: { ...BASE, trailerType: 'рефрижератор', refFuelRate: 3, refHours: 10 } },
    tanker_wash: { kind: 'single', body: { ...BASE, trailerType: 'цистерна', washCost: 3000, washFreq: 12 } },
    adblue_off: { kind: 'single', body: { ...BASE, useAdblue: false } },
    podacha: { kind: 'single', body: { ...BASE, podachaDist: 25 } },
    extras: { kind: 'single', body: { ...BASE, useExtras: true, tollCost: 1200, borderCost: 500, brokerCost: 300, greenCardCost: 200, ferryCost: 100 } },
    fx_usd: { kind: 'single', body: { ...BASE, contractCurrency: 'USD', fxRate: 41.5, rate: 18 } },
    fx_eur: { kind: 'single', body: { ...BASE, contractCurrency: 'EUR', fxRate: 44.2, rate: 17 } },
    vat: { kind: 'single', body: { ...BASE, calcType: 'безготівковий' } },
    empty_costs: { kind: 'single', body: { ...BASE, amort: 0, admin: 0, otherOperating: 0, perDiem: 0 } },
    fact_extra: { kind: 'fact', body: BASE, fact: { tripDays: 2.5, loadedKm: 1100, emptyKm: 1000, paidIdleDays: 0, idleRate: 0, extraCosts: 750, extraCostsNote: '' } },
    vehicles_2: { kind: 'vehicles', body: { ...BASE, volume: 60 }, vehicles: [veh('AA0001KA', 30), veh('AA0002KA', 30, { trailerType: 'рефрижератор' })] },
    vehicles_3_mixed: { kind: 'vehicles', body: { ...BASE, volume: 63 }, vehicles: [veh('AA0001KA', 21), veh('AA0002KA', 21, { trailerType: 'цистерна' }), veh('AA0003KA', 21, { trailerType: 'рефрижератор', useAdblue: false })] },
    vehicles_not_assigned: { kind: 'vehicles', body: { ...BASE, volume: 100 }, vehicles: [veh('AA0001KA', 30), veh('AA0002KA', 30)] },
    vehicles_round_trip: { kind: 'vehicles', body: { ...BASE, ...rt, rtTotalVolume: 70, volume: 60 }, vehicles: [veh('AA0001KA', 30), veh('AA0002KA', 30)] },
    vehicles_round_trip_warning: { kind: 'vehicles', body: { ...BASE, ...rt, rtTotalVolume: 500, volume: 60 }, vehicles: [veh('AA0001KA', 30), veh('AA0002KA', 30)] },
    vehicles_one_off: { kind: 'vehicles', body: { ...BASE, returnMode: 'разовий', volume: 0, normWeight: 22 }, vehicles: [veh('AA0001KA', 22), veh('AA0002KA', 20)] },
    vehicles_podacha: { kind: 'vehicles', body: { ...BASE, podachaDist: 25, volume: 60 }, vehicles: [veh('AA0001KA', 30), veh('AA0002KA', 30)] },
    vehicles_empty_label: { kind: 'vehicles', body: { ...BASE, volume: 60 }, vehicles: [veh('', 30), veh('', 30)] },
    vehicles_html_label: { kind: 'vehicles', body: { ...BASE, volume: 60 }, vehicles: [veh('<b>AA1</b>', 30), veh('x<img src=x onerror=alert(1)>', 30)] },
    vehicles_usd: { kind: 'vehicles', body: { ...BASE, contractCurrency: 'USD', fxRate: 41.5, rate: 18, volume: 60 }, vehicles: [veh('AA0001KA', 30), veh('AA0002KA', 30)] },
    vehicles_fact: { kind: 'vehiclesFact', body: { ...BASE, volume: 60 }, vehicles: [veh('AA0001KA', 30), veh('AA0002KA', 30)], fact: { tripDays: 2.5, loadedKm: 2200, emptyKm: 2000, paidIdleDays: 0, idleRate: 0, extraCosts: 900, extraCostsNote: '' } },
    vehicles_one: { kind: 'vehicles', body: { ...BASE, volume: 21 }, vehicles: [veh('AA0001KA', 21)] }
});

// Рахує результат сценарію тим самим кодом, що й POST /api/calculate.
export async function runScenario(calc, s) {
    const body = JSON.parse(JSON.stringify(s.body));
    if (s.kind === 'single') return calc.calculateTrip(body);
    if (s.kind === 'fact') return calc.calculateTripFact(body, s.fact);
    if (s.kind === 'vehicles') return calc.sumVehicleTrips(body, s.vehicles.map((v) => ({ ...v })));
    if (s.kind === 'vehiclesFact') return calc.sumVehicleTrips(body, s.vehicles.map((v) => ({ ...v })), s.fact);
    throw new Error(s.kind);
}
