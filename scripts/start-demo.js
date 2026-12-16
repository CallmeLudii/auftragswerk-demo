'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const seed = spawnSync(process.execPath, [path.join(root, 'server', 'demo.js')], { cwd: root, stdio: 'inherit' });
if (seed.error) throw seed.error;
if (seed.status !== 0) process.exit(seed.status ?? 1);

process.env.AUFTRAGSWERK_CONFIG = path.join(root, 'config', 'config.demo.json');
require('../server/index');
