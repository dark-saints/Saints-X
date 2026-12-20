
const { keith } = require('../commandHandler');

keith({
  pattern: "inapp",
  aliases: ["signup","inappsignup"],
  category: "Tools",
  description: "Trigger in-app signup card",
  filename: __filename
}, async (from, client, { reply }) => {
  try {
    await reply('📝 In-app signup is not required for this bot. You are already connected.');

  } catch (err) {
    console.error("inappsignup error:", err);
    await reply(`❌ Error: ${err.message}`);
  }
});
