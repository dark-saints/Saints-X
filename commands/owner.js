const settings = require('../settings');

async function ownerCommand(sock, chatId) {
    // Each pairing session owns itself; OWNER_NUMBER is only a legacy fallback.
    const rawId = String(sock?.user?.id || settings.ownerNumber || '').split(':')[0].split('@')[0];
    const ownerNumber = rawId.replace(/\D/g, '');
    const ownerName = String(sock?.user?.name || sock?.user?.notify || settings.botOwner || 'Owner').trim();
    if (!ownerNumber) {
        return sock.sendMessage(chatId, { text: '❌ Owner details are not available until this WhatsApp session is connected.' });
    }
    const vcard = `
BEGIN:VCARD
VERSION:3.0
FN:${ownerName}
TEL;waid=${ownerNumber}:${ownerNumber}
END:VCARD
`;

    await sock.sendMessage(chatId, {
        contacts: { displayName: ownerName, contacts: [{ vcard }] },
    });
}

module.exports = ownerCommand;
