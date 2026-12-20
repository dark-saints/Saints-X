/**
 * 𓈆 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · Dynamic prefix
 * Prefix is stored in data/settings.json and can be changed with .setprefix
 * "none" / "off" / "noprefix" → commands work without a prefix (only for known commands)
 */
const store = require('./store');

const NO_PREFIX = ['none', 'null', 'nil', 'off', 'empty', 'no', 'noprefix', ''];
let cached = null;

function getPrefix() {
    if (cached !== null) return cached;
    const env = (process.env.PREFIX ?? '.').trim();
    const data = store.get('settings', {});
    if (typeof data.prefix === 'string') cached = data.prefix;
    else cached = NO_PREFIX.includes(env.toLowerCase()) ? '' : env;
    return cached;
}

function setPrefix(p) {
    const v = String(p ?? '').trim();
    const value = NO_PREFIX.includes(v.toLowerCase()) ? '' : v.slice(0, 2);
    cached = value;
    store.update('settings', {}, d => { d.prefix = value; });
    return value;
}

/** Set of command names (no prefix) collected from the menu registry */
let known = null;
function getKnownCommands() {
    if (known) return known;
    try {
        known = new Set(require('../commands/menu').ALL_COMMANDS);
    } catch (_) {
        known = new Set();
    }
    return known;
}

function refreshKnownCommands() {
    known = null;
    return getKnownCommands();
}

/** Display helper: ".menu" style with current prefix */
function cmd(name) {
    return getPrefix() + name;
}

module.exports = { getPrefix, setPrefix, getKnownCommands, refreshKnownCommands, cmd, NO_PREFIX };
