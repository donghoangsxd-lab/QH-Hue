// Gói số liệu theo dõi đô thị: do-thi/theo-doi.json. Một lần đọc, một lần ghi khi Admin lưu.
const fs = require('fs');
const path = require('path');
const gcsWrite = require('./gcsWrite');

const NAME = 'do-thi/theo-doi.json';

function logic() {
  return import('../public/js/theoDoiDoThiCore.js');
}

function catalog() {
  const abs = path.join(__dirname, '..', 'public', 'data', 'theo-doi-do-thi.json');
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

async function readStore() {
  const { parseStore } = await logic();
  const row = await gcsWrite.readJson(NAME);
  if (!row || row.data == null) return { v: 1, saved: 0, years: {}, generation: '' };
  const pack = parseStore(catalog(), row.data);
  pack.generation = row.generation || '';
  return pack;
}

async function saveYear(body) {
  const { parseYearPack } = await logic();
  const nam = Number(body && body.nam);
  if (!Number.isInteger(nam) || nam < 2020 || nam > 2045) {
    const err = new Error('Năm theo dõi không hợp lệ');
    err.status = 400;
    throw err;
  }
  const current = await readStore();
  if (Math.round(Number(body.base) || 0) !== current.saved) {
    const err = new Error('Số liệu theo dõi vừa được lưu ở phiên khác — mở lại bảng');
    err.status = 409;
    throw err;
  }
  const year = parseYearPack(catalog(), body.year, nam);
  const prev = current.years[String(nam)];
  if (prev && prev.khoa && year.khoa) {
    const same = JSON.stringify({ hueMin: prev.hueMin, units: prev.units }) === JSON.stringify({ hueMin: year.hueMin, units: year.units });
    if (!same) {
      const err = new Error('Năm theo dõi đã khóa — mở khóa trước khi sửa');
      err.status = 409;
      throw err;
    }
  }
  const years = { ...current.years, [String(nam)]: year };
  const saved = Date.now();
  const payload = { v: 1, saved, years };
  try {
    await gcsWrite.putJson(NAME, JSON.stringify(payload), current.generation || undefined);
  } catch (err) {
    if (err && err.status === 412) {
      const clash = new Error('Số liệu theo dõi vừa được lưu ở phiên khác — mở lại bảng');
      clash.status = 409;
      throw clash;
    }
    throw err;
  }
  return { saved, year, years };
}

module.exports = { NAME, readStore, saveYear, catalog };
