const fs = require('fs');
const path = require('path');

const sessionDir = path.join(process.cwd(), 'session');
if (!fs.existsSync(sessionDir)) {
  console.log('[reset-session] no default session directory found');
  process.exit(0);
}

fs.rmSync(sessionDir, { recursive: true, force: true });
console.log('[reset-session] default ./session removed; paired sessions under ./sessions were preserved');
