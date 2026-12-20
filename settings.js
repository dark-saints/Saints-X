require('dotenv').config();
const BRAND = require('./lib/brand');

const settings = {
  // ───────────── Brand ─────────────
  botName: BRAND.name,                       // Styled display name
  botNamePlain: BRAND.namePlain,             // Plain ASCII name
  packname: BRAND.stickerPack,               // Sticker pack name
  author: BRAND.stickerAuthor,               // Sticker author

  // ───────────── Owner ─────────────
  botOwner: process.env.OWNER_NAME || process.env.BOT_OWNER || 'Win Chrispus',   // Founder
  ownerNumber: process.env.OWNER_NUMBER || '254782944849',  // country code, no + or spaces

  // ───────────── Newsletter / Channel ─────────────
  newsletterJid: BRAND.newsletterJid,        // 120363433928485564@newsletter
  newsletterName: BRAND.newsletterName,
  channelLink: BRAND.channelLink,            // Public channel invite link (optional)
  supportGroup: BRAND.supportGroup,          // Support group invite link (optional)

  // ───────────── Behaviour ─────────────
  giphyApiKey: 'qnl7ssQChTdPjsKta2Ax2LMaGXz303tq',
  commandMode: 'public',                     // public | private
  maxStoreMessages: 20,
  storeWriteInterval: 10000,
  description: `${BRAND.name} — Next-Generation WhatsApp Bot for groups, media, AI & automation.`,
  version: '5.1.0',
  botPrefix: process.env.PREFIX || '.',
  devNumber: BRAND.devNumber,
  expiration: BRAND.expiration,

  // ───────────── Updates ─────────────
  updateZipUrl: process.env.UPDATE_ZIP_URL || '',
  repoUrl: BRAND.repoUrl,

  // ───────────── External APIs (media, song, video, AI) ─────────────
  knightApiUrl: process.env.KNIGHT_API_URL || 'https://knightbotapi.stream',
  knightApiKey: process.env.KNIGHT_API_KEY || 'knight',
  mediaApiUrl: process.env.MEDIA_API_URL || 'https://knightbotapi.stream',
  mediaApiKey: process.env.MEDIA_API_KEY || 'knight',
  princeApiUrl: process.env.PRINCE_API_URL || 'https://api.princetechn.com',
  princeApiKey: process.env.PRINCE_API_KEY || 'prince',
  pairApiUrl: process.env.PAIR_API_URL || 'https://knight-bot-paircode.onrender.com',
};

module.exports = settings;
