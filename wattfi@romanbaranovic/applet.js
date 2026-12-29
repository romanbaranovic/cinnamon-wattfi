const Applet = imports.ui.applet;
const ByteArray = imports.byteArray;
const Gettext = imports.gettext;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Main = imports.ui.main;
const Mainloop = imports.mainloop;
const PopupMenu = imports.ui.popupMenu;
const Settings = imports.ui.settings;
const St = imports.gi.St;

const Power = require('./power');

const UUID = 'wattfi@romanbaranovic';
const SUPPLIES = '/sys/class/power_supply';
const LIMIT_FILE = 'charge_control_end_threshold';
const HELPER = '/usr/local/sbin/wattfi-limit';
const HELP_URL = 'https://github.com/romanbaranovic/cinnamon-wattfi#charge-limit';
const ROWS = ['state', 'battery', 'charger', 'system', 'time', 'temperature', 'health'];

Gettext.bindtextdomain(UUID, GLib.get_user_data_dir() + '/locale');

function _(text) {
    return Gettext.dgettext(UUID, text);
}

function readFile(path) {
    return new Promise(resolve => {
        Gio.File.new_for_path(path).load_contents_async(null, (file, result) => {
            try {
                resolve(ByteArray.toString(file.load_contents_finish(result)[1]));
            } catch (e) {
                resolve(null); // the file does not exist on this computer
            }
        });
    });
}

function listFolder(path) {
    return new Promise(resolve => {
        Gio.File.new_for_path(path).enumerate_children_async('standard::name', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, null, (folder, result) => {
                try {
                    const entries = folder.enumerate_children_finish(result);
                    entries.next_files_async(64, GLib.PRIORITY_DEFAULT, null, (source, found) => {
                        try {
                            resolve(source.next_files_finish(found).map(info => info.get_name()));
                        } catch (e) {
                            resolve([]);
                        }
                        source.close_async(GLib.PRIORITY_DEFAULT, null, null);
                    });
                } catch (e) {
                    resolve([]);
                }
            });
    });
}

function exists(path) {
    return new Promise(resolve => {
        Gio.File.new_for_path(path).query_info_async('standard::type', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, null, (file, result) => {
                try {
                    file.query_info_finish(result);
                    resolve(true);
                } catch (e) {
                    resolve(false);
                }
            });
    });
}

function watts(value) {
    const digits = value < 9.95 ? 1 : 0;
    return value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' W';
}

function duration(hours) {
    const minutes = Math.round(hours * 60);
    return _('%d h %d min').replace('%d', Math.floor(minutes / 60)).replace('%d', minutes % 60);
}

class WattFi extends Applet.TextApplet {
    constructor(metadata, orientation, panelHeight, instanceId) {
        super(orientation, panelHeight, instanceId);
        this.setAllowedLayout(Applet.AllowedLayout.HORIZONTAL);
        this.set_applet_label('…');

        this._timer = 0;
        this._limitTimer = 0;
        this._limited = false;
        this._busy = false;
        this._removed = false;
        this._average = null;
        this._averageFor = null;

        this.settings = new Settings.AppletSettings(this, metadata.uuid, instanceId);
        this.settings.bind('panel-value', 'panelValue', () => this._refresh());
        this.settings.bind('battery-value', 'batteryValue', () => this._refresh());
        this.settings.bind('interval', 'interval', () => this._startTimer());
        this.settings.bind('limit', 'limit', () => this._limitChanged());

        this._buildMenu(orientation);
        this._startTimer();
        this._refresh();
    }

    _buildMenu(orientation) {
        this.menuManager = new PopupMenu.PopupMenuManager(this);
        this.menu = new Applet.AppletPopupMenu(this, orientation);
        this.menuManager.addMenu(this.menu);

        this._rows = {};
        for (const id of ROWS) {
            const item = new PopupMenu.PopupBaseMenuItem({ activate: false, hover: false, focusOnHover: false });
            item.actor.remove_style_pseudo_class('insensitive'); // information, not a disabled command
            const name = new St.Label();
            const value = new St.Label();
            item.addActor(name);
            item.addActor(value, { expand: true, align: St.Align.END });
            this.menu.addMenuItem(item);
            this._rows[id] = { item, name, value };
        }

        this._separator = new PopupMenu.PopupSeparatorMenuItem();
        this.menu.addMenuItem(this._separator);
        this._switch = new PopupMenu.PopupSwitchMenuItem('', false);
        this._switch.connect('toggled', (item, on) => this._setLimit(on ? this.limit : 100));
        this.menu.addMenuItem(this._switch);
        this._setup = new PopupMenu.PopupMenuItem(_('Set up the charge limit…'));
        this._setup.connect('activate', () =>
            Gio.AppInfo.launch_default_for_uri_async(HELP_URL, null, null, null));
        this.menu.addMenuItem(this._setup);

        this.menu.connect('open-state-changed', (menu, open) => {
            if (open) this._refresh();
        });
    }

    _startTimer() {
        this._stopTimer();
        this._timer = Mainloop.timeout_add_seconds(this.interval, () => {
            this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _stopTimer() {
        if (this._timer) Mainloop.source_remove(this._timer);
        this._timer = 0;
    }

    // A limit that is switched on follows the setting, once the number stops changing
    _limitChanged() {
        this._refresh();
        this._stopLimitTimer();
        if (!this._limited) return;
        this._limitTimer = Mainloop.timeout_add(800, () => {
            this._limitTimer = 0;
            if (this._limited) this._setLimit(this.limit);
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopLimitTimer() {
        if (this._limitTimer) Mainloop.source_remove(this._limitTimer);
        this._limitTimer = 0;
    }

    // The Save button. Cinnamon stores every change by itself, this applies it now and says so.
    onSave() {
        this._stopLimitTimer();
        this._startTimer();
        if (!this._limited) {
            this._refresh();
            Main.notify(_('WattFi settings saved'), _('The charge limit is switched off.'));
            return;
        }
        const limit = this.limit;
        this._setLimit(limit, changed => Main.notify(
            changed ? _('WattFi settings saved') : _('The charge limit was not changed'),
            changed ? _('Charging stops at %d %.').replace('%d', limit) : _('The helper reported an error.')));
    }

    _setLimit(percent, done = () => {}) {
        try {
            const process = Gio.Subprocess.new(['pkexec', HELPER, String(percent)], Gio.SubprocessFlags.NONE);
            process.wait_check_async(null, (source, result) => {
                let changed = false;
                try {
                    changed = source.wait_check_finish(result);
                } catch (e) {
                    global.logWarning(`${UUID}: the charge limit was not changed: ${e.message}`);
                }
                done(changed);
                this._refresh();
            });
        } catch (e) {
            global.logError(`${UUID}: ${e.message}`);
            done(false);
        }
    }

    async _refresh() {
        if (this._busy || this._removed) return;
        this._busy = true;
        try {
            const folders = (await listFolder(SUPPLIES)).sort().map(name => `${SUPPLIES}/${name}`);
            const [supplies, limits, helper] = await Promise.all([
                Promise.all(folders.map(async folder => Power.parse(await readFile(`${folder}/uevent`)))),
                Promise.all(folders.map(folder => readFile(`${folder}/${LIMIT_FILE}`))),
                exists(HELPER),
            ]);
            if (this._removed) return;
            const known = limits.filter(text => text !== null).map(text => Number(text.trim()));
            // Drivers use 0 or 100 for "no limit"
            const limit = known.length > 0 ? Math.min(...known.map(n => n > 0 ? n : 100)) : null;
            this._show(Power.summarize(supplies), limit, helper);
        } catch (e) {
            global.logError(`${UUID}: ${e.message}`);
        } finally {
            this._busy = false;
        }
    }

    // Charging power jumps around, so the time left uses a running average
    _smooth(info) {
        const situation = `${info.plugged} ${info.status}`;
        if (info.battery === null || this._average === null || situation !== this._averageFor)
            this._average = info.battery;
        else
            this._average += 0.15 * (info.battery - this._average);
        this._averageFor = situation;
        return this._average;
    }

    _stateText(info, limit) {
        if (info.status === 'Charging') return _('charging');
        if (!info.plugged) return _('on battery');
        // Charging starts again only a few percent below the limit
        if (limit !== null && limit < 100 && info.percent >= limit - 5) return _('held at the limit');
        if (info.status === 'Full' || info.percent >= 99) return _('full');
        return _('not charging');
    }

    _panelText(info) {
        if (!info.plugged) {
            const left = `${info.percent} %`;
            if (this.batteryValue === 'percent' || info.battery === null) return left;
            const used = '↓ ' + watts(Math.abs(info.battery));
            return this.batteryValue === 'both' ? `${left}  ${used}` : used;
        }
        const charging = info.status === 'Charging';
        const value = this.panelValue === 'charger' && info.charger !== null ? info.charger : info.battery;
        if (value === null) return charging ? '↑' : '→';
        if (value < 0) return '↓ ' + watts(-value);
        return (charging ? '↑ ' : '→ ') + watts(value);
    }

    _setRow(id, name, value) {
        const row = this._rows[id];
        row.item.actor.visible = value !== null;
        if (value === null) return;
        row.name.set_text(name);
        row.value.set_text(value);
    }

    _show(info, limit, helper) {
        if (info === null) {
            this.set_applet_label('–');
            this.set_applet_tooltip(_('No battery found'));
            for (const id of ROWS) this._setRow(id, '', null);
            this._setRow('state', _('No battery found'), '');
        } else {
            const goal = limit === null ? 100 : limit;
            const hours = Power.hoursLeft(info, this._smooth(info), goal);
            const charging = info.status === 'Charging';
            const state = `${info.percent} %, ${this._stateText(info, limit)}`;
            const timeName = !charging ? _('Time left')
                : goal < 100 ? _('Time to %d %').replace('%d', goal) : _('Time to full');

            this.set_applet_label(this._panelText(info));
            this.set_applet_tooltip(hours === null ? state : `${state}\n${timeName}: ${duration(hours)}`);

            this._setRow('state', _('Battery'), state);
            this._setRow('battery', info.battery < 0 ? _('From the battery') : _('Into the battery'),
                info.battery === null ? null : watts(Math.abs(info.battery)));
            let charger = info.charger === null ? null : watts(info.charger);
            if (charger !== null && info.chargerMax)
                charger += ' ' + _('(max. %s)').replace('%s', watts(Math.ceil(info.chargerMax)));
            this._setRow('charger', _('From the charger'), charger);
            this._setRow('system', _('Computer uses'), info.system === null ? null : watts(info.system));
            this._setRow('time', timeName, hours === null ? null : duration(hours));
            this._setRow('temperature', _('Temperature'),
                info.temperature === null ? null : `${Math.round(info.temperature)} °C`);
            let health = info.health === null ? null : `${info.health} %`;
            if (health !== null && info.cycles !== null)
                health += ', ' + _('%d cycles').replace('%d', info.cycles);
            this._setRow('health', _('Capacity left'), health);
        }

        const supported = info !== null && limit !== null;
        this._separator.actor.visible = supported;
        this._switch.actor.visible = supported && helper;
        this._setup.actor.visible = supported && !helper;
        const active = supported && limit < 100;
        this._limited = active && helper;
        this._switch.label.set_text(_('Stop charging at %d %').replace('%d', active ? limit : this.limit));
        this._switch.setToggleState(active);
    }

    on_applet_clicked() {
        this.menu.toggle();
    }

    on_applet_removed_from_panel() {
        this._removed = true;
        this._stopTimer();
        this._stopLimitTimer();
        this.settings.finalize();
    }
}

function main(metadata, orientation, panelHeight, instanceId) {
    return new WattFi(metadata, orientation, panelHeight, instanceId);
}
