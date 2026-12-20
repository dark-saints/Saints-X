/**
 * 𓈆 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · Media utilities
 * FFmpeg + sharp helpers: sticker→image (animated aware), audio / voice-note / video conversion.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');

try {
    const staticPath = require('ffmpeg-static');
    if (staticPath) ffmpeg.setFfmpegPath(staticPath);
} catch (_) { /* system ffmpeg */ }

const TMP = path.join(process.cwd(), 'temp');
if (!fs.existsSync(TMP)) fs.mkdirSync(TMP, { recursive: true });

function tmpFile(ext) {
    return path.join(TMP, `${Date.now()}_${Math.floor(Math.random() * 1e6)}.${ext}`);
}

async function withTempFiles(buffer, ext, processFn) {
    const input = tmpFile('input');
    const output = tmpFile(ext);
    try {
        fs.writeFileSync(input, buffer);
        await processFn(input, output);
        return fs.readFileSync(output);
    } finally {
        [input, output].forEach(f => { try { fs.existsSync(f) && fs.unlinkSync(f); } catch (_) {} });
    }
}

/** Sticker (webp) → PNG (static) or GIF (animated), transparent, upscaled */
async function stickerToImage(webpData, { upscale = true, targetSize = 512, frames = 200 } = {}) {
    const input = Buffer.isBuffer(webpData) ? webpData : fs.readFileSync(webpData);
    const meta = await sharp(input, { animated: true, pages: frames, limitInputPixels: false }).metadata();
    const animated = (meta.pages || 1) > 1;
    let pipe = sharp(input, { animated: true, pages: frames, sequentialRead: true, limitInputPixels: false });
    const resize = {
        width: upscale ? targetSize : meta.width,
        height: upscale ? meta.height && meta.height > meta.width ? Math.round((meta.height / meta.width) * targetSize) : targetSize : meta.height,
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
        kernel: 'lanczos3'
    };
    if (animated) return pipe.gif({ compressionLevel: 9, quality: 90, effort: 1, loop: 0 }).resize(resize).toBuffer();
    return pipe.ensureAlpha().resize(resize).png({ compressionLevel: 9 }).toBuffer();
}

/** Any media → mp3 */
async function toAudio(buffer) {
    return withTempFiles(buffer, 'mp3', (i, o) => new Promise((res, rej) => {
        ffmpeg(i).noVideo().audioCodec('libmp3lame').audioBitrate(128)
            .outputOptions(['-preset ultrafast']).toFormat('mp3')
            .on('error', rej).on('end', res).save(o);
    }));
}

/** Any audio → voice note (ogg/opus) */
async function toPtt(buffer) {
    return withTempFiles(buffer, 'ogg', (i, o) => new Promise((res, rej) => {
        ffmpeg(i).noVideo().audioCodec('libopus').audioBitrate(32).audioChannels(1).audioFrequency(48000)
            .toFormat('ogg')
            .on('error', rej).on('end', res).save(o);
    }));
}

/** Image + audio → mp4 video */
async function imageAudioToVideo(imageBuffer, audioBuffer) {
    const img = tmpFile('jpg');
    const input = tmpFile('input');
    const output = tmpFile('mp4');
    try {
        await sharp(imageBuffer).resize({ width: 720, height: 720, fit: 'cover' }).jpeg().toFile(img);
        fs.writeFileSync(input, audioBuffer);
        await new Promise((res, rej) => {
            ffmpeg()
                .input(img).loop(1)
                .input(input)
                .outputOptions([
                    '-shortest', '-preset ultrafast', '-movflags faststart', '-pix_fmt yuv420p',
                    '-vf', 'scale=720:720:force_original_aspect_ratio=decrease,pad=720:720:(ow-iw)/2:(oh-ih)/2'
                ])
                .videoCodec('libx264').audioCodec('aac')
                .toFormat('mp4')
                .on('error', rej).on('end', res).save(output);
        });
        return fs.readFileSync(output);
    } finally {
        [img, input, output].forEach(f => { try { fs.existsSync(f) && fs.unlinkSync(f); } catch (_) {} });
    }
}

/** Any video → WhatsApp-safe mp4 (h264 + aac, faststart) */
async function formatVideo(buffer, width = 640) {
    return withTempFiles(buffer, 'mp4', (i, o) => new Promise((res, rej) => {
        ffmpeg(i)
            .videoCodec('libx264').audioCodec('aac')
            .outputOptions(['-preset fast', '-movflags faststart', '-pix_fmt yuv420p'])
            .size(`${width}x?`)
            .toFormat('mp4')
            .on('error', rej).on('end', res).save(o);
    }));
}

function formatBytes(bytes) {
    if (!Number.isFinite(bytes)) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
    return `${bytes.toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

function runtime(seconds) {
    seconds = Number(seconds || 0);
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return [d && `${d}d`, h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(' ');
}

module.exports = { stickerToImage, toAudio, toPtt, imageAudioToVideo, formatVideo, formatBytes, runtime, tmpFile };
