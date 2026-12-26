import assert from 'node:assert/strict';
import fs from 'node:fs';

const index = fs.readFileSync(new URL('../public/js/maplibre/lots/index.js', import.meta.url), 'utf8');
const edit = fs.readFileSync(new URL('../public/js/lotEdit.js', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8');

assert.match(index, /addLotEditButton/);
assert.match(index, /attachAdminLotEdit/);
assert.match(index, /qh-admin-changed/);
assert.match(edit, /export function lotEditPopupAdapter/);
assert.match(edit, /pp-edit-btn/);
assert.match(app, /initLotEdit\(\)/);

console.log('test-maplibre-lot-edit: ok');
