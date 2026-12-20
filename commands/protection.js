/**
 * 𓈆 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · Advanced group protection
 *   .antispam on/off          flood protection (messages per time window)
 *   .antispamlimit <n>        messages allowed in the window (default 6)
 *   .antispamaction <a>       delete | warn | kick
 *   .antisticker on/off       delete stickers
 *   .antistatus on/off        delete "view my status" spam
 *   .antistatuspost on/off    delete status forwards
 *   .antipromote on/off       revert promotions by others
 *   .antidemote on/off        revert demotions by others
 *   .protect                  protection status
 */
const store = require('../lib/store');
const isAdmin = require('../lib/isAdmin');
const isOwnerOrSudo = require('../lib/isOwner');
const settings = require('../settings');
const { channelInfo } = require('../lib/ui');

const FILE = 'protection';
const DEFAULTS = () => ({ groups: {}, warns: {} });

const DEFAULTS_GROUP = {
    antispam: { enabled: false, limit: 6, window: 10, action: 'delete' },
    antisticker: { enabled: false, action: 'delete' },
    antistatus: { enabled: false, action: 'delete' },
    antistatuspost: { enabled: false, action: 'delete' },
    antipromote: { enabled: false },
    antidemote: { enabled: false }
};

const spamBuckets = new Map();

function data() {
    const d = store.get(FILE, DEFAULTS());
    if (!d.groups) d.groups = {};
    if (!d.warns) d.warns = {};
    return d;
}

function cfg(chatId) {
    const d = data();
    const g = d.groups[chatId] || {};
    const merged = {};
    for (const [k, v] of Object.entries(DEFAULTS_GROUP)) merged[k] = { ...v, ...(g[k] || {}) };
    return merged;
}

function setCfg(chatId, key, patch) {
    const d = data();
    if (!d.groups[chatId]) d.groups[chatId] = {};
    d.groups[chatId][key] = { ...DEFAULTS_GROUP[key], ...(d.groups[chatId][key] || {}), ...patch };
    store.save(FILE, d);
    return d.groups[chatId][key];
}

function addWarn(chatId, user) {
    const d = data();
    if (!d.warns[chatId]) d.warns[chatId] = {};
    d.warns[chatId][user] = (d.warns[chatId][user] || 0) + 1;
    store.save(FILE, d);
    return d.warns[chatId][user];
}

function resetWarn(chatId, user) {
    const d = data();
    if (d.warns[chatId]) delete d.warns[chatId][user];
    store.save(FILE, d);
}

async function notify(sock, chatId, text, mentions = []) {
    try {
        await sock.sendMessage(chatId, { text, mentions, ...channelInfo });
    } catch (_) { /* ignore */ }
}

async function deleteMsg(sock, chatId, message) {
    try {
        await sock.sendMessage(chatId, { delete: message.key });
        return true;
    } catch (_) {
        return false;
    }
}

async function kick(sock, chatId, user) {
    try {
        await sock.groupParticipantsUpdate(chatId, [user], 'remove');
        return true;
    } catch (_) {
        return false;
    }
}

/** Apply the configured action; returns true when the message was handled */
async function applyAction(sock, chatId, user, action, message, label) {
    await deleteMsg(sock, chatId, message);

    if (action === 'kick') {
        const ok = await kick(sock, chatId, user);
        if (ok) await notify(sock, chatId, `🚫 @${user.split('@')[0]} was removed\n▸ Reason: ${label}`, [user]);
        return true;
    }

    if (action === 'warn') {
        const n = addWarn(chatId, user);
        const limit = 3;
        if (n >= limit) {
            resetWarn(chatId, user);
            const ok = await kick(sock, chatId, user);
            await notify(sock, chatId, `🚫 @${user.split('@')[0]} removed\n▸ Reason: ${label} (${limit}/3 warnings)`, [user]);
            return true;
        }
        await notify(sock, chatId, `⚠️ @${user.split('@')[0]} — ${label}\n▸ Warning ${n}/${limit}`, [user]);
        return true;
    }

    return true; // delete
}

/* ───────────── detection helpers ───────────── */

const STATUS_PATTERNS = [
    /\b(my|ur|your|her|his|their)\s+status\b/i,
    /\bcheck\s+(my|out\s+my|the)\s+status\b/i,
    /\bview\s+(my|my\s+wa|the)\s+status\b/i,
    /\b(status\s+yangu|status\s+yake|status\s+gani|nono\s+status)\b/i,
    /\bwhatsapp\s+status\b/i,
    /\btafadhali\s+(view|check)\s+status\b/i,
    /wa\.me\/s\//i,
    /wa\.me\/status/i,
    /whatsapp\.com\/status/i
];

function textOf(message) {
    return (
        message.message?.conversation ||
        message.message?.extendedTextMessage?.text ||
        message.message?.imageMessage?.caption ||
        message.message?.videoMessage?.caption ||
        ''
    );
}

function isStatusMention(message) {
    const text = textOf(message);
    if (!text) return false;
    return STATUS_PATTERNS.some(r => r.test(text));
}

function isStatusForward(message) {
    const ctx =
        message.message?.extendedTextMessage?.contextInfo ||
        message.message?.imageMessage?.contextInfo ||
        message.message?.videoMessage?.contextInfo ||
        message.message?.audioMessage?.contextInfo ||
        {};
    return ctx.isStatus === true || ctx.remoteJid === 'status@broadcast';
}

function isSticker(message) {
    return !!message.message?.stickerMessage;
}

/* ───────────── passive check (every group message) ───────────── */

async function handleProtection(sock, message, { chatId, senderId, isGroup, isOwner, isPublic }) {
    if (!isGroup || !senderId || senderId === 'status@broadcast') return false;
    if (isOwner || message.key?.fromMe) return false;

    const c = cfg(chatId);
    // Skip everything unless at least one protection is enabled
    if (!Object.values(c).some(v => v.enabled)) return false;

    const botId = sock.user?.id?.split(':')[0] || '';
    if (botId && senderId.startsWith(botId)) return false;

    // Admins are exempt (antipromote / antidemote are not exempt - they revert)
    const adminInfo = await isAdmin(sock, chatId, senderId).catch(() => ({ isSenderAdmin: false }));
    if (adminInfo.isSenderAdmin) return false;

    // ── antispam (flood) ──
    if (c.antispam.enabled) {
        const key = `${chatId}:${senderId}`;
        const now = Date.now();
        const windowMs = Math.max(2, Number(c.antispam.window) || 10) * 1000;
        const limit = Math.max(2, Number(c.antispam.limit) || 6);
        const arr = (spamBuckets.get(key) || []).filter(t => now - t < windowMs);
        arr.push(now);
        spamBuckets.set(key, arr);
        if (arr.length > limit) {
            spamBuckets.delete(key);
            return applyAction(sock, chatId, senderId, c.antispam.action, message, '🚦 spamming');
        }
    }

    if (c.antisticker.enabled && isSticker(message)) {
        return applyAction(sock, chatId, senderId, c.antisticker.action, message, '🎨 stickers not allowed');
    }

    if (c.antistatus.enabled && isStatusMention(message)) {
        return applyAction(sock, chatId, senderId, c.antistatus.action, message, '📊 status promotion');
    }

    if (c.antistatuspost.enabled && isStatusForward(message)) {
        return applyAction(sock, chatId, senderId, c.antistatuspost.action, message, '📤 status forward');
    }

    return false;
}

/* ───────────── promote / demote guard ───────────── */

async function handlePromoteDemoteGuard(sock, update) {
    const { id, participants, action, author } = update;
    if (!id.endsWith('@g.us')) return false;
    if (!participants?.length) return false;

    const c = cfg(id);
    const botId = (sock.user?.id || '').split(':')[0];
    const authorNum = String(author || '').split('@')[0].split(':')[0];

    if (action === 'promote' && c.antipromote.enabled) {
        if (authorNum === botId || !author) return false;
        if (await isOwnerOrSudo(author, sock, id).catch(() => false)) return false;
        const { isBotAdmin } = await isAdmin(sock, id, author).catch(() => ({ isBotAdmin: false }));
        if (!isBotAdmin) return false;
        await new Promise(r => setTimeout(r, 1500));
        await sock.groupParticipantsUpdate(id, participants, 'demote').catch(() => {});
        await notify(sock, id, `🛡️ *Anti-promote*\nPromotion by @${authorNum} was reverted.`, [author]);
        return true;
    }

    if (action === 'demote' && c.antidemote.enabled) {
        if (authorNum === botId || !author) return false;
        if (await isOwnerOrSudo(author, sock, id).catch(() => false)) return false;
        const { isBotAdmin } = await isAdmin(sock, id, author).catch(() => ({ isBotAdmin: false }));
        if (!isBotAdmin) return false;
        await new Promise(r => setTimeout(r, 1500));
        await sock.groupParticipantsUpdate(id, participants, 'promote').catch(() => {});
        await notify(sock, id, `🛡️ *Anti-demote*\nDemotion by @${authorNum} was reverted.`, [author]);
        return true;
    }

    return false;
}

/* ───────────── commands ───────────── */

function onoff(v) {
    const s = String(v || '').toLowerCase();
    if (['on', 'yes', 'true', '1', 'enable', 'enabled'].includes(s)) return true;
    if (['off', 'no', 'false', '0', 'disable', 'disabled'].includes(s)) return false;
    return null;
}

const STATUS_WORD = { antispam: 'Anti-spam', antisticker: 'Anti-sticker', antistatus: 'Anti-status', antistatuspost: 'Anti-statuspost', antipromote: 'Anti-promote', antidemote: 'Anti-demote' };

async function protectionCommand(sock, chatId, senderId, message, userMessage, rawText, isGroup, owner) {
    const cmd = userMessage.split(/\s+/)[0].replace(/^\./, '');
    const args = rawText.trim().split(/\s+/).slice(1);
    const reply = (text, extra = {}) => sock.sendMessage(chatId, { text, ...channelInfo, ...extra }, { quoted: message });

    if (cmd === 'protect') {
        if (!isGroup) return reply('❌ This command works in groups only.').then(() => true);
        const c = cfg(chatId);
        const line = k => `${c[k].enabled ? '🟢' : '🔴'} ${STATUS_WORD[k]}${c[k].action ? ` (${c[k].action})` : ''}`;
        return reply(`🔰 *PROTECTION STATUS*\n\n${Object.keys(STATUS_WORD).map(line).join('\n')}\n\n▸ antispam: ${c.antispam.limit} msg / ${c.antispam.window}s`).then(() => true);
    }

    if (!Object.prototype.hasOwnProperty.call(STATUS_WORD, cmd)) return false;
    if (!isGroup) { await reply('❌ This command works in groups only.'); return true; }

    // authorisation: owner/sudo/fromMe OR group admin
    const adminInfo = await isAdmin(sock, chatId, senderId).catch(() => ({ isSenderAdmin: false, isBotAdmin: false }));
    if (!owner && !message.key.fromMe && !adminInfo.isSenderAdmin) {
        await reply('🛡️ Only group admins can use this command.');
        return true;
    }
    if (!adminInfo.isBotAdmin && !message.key.fromMe) {
        await reply('⚠️ Make the bot a group admin first.');
        return true;
    }

    const c = cfg(chatId);

    // antispam tweaks
    if (cmd === 'antispam' && ['limit', 'action'].includes((args[0] || '').toLowerCase())) {
        const sub = args[0].toLowerCase();
        const value = args[1];
        if (sub === 'limit') {
            const n = parseInt(value, 10);
            if (!n || n < 2 || n > 100) { await reply('Usage: .antispam limit <2-100>'); return true; }
            setCfg(chatId, 'antispam', { limit: n });
            await reply(`✅ Anti-spam limit set to *${n}* messages.`);
            return true;
        }
        if (sub === 'action') {
            const a = String(value || '').toLowerCase();
            if (!['delete', 'warn', 'kick'].includes(a)) { await reply('Usage: .antispam action <delete|warn|kick>'); return true; }
            setCfg(chatId, 'antispam', { action: a });
            await reply(`✅ Anti-spam action set to *${a}*.`);
            return true;
        }
    }

    const state = onoff(args[0]);
    if (state === null) {
        await reply(`Usage: .${cmd} on/off${cmd === 'antispam' ? '\n.antispam limit <n> · .antispam action <delete|warn|kick>' : ''}`);
        return true;
    }

    if (cmd === 'antispam' && state && args[1] && ['delete', 'warn', 'kick'].includes(args[1].toLowerCase())) {
        setCfg(chatId, 'antispam', { enabled: true, action: args[1].toLowerCase() });
    } else {
        setCfg(chatId, cmd, { enabled: state });
    }

    await reply(`${state ? '✅' : '❌'} *${STATUS_WORD[cmd]}* is now *${state ? 'ON' : 'OFF'}*.`);
    return true;
}

module.exports = { protectionCommand, handleProtection, handlePromoteDemoteGuard, cfg };
