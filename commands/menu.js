/**
 * 𓈆 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · Menu (hacker edition, command names only)
 *   .menu              → full menu
 *   .menu <category>   → single category   (e.g. .menu admin)
 *   .menu all          → every command name in one block
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const settings = require('../settings');
const { channelInfo, BRAND } = require('../lib/ui');
const { getPrefix } = require('../lib/prefix');
const { runtime, formatBytes } = require('../lib/media');

const CATEGORIES = [
    { key: 'general', aliases: ['general', 'main', 'core'], emoji: '💬', title: 'GENERAL', cmds: [
        'menu', 'help', 'alive', 'ping', 'owner', 'dev', 'about', 'runtime', 'sys', 'channel', 'support', 'repo', 'bot', 'list', 'github',
        'fancy', 'encode', 'decode', 'binary', 'jid', 'url', 'ss', 'tts', 'trt', 'vv', 'vv2', 'quote', 'joke', 'fact',
        'weather', 'news', 'lyrics', '8ball', 'trt', 'ss', 'ssweb', 'screenshot'
    ] },
    { key: 'admin', aliases: ['admin', 'group', 'mod', 'moderation'], emoji: '🛡️', title: 'ADMIN', cmds: [
        'ban', 'unban', 'kick', 'promote', 'demote', 'mute', 'unmute', 'warn', 'warnings', 'warnlist', 'resetwarn',
        'delete', 'del', 'tag', 'tagall', 'tagnotadmin', 'hidetag', 'admins', 'listadmin', 'clear', 'groupinfo', 'staff', 'topmembers', 'resetlink',
        'setgname', 'setgdesc', 'setgpp', 'groupstatus'
    ] },
    { key: 'protect', aliases: ['protect', 'protection', 'security', 'anti'], emoji: '🔰', title: 'PROTECTION', cmds: [
        'antilink', 'antibadword', 'addbadword', 'delbadword', 'badwords', 'antitag', 'antisticker', 'antistatus',
        'antistatuspost', 'antipromote', 'antidemote', 'antispam', 'antispamlimit', 'antispamaction', 'antispamstatus',
        'antidelete', 'anticall', 'antibot', 'pmblocker', 'welcome', 'goodbye', 'chatbot', 'protect'
    ] },
    { key: 'owner', aliases: ['owner', 'system', 'bot', 'settings'], emoji: '👑', title: 'OWNER', cmds: [
        'mode', 'settings', 'setprefix', 'autoread', 'autotyping', 'autoreact', 'autostatus', 'autobio', 'autoblock',
        'addblock', 'delblock', 'blocklist', 'autogreet', 'setgreet', 'presence', 'bluetick', 'sudo', 'setpp',
        'mention', 'setmention', 'notes', 'getsession', 'setsession', 'cleartmp', 'clearsession', 'restart', 'update', 'expiry'
    ] },
    { key: 'sticker', aliases: ['sticker', 'stk', 'image', 'img', 'media'], emoji: '🎨', title: 'STICKER', cmds: [
        'sticker', 's', 'attp', 'take', 'tg', 'tgsticker', 'telesticker', 'crop', 'simage', 'toimg', 'tovn', 'toaudio', 'tovid',
        'emojimix', 'emix', 'removebg', 'remini', 'blur', 'upscale', 'meme', 'setcmd', 'stickercmds', 'delcmd', 'clearcmds', 'stickercmd'
    ] },
    { key: 'download', aliases: ['download', 'dl', 'downloader'], emoji: '📥', title: 'DOWNLOAD', cmds: [
        'play', 'song', 'music', 'mp3', 'video', 'ytmp3', 'ytmp4', 'spotify', 'instagram', 'insta', 'facebook', 'fb', 'tiktok', 'twitter', 'x', 'xdl', 'twdl', 'igs', 'music', 'mp3'
    ] },
    { key: 'ai', aliases: ['ai', 'gpt', 'chat', 'smart'], emoji: '🤖', title: 'AI', cmds: [
        'ai', 'gpt', 'gemini', 'imagine', 'flux', 'sora', 'dalle'
    ] },
    { key: 'textmaker', aliases: ['textmaker', 'logo', 'text', 'maker'], emoji: '🔤', title: 'TEXTMAKER', cmds: [
        'metallic', 'ice', 'snow', 'impressive', 'matrix', 'light', 'neon', 'devil', 'purple', 'thunder', 'leaves',
        '1917', 'arena', 'hacker', 'sand', 'blackpink', 'glitch', 'fire'
    ] },
    { key: 'games', aliases: ['games', 'game'], emoji: '🎮', title: 'GAMES', cmds: [
        'tictactoe', 'hangman', 'guess', 'trivia', 'answer', 'truth', 'dare'
    ] },
    { key: 'fun', aliases: ['fun', 'social', 'ship'], emoji: '🎉', title: 'FUN', cmds: [
        'compliment', 'insult', 'flirt', 'shayari', 'shayri', 'roseday', 'goodnight', 'character', 'ship', 'simp', 'wasted', 'stupid'
    ] },
    { key: 'anime', aliases: ['anime', 'waifu', 'reaction'], emoji: '🌸', title: 'ANIME', cmds: [
        'hug', 'kiss', 'pat', 'cry', 'poke', 'nom', 'wink', 'facepalm', 'pies'
    ] },
    { key: 'misc', aliases: ['misc', 'extra', 'miscellaneous'], emoji: '🧩', title: 'MISC', cmds: [
        'heart', 'horny', 'circle', 'lgbt', 'lolice', 'namecard', 'oogway', 'tweet', 'ytcomment', 'comrade', 'glass',
        'jail', 'passed', 'triggered', 'its-so-stupid'
    ] },
    { key: 'dev', aliases: ['dev', 'developer', 'github', 'git', 'code'], emoji: '💻', title: 'DEVELOPER', cmds: [
        'github', 'script', 'sc', 'git'
    ] }
];

const ALL_COMMANDS = [...new Set(CATEGORIES.flatMap(c => c.cmds))];

function findCategory(name) {
    if (!name) return null;
    const n = String(name).toLowerCase().trim().replace(/^\./, '');
    return CATEGORIES.find(c => c.key === n || c.aliases.includes(n)) || null;
}

/** Wrap command names into lines (names only, no descriptions) */
function wrapNames(names, width = 32) {
    const lines = [];
    let line = '';
    for (const n of names) {
        if ((line + ' ' + n).trim().length > width && line) {
            lines.push(line.trim());
            line = n;
        } else {
            line += (line ? ' ' : '') + n;
        }
    }
    if (line.trim()) lines.push(line.trim());
    return lines;
}

function uptime() {
    return runtime(process.uptime());
}

function mode() {
    try {
        const d = JSON.parse(fs.readFileSync('./data/messageCount.json', 'utf8'));
        return d.isPublic ? 'PUBLIC' : 'PRIVATE';
    } catch (_) {
        return String(settings.commandMode || 'public').toUpperCase();
    }
}

function header(sock, prefix) {
    const used = process.memoryUsage().rss;
    const total = os.totalmem();
    const ramPercent = Math.min(100, Math.round((used / total) * 100));
    const ramBar = '█'.repeat(Math.round(ramPercent / 10)) + '░'.repeat(10 - Math.round(ramPercent / 10));
    const id = String(sock?.user?.id || '').split(':')[0].split('@')[0].replace(/\D/g, '');
    const owner = String(sock?.user?.name || settings.botOwner || 'Owner').trim();
    const host = process.env.DYNO ? 'Heroku' : (process.env.HOSTING_PANEL || 'Node.js');
    return `┏▣ ◈ *${BRAND.name}* ◈
┃ *ᴏᴡɴᴇʀ* : ${owner}${id ? ` · +${id}` : ''}
┃ *ᴘʀᴇғɪx* : [ ${prefix || 'None'} ]
┃ *ʜᴏsᴛ* : ${host}
┃ *ᴄᴏᴍᴍᴀɴᴅs* : ${ALL_COMMANDS.length}
┃ *ᴍᴏᴅᴇ* : ${mode()}
┃ *ᴠᴇʀsɪᴏɴ* : ${settings.version}
┃ *ᴜᴘᴛɪᴍᴇ* : ${uptime()}
┃ *ᴜsᴀɢᴇ* : ${formatBytes(used)} of ${formatBytes(total)}
┃ *ʀᴀᴍ* : [${ramBar}] ${ramPercent}%
┗▣`;
}

function renderCategory(c, prefix) {
    const p = prefix || '.';
    const lines = wrapNames(c.cmds.map(n => p + n));
    return `╭─╼ ${c.emoji} *${c.title}* ╾─╮\n` + lines.map(l => `┃ ${l}`).join('\n') + `\n╰────────────────────╯`;
}

function footer(prefix) {
    const link = settings.channelLink ? `\n│ > CHANNEL: ${settings.channelLink}` : '';
    return `╰─╼ ${BRAND.tagline} ╾─╯
› ${prefix || '.'}menu <category>  ·  ${prefix || '.'}menu all
› ${CATEGORIES.map(c => `${c.emoji} ${c.key}`).join('  ')}${link}
› ${ALL_COMMANDS.length} commands · © ${BRAND.name}`;
}

async function helpCommand(sock, chatId, message, category) {
    try {
        const prefix = getPrefix();
        const name = String(category || '').toLowerCase().trim().replace(/^\./, '');

        let body;
        if (name === 'all') {
            body = `${header(sock, prefix)}\n\n${CATEGORIES.map(c => `${c.emoji} *${c.title}*\n${wrapNames(c.cmds.map(n => (prefix || '.') + n), 38).join('\n')}`).join('\n\n')}\n\n${footer(prefix)}`;
        } else {
            const cat = findCategory(name);
            if (cat) {
                body = `${header(sock, prefix)}\n\n${renderCategory(cat, prefix)}\n\n${footer(prefix)}`;
            } else {
                body = `${header(sock, prefix)}\n\n${CATEGORIES.map(c => renderCategory(c, prefix)).join('\n\n')}\n\n${footer(prefix)}`;
            }
        }

        const imagePath = path.join(__dirname, '../assets/bot_image_dark.jpg');
        const payload = fs.existsSync(imagePath)
            ? { image: fs.readFileSync(imagePath), caption: body }
            : { text: body };

        await sock.sendMessage(chatId, { ...payload, ...channelInfo }, { quoted: message });
    } catch (err) {
        console.error('[menu]', err);
        await sock.sendMessage(chatId, { text: '❌ Failed to load the menu. Try again.', ...channelInfo });
    }
}

module.exports = helpCommand;
module.exports.CATEGORIES = CATEGORIES;
module.exports.ALL_COMMANDS = ALL_COMMANDS;
module.exports.findCategory = findCategory;
