const fs = require('fs');
const path = require('path');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const isOwnerOrSudo = require('../lib/isOwner');

async function setProfilePicture(sock, chatId, msg) {
    try {
        const senderId = msg.key.participant || msg.key.remoteJid;
        const isOwner = await isOwnerOrSudo(senderId, sock, chatId);
        
        if (!msg.key.fromMe && !isOwner) {
            await sock.sendMessage(chatId, { 
                text: '❌ This command is only available for the owner!' 
            });
            return;
        }

        // Use the packaged Code Breaker artwork by default. Reply to an image or
        // sticker with .setpp to use a custom picture instead.
        const quotedMessage = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const imageMessage = quotedMessage?.imageMessage || quotedMessage?.stickerMessage;
        let imagePath;

        if (imageMessage) {
            const tmpDir = path.join(process.cwd(), 'tmp');
            if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
            const stream = await downloadContentFromMessage(imageMessage, 'image');
            let buffer = Buffer.from([]);
            for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
            imagePath = path.join(tmpDir, `profile_${Date.now()}.jpg`);
            fs.writeFileSync(imagePath, buffer);
        } else {
            imagePath = path.join(__dirname, '../assets/bot_image.jpg');
            if (!fs.existsSync(imagePath)) throw new Error('Packaged bot image is missing');
        }

        // Set the profile picture
        await sock.updateProfilePicture(sock.user.id, { url: imagePath });

        // Clean up only temporary custom images; keep the packaged artwork.
        if (path.dirname(imagePath) === path.join(process.cwd(), 'tmp')) fs.unlinkSync(imagePath);

        await sock.sendMessage(chatId, { 
            text: imageMessage
                ? '✅ Successfully updated bot profile picture with your replied image.'
                : '✅ Successfully updated bot profile picture to the packaged Code Breaker anime artwork.' 
        });

    } catch (error) {
        console.error('Error in setpp command:', error);
        await sock.sendMessage(chatId, { 
            text: '❌ Failed to update profile picture!' 
        });
    }
}

module.exports = setProfilePicture; 