/**
 * 𓈆 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · Sticker commands
 * Bind a command to a sticker: reply to the sticker with .setcmd <command>
 * → whenever that sticker is sent, the bot runs the command.
 */
const crypto = require('crypto');
const store = require('./store');

const FILE = 'stickerCommands';
const DEFAULTS = () => ({ enabled: true, items: {} });

function data() {
    const d = store.get(FILE, DEFAULTS());
    if (!d.items) d.items = {};
    if (typeof d.enabled !== 'boolean') d.enabled = true;
    return d;
}

function commit() {
    store.save(FILE, data());
}

/** Hash from Baileys sticker fileSha256 (base64 or {data:[]}) */
function hashOf(fileSha256) {
    if (!fileSha256) return null;
    try {
        let buf;
        if (typeof fileSha256 === 'string') buf = Buffer.from(fileSha256, 'base64');
        else if (Array.isArray(fileSha256?.data)) buf = Buffer.from(fileSha256.data);
        else if (Buffer.isBuffer(fileSha256)) buf = fileSha256;
        else buf = Buffer.from(fileSha256);
        return buf.length ? buf.toString('hex') : null;
    } catch (_) {
        return null;
    }
}

/** Hash of a sticker message (falls back to downloading the sticker) */
async function hashSticker(stickerMessage) {
    const quick = hashOf(stickerMessage?.fileSha256);
    if (quick) return quick;
    const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
    const stream = await downloadContentFromMessage(stickerMessage, 'sticker');
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return crypto.createHash('sha256').update(Buffer.concat(chunks)).digest('hex');
}

function isEnabled() {
    return data().enabled !== false;
}

function setEnabled(on) {
    data().enabled = !!on;
    commit();
}

function normalizeCommand(text) {
    return String(text || '')
        .replace(/^[.\/#!]/, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200);
}

function setCommand(hash, command, by) {
    if (!hash || !command) return false;
    const d = data();
    d.items[hash] = {
        command,
        by,
        at: new Date().toISOString(),
        uses: d.items[hash]?.uses || 0
    };
    commit();
    return true;
}

function getCommand(hash) {
    return data().items[hash] || null;
}

function deleteByName(commandName) {
    const target = normalizeCommand(commandName).split(' ')[0].toLowerCase();
    if (!target) return 0;
    const d = data();
    let n = 0;
    for (const [hash, it] of Object.entries(d.items)) {
        if (it.command.split(' ')[0].toLowerCase() === target) {
            delete d.items[hash];
            n++;
        }
    }
    commit();
    return n;
}

function clearAll() {
    const d = data();
    const n = Object.keys(d.items).length;
    d.items = {};
    commit();
    return n;
}

function list() {
    return Object.entries(data().items).map(([hash, it]) => ({ hash, ...it }));
}

function increment(hash) {
    const d = data();
    if (d.items[hash]) {
        d.items[hash].uses = (d.items[hash].uses || 0) + 1;
        d.items[hash].lastUsed = new Date().toISOString();
        commit();
    }
}

module.exports = {
    hashOf,
    hashSticker,
    isEnabled,
    setEnabled,
    normalizeCommand,
    setCommand,
    getCommand,
    deleteByName,
    clearAll,
    list,
    increment
};
