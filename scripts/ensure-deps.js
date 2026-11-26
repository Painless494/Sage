// Runs before `npm start`: installs dependencies only if package-lock.json
// (or package.json) changed since the last install, so pulling an update
// never needs a manual `npm install`. Fast no-op when nothing changed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const stamp = path.join(root, 'node_modules', '.unai-deps-hash');
const read = f => (fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f)) : '');
const hash = crypto.createHash('sha256').update(read('package.json')).update(read('package-lock.json')).digest('hex');

if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === hash) process.exit(0);

console.log('[UNAI] Dependencies changed — running npm install...');
const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
if (r.status !== 0) { console.error('[UNAI] npm install failed.'); process.exit(r.status || 1); }
fs.mkdirSync(path.dirname(stamp), { recursive: true });
fs.writeFileSync(stamp, hash);
