const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const ffmpegPath = require('ffmpeg-static');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const webp = require('node-webpmux');
const settings = require('../settings');

function runFfmpeg(args) {
    return new Promise((resolve, reject) => {
        execFile(ffmpegPath || 'ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
            if (error) {
                error.message = `${error.message}${stderr ? `: ${stderr.trim()}` : ''}`;
                reject(error);
            } else resolve();
        });
    });
}

async function streamToBuffer(stream) {
    const chunks = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
}

function getTarget(message, chatId) {
    const context = message?.message?.extendedTextMessage?.contextInfo;
    if (!context?.quotedMessage) return message;
    return {
        key: { remoteJid: chatId, id: context.stanzaId, participant: context.participant, fromMe: false },
        message: context.quotedMessage
    };
}

function getMedia(target) {
    const msg = target?.message || {};
    if (msg.imageMessage) return { message: msg.imageMessage, type: 'image', animated: false };
    if (msg.videoMessage) return { message: msg.videoMessage, type: 'video', animated: true };
    if (msg.documentMessage) {
        const media = msg.documentMessage;
        const mime = String(media.mimetype || '').toLowerCase();
        if (mime.startsWith('image/')) return { message: media, type: 'image', animated: mime.includes('gif') };
        if (mime.startsWith('video/')) return { message: media, type: 'video', animated: true };
    }
    return null;
}

function makeExif() {
    const attr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const json = Buffer.from(JSON.stringify({
        'sticker-pack-id': crypto.randomBytes(16).toString('hex'),
        'sticker-pack-name': settings.packname || '0% Code Breaker',
        'sticker-pack-publisher': settings.author || '0% Code Breaker',
        emojis: ['🤖']
    }));
    const exif = Buffer.concat([attr, json]);
    exif.writeUIntLE(json.length, 14, 4);
    return exif;
}

async function addExif(buffer) {
    const image = new webp.Image();
    await image.load(buffer);
    image.exif = makeExif();
    return image.save(null);
}

async function convertToSticker(input, animated, tmpDir) {
    const stamp = `${process.pid}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const inputPath = path.join(tmpDir, `sticker_${stamp}.input`);
    const outputPath = path.join(tmpDir, `sticker_${stamp}.webp`);
    fs.writeFileSync(inputPath, input);
    try {
        const filter = animated
            ? 'scale=512:512:force_original_aspect_ratio=decrease,fps=12,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0'
            : 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0,format=yuva420p';
        const args = animated
            ? ['-i', inputPath, '-t', '3', '-vf', filter, '-an', '-c:v', 'libwebp', '-loop', '0', '-pix_fmt', 'yuva420p', '-quality', '55', '-compression_level', '6', outputPath]
            : ['-i', inputPath, '-frames:v', '1', '-vf', filter, '-an', '-c:v', 'libwebp', '-lossless', '0', '-q:v', '75', outputPath];
        await runFfmpeg(args);
        if (!fs.existsSync(outputPath)) throw new Error('FFmpeg did not create a WebP file');
        let result = await addExif(fs.readFileSync(outputPath));
        if (animated && result.length > 950 * 1024) {
            const compactPath = path.join(tmpDir, `sticker_${stamp}.compact.webp`);
            await runFfmpeg(['-i', inputPath, '-t', '2', '-vf', 'scale=320:320:force_original_aspect_ratio=decrease,fps=8,pad=320:320:(ow-iw)/2:(oh-ih)/2:color=black@0', '-an', '-c:v', 'libwebp', '-loop', '0', '-pix_fmt', 'yuva420p', '-quality', '35', '-compression_level', '6', '-b:v', '90k', compactPath]);
            if (fs.existsSync(compactPath)) result = await addExif(fs.readFileSync(compactPath));
            try { fs.unlinkSync(compactPath); } catch (_) {}
        }
        return result;
    } finally {
        for (const file of [inputPath, outputPath]) {
            try { fs.unlinkSync(file); } catch (_) {}
        }
    }
}

async function stickerCommand(sock, chatId, message) {
    const target = getTarget(message, chatId);
    const media = getMedia(target);
    if (!media) {
        await sock.sendMessage(chatId, { text: 'Please reply to an image/video with .sticker, or send media with .sticker as the caption.' }, { quoted: message });
        return;
    }
    try {
        const input = await streamToBuffer(await downloadContentFromMessage(media.message, media.type));
        if (!input.length) throw new Error('Downloaded media is empty');
        const tmpDir = path.join(process.cwd(), 'tmp');
        fs.mkdirSync(tmpDir, { recursive: true });
        const finalBuffer = await convertToSticker(input, media.animated, tmpDir);
        await sock.sendMessage(chatId, { sticker: finalBuffer }, { quoted: message });
    } catch (error) {
        console.error('[sticker] conversion failed:', error?.stack || error);
        await sock.sendMessage(chatId, { text: 'Failed to create sticker. Please try a smaller image/video and try again.' }, { quoted: message });
    }
}

module.exports = stickerCommand;
