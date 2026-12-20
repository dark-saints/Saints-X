/**
 * ─────────────────────────────────────────────────────────────
 *  𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ  ·  Next-Generation WhatsApp Bot
 * ─────────────────────────────────────────────────────────────
 *  Central brand configuration.
 *  Edit THIS file to change the bot's identity everywhere
 *  (messages, forwarded tags, menu, alive card, README links).
 * ─────────────────────────────────────────────────────────────
 */

const BRAND = {
    // Styled display name (Unicode small-caps look)
    name: process.env.BOTNAME || '𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ',

    // Plain ASCII name (used where Unicode is unsafe: file names, logs, API labels)
    namePlain: '0% CODE BREAKER',
    shortName: 'CODE BREAKER',
    slug: 'ZeroCodeBreaker',

    // ── WhatsApp Newsletter / Channel ──────────────────────
    // Forwarded "newsletter" tag shown on every bot message
    newsletterJid: '120363433928485564@newsletter',
    newsletterName: process.env.BOT_PACKNAME || '𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ',

    // Public channel invite link (Settings > Channel > Invite link)
    // Leave '' to hide the link from users.
    channelLink: process.env.CHANNEL_LINK || '',

    // Support group invite link (optional)
    supportGroup: process.env.SUPPORT_GROUP || '',

    // Repository / website (optional)
    repoUrl: process.env.REPO_URL || 'https://github.com/dark-saints/0-code-breaker',
    website: process.env.BOT_WEBSITE || '',

    // Sticker metadata
    stickerPack: process.env.BOT_PACKNAME || '𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ',
    stickerAuthor: '',

    // Theme emoji used in console + cards
    themeEmoji: '•',
    accentEmoji: '⚡',

    // ── Developer / owner identity ─────────────────────────
    devNumber: process.env.DEV_NUMBER || '254794648028',
    waUsername: process.env.WHATSAPP_USERNAME || 'codebreaker',
    devUsernames: (process.env.DEV_USERNAMES || 'codebreaker,0codebreaker').split(',').map(u => u.trim().replace(/^@/, '').toLowerCase()),

    // Bot expiry date (displayed in menu; bot refuses to start after it)
    expiration: process.env.BOT_EXPIRATION_DATE || '11/03/2040',

    // Tagline shown in menu footer
    tagline: 'No Repo. No JID. No Limits.',
    taglineCode: '> SYSTEM ONLINE_'
};

module.exports = BRAND;
