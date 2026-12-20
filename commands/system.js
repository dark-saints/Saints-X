/**
 * 𓈆 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · System, owner & utility commands
 *   Utilities : dev about runtime sys fancy encode decode binary
 *   Owner     : autobio autoblock addblock delblock blocklist autogreet setgreet presence setprefix bluetick
 *               notes getsession setsession restart expiry
 *   Media     : toimg tovn toaudio tovid
 *   Admin     : warnlist resetwarn
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const axios = require('axios');
const cheerio = require('cheerio');
const store = require('../lib/store');
const settings = require('../settings');
const { BRAND, channelInfo, DIVIDER, uptime, memoryUsage, bytes } = require('../lib/ui');
const { setPrefix, getPrefix } = require('../lib/prefix');
const media = require('../lib/media');

const SESSION_FILE = path.join(__dirname, '..', 'session');

const reply = (sock, chatId, message, text, extra = {}) =>
    sock.sendMessage(chatId, { text, ...channelInfo, ...extra }, { quoted: message });

const onoff = v => {
    const s = String(v || '').toLowerCase();
    if (['on', 'yes', 'true', '1', 'enable', 'enabled'].includes(s)) return true;
    if (['off', 'no', 'false', '0', 'disable', 'disabled'].includes(s)) return false;
    return null;
};

const bad = (sock, chatId, message) => { reply(sock, chatId, message, '❌ This command is only for the owner / sudo.'); return true; };

/* ───────────────────────── session ID ───────────────────────── */

function exportSessionId(sessionDir = SESSION_FILE) {
    const files = {};
    if (!fs.existsSync(sessionDir)) throw new Error('No session files found');
    for (const f of fs.readdirSync(sessionDir)) {
        const full = path.join(sessionDir, f);
        if (fs.statSync(full).isFile() && f.endsWith('.json')) files[f] = fs.readFileSync(full).toString('base64');
    }
    if (!Object.keys(files).length) throw new Error('No session files found');
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify({ format: 'zcb-multifile-auth-v1', files })));
    return 'ZCB~' + gz.toString('base64');
}

function restoreSessionId(id, sessionDir = SESSION_FILE) {
    let raw = String(id || '').trim();
    if (raw.startsWith('ZCB~')) raw = raw.slice(4);
    const json = JSON.parse(zlib.gunzipSync(Buffer.from(raw, 'base64')).toString('utf8'));
    const files = json.files && typeof json.files === 'object' ? json.files : { 'creds.json': JSON.stringify(json) };
    fs.rmSync(sessionDir, { recursive: true, force: true });
    fs.mkdirSync(sessionDir, { recursive: true });
    for (const [name, b64] of Object.entries(files)) {
        if (!name.endsWith('.json') || name.includes('/') || name.includes('\\') || name.includes('..')) continue;
        fs.writeFileSync(path.join(sessionDir, name), Buffer.from(b64, 'base64'));
    }
    return Object.keys(files).length;
}

/** Load session from SESSION_ID / SESSION env when no local session exists */
function loadSessionFromEnv() {
    const env = (process.env.SESSION_ID || process.env.SESSION || '').trim();
    if (!env) return false;
    const hasCreds = fs.existsSync(path.join(SESSION_FILE, 'creds.json'));
    if (hasCreds) return false;
    try {
        const n = restoreSessionId(env);
        console.log(`✅ Session loaded from environment (${n} file(s))`);
        return true;
    } catch (err) {
        console.error('❌ Invalid SESSION_ID:', err.message);
        return false;
    }
}

/* ───────────────────────── autobio / presence ───────────────────────── */

function startAutoBio(sock) {
    const bio = () => store.get('autobio', { enabled: false, texts: [], intervalMin: 30, index: 0 });
    const apply = async () => {
        const b = bio();
        if (!b.enabled || !b.texts?.length) return;
        const text = b.texts[b.index % b.texts.length];
        try {
            await sock.updateProfileStatus(text);
            b.index = (b.index + 1) % b.texts.length;
            store.save('autobio', b);
        } catch (err) {
            console.error('[autobio]', err.message);
        }
    };
    apply();
    setInterval(apply, 5 * 60 * 1000);
    console.log('✅ Autobio scheduler started');
}

async function applyPresence(sock) {
    const p = store.get('presence', { mode: 'available' });
    try { await sock.sendPresenceUpdate(p.mode || 'available'); } catch (_) {}
}

/* ───────────────────────── passive DM hooks ───────────────────────── */

async function handleDmHooks(sock, message, chatId, senderId) {
    try {
        const text = (message.message?.conversation || message.message?.extendedTextMessage?.text || '').toLowerCase();
        if (!text) return false;

        // bluetick (mark as read)
        const s = store.get('settings', {});
        if (s.bluetick) {
            try { await sock.readMessages([message.key]); } catch (_) {}
        }

        if (chatId.endsWith('@g.us')) return false;

        // autoblock
        const ab = store.get('autoblock', { enabled: false, words: [] });
        if (ab.enabled && ab.words?.length) {
            const hit = ab.words.find(w => text.includes(String(w).toLowerCase()));
            if (hit) {
                await sock.updateBlockStatus(chatId, 'block').catch(() => {});
                console.log(`[autoblock] blocked ${chatId} (trigger: ${hit})`);
                return true;
            }
        }

        // autogreet
        const ag = store.get('autogreet', { enabled: false, text: '', greeted: {} });
        if (ag.enabled && ag.text && !ag.greeted[chatId]) {
            ag.greeted[chatId] = Date.now();
            store.save('autogreet', ag);
            await sock.sendMessage(chatId, { text: ag.text }).catch(() => {});
        }
    } catch (err) {
        console.error('[dmhooks]', err.message);
    }
    return false;
}

/* ───────────────────────── media helpers ───────────────────────── */

async function downloadMedia(message, type) {
    const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
    const stream = await downloadContentFromMessage(message, type);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    return Buffer.concat(chunks);
}

function quotedOf(message) {
    const ctx = message.message?.extendedTextMessage?.contextInfo;
    return ctx?.quotedMessage || null;
}

async function mediaCommand(sock, chatId, senderId, message, cmd) {
    const own = message.message || {};
    const quoted = quotedOf(message);
    const src = k => quoted?.[k] || own[k];

    try {
        if (cmd === 'toimg') {
            const st = src('stickerMessage');
            if (!st) return reply(sock, chatId, message, '🎨 Reply to a sticker with .toimg'), true;
            const buf = await downloadMedia(st, 'sticker');
            const out = await media.stickerToImage(buf);
            const animated = out.slice(0, 4).toString() === 'GIF8';
            await sock.sendMessage(chatId, animated
                ? { video: out, gifPlayback: true, mimetype: 'video/mp4', caption: `🖼️ ${BRAND.name}`, ...channelInfo }
                : { image: out, caption: `🖼️ ${BRAND.name}`, ...channelInfo }, { quoted: message });
            return true;
        }

        if (cmd === 'tovn') {
            const a = src('audioMessage') || src('videoMessage');
            if (!a) return reply(sock, chatId, message, '🎤 Reply to an audio or video with .tovn'), true;
            const buf = await downloadMedia(a, a.audioMessage || src('audioMessage') ? 'audio' : 'video');
            const ogg = await media.toPtt(buf);
            await sock.sendMessage(chatId, { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: message });
            return true;
        }

        if (cmd === 'toaudio') {
            const a = src('videoMessage') || src('audioMessage');
            if (!a) return reply(sock, chatId, message, '🎧 Reply to a video or audio with .toaudio'), true;
            const buf = await downloadMedia(a, src('videoMessage') ? 'video' : 'audio');
            const mp3 = await media.toAudio(buf);
            await sock.sendMessage(chatId, { audio: mp3, mimetype: 'audio/mpeg', ptt: false, fileName: `${Date.now()}.mp3` }, { quoted: message });
            return true;
        }

        if (cmd === 'tovid') {
            const a = src('audioMessage') || src('videoMessage');
            if (!a) return reply(sock, chatId, message, '🎬 Reply to an audio / video with .tovid'), true;
            const buf = await downloadMedia(a, src('audioMessage') ? 'audio' : 'video');
            const mp4 = await media.formatVideo(buf, 480).catch(() => media.toAudio(buf).then(m => media.imageAudioToVideo(Buffer.from([]), m)).catch(() => null));
            if (!mp4) throw new Error('conversion failed');
            await sock.sendMessage(chatId, { video: mp4, mimetype: 'video/mp4', caption: `🎬 ${BRAND.name}`, ...channelInfo }, { quoted: message });
            return true;
        }
    } catch (err) {
        console.error(`[${cmd}]`, err.message);
        await reply(sock, chatId, message, '❌ Conversion failed. Send a supported file and try again.');
        return true;
    }
    return false;
}

/* ───────────────────────── fancy / encode / binary ───────────────────────── */

async function fancyText(text) {
    const { data } = await axios.get(`http://qaz.wtf/u/convert.cgi?text=${encodeURIComponent(text)}`, { timeout: 15000 });
    const $ = cheerio.load(data);
    const out = [];
    $('table > tbody > tr').each((i, el) => {
        const name = $(el).find('td:nth-child(1) > h6 > a').text().trim();
        const result = $(el).find('td:nth-child(2)').text().trim();
        if (name && result) out.push({ name, result });
    });
    return out;
}

/* ───────────────────────── notes ───────────────────────── */

function notesStore() {
    const d = store.get('notes', { nextId: 1, notes: [] });
    if (!d.notes) d.notes = [];
    if (!d.nextId) d.nextId = d.notes.length + 1;
    return d;
}

/* ───────────────────────── main command entry ───────────────────────── */

const UTILITY = new Set(['dev', 'about', 'runtime', 'sys', 'system', 'fancy', 'encode', 'decode', 'binary']);
const MEDIA = new Set(['toimg', 'tovn', 'toaudio', 'tovid']);
const OWNER_CMDS = new Set([
    'autobio', 'autoblock', 'addblock', 'delblock', 'blocklist', 'clearbblock', 'autogreet', 'setgreet', 'presence',
    'setprefix', 'bluetick', 'notes', 'getsession', 'setsession', 'restart', 'expiry'
]);
const ADMIN_CMDS = new Set(['warnlist', 'resetwarn']);

async function systemCommand(sock, chatId, senderId, message, rawText, userMessage, ctx) {
    const cmd = userMessage.split(/\s+/)[0].replace(/^\./, '');
    const args = rawText.trim().split(/\s+/).slice(1);
    const owner = !!ctx.owner;
    const p = getPrefix() || '.';

    if (MEDIA.has(cmd)) return mediaCommand(sock, chatId, senderId, message, cmd);

    if (!UTILITY.has(cmd) && !OWNER_CMDS.has(cmd) && !ADMIN_CMDS.has(cmd)) return false;

    /* ── utilities ── */
    if (cmd === 'dev') {
        const num = BRAND.devNumber;
        const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${BRAND.shortName} Developer\nORG:${BRAND.name}\nTEL;waid=${num}:+${num}\nEND:VCARD`;
        await sock.sendMessage(chatId, {
            contacts: { displayName: `${BRAND.shortName} Developer`, contacts: [{ vcard }] },
            ...channelInfo
        }, { quoted: message });
        return true;
    }

    if (cmd === 'about') {
        return reply(sock, chatId, message,
`╭─「 ⚡ ABOUT 」─╮
│ ${BRAND.name}
│ ${BRAND.taglineCode}
╰───────────────────╯
› Version  : ${settings.version}
› Engine   : Baileys v7
› Node.js  : ${process.version}
› Dev      : wa.me/${BRAND.devNumber}
› Owner    : ${settings.botOwner}
› Username : @${BRAND.waUsername}
› Uptime   : ${uptime()}
› Mode     : ${ctx.isPublic ? 'PUBLIC' : 'PRIVATE'}
› Prefix   : ${p}
› Expire   : ${BRAND.expiration}
${DIVIDER}
> ${BRAND.tagline}`), true;
    }

    if (cmd === 'runtime') return reply(sock, chatId, message, `⏱️ *Runtime:* ${uptime()}`), true;

    if (cmd === 'sys' || cmd === 'system') {
        const cpus = os.cpus() || [];
        const load = os.loadavg()[0].toFixed(2);
        return reply(sock, chatId, message,
`╭─「 🖥️ SYSTEM 」─╮
│ ${BRAND.name}
╰───────────────────╯
› Host     : ${os.hostname()}
› Platform : ${os.platform()} ${os.arch()}
› CPU      : ${cpus.length} core(s) · load ${load}
› RAM      : ${bytes(process.memoryUsage().rss)} used / ${bytes(os.totalmem())}
› Node.js  : ${process.version}
› Uptime   : ${uptime()}
› PID      : ${process.pid}
› Commands : ${require('./menu').ALL_COMMANDS.length}`), true;
    }

    if (cmd === 'fancy') {
        const text = args.join(' ');
        if (!text) return reply(sock, chatId, message, `Usage: ${p}fancy <text>`), true;
        try {
            const styles = await fancyText(text);
            if (!styles.length) throw new Error('no styles');
            const out = styles.slice(0, 18).map((s, i) => `${i + 1}. ${s.result}`).join('\n');
            return reply(sock, chatId, message, `✨ *FANCY TEXT* (${styles.length} styles)\n${DIVIDER}\n${out}`), true;
        } catch (e) {
            return reply(sock, chatId, message, '❌ Fancy text service unavailable, try again later.'), true;
        }
    }

    if (cmd === 'encode' || cmd === 'decode' || cmd === 'binary') {
        const text = args.join(' ');
        if (!text) return reply(sock, chatId, message, `Usage: ${p}${cmd} <text>`), true;
        try {
            if (cmd === 'encode') return reply(sock, chatId, message, `🔐 ${Buffer.from(text).toString('base64')}`), true;
            if (cmd === 'decode') return reply(sock, chatId, message, `🔓 ${Buffer.from(text, 'base64').toString('utf8')}`), true;
            if (cmd === 'binary') {
                if (/^[01\s]+$/.test(text)) return reply(sock, chatId, message, `🧮 ${text.trim().split(/\s+/).map(b => String.fromCharCode(parseInt(b, 2))).join('')}`), true;
                return reply(sock, chatId, message, `🧮 ${text.split('').map(c => c.charCodeAt(0).toString(2).padStart(8, '0')).join(' ')}`), true;
            }
        } catch (_) {
            return reply(sock, chatId, message, '❌ Invalid input.'), true;
        }
    }

    /* ── admin ── */
    if (ADMIN_CMDS.has(cmd)) {
        if (!ctx.isGroup) return reply(sock, chatId, message, '❌ Groups only.'), true;
        const { isSenderAdmin, isBotAdmin } = await require('../lib/isAdmin')(sock, chatId, senderId).catch(() => ({}));
        if (!owner && !message.key.fromMe && !isSenderAdmin) return reply(sock, chatId, message, '🛡️ Only admins can do this.'), true;

        const wfile = path.join(__dirname, '..', 'data', 'warnings.json');
        let w = {};
        try { w = JSON.parse(fs.readFileSync(wfile, 'utf8')); } catch (_) {}

        if (cmd === 'warnlist') {
            const entries = Object.entries(w).filter(([, n]) => n > 0);
            if (!entries.length) return reply(sock, chatId, message, '✅ No warnings recorded.'), true;
            return reply(sock, chatId, message, `⚠️ *WARNINGS* (${entries.length})\n${DIVIDER}\n${entries.map(([u, n], i) => `${i + 1}. @${u.split('@')[0]} — ${n}`).join('\n')}`, { mentions: entries.map(([u]) => u) }), true;
        }

        if (cmd === 'resetwarn') {
            const mentioned = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
            const target = mentioned[0] || (args[0] ? args[0].replace(/[^0-9]/g, '') + '@s.whatsapp.net' : null);
            if (target) { delete w[target]; } else { w = {}; }
            fs.writeFileSync(wfile, JSON.stringify(w, null, 2));
            return reply(sock, chatId, message, target ? `✅ Warnings reset for @${target.split('@')[0]}` : '✅ All warnings cleared.', { mentions: target ? [target] : [] }), true;
        }
    }

    /* ── owner commands ── */
    if (!owner) return bad(sock, chatId, message);

    if (cmd === 'autobio') {
        const b = store.get('autobio', { enabled: false, texts: [], intervalMin: 30, index: 0 });
        const st = onoff(args[0]);
        if (st === null && !args.length) return reply(sock, chatId, message, `Usage: ${p}autobio on/off\n${p}autobio <text1> | <text2> | <text3>`), true;
        if (st !== null) {
            b.enabled = st;
            store.save('autobio', b);
            if (st && b.texts.length) { try { await sock.updateProfileStatus(b.texts[b.index % b.texts.length]); } catch (_) {} }
            return reply(sock, chatId, message, `${st ? '✅' : '❌'} Auto-bio *${st ? 'ON' : 'OFF'}*`), true;
        }
        const texts = args.join(' ').split('|').map(s => s.trim()).filter(Boolean).slice(0, 20);
        if (!texts.length) return reply(sock, chatId, message, '❌ No bio text provided.'), true;
        b.texts = texts; b.index = 0; b.enabled = true;
        store.save('autobio', b);
        try { await sock.updateProfileStatus(texts[0]); } catch (_) {}
        return reply(sock, chatId, message, `✅ Auto-bio set (${texts.length} text(s)) and enabled.`), true;
    }

    if (cmd === 'autoblock') {
        const ab = store.get('autoblock', { enabled: false, words: [] });
        const st = onoff(args[0]);
        if (st === null) return reply(sock, chatId, message, `Usage: ${p}autoblock on/off\n${p}addblock <word>`), true;
        ab.enabled = st; store.save('autoblock', ab);
        return reply(sock, chatId, message, `${st ? '✅' : '❌'} Auto-block *${st ? 'ON' : 'OFF'}* (${ab.words.length} word(s))`), true;
    }

    if (cmd === 'addblock' || cmd === 'delblock') {
        const ab = store.get('autoblock', { enabled: false, words: [] });
        const w = args.join(' ').trim().toLowerCase();
        if (!w) return reply(sock, chatId, message, `Usage: ${p}${cmd} <word>`), true;
        if (cmd === 'addblock') { if (!ab.words.includes(w)) ab.words.push(w); store.save('autoblock', ab); return reply(sock, chatId, message, `✅ Trigger word added: *${w}*`), true; }
        ab.words = ab.words.filter(x => x !== w); store.save('autoblock', ab);
        return reply(sock, chatId, message, `🗑️ Trigger word removed: *${w}*`), true;
    }

    if (cmd === 'blocklist') {
        const ab = store.get('autoblock', { enabled: false, words: [] });
        return reply(sock, chatId, message, `🚫 *AUTO-BLOCK* — ${ab.enabled ? 'ON' : 'OFF'}\n${DIVIDER}\n${ab.words.length ? ab.words.map((w, i) => `${i + 1}. ${w}`).join('\n') : '_No trigger words._'}`), true;
    }

    if (cmd === 'clearbblock') {
        const ab = store.get('autoblock', { enabled: false, words: [] });
        ab.words = []; store.save('autoblock', ab);
        return reply(sock, chatId, message, '🗑️ All trigger words cleared.'), true;
    }

    if (cmd === 'autogreet' || cmd === 'setgreet') {
        const ag = store.get('autogreet', { enabled: false, text: '', greeted: {} });
        if (cmd === 'setgreet') {
            const text = args.join(' ');
            if (!text) return reply(sock, chatId, message, `Usage: ${p}setgreet <message>\nCurrent: ${ag.text || '(none)'}`), true;
            ag.text = text; ag.enabled = true; store.save('autogreet', ag);
            return reply(sock, chatId, message, '✅ Auto-greet message set and enabled.'), true;
        }
        const st = onoff(args[0]);
        if (st === null) return reply(sock, chatId, message, `Usage: ${p}autogreet on/off\n${p}setgreet <message>`), true;
        ag.enabled = st;
        if (st) ag.greeted = {};
        store.save('autogreet', ag);
        return reply(sock, chatId, message, `${st ? '✅' : '❌'} Auto-greet *${st ? 'ON' : 'OFF'}*${st && !ag.text ? '\n⚠️ Set a message first with .setgreet' : ''}`), true;
    }

    if (cmd === 'presence') {
        const modes = ['available', 'unavailable', 'composing', 'recording', 'paused'];
        const m = (args[0] || '').toLowerCase();
        if (!modes.includes(m)) return reply(sock, chatId, message, `Usage: ${p}presence <${modes.join('|')}>\nCurrent: *${store.get('presence', { mode: 'available' }).mode}*`), true;
        store.save('presence', { mode: m });
        try { await sock.sendPresenceUpdate(m); } catch (_) {}
        return reply(sock, chatId, message, `✅ Presence set to *${m}*`), true;
    }

    if (cmd === 'setprefix') {
        const v = (args[0] || '').toLowerCase();
        if (!v) return reply(sock, chatId, message, `Usage: ${p}setprefix <char|none>\nCurrent: *${p}*`), true;
        const np = setPrefix(v);
        return reply(sock, chatId, message, np ? `✅ Prefix changed to *${np}*` : '✅ Prefix disabled — commands work without prefix (known commands only).'), true;
    }

    if (cmd === 'bluetick') {
        const st = onoff(args[0]);
        if (st === null) return reply(sock, chatId, message, `Usage: ${p}bluetick on/off`), true;
        store.update('settings', {}, d => { d.bluetick = st; });
        return reply(sock, chatId, message, `${st ? '✅' : '❌'} Blue ticks (auto read) *${st ? 'ON' : 'OFF'}*`), true;
    }

    if (cmd === 'notes') {
        const sub = (args[0] || '').toLowerCase();
        const d = notesStore();
        if (sub === 'add') {
            const [title, ...rest] = args.slice(1).join(' ').split('|');
            if (!title || !rest.length) return reply(sock, chatId, message, `Usage: ${p}notes add <title> | <content>`), true;
            const note = { id: d.nextId++, title: title.trim(), content: rest.join('|').trim(), by: senderId, at: new Date().toISOString() };
            d.notes.push(note); store.save('notes', d);
            return reply(sock, chatId, message, `✅ Note #${note.id} saved: *${note.title}*`), true;
        }
        if (sub === 'list') {
            if (!d.notes.length) return reply(sock, chatId, message, '_No notes yet._'), true;
            return reply(sock, chatId, message, `🗒️ *NOTES* (${d.notes.length})\n${DIVIDER}\n${d.notes.map(n => `#${n.id} ${n.title}`).join('\n')}`), true;
        }
        if (sub === 'view' || sub === 'show') {
            const n = d.notes.find(x => x.id === parseInt(args[1], 10));
            if (!n) return reply(sock, chatId, message, '❓ Note not found.'), true;
            return reply(sock, chatId, message, `🗒️ *${n.title}* (#${n.id})\n${DIVIDER}\n${n.content}`), true;
        }
        if (sub === 'del' || sub === 'remove') {
            const id = parseInt(args[1], 10);
            const n0 = d.notes.length;
            d.notes = d.notes.filter(x => x.id !== id);
            store.save('notes', d);
            return reply(sock, chatId, message, n0 === d.notes.length ? '❓ Note not found.' : `🗑️ Note #${id} deleted.`), true;
        }
        if (sub === 'clear') {
            d.notes = []; store.save('notes', d);
            return reply(sock, chatId, message, '🗑️ All notes cleared.'), true;
        }
        return reply(sock, chatId, message, `Usage:\n${p}notes add <title> | <content>\n${p}notes list\n${p}notes view <id>\n${p}notes del <id>\n${p}notes clear`), true;
    }

    if (cmd === 'getsession') {
        try {
            const id = exportSessionId(sock?.sessionDir || SESSION_FILE);
            return reply(sock, chatId, message, `🔑 *SESSION ID*\n${DIVIDER}\n\`\`\`${id}\`\`\`\n\n⚠️ Keep it private. Use it as SESSION_ID env.`), true;
        } catch (e) {
            return reply(sock, chatId, message, '❌ No session found. Pair the bot first.'), true;
        }
    }

    if (cmd === 'setsession') {
        const id = args.join(' ').trim();
        if (!id) return reply(sock, chatId, message, `Usage: ${p}setsession <session-id>`), true;
        try {
            const n = restoreSessionId(id, sock?.sessionDir || SESSION_FILE);
            await reply(sock, chatId, message, `✅ Session restored (${n} file(s)). Restarting…`);
            setTimeout(() => process.exit(1), 2000);
        } catch (e) {
            return reply(sock, chatId, message, '❌ Invalid session ID.'), true;
        }
        return true;
    }

    if (cmd === 'restart') {
        await reply(sock, chatId, message, `🔄 *${BRAND.name}* restarting…`);
        setTimeout(() => process.exit(1), 1500);
        return true;
    }

    if (cmd === 'expiry') return reply(sock, chatId, message, `📅 *Bot expiry:* ${BRAND.expiration}`), true;

    return false;
}

module.exports = {
    systemCommand,
    handleDmHooks,
    loadSessionFromEnv,
    startAutoBio,
    applyPresence,
    exportSessionId,
    restoreSessionId,
    UTILITY, MEDIA, OWNER_CMDS, ADMIN_CMDS
};
