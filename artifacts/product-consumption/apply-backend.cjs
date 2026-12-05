// Run only after approval to update D:/Work/saloncartappbackend.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.resolve('D:/Work/saloncartappbackend');
const editPatch = process.argv[2] === 'edit';
const stagedRoot = path.join(__dirname, editPatch ? 'edit-backend' : 'backend');
const manifestPath = path.join(__dirname, editPatch ? 'edit-backend-original-hashes.json' : 'backend-original-hashes.json');
const hashes = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const digest = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const changes = Object.entries(hashes).map(([relative, original]) => {
  const target = path.resolve(root, relative);
  if (!target.startsWith(root + path.sep)) throw new Error('Target is outside the named backend');
  const current = fs.existsSync(target) ? digest(target) : null;
  if (current !== original) throw new Error(`${relative} has changed since review; refusing to overwrite it`);
  const staged = path.join(stagedRoot, relative);
  if (!fs.existsSync(staged)) throw new Error(`Missing staged file: ${relative}`);
  return { relative, target, staged, original };
});
const backupRoot = path.join(__dirname, (editPatch ? 'edit-backend-backup-' : 'backend-backup-') + Date.now());
for (const { relative, target, original } of changes) {
  if (original !== null) {
    const backup = path.join(backupRoot, relative);
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.copyFileSync(target, backup);
  }
}
for (const { relative, target, staged } of changes) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(staged, target);
  if (digest(target) !== digest(staged)) throw new Error(`Verification failed: ${relative}`);
  console.log(`Updated ${relative}`);
}
console.log(`Original files backed up under ${backupRoot}`);
