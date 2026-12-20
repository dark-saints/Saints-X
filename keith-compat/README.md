# Keith MD command integration

The source command modules are registered locally by `commandHandler.js`; the obfuscated remote downloader/eval loader from the Keith archive is intentionally not used. The WhatsApp pairing page and pairing/session-code server are separate and unchanged.

## Owner configuration

Set `OWNER_NUMBER` in `.env` to the WhatsApp account that owns this bot, in international format with digits only. Keith privileged modules and commands (including eval, shell, package installation, updates, restart, and system operations) are blocked unless the sender matches that configured number or WhatsApp marks the message as sent by the bot's own account (`fromMe`). Being a group admin or a Keith sudo user does not grant access to these privileged commands. Keep the account's credentials and `.env` file private.

The founder/display identity is `Win Chrispus`; the default bot name is `𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ`.

## Commands and dependencies

All JavaScript command modules in `Cmds/` load into the local registry; the current integration registers 368 commands. Pair commands are deliberately reserved so this command router cannot intercept pairing. External API-backed features may require their providers to remain available or to be configured through the project's existing environment variables such as `KNIGHT_API_URL`, `KNIGHT_API_KEY`, `API_URL`, and relevant provider tokens. This archive includes the dependencies declared by the project; install with `npm install` and configure `.env` from `.env.example` before starting the bot.
