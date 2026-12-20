const fs = require('fs');
const path = require('path');

const roots = [path.join(process.cwd(), 'tmp'), path.join(process.cwd(), 'temp')];
let removed = 0;
for (const root of roots) {
  if (!fs.existsSync(root)) continue;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isFile()) {
      try { fs.unlinkSync(full); removed++; } catch (error) { console.warn(`[cleanup] ${full}: ${error.message}`); }
    }
  }
}
console.log(`[cleanup] removed ${removed} temporary file(s)`);
