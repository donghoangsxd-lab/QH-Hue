#!/usr/bin/env node
/** Entry: node scripts/parity/run-parity.mjs → tests/parity/runner.mjs */
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runner = path.join(root, 'tests', 'parity', 'runner.mjs');
await import(pathToFileURL(runner).href);
