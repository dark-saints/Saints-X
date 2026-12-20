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
const sessionStatuses = new Map(); // unique pairing id -> public lifecycle state
const pendingPairingTimers = new Map(); // pairing id -> expiry timer
const reconnectingSessions = new Set();
const intentionallyStoppedSessions = new Set();
const SESSIONS_DIR = path.resolve(process.env.SESSION_STORE_PATH || path.join(process.cwd(), 'sessions'));
if (!fs.existsSync(SESSIONS_DIR)) fs.mkdirSync(SESSIONS_DIR, { recursive: true });
function pairingIdFor(sessionDir) {
    return path.basename(String(sessionDir || '')).match(/^\d{8,15}-([a-f0-9]{16})$/i)?.[1] || null;
}

const pairingPage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0b141a">
<title>Link a device | 0% Code Breaker</title>
<style>
:root{color-scheme:dark;--green:#25d366;--deep:#16b957;--ink:#e9edef;--muted:#8696a0;--line:#26343b;--paper:#111b21;--wash:#0b141a}
*{box-sizing:border-box}html,body{min-height:100%;margin:0}body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;background:radial-gradient(ellipse at 50% 0,#173a36 0,#0b141a 46%,#080e12 100%);color:var(--ink)}
.topbar{height:76px;display:flex;align-items:center;max-width:1100px;margin:auto;padding:0 22px;color:var(--ink)}.brandmark{width:42px;height:42px;border-radius:50%;background:#25d366;color:#07130e;display:grid;place-items:center;font-size:22px;font-weight:800;margin-right:12px;box-shadow:0 0 24px #25d36635}.brand{font-size:17px;font-weight:650;letter-spacing:.1px}.secure{margin-left:auto;font-size:13px;color:#b8c7ce;display:flex;align-items:center;gap:8px}
main{width:min(100% - 32px,920px);margin:34px auto 56px;background:linear-gradient(145deg,#142128,#101a20);border:1px solid #2a3b42;border-radius:16px;box-shadow:0 24px 80px #0008;min-height:480px;display:grid;grid-template-columns:1.08fr .92fr;overflow:hidden}.intro{padding:52px 48px;border-right:1px solid var(--line)}.eyebrow{color:var(--green);font-weight:700;font-size:12px;letter-spacing:1.3px;text-transform:uppercase}h1{font-size:28px;line-height:1.25;font-weight:600;margin:12px 0}.lead{color:var(--muted);font-size:15px;line-height:1.65;margin:0 0 30px}.steps{list-style:none;margin:0;padding:0;counter-reset:step}.steps li{counter-increment:step;position:relative;padding:0 0 22px 42px;color:#b8c7ce;font-size:14px;line-height:1.55}.steps li:before{content:counter(step);position:absolute;left:0;top:0;width:26px;height:26px;border-radius:50%;background:#183c31;color:var(--green);display:grid;place-items:center;font-weight:700;font-size:13px}.steps strong{color:#edf3f4;font-weight:650}.note{padding:13px 15px;background:#0d171c;border:1px solid #26383e;border-left:3px solid var(--green);border-radius:8px;color:#91a2aa;font-size:12px;line-height:1.55;margin-top:2px}
.panel{padding:50px 42px;display:flex;flex-direction:column;justify-content:center}.panel h2{font-size:19px;font-weight:650;margin:0 0 8px}.panel>p{font-size:13px;color:var(--muted);line-height:1.55;margin:0 0 25px}.field-label{display:block;font-size:13px;font-weight:600;margin-bottom:8px}.input-wrap{display:flex;border:1px solid #33444a;border-radius:9px;overflow:hidden;transition:border-color .15s,box-shadow .15s}.input-wrap:focus-within{border-color:var(--green);box-shadow:0 0 0 3px #25d36620}.prefix{display:flex;align-items:center;padding:0 12px;background:#17242a;border-right:1px solid var(--line);font-size:14px;color:#a9b8be;white-space:nowrap}input{width:100%;min-width:0;padding:13px 12px;border:0;outline:0;font:inherit;font-size:15px;color:var(--ink);background:#0c151a}input::placeholder{color:#66767d}.hint{font-size:12px;color:#74858d;margin:8px 0 0;line-height:1.5}button{font:inherit;cursor:pointer}.primary{width:100%;border:0;border-radius:9px;background:var(--green);color:#062012;font-weight:750;font-size:14px;padding:13px 16px;margin-top:22px;transition:background .15s,transform .15s}.primary:hover{background:#46e879;transform:translateY(-1px)}.primary:disabled{opacity:.65;cursor:wait;transform:none}.status{min-height:22px;margin-top:13px;font-size:13px;color:#ff8a80;line-height:1.5}.status.ok{color:var(--green)}.result{display:none;margin-top:4px;padding:17px;border:1px solid #27543c;border-radius:10px;background:#0e2119;text-align:center}.result-label{font-size:11px;font-weight:700;letter-spacing:1.2px;color:#91a2aa}.code{font-variant-numeric:tabular-nums;font-size:28px;letter-spacing:5px;font-weight:750;color:var(--green);margin:9px 0 12px}.result-hint{font-size:12px;color:#adbbc0;line-height:1.55}.connection-state{font-size:12px;color:#c3d0d4;line-height:1.5;margin-top:12px}.copy{border:1px solid #365047;border-radius:8px;background:#12251d;padding:9px 14px;margin-top:13px;color:#dce8e2;font-weight:650;font-size:12px}.copy:hover{background:#18382a}.footer{max-width:920px;margin:-38px auto 25px;text-align:center;color:#70828a;font-size:12px}.footer strong{color:#a8b8bd}
@media(max-width:720px){.topbar{height:66px;padding:0 18px}.secure{font-size:11px}main{grid-template-columns:1fr;margin:18px auto 50px;width:min(100% - 24px,540px);border-radius:14px}.intro{padding:29px 25px 20px;border-right:0;border-bottom:1px solid var(--line)}.intro h1{font-size:24px}.lead{margin-bottom:19px}.steps li{padding-bottom:15px}.panel{padding:28px 25px 32px}.footer{margin:-38px 16px 24px}}
</style></head>
<body>
<header class="topbar"><div class="brandmark" aria-hidden="true">◉</div><div class="brand">𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ</div><div class="secure"><span aria-hidden="true">🔒</span><span>Private device linking</span></div></header>
<main>
<section class="intro"><div class="eyebrow">Connect WhatsApp</div><h1>Link your account with a phone number</h1><p class="lead">Generate a one-time code and enter it in WhatsApp to link this bot as a companion device.</p>
<ol class="steps"><li>Enter the WhatsApp number you want to link, including its country calling code.</li><li>Open WhatsApp on your phone. Go to <strong>Settings → Linked devices</strong>.</li><li>Tap <strong>Link a device</strong>, choose <strong>Link with phone number instead</strong>, then enter the code shown here.</li></ol>
<div class="note">Only enter the code into the official WhatsApp app on a device you control. Never share your linking code with anyone.</div></section>
<div class="note">Only enter the code into the official WhatsApp app on a device you control. Never share your linking code. WhatsApp controls linked-device limits and may rate-limit repeated requests.</div></section>
<section class="panel"><h2>Generate a linking code</h2><p>Each request creates a separate bot session on this server.</p>
<form id="pairForm"><label class="field-label" for="number">Phone number</label><div class="input-wrap"><span class="prefix">🌐</span><input id="number" name="number" type="tel" inputmode="numeric" autocomplete="tel" placeholder="Country code and number" required minlength="8" maxlength="20" aria-describedby="numberHint"></div><p class="hint" id="numberHint">Include your country code. Type digits only, without a leading plus sign.</p><button class="primary" id="submit" type="submit">Continue</button></form>
<div class="status" id="status" role="status" aria-live="polite"></div><section class="result" id="result" aria-live="polite"><div class="result-label">YOUR LINKING CODE</div><div class="code" id="code"></div><div class="result-hint">In WhatsApp, select <strong>Link with phone number instead</strong> and enter this code. Each request creates a separate session.</div><div class="connection-state" id="connectionState">Waiting for WhatsApp to finish linking…</div><button type="button" class="copy" id="copy">Copy code</button></section>
</section></main><footer class="footer">A pairing page for <strong>0% Code Breaker</strong> · Founder: Win Chrispus</footer>
<script>
const form=document.getElementById('pairForm'),btn=document.getElementById('submit'),statusBox=document.getElementById('status'),result=document.getElementById('result'),codeBox=document.getElementById('code');
form.addEventListener('submit',async e=>{e.preventDefault();const number=document.getElementById('number').value.replace(/[^0-9]/g,'');if(number.length<8||number.length>15){statusBox.className='status';statusBox.textContent='Enter a valid number with country code.';return}
btn.disabled=true;btn.textContent='Connecting…';statusBox.className='status';statusBox.textContent='Requesting a code from WhatsApp…';result.style.display='none';
try{const r=await fetch('/api/pair',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({number})});const text=await r.text();let data;try{data=JSON.parse(text)}catch(_){throw new Error('The pairing service returned an invalid response (HTTP '+r.status+'). Please try again.')}if(!r.ok)throw new Error(data.error||'Could not generate a code.');if(!data.code)throw new Error('The pairing service did not return a code.');codeBox.textContent=data.code;result.style.display='block';statusBox.className='status ok';statusBox.textContent='Code generated. Finish linking in WhatsApp.';const state=document.getElementById('connectionState');state.textContent='Waiting for WhatsApp to finish linking…';if(statusPoll)clearInterval(statusPoll);statusPoll=setInterval(()=>pollSession(data.session),2500);pollSession(data.session)}
catch(err){statusBox.className='status';statusBox.textContent=err.message}finally{btn.disabled=false;btn.textContent='Continue'}});
let statusPoll=null;async function pollSession(id){try{const r=await fetch('/api/session/'+encodeURIComponent(id),{cache:'no-store'});if(!r.ok)return;const data=await r.json();const state=document.getElementById('connectionState');if(data.state==='active'){state.textContent='✓ WhatsApp connected — this bot session is active.';state.style.color='var(--green)';if(statusPoll)clearInterval(statusPoll)}else if(data.state==='logged_out'||data.state==='expired'||data.state==='disconnected'){state.textContent='This session ended. You can request another code at any time.';state.style.color='#ff8a80';if(statusPoll)clearInterval(statusPoll)}}catch(_){}}
document.getElementById('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(codeBox.textContent);statusBox.className='status ok';statusBox.textContent='Code copied.'}catch(e){statusBox.className='status';statusBox.textContent='Select and copy the code manually.'}});
</script></body></html>`;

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
        let socket = null;
        let sessionId = null;
        try {
            const body = JSON.parse(raw || '{}');
            const number = String(body.number || '').replace(/[^0-9]/g, '');
            const Phone = require('awesome-phonenumber');
            if (number.length < 8 || number.length > 15 || !Phone('+' + number).isValid()) {
                return send(400, JSON.stringify({error:'Enter a valid WhatsApp number with country code.'}));
            }
            // Fresh, unique credentials for every request; the same phone may
            // create multiple independently stored linked-device sessions.
            sessionId = crypto.randomBytes(8).toString('hex');
            sessionDir = path.join(SESSIONS_DIR, `${number}-${sessionId}`);
            pairingRequests.set(sessionId, Date.now());
            sessionStatuses.set(sessionId, { state: 'waiting' });
            socket = await startBot(sessionDir, true);
            if (!socket) throw new Error('WhatsApp socket could not be started.');
            const code = await socket.requestPairingCode(number);
            if (!code) throw new Error('WhatsApp did not return a pairing code.');
            // Remove abandoned unlinked requests after ten minutes.
            const timer = setTimeout(() => {
                const live = sessionSockets.get(sessionDir);
                if (live && !live.user && !live.authState?.creds?.registered) {
                    sessionStatuses.set(sessionId, { state: 'expired' });
                    sessionSockets.delete(sessionDir);
                    intentionallyStoppedSessions.add(sessionDir);
                    try { live.end(new Error('Pairing request expired')); } catch {}
                    rmSync(sessionDir, { recursive: true, force: true });
                }
                pendingPairingTimers.delete(sessionId);
            }, 10 * 60 * 1000);
            timer.unref?.();
            pendingPairingTimers.set(sessionId, timer);
            pairingRequests.delete(sessionId);
            return send(200, JSON.stringify({code:String(code).match(/.{1,4}/g)?.join('-') || code, session: sessionId}));
        } catch (error) {
            if (sessionId) {
                pairingRequests.delete(sessionId);
                sessionStatuses.set(sessionId, { state: 'disconnected' });
            }
            if (sessionDir) {
                const failedSocket = socket || sessionSockets.get(sessionDir);
                if (failedSocket) {
                    intentionallyStoppedSessions.add(sessionDir);
                    sessionSockets.delete(sessionDir);
                    try { failedSocket.end(new Error('Pairing code request failed')); } catch {}
                }
                rmSync(sessionDir, { recursive: true, force: true });
            }
            console.error('[pairing website]', error?.message || error);
            return send(500, JSON.stringify({error:'Pairing code could not be generated. Please try again shortly.'}));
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
                sessionStatuses.set(pairingId, { state: 'active' });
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
                    sessionStatuses.set(pairingId, { state: 'disconnected' });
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
                        sessionStatuses.set(pairingId, { state: 'logged_out' });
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
                if (pairingId) sessionStatuses.set(pairingId, { state: 'waiting' });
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
