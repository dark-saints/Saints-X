/**
 * 𓈆 𝟎% CᎾᎠᎬ BᏒᎬᎪᏦᎬᏒ · Tiny JSON store
 * Simple, crash-safe JSON persistence for data/*.json with in-memory cache.
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const cache = new Map();

function fileOf(name) {
    return path.join(DIR, `${name}.json`);
}

function get(name, def = {}) {
    if (cache.has(name)) return cache.get(name);
    let data = def;
    try {
        data = JSON.parse(fs.readFileSync(fileOf(name), 'utf8'));
    } catch (_) {
        data = def;
    }
    cache.set(name, data);
    return data;
}

function save(name, data) {
    cache.set(name, data);
    try {
        fs.mkdirSync(DIR, { recursive: true });
        const tmp = fileOf(name) + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
        fs.renameSync(tmp, fileOf(name));
        return true;
    } catch (err) {
        console.error('[store] save failed:', name, err.message);
        return false;
    }
}

function update(name, def, fn) {
    const data = get(name, def);
    fn(data);
    save(name, data);
    return data;
}

function has(name) {
    return fs.existsSync(fileOf(name));
}

module.exports = { get, save, update, has };
