/**
 * 𓈆 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · Sticker commands
 *   Reply to a sticker with .setcmd <command>  → sticker runs the command
 *   .stickercmds / .delcmd <command> / .clearcmds / .stickercmd on|off
 */
const sc = require('../lib/stickerCommands');
const { channelInfo, DIVIDER } = require('../lib/ui');
const { getPrefix } = require('../lib/prefix');

const NAMES = ['setcmd', 'stickercmds', 'delcmd', 'clearcmds', 'stickercmd'];

// Commands that can never be bound to a sticker (security)
const BLOCKED = new Set([
    'setsession', 'getsession', 'sudo', 'restart', 'update', 'mode', 'settings', 'setprefix', 'setpp', 'cleartmp',
    'clearsession', 'ban', 'unban', 'kick', 'promote', 'demote', 'mute', 'unmute', 'setcmd', 'delcmd', 'clearcmds',
    'stickercmds', 'stickercmd', 'autoblock', 'addblock', 'delblock', 'blocklist', 'autobio', 'presence', 'autogreet',
    'setgreet', 'notes', 'antilink', 'antispam', 'antisticker', 'antistatus', 'antipromote', 'antidemote', 'antibadword'
]);

function quotedSticker(message) {
    const q = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    return q?.stickerMessage || null;
}

function reply(sock, chatId, message, text, extra = {}) {
    return sock.sendMessage(chatId, { text, ...channelInfo, ...extra }, { quoted: message });
}

function isBlocked(command) {
    const first = String(command || '').split(/\s+/)[0].toLowerCase().replace(/^[.\/#!]/, '');
    return BLOCKED.has(first);
}

async function stickerCmdCommand(sock, chatId, senderId, message, rawText, owner) {
    const parts = rawText.trim().split(/\s+/);
    const cmd = parts[0].toLowerCase().replace(/^\./, '');
    const args = parts.slice(1);
    const p = getPrefix() || '.';

    if (cmd === 'setcmd') {
        if (!owner) return reply(sock, chatId, message, '❌ Only the owner / sudo can bind sticker commands.'), true;
        const sticker = quotedSticker(message);
        if (!sticker) return reply(sock, chatId, message, `🎨 Reply to a *sticker* with\n${p}setcmd <command>`), true;
        const command = sc.normalizeCommand(args.join(' '));
        if (!command) return reply(sock, chatId, message, `Usage: reply to a sticker\n${p}setcmd <command>`), true;
        if (isBlocked(command)) return reply(sock, chatId, message, '🚫 This command cannot be bound to a sticker.'), true;
        const hash = await sc.hashSticker(sticker);
        sc.setCommand(hash, command, senderId);
        return reply(sock, chatId, message, `✅ *Sticker command saved*\n\n› Sends this sticker → ${p}${command}`), true;
    }

    if (cmd === 'stickercmds') {
        const list = sc.list();
        const text = list.length
            ? list.map((it, i) => `${i + 1}. ${p}${it.command}  ·  ${it.uses} use(s)`).join('\n')
            : '_No sticker commands yet._\n\nReply to a sticker with .setcmd <command>';
        return reply(sock, chatId, message, `🎨 *STICKER COMMANDS* (${list.length})\n${DIVIDER}\n${text}`), true;
    }

    if (cmd === 'delcmd') {
        if (!owner) return reply(sock, chatId, message, '❌ Only the owner / sudo can do this.'), true;
        const name = args.join(' ');
        if (!name) return reply(sock, chatId, message, `Usage: ${p}delcmd <command>`), true;
        const n = sc.deleteByName(name);
        return reply(sock, chatId, message, n ? `🗑️ Removed *${n}* sticker command(s) for ${p}${sc.normalizeCommand(name)}` : '❓ No sticker command found.'), true;
    }

    if (cmd === 'clearcmds') {
        if (!owner) return reply(sock, chatId, message, '❌ Only the owner / sudo can do this.'), true;
        const n = sc.clearAll();
        return reply(sock, chatId, message, `🗑️ Cleared *${n}* sticker command(s).`), true;
    }

    if (cmd === 'stickercmd') {
        if (!owner) return reply(sock, chatId, message, '❌ Only the owner / sudo can do this.'), true;
        const a = (args[0] || '').toLowerCase();
        if (!['on', 'off'].includes(a)) return reply(sock, chatId, message, `Usage: ${p}stickercmd on/off\nCurrent: *${sc.isEnabled() ? 'ON' : 'OFF'}*`), true;
        sc.setEnabled(a === 'on');
        return reply(sock, chatId, message, `${a === 'on' ? '✅' : '❌'} Sticker commands *${a.toUpperCase()}*`), true;
    }

    return false;
}

/** Sticker trigger: returns the command text if this sticker is bound */
async function tryStickerCommand(sock, message) {
    try {
        const sticker = message.message?.stickerMessage;
        if (!sticker || !sc.isEnabled()) return null;
        const hash = await sc.hashSticker(sticker);
        const item = sc.getCommand(hash);
        if (!item || isBlocked(item.command)) return null;
        sc.increment(hash);
        return item.command;
    } catch (err) {
        console.error('[stickercmd]', err.message);
        return null;
    }
}

module.exports = { stickerCmdCommand, tryStickerCommand, NAMES };
