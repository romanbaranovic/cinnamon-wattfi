// Run with: cjs tests/power.test.js
const ByteArray = imports.byteArray, GLib = imports.gi.GLib;
const source = ByteArray.toString(GLib.file_get_contents('wattfi@romanbaranovic/power.js')[1]);
const module = {};
new Function('module', source)(module);
const { summarize, hoursLeft } = module.exports;
let failed = 0;
function check(name, got, want) {
    const ok = JSON.stringify(got) === JSON.stringify(want) ||
        (typeof got === 'number' && typeof want === 'number' && Math.abs(got - want) < 0.02);
    if (!ok) failed++;
    print(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`}`);
}
const bat = o => Object.assign({ TYPE: 'Battery', PRESENT: '1' }, o);

// MacBook Pro 15,1 with a T2 chip (measured)
const mac = { STATUS: 'Charging', CAPACITY: '30', VOLTAGE_NOW: '11700000', POWER_NOW: '31400000', CHARGE_NOW: '1860000', CHARGE_FULL: '6202000', CHARGE_FULL_DESIGN: '7336000', TEMP: '340', CYCLE_COUNT: '279', SCOPE: 'System' };
let i = summarize([{ TYPE: 'Mains', ONLINE: '1', POWER_NOW: '56100000', INPUT_POWER_LIMIT: '83700000' }, bat(mac)]);
check('mac: computer uses', i.system, 24.7);
check('mac: health', i.health, 85);
check('mac: health ignores jumping energy', summarize([bat(Object.assign({}, mac, { ENERGY_FULL: '71000000', ENERGY_FULL_DESIGN: '81700000' }))]).health, 85);
check('mac: charger maximum', i.chargerMax, 83.7);
check('mac: time to 80 %', hoursLeft(i, i.battery, 80), (6.202 * 0.8 - 1.86) * 11.7 / 31.4);
i = summarize([{ TYPE: 'Mains', ONLINE: '1', POWER_NOW: '23300000' }, bat(Object.assign({}, mac, { STATUS: 'Not charging', POWER_NOW: '-1056184' }))]);
check('mac: held at the limit', [i.status, i.battery < 0, hoursLeft(i, i.battery, 80)], ['Not charging', true, null]);

// Made up from kernel documentation: unsigned power, two batteries, charger without power
const thinkpad = o => bat(Object.assign({ ENERGY_FULL: '24000000', ENERGY_FULL_DESIGN: '30000000', ENERGY_NOW: '12000000', CAPACITY: '50' }, o));
i = summarize([{ TYPE: 'Mains', ONLINE: '0' }, thinkpad({ STATUS: 'Discharging', POWER_NOW: '8000000' }), thinkpad({ STATUS: 'Not charging', POWER_NOW: '0' })]);
check('two batteries: discharging', [i.status, i.battery, i.system, i.percent], ['Discharging', -8, 8, 50]);
check('two batteries: time left', hoursLeft(i, i.battery, 100), 3);
i = summarize([{ TYPE: 'Mains', ONLINE: '1' }, thinkpad({ STATUS: 'Charging', POWER_NOW: '20000000' })]);
check('charger without power', [i.battery, i.charger, i.system, i.plugged], [20, null, null, true]);

// Current and voltage instead of power
i = summarize([bat({ STATUS: 'Discharging', CAPACITY: '40', CURRENT_NOW: '1000000', VOLTAGE_NOW: '12000000', CHARGE_NOW: '2000000', CHARGE_FULL: '5000000', CHARGE_FULL_DESIGN: '5000000' })]);
check('current times voltage', [i.battery, hoursLeft(i, i.battery, 100)], [-12, 2]);

check('mouse battery is ignored', summarize([bat({ SCOPE: 'Device', CAPACITY: '70' })]), null);
i = summarize([bat({ STATUS: 'Unknown', CAPACITY: '70' })]);
check('nothing but percent', [i.percent, i.battery, i.health, i.temperature, hoursLeft(i, i.battery, 100)], [70, null, null, null, null]);
if (failed) throw new Error(`${failed} failed`);
