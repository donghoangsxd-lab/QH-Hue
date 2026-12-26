'use strict';

// Object usage-stats/usage.json nằm trên bucket public-read. Nội dung mã hóa AES-256-GCM
// bằng khóa suy từ GEE_PRIVATE_KEY để từ khóa tìm kiếm không đọc được nếu tải thẳng GCS.
const crypto = require('crypto');
const gcsWrite = require('./gcsWrite');
const core = require('./usageStatsCore');

const OBJECT = 'usage-stats/usage.json';

function statsKey(secret) {
  const raw = secret == null ? process.env.GEE_PRIVATE_KEY : secret;
  if (!raw) {
    const err = new Error('Thiếu khóa ghi thống kê');
    err.status = 503;
    throw err;
  }
  return crypto.createHash('sha256').update('qh-usage-stats-v1\n').update(String(raw)).digest();
}

function seal(stats, secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', statsKey(secret), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(stats), 'utf8'), cipher.final()]);
  return {
    v: 1,
    enc: 'A256GCM',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}

function open(envelope, secret) {
  if (!envelope || envelope.enc !== 'A256GCM' || !envelope.iv || !envelope.tag || !envelope.data) {
    const err = new Error('File thống kê không đọc được');
    err.status = 500;
    throw err;
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', statsKey(secret), Buffer.from(envelope.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const text = Buffer.concat([
    decipher.update(Buffer.from(envelope.data, 'base64')),
    decipher.final()
  ]).toString('utf8');
  return JSON.parse(text);
}

async function readEnvelope() {
  const cur = await gcsWrite.readJson(OBJECT);
  if (!cur) return { generation: '0', stats: core.emptyStats() };
  const data = typeof cur.data === 'string' ? JSON.parse(cur.data) : cur.data;
  return { generation: cur.generation, stats: open(data) };
}

async function writeEnvelope(stats, generation) {
  const body = JSON.stringify(seal(stats));
  const saved = await gcsWrite.putJson(OBJECT, body, generation);
  try { await gcsWrite.patchCacheControl(OBJECT, 'private, no-store'); } catch (err) {
    console.warn('usageStats: không gắn Cache-Control:', err.message);
  }
  return saved;
}

async function record(delta) {
  let lastErr = null;
  for (let i = 0; i < 5; i++) {
    const cur = await readEnvelope();
    const next = core.applyDelta(cur.stats, delta);
    try {
      await writeEnvelope(next, cur.generation);
      return next;
    } catch (err) {
      lastErr = err;
      if (err.code !== 'GEN') throw err;
    }
  }
  throw lastErr || new Error('Ghi thống kê bị lệch phiên bản');
}

async function summary() {
  const cur = await readEnvelope();
  return core.summarize(cur.stats);
}

module.exports = { OBJECT, seal, open, record, summary };
