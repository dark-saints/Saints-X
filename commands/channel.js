/**
 * 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · .channel / .newsletter / .support
 */
const settings = require('../settings');
const { channelInfo, DIVIDER, BRAND } = require('../lib/ui');

async function channelCommand(sock, chatId, message) {
    const link = settings.channelLink ? `\n\n🔗 *Tap to follow:*\n${settings.channelLink}` :
        `\n\n🆔 *Newsletter JID:*\n${BRAND.newsletterJid}\n_(Set CHANNEL_LINK in .env to show a public invite URL.)_`;
    const text = `📢 *${BRAND.name}* — Official WhatsApp Channel\n\nStay updated with new features, fixes, updates & giveaways.\n\n  ◆ Channel : *${BRAND.name}*${link}\n\n${DIVIDER}\n> _Turn on notifications inside the channel so you never miss an update._`;

    await sock.sendMessage(chatId, { text, ...channelInfo }, { quoted: message });
}

async function supportCommand(sock, chatId, message) {
    const text = settings.supportGroup
        ? `🛟 *${BRAND.name}* — Support Group\n\n🔗 ${settings.supportGroup}\n\nNeed help? Join and ask — our team will assist you.`
        : `🛟 *${BRAND.name}* — Support\n\n› Owner : *${settings.botOwner}*\n› Use *.owner* to get the owner's contact card.\n› Use *.menu* to see all commands.`;

    await sock.sendMessage(chatId, { text, ...channelInfo }, { quoted: message });
}

module.exports = { channelCommand, supportCommand };
