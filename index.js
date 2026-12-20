/**
 * 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ - A WhatsApp Bot
 * Based on Knightbot-MD — (c) 2024 Professor · MIT License
 * Rebranded & enhanced for 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ
 * 
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the MIT License.
 * 
 * Credits:
 * - Baileys Library by @adiwajshing
 * - Pair Code implementation inspired by TechGod143 & DGXEON
 */
require('./settings')
const { Boom } = require('@hapi/boom')
const fs = require('fs')
const chalk = require('chalk')
const FileType = require('file-type')
const path = require('path')
const crypto = require('crypto')
const axios = require('axios')
const { handleMessages, handleGroupParticipantUpdate, handleStatus } = require('./main');
const PhoneNumber = require('awesome-phonenumber')
const { imageToWebp, videoToWebp, writeExifImg, writeExifVid } = require('./lib/exif')
const { smsg, isUrl, generateMessageTag, getBuffer, getSizeMedia, fetch, await, sleep, reSize } = require('./lib/myfunc')
const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion,
    generateForwardMessageContent,
    prepareWAMessageMedia,
    generateWAMessageFromContent,
    generateMessageID,
    downloadContentFromMessage,
    jidDecode,
    proto,
    jidNormalizedUser,
    makeCacheableSignalKeyStore,
    delay
} = require("@whiskeysockets/baileys")
const NodeCache = require("node-cache")
const qrcodeTerminal = require('qrcode-terminal')
// Using a lightweight persisted store instead of makeInMemoryStore (compat across versions)
const pino = require("pino")
const readline = require("readline")
const { parsePhoneNumber } = require("libphonenumber-js")
const { PHONENUMBER_MCC } = require('@whiskeysockets/baileys/lib/Utils/generics')
const { rmSync, existsSync } = require('fs')
const { join } = require('path')

// Import lightweight store
const store = require('./lib/lightweight_store')
const { loadSessionFromEnv, startAutoBio, applyPresence } = require('./commands/system');
const BRAND_CFG = require('./lib/brand');

// Initialize store
store.readFromFile()
const settings = require('./settings')
setInterval(() => store.writeToFile(), settings.storeWriteInterval || 10000)

// Memory optimization - Force garbage collection if available
setInterval(() => {
    if (global.gc) {
        global.gc()
        console.log('🧹 Garbage collection completed')
    }
}, 60_000) // every 1 minute

// Memory monitoring - Restart if RAM gets too high
setInterval(() => {
    const used = process.memoryUsage().rss / 1024 / 1024
    if (used > 400) {
        console.log('⚠️ RAM too high (>400MB), restarting bot...')
        process.exit(1) // Panel will auto-restart
    }
}, 30_000) // check every 30 seconds

let phoneNumber = process.env.PAIRING_NUMBER || process.env.OWNER_NUMBER || ""
let owner = JSON.parse(fs.readFileSync('./data/owner.json'))

global.botname = settings.botNamePlain
global.themeemoji = '•'
const pairingCode = process.argv.includes("--pairing-code")
const useMobile = process.argv.includes("--mobile")

// Only create readline interface if we're in an interactive environment
const rl = process.stdin.isTTY ? readline.createInterface({ input: process.stdin, output: process.stdout }) : null
const question = (text) => {
    if (rl) {
        return new Promise((resolve) => rl.question(text, resolve))
    } else {
        // In non-interactive environment, use ownerNumber from settings
        return Promise.resolve(settings.ownerNumber || phoneNumber)
    }
}

// ── Built-in pairing website (uses the same WhatsApp socket as the bot) ──
const sessionSockets = new Map(); // session directory -> connected socket
const pairingRequests = new Map(); // unique pairing id -> in-flight request
const pairRateLimits = new Map(); // client key -> next allowed request time
const sessionStatuses = new Map(); // unique pairing id -> public lifecycle state
const pendingPairingTimers = new Map(); // pairing id -> expiry timer
const reconnectingSessions = new Set();
const intentionallyStoppedSessions = new Set();
const SESSIONS_DIR = path.resolve(process.env.SESSION_STORE_PATH || path.join(process.cwd(), 'sessions'));
if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR, { recursive: true });
function pairingIdFor(sessionDir) {
    return path.basename(String(sessionDir || '')).match(/^\d{8,15}-([a-f0-9]{16})$/i)?.[1] || null;
}

function maskNumber(number) {
    const digits = String(number || '').replace(/\D/g, '');
    return digits.length > 6 ? `${digits.slice(0, 3)}••••${digits.slice(-3)}` : (digits || 'unknown');
}
function numberFromSessionDir(sessionDir) {
    const name = path.basename(String(sessionDir || ''));
    return name.match(/^(\d{8,15})-/)?.[1] || (name === 'session' ? 'default' : 'unknown');
}
function dashboardSnapshot() {
    const sessions = new Map();
    for (const [id, status] of sessionStatuses.entries()) {
        sessions.set(id, { id, number: maskNumber(status.number), state: status.state, error: status.error || '', updatedAt: status.updatedAt || Date.now() });
    }
    for (const [dir, socket] of sessionSockets.entries()) {
        const id = pairingIdFor(dir) || 'default';
        const current = sessions.get(id) || {};
        sessions.set(id, {
            ...current,
            id,
            number: maskNumber(numberFromSessionDir(dir)),
            state: socket?.user ? 'active' : (current.state || 'connecting'),
            error: '',
            updatedAt: Date.now()
        });
    }
    let commandCount = 0;
    try { commandCount = require('./keith-compat/dispatcher').getCommands().length; } catch (_) {}
    const list = [...sessions.values()].sort((a, b) => String(a.number).localeCompare(String(b.number)));
    return {
        ok: true,
        bot: { name: settings.botNamePlain || settings.botName || 'Code Breaker', uptime: Math.floor(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024), commands: commandCount },
        counts: { active: list.filter(x => x.state === 'active').length, connecting: list.filter(x => ['waiting', 'connecting'].includes(x.state)).length, failed: list.filter(x => ['disconnected', 'logged_out', 'expired'].includes(x.state)).length, total: list.length },
        sessions: list,
        updatedAt: Date.now()
    };
}

const pairingPage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0b141a">
<title>Pair | 0% Code Breaker</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;padding:16px;font-family:system-ui,Segoe UI,Roboto,sans-serif;background:#0b141a;color:#e9edef}.wrap{width:100%;max-width:720px;margin:auto}.card,.dash{background:#111b21;border:1px solid #22323a;border-radius:14px;padding:22px}.card{max-width:360px;margin:0 auto}.dash{margin-top:14px}h1,h2{margin:0 0 6px}h1{font-size:19px}h2{font-size:16px}p{margin:0 0 14px;font-size:13px;color:#8696a0;line-height:1.5}input{width:100%;padding:12px;border-radius:8px;border:1px solid #2a3b42;background:#0b141a;color:#fff;font-size:16px;outline:0}input:focus{border-color:#25d366}button{width:100%;margin-top:10px;padding:12px;border:0;border-radius:8px;background:#25d366;color:#062012;font-weight:700;font-size:15px;cursor:pointer}button:disabled{opacity:.6}.msg{margin-top:12px;font-size:13px;color:#ff8a80;line-height:1.4;min-height:18px}.ok{color:#25d366}.code{display:none;margin-top:12px;padding:12px;text-align:center;background:#0e2119;border:1px solid #27543c;border-radius:8px;font-size:12px;color:#8696a0}.code b{display:block;font-size:26px;letter-spacing:3px;color:#25d366;margin-bottom:6px;user-select:all}small{display:block;font-size:12px;color:#8696a0;margin-top:16px;text-align:center}.dash-head{display:flex;justify-content:space-between;align-items:center;gap:12px}.refresh{width:auto;margin:0;padding:7px 10px;background:#1a3028;color:#c9f7d8;font-size:12px}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:14px 0}.stat{padding:10px;background:#0b141a;border:1px solid #203039;border-radius:8px}.stat b{display:block;font-size:20px;color:#25d366}.stat span{font-size:11px;color:#8696a0}.meta{font-size:11px;color:#70828a;margin:8px 0}.table{width:100%;border-collapse:collapse;font-size:12px}.table th,.table td{text-align:left;padding:9px 5px;border-bottom:1px solid #22323a}.table th{color:#8696a0;font-weight:500}.state{font-weight:700}.active{color:#25d366}.failed{color:#ff8a80}.waiting{color:#ffd166}@media(max-width:480px){.stats{grid-template-columns:repeat(2,1fr)}.table th:nth-child(3),.table td:nth-child(3){display:none}}
</style>
</head>
<body><div class="wrap">
<div class="card"><h1>Link a device</h1><p>Enter your WhatsApp number with country code (no + sign).</p><input id="n" type="tel" inputmode="numeric" placeholder="254794648028" autocomplete="tel"><button id="b">Generate code</button><div class="msg" id="m"></div><div class="code" id="c"><b id="k"></b>WhatsApp → Linked devices → Link with phone number</div><small>0% Code Breaker</small></div>
<section class="dash"><div class="dash-head"><div><h2>Bot dashboard</h2><p>Live connection status and bot health.</p></div><button class="refresh" id="refresh">Refresh</button></div><div class="stats"><div class="stat"><b id="active">0</b><span>Connected</span></div><div class="stat"><b id="connecting">0</b><span>Connecting</span></div><div class="stat"><b id="failed">0</b><span>Failed / offline</span></div><div class="stat"><b id="memory">0 MB</b><span>Memory</span></div></div><div class="meta" id="meta">Loading dashboard…</div><table class="table"><thead><tr><th>Number</th><th>Status</th><th>Details</th></tr></thead><tbody id="rows"><tr><td colspan="3">Loading…</td></tr></tbody></table></section>
</div>
<script>
const n=document.getElementById('n'),b=document.getElementById('b'),m=document.getElementById('m'),c=document.getElementById('c'),k=document.getElementById('k');let t=null;
b.onclick=async()=>{const number=n.value.replace(/\D/g,'');m.className='msg';c.style.display='none';if(number.length<8||number.length>15){m.textContent='Enter a valid number with country code.';return}b.disabled=true;b.textContent='Wait…';m.textContent='Getting your code…';try{const r=await fetch('/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({number})});const d=await r.json().catch(()=>({}));if(!r.ok||!d.code)throw new Error(d.detail||d.error||'Try again in a minute.');k.textContent=d.code;c.style.display='block';m.className='msg ok';m.textContent='Enter this code in WhatsApp.';clearInterval(t);t=setInterval(()=>check(d.session),3000);loadDash()}catch(e){m.textContent=e.message}finally{b.disabled=false;b.textContent='Generate code'}};
async function check(id){try{const r=await fetch('/api/session/'+id);if(!r.ok)return;const d=await r.json();if(d.state==='active'){m.textContent='Connected ✓';clearInterval(t);loadDash()}}catch(_){} }
function safe(v){return String(v||'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))}
async function loadDash(){try{const r=await fetch('/api/dashboard',{cache:'no-store'});const d=await r.json();document.getElementById('active').textContent=d.counts.active;document.getElementById('connecting').textContent=d.counts.connecting;document.getElementById('failed').textContent=d.counts.failed;document.getElementById('memory').textContent=d.bot.memoryMb+' MB';document.getElementById('meta').textContent=d.bot.name+' · '+d.bot.commands+' commands · uptime '+Math.floor(d.bot.uptime/3600)+'h '+Math.floor(d.bot.uptime%3600/60)+'m · updated '+new Date(d.updatedAt).toLocaleTimeString();document.getElementById('rows').innerHTML=d.sessions.length?d.sessions.map(x=>{const cls=x.state==='active'?'active':(['disconnected','logged_out','expired'].includes(x.state)?'failed':'waiting');return '<tr><td>'+safe(x.number)+'</td><td class="state '+cls+'">'+safe(x.state)+'</td><td>'+safe(x.error||'Online')+'</td></tr>'}).join(''):'<tr><td colspan="3">No sessions connected yet.</td></tr>'}catch(_){document.getElementById('meta').textContent='Dashboard temporarily unavailable.'}}
document.getElementById('refresh').onclick=loadDash;loadDash();setInterval(loadDash,5000);
</script></body></html>`;

// WhatsApp only accepts a pairing request after the websocket is open and the
// server has sent <pair-device> (Baileys emits `connecting` before opening).
function waitForSocketReady(socket, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
        let timer;
        const onUpdate = ({ connection, qr, lastDisconnect }) => {
            if (qr || connection === 'open') finish();
            else if (connection === 'close') finish(lastDisconnect?.error || new Error('WhatsApp connection closed.'));
        };
        function finish(err) {
            clearTimeout(timer);
            socket.ev.off('connection.update', onUpdate);
            err ? reject(err) : resolve();
        }
        timer = setTimeout(() => finish(new Error('Timed out connecting to WhatsApp.')), timeoutMs);
        socket.ev.on('connection.update', onUpdate);
    });
}

function stopSession(sessionDir) {
    const socket = sessionSockets.get(sessionDir);
    intentionallyStoppedSessions.add(sessionDir);
    sessionSockets.delete(sessionDir);
    try { socket?.end(new Error('Pairing stopped')); } catch {}
}

async function requestPairingCode(sessionDir, number, attempts = 2) {
    let lastError;
    for (let i = 1; i <= attempts; i++) {
        try {
            if (i > 1) { stopSession(sessionDir); rmSync(sessionDir, { recursive: true, force: true }); }
            fs.mkdirSync(sessionDir, { recursive: true });
            const socket = await startBot(sessionDir, true);
            if (!socket) throw new Error('WhatsApp socket could not be started.');
            await waitForSocketReady(socket);
            const code = await socket.requestPairingCode(number);
            if (!code) throw new Error('WhatsApp did not return a pairing code.');
            return { socket, code: String(code).match(/.{1,4}/g)?.join('-') || code };
        } catch (error) {
            lastError = error;
            console.warn(`[pairing] attempt ${i} failed:`, error?.message || error);
            stopSession(sessionDir);
        }
    }
    throw lastError;
}

const pairingServer = require('http').createServer(async (req, res) => {
    const send = (status, body, type='application/json; charset=utf-8') => {
        res.writeHead(status, {'Content-Type': type, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'});
        res.end(body);
    };
    const requestPath = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname;
    if (req.method === 'GET' && (requestPath === '/' || requestPath === '/pair')) {
        return send(200, pairingPage, 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && requestPath === '/health') return send(200, JSON.stringify({status:'ok'}));
    if (req.method === 'GET' && requestPath === '/api/dashboard') return send(200, JSON.stringify(dashboardSnapshot()));
    const sessionStatusMatch = requestPath.match(/^\/api\/session\/([a-f0-9]{16})$/i);
    if (req.method === 'GET' && sessionStatusMatch) {
        const status = sessionStatuses.get(sessionStatusMatch[1]);
        return send(status ? 200 : 404, JSON.stringify({ state: status?.state || 'unknown' }));
    }
    if (req.method !== 'POST' || (requestPath !== '/pair' && requestPath !== '/api/pair')) return send(404, JSON.stringify({error:'Not found'}));
    let raw = '';
    req.on('data', chunk => { raw += chunk; if (raw.length > 2048) req.destroy(); });
    req.on('end', async () => {
        let sessionDir = null;
        let sessionId = null;
        try {
            const body = JSON.parse(raw || '{}');
            const number = String(body.number || '').replace(/[^0-9]/g, '');
            const clientKey = `${req.socket.remoteAddress || 'unknown'}:${number}`;
            const nextAllowed = pairRateLimits.get(clientKey) || 0;
            if (Date.now() < nextAllowed) {
                const waitSeconds = Math.ceil((nextAllowed - Date.now()) / 1000);
                return send(429, JSON.stringify({ error: `Please wait ${waitSeconds} seconds before requesting another code.` }));
            }
            if (number.length < 8 || number.length > 15 || !PhoneNumber('+' + number).isValid()) {
                return send(400, JSON.stringify({error:'Enter a valid WhatsApp number with country code.'}));
            }
            pairRateLimits.set(clientKey, Date.now() + 30000);
            sessionId = crypto.randomBytes(8).toString('hex');
            sessionDir = path.join(SESSIONS_DIR, `${number}-${sessionId}`);
            sessionStatuses.set(sessionId, { state: 'waiting', number, updatedAt: Date.now() });
            const { code } = await requestPairingCode(sessionDir, number);
            // Drop sessions that were never linked after ten minutes.
            const timer = setTimeout(() => {
                const live = sessionSockets.get(sessionDir);
                if (live && !live.user && !live.authState?.creds?.registered) {
                    sessionStatuses.set(sessionId, { ...(sessionStatuses.get(sessionId) || {}), state: 'expired', error: 'Pairing request expired', updatedAt: Date.now() });
                    stopSession(sessionDir);
                    rmSync(sessionDir, { recursive: true, force: true });
                }
                pendingPairingTimers.delete(sessionId);
            }, 10 * 60 * 1000);
            timer.unref?.();
            pendingPairingTimers.set(sessionId, timer);
            console.log(`[pairing] code generated for ${number.slice(0, 4)}****${number.slice(-2)}`);
            return send(200, JSON.stringify({ code, session: sessionId }));
        } catch (error) {
            if (sessionId) sessionStatuses.set(sessionId, { ...(sessionStatuses.get(sessionId) || {}), state: 'disconnected', error: String(error?.message || 'Pairing request failed').slice(0, 120), updatedAt: Date.now() });
            if (sessionDir) { stopSession(sessionDir); setTimeout(() => rmSync(sessionDir, { recursive: true, force: true }), 1500); }
            console.error('[pairing]', error?.stack || error);
            const detail = String(error?.message || error || 'Unknown error').slice(0, 160);
            return send(500, JSON.stringify({ error: 'Could not generate a code. Try again in a minute.', detail }));
        }
    });
});
const PAIRING_PORT = Number(process.env.PORT || process.env.SERVER_PORT) || 20367;
pairingServer.listen(PAIRING_PORT, '0.0.0.0', () => {
    console.log(chalk.cyan('⚡ Pairing website listening on port ' + PAIRING_PORT));
});


function getStoreForSession(sessionDir) {
    if (sessionDir === './session') return store;
    const isolatedStore = Object.assign(Object.create(Object.getPrototypeOf(store)), store, {
        messages: {}, contacts: {}, chats: {}
    });
    isolatedStore.readFromFile(path.join(sessionDir, 'baileys_store.json'));
    return isolatedStore;
}

async function startBot(sessionDir = './session', isPairingSession = false) {
    try {
        // Bot expiry check (BOT_EXPIRATION_DATE, format dd/mm/yyyy)
        {
            const [d, m, y] = String(BRAND_CFG.expiration).split('/').map(Number);
            if (d && m && y) {
                const exp = new Date(y, m - 1, d, 23, 59, 59);
                if (Date.now() > exp.getTime()) {
                    console.log(chalk.red(`❌ ${settings.botNamePlain} expired on ${BRAND_CFG.expiration}. Update BOT_EXPIRATION_DATE to continue.`));
                    process.exit(1);
                }
            }
        }
        let { version, isLatest } = await fetchLatestBaileysVersion()
        // SESSION_ID is only for the legacy/default bot session. Web pairing uses an isolated folder per number.
        if (sessionDir === './session') loadSessionFromEnv();
        const { state, saveCreds } = await useMultiFileAuthState(sessionDir)
        const sessionStore = getStoreForSession(sessionDir);
        const msgRetryCounterCache = new NodeCache()

        const breaker = makeWASocket({
            version,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: false,
            browser: ["Ubuntu", "Chrome", "20.0.04"],
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" }).child({ level: "fatal" })),
            },
            markOnlineOnConnect: true,
            generateHighQualityLinkPreview: true,
            syncFullHistory: false,
            getMessage: async (key) => {
                let jid = jidNormalizedUser(key.remoteJid)
                let msg = await sessionStore.loadMessage(jid, key.id)
                return msg?.message || ""
            },
            msgRetryCounterCache,
            defaultQueryTimeoutMs: 60000,
            connectTimeoutMs: 60000,
            keepAliveIntervalMs: 10000,
        })

        // Save credentials and register this isolated tenant socket.
        breaker.sessionDir = sessionDir;
        breaker.isPairingSession = isPairingSession;
        breaker.authState = { creds: state.creds };
        breaker.sessionStore = sessionStore;
        if (sessionStore !== store) {
            breaker.storeWriteTimer = setInterval(() => {
                sessionStore.writeToFile(path.join(sessionDir, 'baileys_store.json'));
            }, settings.storeWriteInterval || 10000);
            breaker.storeWriteTimer.unref?.();
        }
        sessionSockets.set(sessionDir, breaker);
        breaker.ev.on('creds.update', saveCreds)

    sessionStore.bind(breaker.ev)

    // Message handling
    breaker.ev.on('messages.upsert', async chatUpdate => {
        try {
            const mek = chatUpdate.messages[0]
            if (!mek.message) return
            mek.message = (Object.keys(mek.message)[0] === 'ephemeralMessage') ? mek.message.ephemeralMessage.message : mek.message
            if (mek.key && mek.key.remoteJid === 'status@broadcast') {
                await handleStatus(breaker, chatUpdate);
                return;
            }
            // In private mode, only block non-group messages (allow groups for moderation)
            // Note: breaker.public is not synced, so we check mode in main.js instead
            // This check is kept for backward compatibility but mainly blocks DMs
            if (!breaker.public && !mek.key.fromMe && chatUpdate.type === 'notify') {
                const isGroup = mek.key?.remoteJid?.endsWith('@g.us')
                if (!isGroup) return // Block DMs in private mode, but allow group messages
            }
            // Clear message retry cache to prevent memory bloat
            if (breaker?.msgRetryCounterCache) {
                breaker.msgRetryCounterCache.clear()
            }

            try {
                await handleMessages(breaker, chatUpdate, true)
            } catch (err) {
                console.error("Error in handleMessages:", err)
                // Only try to send error message if we have a valid chatId
                if (mek.key && mek.key.remoteJid) {
                    await breaker.sendMessage(mek.key.remoteJid, {
                        text: '❌ An error occurred while processing your message.',
                        contextInfo: {
                            forwardingScore: 1,
                            isForwarded: true,
                            forwardedNewsletterMessageInfo: {
                                newsletterJid: '120363433928485564@newsletter',
                                newsletterName: '𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ',
                                serverMessageId: -1
                            }
                        }
                    }).catch(console.error);
                }
            }
        } catch (err) {
            console.error("Error in messages.upsert:", err)
        }
    })

    // Add these event handlers for better functionality
    breaker.decodeJid = (jid) => {
        if (!jid) return jid
        if (/:\d+@/gi.test(jid)) {
            let decode = jidDecode(jid) || {}
            return decode.user && decode.server && decode.user + '@' + decode.server || jid
        } else return jid
    }

    breaker.ev.on('contacts.update', update => {
        for (let contact of update) {
            let id = breaker.decodeJid(contact.id)
            if (sessionStore && sessionStore.contacts) sessionStore.contacts[id] = { id, name: contact.notify }
        }
    })

    breaker.getName = (jid, withoutContact = false) => {
        id = breaker.decodeJid(jid)
        withoutContact = breaker.withoutContact || withoutContact
        let v
        if (id.endsWith("@g.us")) return new Promise(async (resolve) => {
            v = sessionStore.contacts[id] || {}
            if (!(v.name || v.subject)) v = breaker.groupMetadata(id) || {}
            resolve(v.name || v.subject || PhoneNumber('+' + id.replace('@s.whatsapp.net', '')).getNumber('international'))
        })
        else v = id === '0@s.whatsapp.net' ? {
            id,
            name: 'WhatsApp'
        } : id === breaker.decodeJid(breaker.user.id) ?
            breaker.user :
            (sessionStore.contacts[id] || {})
        return (withoutContact ? '' : v.name) || v.subject || v.verifiedName || PhoneNumber('+' + jid.replace('@s.whatsapp.net', '')).getNumber('international')
    }

    breaker.public = true

    breaker.serializeM = (m) => smsg(breaker, m, sessionStore)

    // Pairing codes are generated on demand by the built-in pairing website.
    // `npm run pair` remains supported; open the hosted website and enter the number there.

    // Connection handling
    breaker.ev.on('connection.update', async (s) => {
        const { connection, lastDisconnect } = s
        
        if (connection === 'connecting') {
            console.log(chalk.yellow('🔄 Connecting to WhatsApp...'))
        }
        
        if (connection == "open") {
            const pairingId = pairingIdFor(sessionDir);
            if (pairingId) {
                sessionStatuses.set(pairingId, { ...(sessionStatuses.get(pairingId) || {}), state: 'active', error: '', updatedAt: Date.now() });
                pairingRequests.delete(pairingId);
                const timer = pendingPairingTimers.get(pairingId);
                if (timer) clearTimeout(timer);
                pendingPairingTimers.delete(pairingId);
            }
            console.log(chalk.magenta(` `))
            console.log(chalk.yellow(`🌿Connected to => ` + JSON.stringify(breaker.user, null, 2)))

            try {
                const botNumber = breaker.user.id.split(':')[0] + '@s.whatsapp.net';
                const link = settings.channelLink ? `\n\n📢 Join our channel:\n${settings.channelLink}` : '';
                await breaker.sendMessage(botNumber, {
                    text: `╭─────────────────────────╮
│   ⚡ *${settings.botName}*
│   _Next-Generation WhatsApp Bot_
╰─────────────────────────╯

✅ *Connected successfully!*
🟢 Status   : *Online & Ready*
⏰ Time     : *${new Date().toLocaleString('en-GB', { hour12: false })}*
🔖 Version  : *v${settings.version}*
⚡ Engine   : *Baileys v7*

> Type *.menu* to explore all commands.${link}`,
                    contextInfo: {
                        forwardingScore: 1,
                        isForwarded: true,
                        forwardedNewsletterMessageInfo: {
                            newsletterJid: settings.newsletterJid,
                            newsletterName: settings.newsletterName,
                            serverMessageId: -1
                        }
                    }
                });
            } catch (error) {
                console.error('Error sending connection message:', error.message)
            }

            // Auto-bio scheduler + presence
            try { startAutoBio(breaker); applyPresence(breaker); } catch (e) { console.error('[startup]', e.message); }

            await delay(1500)
            const me = (breaker.user?.id || '').split(':')[0]
            const totalRam = (require('os').totalmem() / 1024 ** 3).toFixed(1)
            console.log(chalk.cyanBright(`
  ╔══════════════════════════════════════════════════════════╗
  ║                                                          ║
  ║        ⚡  𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ   ⚡                        ║
  ║          Next-Generation WhatsApp Bot                    ║
  ║                                                          ║
  ╚══════════════════════════════════════════════════════════╝`))
            console.log(chalk.green('  ✔  Connected to WhatsApp successfully'))
            console.log(chalk.white(`  › Bot number   : ${chalk.bold(me || 'unknown')}`))
            console.log(chalk.white(`  › Owner        : ${chalk.bold(settings.botOwner)}`))
            console.log(chalk.white(`  › Mode         : ${chalk.bold(require('./lib/ui').botMode())}`))
            console.log(chalk.white(`  › Version      : ${chalk.bold('v' + settings.version)}`))
            console.log(chalk.white(`  › Node.js      : ${chalk.bold(process.version)}   › RAM: ${chalk.bold(totalRam + ' GB')}`))
            console.log(chalk.white(`  › Newsletter   : ${chalk.bold(settings.newsletterJid)}`))
            console.log(chalk.white(`  › Engine       : Baileys v7 (based on Knightbot-MD)`))
            console.log(chalk.gray('  ──────────────────────────────────────────────────────────\n'))
        }
        
        if (connection === 'close') {
            if (breaker.storeWriteTimer) clearInterval(breaker.storeWriteTimer);
            if (intentionallyStoppedSessions.delete(sessionDir)) {
                sessionSockets.delete(sessionDir);
                return;
            }
            const statusCode = lastDisconnect?.error?.output?.statusCode
            const errMsg = String(lastDisconnect?.error?.message || lastDisconnect?.error || '')
            const isLoggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401
            const isConflict =
                statusCode === DisconnectReason.connectionReplaced ||
                statusCode === 440 ||
                /conflict|replaced/i.test(errMsg)
            const shouldReconnect = !isLoggedOut && !isConflict

            console.log(chalk.red(`Connection closed due to ${lastDisconnect?.error}, reconnecting ${shouldReconnect}`))

            if (isConflict) {
                // WhatsApp replaced/revoked this linked device. Purge only this
                // isolated pairing session so another code can be requested.
                console.log(chalk.yellow('⚠️ Session conflict: another device/instance connected.'))
                const pairingId = pairingIdFor(sessionDir);
                if (pairingId) {
                    sessionStatuses.set(pairingId, { ...(sessionStatuses.get(pairingId) || {}), state: 'disconnected', error: 'Connection conflict or replaced device', updatedAt: Date.now() });
                    const timer = pendingPairingTimers.get(pairingId);
                    if (timer) clearTimeout(timer);
                    pendingPairingTimers.delete(pairingId);
                    sessionSockets.delete(sessionDir);
                    rmSync(sessionDir, { recursive: true, force: true });
                }
                return
            }

            if (isLoggedOut) {
                try {
                    const pairingId = pairingIdFor(sessionDir);
                    if (pairingId) {
                        sessionStatuses.set(pairingId, { ...(sessionStatuses.get(pairingId) || {}), state: 'logged_out', error: 'Logged out from WhatsApp', updatedAt: Date.now() });
                        const timer = pendingPairingTimers.get(pairingId);
                        if (timer) clearTimeout(timer);
                        pendingPairingTimers.delete(pairingId);
                        pairingRequests.delete(pairingId);
                    }
                    rmSync(sessionDir, { recursive: true, force: true })
                    if (sessionSockets.get(sessionDir) === breaker) sessionSockets.delete(sessionDir)
                    console.log(chalk.yellow('Session folder deleted. Please re-authenticate.'))
                } catch (error) {
                    console.error('Error deleting session:', error)
                }
                console.log(chalk.red('Session logged out. Please re-authenticate.'))
                return
            }

            if (shouldReconnect && !reconnectingSessions.has(sessionDir)) {
                reconnectingSessions.add(sessionDir)
                console.log(chalk.yellow('Reconnecting...'))
                await delay(5000)
                try { await startBot(sessionDir, isPairingSession) }
                finally { reconnectingSessions.delete(sessionDir) }
            }
        }
    })

    // Track recently-notified callers to avoid spamming messages
    const antiCallNotified = new Set();

    // Anticall handler: block callers when enabled
    breaker.ev.on('call', async (calls) => {
        try {
            const { readState: readAnticallState } = require('./commands/anticall');
            const state = readAnticallState();
            if (!state.enabled) return;
            for (const call of calls) {
                const callerJid = call.from || call.peerJid || call.chatId;
                if (!callerJid) continue;
                try {
                    // First: attempt to reject the call if supported
                    try {
                        if (typeof breaker.rejectCall === 'function' && call.id) {
                            await breaker.rejectCall(call.id, callerJid);
                        } else if (typeof breaker.sendCallOfferAck === 'function' && call.id) {
                            await breaker.sendCallOfferAck(call.id, callerJid, 'reject');
                        }
                    } catch {}

                    // Notify the caller only once within a short window
                    if (!antiCallNotified.has(callerJid)) {
                        antiCallNotified.add(callerJid);
                        setTimeout(() => antiCallNotified.delete(callerJid), 60000);
                        await breaker.sendMessage(callerJid, { text: '📵 Anticall is enabled. Your call was rejected and you will be blocked.' });
                    }
                } catch {}
                // Then: block after a short delay to ensure rejection and message are processed
                setTimeout(async () => {
                    try { await breaker.updateBlockStatus(callerJid, 'block'); } catch {}
                }, 800);
            }
        } catch (e) {
            // ignore
        }
    });

    breaker.ev.on('group-participants.update', async (update) => {
        await handleGroupParticipantUpdate(breaker, update);
    });

    breaker.ev.on('messages.upsert', async (m) => {
        if (m.messages[0].key && m.messages[0].key.remoteJid === 'status@broadcast') {
            await handleStatus(breaker, m);
        }
    });

    breaker.ev.on('status.update', async (status) => {
        await handleStatus(breaker, status);
    });

    breaker.ev.on('messages.reaction', async (status) => {
        await handleStatus(breaker, status);
    });

    return breaker
    } catch (error) {
        console.error('Error in startBot:', error)
        if (isPairingSession) throw error;
        await delay(5000)
        return startBot(sessionDir, isPairingSession)
    }
}


// Restore the default session and every persisted paired-number session after restart.
// Heroku/local disk may still be ephemeral, but any sessions present on disk are now resumed.
async function startPersistedSessions() {
    const dirs = [];
    const defaultCreds = path.join(process.cwd(), 'session', 'creds.json');
    if (fs.existsSync(defaultCreds)) dirs.push('./session');
    try {
        for (const entry of fs.readdirSync(SESSIONS_DIR, { withFileTypes: true })) {
            if (!entry.isDirectory() || !/^\d{8,15}(?:-[a-f0-9]{16})?$/i.test(entry.name)) continue;
            if (fs.existsSync(path.join(SESSIONS_DIR, entry.name, 'creds.json'))) {
                const sessionDir = path.join(SESSIONS_DIR, entry.name);
                const pairingId = pairingIdFor(sessionDir);
                if (pairingId) sessionStatuses.set(pairingId, { ...(sessionStatuses.get(pairingId) || {}), state: 'waiting', updatedAt: Date.now() });
                dirs.push(sessionDir);
            }
        }
    } catch (error) { console.error('[sessions] scan failed:', error.message); }
    for (const dir of dirs) {
        try { await startBot(dir, false); }
        catch (error) { console.error('[sessions] failed to restore', dir, error.message); }
    }
    if (dirs.length) console.log(chalk.green(`✔ Restored ${dirs.length} persisted session${dirs.length === 1 ? '' : 's'}`));
}
startPersistedSessions().catch(error => console.error('[sessions] startup restore failed:', error));
process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err)
})

process.on('unhandledRejection', (err) => {
    console.error('Unhandled Rejection:', err)
})

// Do not self-reload immutable production releases; Heroku/Render restarts the process on deploy.
