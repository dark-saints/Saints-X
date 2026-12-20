/**
 * 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · .ping — latency card
 */
const os = require('os');
const settings = require('../settings');
const { channelInfo, memoryUsage, uptime, BRAND } = require('../lib/ui');

async function pingCommand(sock, chatId, message) {
    try {
        const start = Date.now();
        await sock.sendMessage(chatId, { react: { text: '⚡', key: message.key } }).catch(() => {});
        const ping = Date.now() - start;

        const box = `╭━━━〔 ⚡ *${BRAND.name}* 〕━━━╮
┃  ⏱️ LATENCY  *${ping} ms*
┃  ⚡ UPTIME   *${uptime()}*
┃  🧠 MEMORY   *${memoryUsage()}*
┃  🖥️ RUNTIME  *${os.platform()} ${os.arch()}*
┃  🔖 VERSION  *v${settings.version}*
╰━━━━━━━━━━━━━━━━━━━━━━━━━━╯`;

        await sock.sendMessage(chatId, { text: box, ...channelInfo }, { quoted: message });
    } catch (error) {
        console.error('[ping]', error);
        await sock.sendMessage(chatId, { text: '❌ Failed to get bot status.', ...channelInfo });
    }
}

module.exports = pingCommand;
