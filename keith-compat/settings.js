'use strict';
const fs = require('fs-extra');
const { Sequelize } = require('sequelize');
const app = require('../settings');
const path = require('path');
const rawPrefix = String(process.env.PREFIX ?? app.botPrefix ?? '.').trim();
const noPrefixWords = ['none','null','nil','off','empty','no','noprefix'];
const botPrefix = noPrefixWords.includes(rawPrefix.toLowerCase()) ? '' : (rawPrefix || '.');
const DATABASE_URL = process.env.KEITH_DATABASE_URL || path.join(process.cwd(), 'data', 'keith-compat.db');
const database = DATABASE_URL.startsWith('postgres')
  ? new Sequelize(DATABASE_URL, { dialect: 'postgres', logging: false, dialectOptions: { ssl: { require: true, rejectUnauthorized: false } } })
  : new Sequelize({ dialect: 'sqlite', storage: DATABASE_URL, logging: false });
module.exports = {
  database,
  dev: String(process.env.OWNER_NUMBER || app.ownerNumber || '').replace(/\D/g, ''),
  session: '',
  waUsername: process.env.WHATSAPP_USERNAME || '',
  devUsernames: String(process.env.DEV_USERNAMES || '').split(',').filter(Boolean).map(v => v.trim().replace(/^@/, '').toLowerCase()),
  autostatusAutoviewStatus: process.env.AUTOVIEW_STATUS || 'false',
  autostatusAutoLikeStatus: process.env.AUTOLIKE_STATUS || 'false',
  autostatusAutoReplyStatus: process.env.AUTOREPLY_STATUS || 'false',
  autostatusStatusReplyText: process.env.STATUS_REPLY_TEXT || '',
  autostatusStatusLikeEmojis: process.env.STATUS_LIKE_EMOJIS || '💚',
  botPrefix,
  noPrefixWords,
  botAuthor: process.env.OWNER_NAME || 'Win Chrispus',
  autosocialdownload: process.env.AUTO_SOCIAL_DOWNLOAD || 'false',
  botUrl: process.env.BOT_PIC || '',
  botGurl: process.env.BOT_GURL || app.repoUrl,
  botTimezone: process.env.BOT_TIMEZONE || 'Africa/Nairobi',
  botBotname: process.env.BOTNAME || '𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ',
  botexpiration: process.env.BOT_EXPIRATION_DATE || '11/03/2040',
  botPackname: process.env.BOT_PACKNAME || '𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ',
  botMode: process.env.BOT_MODE || 'public',
  botSessionName: process.env.BOT_SESSION_NAME || '0-code-breaker',
  autogreytick: String(process.env.AUTO_GREY_TICK || 'false').toLowerCase() === 'true'
};
