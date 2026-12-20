'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { commands } = require('./commandHandler');
const settings = require('./settings');
const MODULES_DIR = path.join(__dirname, 'Cmds');
const DATABASE_DIR = path.join(__dirname, 'database');
let loaded = false;
let loadErrors = [];
let databaseInitPromise = null;
const PAIR_COMMANDS = new Set(['pair']);
const OWNER_MODULES = new Set(['Owner.js','Gcf.js','System.js','Update.js','Settings.js']);
const OWNER_COMMANDS = new Set(['eval','shell','run','crm','crm-snip','crm-cmd','read','cleartmp','update','restart','resetdb','deljunk','logout','fetch','save','block','setsudo','delsudo','issudo','getsudo','setgpp','privacy','lastseen','statusprivacy','profileprivacy','groupprivacy','readreceipts','updateonline']);
function loadCommands() {
  if (loaded) return { loaded: commands.length, errors: loadErrors };
  loaded = true;
  for (const file of fs.readdirSync(MODULES_DIR).filter(f => f.endsWith('.js')).sort()) {
    const countBefore = commands.length;
    try { require(path.join(MODULES_DIR, file)); }
    catch (error) {
      commands.splice(countBefore);
      loadErrors.push({ file, message: error.message });
      console.error(`[Keith compat] Could not load ${file}: ${error.message}`);
    }
  }
  return { loaded: commands.length, errors: loadErrors };
}
async function initializeDatabases() {
  if (databaseInitPromise) return databaseInitPromise;
  databaseInitPromise = (async () => {
    for (const file of fs.readdirSync(DATABASE_DIR).filter(f => f.endsWith('.js')).sort()) {
      try {
        const mod = require(path.join(DATABASE_DIR, file));
        const init = Object.entries(mod).find(([name, value]) => /^(init|initialize)/i.test(name) && typeof value === 'function')?.[1];
        if (init) await init();
      } catch (error) {
        console.error(`[Keith compat] Database init ${file} failed: ${error.message}`);
      }
    }
  })();
  return databaseInitPromise;
}
function normalize(value) { return String(value || '').toLowerCase().replace(/^\./, '').trim(); }
function aliasesOf(command) { return [command.pattern, ...(Array.isArray(command.aliases) ? command.aliases : [])].filter(v => typeof v === 'string').map(normalize); }
function commandFor(name) { return commands.find(c => aliasesOf(c).includes(name) && !PAIR_COMMANDS.has(name)); }
function isOwnerCommand(cmd) { return OWNER_MODULES.has(path.basename(cmd.filename || '')) || OWNER_COMMANDS.has(normalize(cmd.pattern)) || String(cmd.category || '').toLowerCase() === 'owner'; }
function digits(jid) { return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, ''); }
function ownerMatch(senderId, fromMe) {
  const allowed = String(settings.dev || '').replace(/\D/g, '');
  return !!fromMe || (!!allowed && digits(senderId) === allowed);
}
function ensureLegacyMediaMethods(client) {
  if (typeof client.downloadAndSaveMediaMessage === 'function') return;
  client.downloadAndSaveMediaMessage = async (media, requestedPath) => {
    if (!media) throw new Error('No media was quoted.');
    const type = Object.keys(media).find(key => /^(image|video|audio|document|sticker)Message$/.test(key))?.replace('Message', '') || 'document';
    const content = media[`${type}Message`] || media;
    const ext = { image: 'jpg', video: 'mp4', audio: 'mp3', document: 'bin', sticker: 'webp' }[type] || 'bin';
    const base = requestedPath ? String(requestedPath) : path.join(process.env.TMPDIR || os.tmpdir(), `wa-${Date.now()}`);
    const filePath = path.extname(base) ? base : `${base}.${ext}`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const stream = await downloadContentFromMessage(content, type);
    const out = fs.createWriteStream(filePath);
    await new Promise((resolve, reject) => {
      stream.on('data', chunk => out.write(chunk));
      stream.on('error', reject);
      stream.on('end', () => out.end(resolve));
      out.on('error', reject);
    });
    return filePath;
  };
}

function textFromMessage(message) {
  const m = message?.message || {};
  return m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || m.documentMessage?.caption || '';
}
function unwrapQuoted(message) {
  let value = message?.message?.extendedTextMessage?.contextInfo?.quotedMessage || null;
  if (!value) return null;
  for (let i = 0; i < 8; i++) {
    const nested = value.ephemeralMessage?.message || value.viewOnceMessage?.message || value.viewOnceMessageV2?.message || value.documentWithCaptionMessage?.message;
    if (!nested) break;
    value = nested;
  }
  return value;
}
async function dispatch({ sock, message, chatId, senderId, isGroup, isPublic, senderIsAdmin, isBotAdmin, rawText }) {
  loadCommands();
  ensureLegacyMediaMethods(sock);
  await initializeDatabases();
  const text = String(rawText || textFromMessage(message)).trim();
  const prefix = settings.botPrefix || '.';
  if (!text.startsWith('.') && prefix !== '.' && !text.startsWith(prefix)) return { handled: false };
  const normalizedText = text.startsWith('.') ? text.slice(1) : text.slice(prefix.length);
  const [rawName, ...args] = normalizedText.trim().split(/\s+/);
  const name = normalize(rawName);
  if (!name) return { handled: false };
  if (PAIR_COMMANDS.has(name)) return { handled: false, reserved: true };
  const command = commandFor(name);
  if (!command) return { handled: false, unknown: name };
  const configuredOwner = ownerMatch(senderId, message?.key?.fromMe);
  if (isOwnerCommand(command) && !configuredOwner) {
    await sock.sendMessage(chatId, { text: 'This Keith command is restricted to the configured bot owner.' }, { quoted: message });
    return { handled: true, denied: true };
  }
  const quotedMsg = unwrapQuoted(message);
  const reply = async (textOrPayload, options = {}) => {
    const payload = typeof textOrPayload === 'string' ? { text: textOrPayload, ...options } : (textOrPayload || {});
    return sock.sendMessage(chatId, payload, { quoted: message });
  };
  const contextInfo = message?.message?.extendedTextMessage?.contextInfo || {};
  const context = {
    q: args.join(' '), args, command: name, prefix: prefix || '.', api: process.env.KNIGHT_API_URL || process.env.API_URL || 'https://knightbotapi.stream',
    botSettings: { prefix: prefix || '.', mode: settings.botMode, owner: settings.dev, botname: settings.botBotname, author: settings.botAuthor },
    // Compatibility aliases used by older Keith command modules.
    botname: settings.botBotname || settings.botName || 'Code Breaker',
    botPic: settings.botPic || settings.botImage || '',
    dev: settings.dev || '',
    author: settings.botAuthor || settings.botOwner || 'Owner',
    expiryDisplay: settings.expiryDisplay || 'not configured',
    isSuperUser: configuredOwner, isOwner: configuredOwner, isAdmin: !!senderIsAdmin, isBotAdmin: !!isBotAdmin,
    isGroup: !!isGroup, mek: message, contactMessage: message, quoted: quotedMsg, quotedMsg, sender: senderId, from: chatId,
    pushName: message?.pushName || '', body: text, reply, mentionedJid: contextInfo.mentionedJid || [],
    store: require('../lib/lightweight_store'), client: sock
  };
  try {
    await command.function(chatId, sock, context);
    return { handled: true, command: name };
  } catch (error) {
    console.error(`[Keith compat] ${name} failed:`, error?.stack || error);
    await reply(`Command failed: ${error?.message || 'unknown error'}`);
    return { handled: true, command: name, error: true };
  }
}
module.exports = { loadCommands, dispatch, getCommands: () => (loadCommands(), commands), getLoadErrors: () => loadErrors };
