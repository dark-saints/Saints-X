const moment = require('moment-timezone');
const fetch = require('node-fetch');
const fs = require('fs');
const path = require('path');
const BRAND = require('../lib/brand');
const { channelInfo } = require('../lib/ui');

function channelDetails() {
  const where = BRAND.channelLink
    ? `📢 *WhatsApp Channel:* ${BRAND.channelLink}`
    : `📢 *WhatsApp Channel newsletter JID:*\n${BRAND.newsletterJid}\n_(Set CHANNEL_LINK in .env to show a public invite URL.)_`;
  return where;
}

async function githubCommand(sock, chatId, message) {
  const settings = require('../settings');
  const repoMatch = String(settings.repoUrl || '').match(/github\.com\/([^/]+)\/([^/\s]+)/i);
  let repoText = '';

  if (!repoMatch) {
    repoText = `📦 *GitHub repository:* Not configured\nSet REPO_URL in .env when you have a public repository.`;
  } else {
    try {
      const res = await fetch(`https://api.github.com/repos/${repoMatch[1]}/${repoMatch[2].replace(/\.git$/, '')}`);
      if (!res.ok) throw new Error(`GitHub API returned ${res.status}`);
      const json = await res.json();
      repoText = `📦 *${json.name}*\n` +
        `✩ Watchers: ${json.watchers_count}  ·  Forks: ${json.forks_count}  ·  Stars: ${json.stargazers_count}\n` +
        `✩ Size: ${(json.size / 1024).toFixed(2)} MB\n` +
        `✩ Updated: ${moment(json.updated_at).format('DD/MM/YY - HH:mm:ss')}\n` +
        `🔗 ${json.html_url}`;
    } catch (error) {
      repoText = `📦 *GitHub repository:* ${settings.repoUrl}\nRepository details are temporarily unavailable.`;
    }
  }

  const text = `⚡ *${BRAND.name} — OFFICIAL LINKS*\n\n${repoText}\n\n${channelDetails()}\n\n> ${BRAND.tagline}`;
  const imgPath = path.join(__dirname, '../assets/bot_image.jpg');
  const payload = fs.existsSync(imgPath)
    ? { image: fs.readFileSync(imgPath), caption: text, ...channelInfo }
    : { text, ...channelInfo };
  await sock.sendMessage(chatId, payload, { quoted: message });
}

module.exports = githubCommand;
