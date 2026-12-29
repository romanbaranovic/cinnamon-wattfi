// Turns power_supply uevent files into the numbers WattFi shows. No Cinnamon code here, so it can be tested.

function parse(text) {
    const values = {};
    for (const line of (text || '').split('\n')) {
        const i = line.indexOf('=');
        if (i > 0) values[line.slice(0, i).replace('POWER_SUPPLY_', '')] = line.slice(i + 1);
    }
    return values;
}

// The kernel reports millionths of a unit
function read(supply, key) {
    if (supply[key] === undefined || supply[key] === '') return null;
    const n = Number(supply[key]);
    return isFinite(n) ? n / 1e6 : null;
}

function isBattery(supply) {
    return supply.TYPE === 'Battery' && supply.SCOPE !== 'Device' && supply.PRESENT !== '0';
}

// Watts, positive when charging. Some drivers report a sign, most report only the size.
function batteryPower(battery) {
    let watts = read(battery, 'POWER_NOW');
    if (watts === null) {
        const amps = read(battery, 'CURRENT_NOW');
        const volts = read(battery, 'VOLTAGE_NOW');
        if (amps === null || volts === null) return null;
        watts = amps * volts;
    }
    return battery.STATUS === 'Discharging' ? -Math.abs(watts) : watts;
}

// Watt-hours, for batteries that report energy as well as those that report charge
function energy(battery, what) {
    const direct = read(battery, 'ENERGY_' + what);
    if (direct !== null) return direct;
    const charge = read(battery, 'CHARGE_' + what);
    const volts = read(battery, 'VOLTAGE_NOW');
    return charge === null || volts === null ? null : charge * volts;
}

// Percent of the original capacity. Charge comes first: energy follows the voltage and would jump around.
function health(batteries) {
    for (const unit of ['CHARGE_', 'ENERGY_']) {
        const full = sum(batteries.map(b => read(b, unit + 'FULL')));
        const design = sum(batteries.map(b => read(b, unit + 'FULL_DESIGN')));
        if (full && design) return Math.round(100 * full / design);
    }
    return null;
}

function sum(values) {
    return values.includes(null) ? null : values.reduce((a, b) => a + b, 0);
}

function summarize(supplies) {
    const batteries = supplies.filter(isBattery);
    if (batteries.length === 0) return null;
    const online = supplies.filter(s => s.TYPE !== 'Battery' && s.ONLINE !== undefined && s.ONLINE !== '0');

    const now = sum(batteries.map(b => energy(b, 'NOW')));
    const full = sum(batteries.map(b => energy(b, 'FULL')));
    const status = ['Charging', 'Discharging', 'Not charging', 'Full']
        .find(s => batteries.some(b => b.STATUS === s)) || 'Unknown';

    const reported = online.map(s => read(s, 'POWER_NOW')).filter(w => w !== null && w > 0);
    const battery = sum(batteries.map(batteryPower));
    const charger = reported.length > 0 ? sum(reported) : null;
    let system = null;
    if (battery !== null && online.length === 0) system = Math.abs(battery);
    else if (battery !== null && charger !== null) system = Math.max(0, charger - battery);

    const single = batteries.length === 1 ? batteries[0] : {};
    const temperature = Number(single.TEMP);
    const cycles = Number(single.CYCLE_COUNT);
    return {
        plugged: online.length > 0,
        status,
        percent: single.CAPACITY !== undefined ? Number(single.CAPACITY)
            : (full ? Math.round(100 * now / full) : null),
        battery, charger, system, now, full,
        chargerMax: online.length === 1 ? read(online[0], 'INPUT_POWER_LIMIT') : null,
        health: health(batteries),
        temperature: temperature > 0 ? temperature / 10 : null,
        cycles: cycles > 0 ? cycles : null,
    };
}

// Hours until the limit is reached or the battery is empty, null when it cannot be told
function hoursLeft(info, watts, limit) {
    if (info.now === null || watts === null || Math.abs(watts) < 0.5) return null;
    let hours = null;
    if (info.status === 'Charging' && watts > 0 && info.full !== null)
        hours = (info.full * limit / 100 - info.now) / watts;
    else if (info.status === 'Discharging' && watts < 0)
        hours = info.now / -watts;
    return hours !== null && hours > 0 && hours < 48 ? hours : null;
}

module.exports = { parse, summarize, hoursLeft };
