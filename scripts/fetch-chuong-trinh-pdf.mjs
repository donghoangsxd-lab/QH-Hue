// Tải QĐ 1372 và QĐ 3474 từ trang review (cookie D1N gắn bằng JS).
// Gọi từ scripts/upload-app-docs.sh khi object trên bucket chưa đúng số byte.
// Cần Chrome và puppeteer-core: biến PUPPETEER_CORE trỏ file ESM, CHROME_PATH nếu không nằm trên PATH.
import { mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const outDir = process.argv[2];
if (!outDir) {
  console.error('Thiếu thư mục đích');
  process.exit(1);
}

const jobs = [
  {
    name: '1372-QD-UBND.pdf',
    bytes: 2890860,
    url: 'https://snnmt.hue.gov.vn/review/?id=MTQ1MjI4fFRUVERU0&fileName=75ef5701-3dc1-4242-be85-f857b5b6f9a1.pdf'
  },
  {
    name: '3474-QD-UBND.pdf',
    bytes: 586311,
    url: 'https://sxd.hue.gov.vn/review/?id=MTU1ODM4fFRUVERU0&fileName=00.00.H57-3474-QD-UBND-2025-PL3_signed.pdf'
  },
  {
    name: '3474-QD-UBND-thuyet-minh.pdf',
    bytes: 1486295,
    url: 'https://sxd.hue.gov.vn/review/?id=MTU1ODM5fFRUVERU0&fileName=%C4%90i%E1%BB%81u%20ch%E1%BB%89nh%20ch%C6%B0%C6%A1ng%20tr%C3%ACnh%20ph%C3%A1t%20tri%E1%BB%83n%20nh%C3%A0%20%E1%BB%9F%20th%C3%A0nh%20ph%E1%BB%91%20Hu%E1%BA%BF%20%C4%91%E1%BA%BFn%20n%C4%83m%202030.pdf'
  },
  {
    name: '3474-QD-UBND-ban-do-minh-hoa.pdf',
    bytes: 14360817,
    url: 'https://sxd.hue.gov.vn/review/?id=MTU1ODQwfFRUVERU0&fileName=Ph%E1%BB%A5%20l%E1%BB%A5c%20b%E1%BA%A3n%20%C4%91%E1%BB%93%20minh%20h%E1%BB%8Da%20v%E1%BB%8B%20tr%C3%AD%20khu%20v%E1%BB%B1c%20d%E1%BB%B1%20ki%E1%BA%BFn%20ph%C3%A1t%20tri%E1%BB%83n%20nh%C3%A0%20%E1%BB%9F%20theo%20d%E1%BB%B1%20%C3%A1n.pdf'
  }
];

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const found = spawnSync('bash', ['-lc', `command -v ${bin}`], { encoding: 'utf8' });
    const path = (found.stdout || '').trim();
    if (found.status === 0 && path) return path;
  }
  return '';
}

const spec = process.env.PUPPETEER_CORE;
if (!spec) {
  console.error('Thiếu PUPPETEER_CORE');
  process.exit(1);
}
const chrome = chromePath();
if (!chrome) {
  console.error('Không thấy Chrome');
  process.exit(1);
}

const { default: puppeteer } = await import(spec);
await mkdir(outDir, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
});

try {
  for (const job of jobs) {
    const page = await browser.newPage();
    const client = await page.createCDPSession();
    await client.send('Fetch.enable', {
      patterns: [{ urlPattern: '*review*', requestStage: 'Response' }]
    });
    let saved = null;
    client.on('Fetch.requestPaused', async (ev) => {
      try {
        const got = await client.send('Fetch.getResponseBody', { requestId: ev.requestId });
        const buf = Buffer.from(got.body, got.base64Encoded ? 'base64' : 'utf8');
        if (buf.subarray(0, 5).toString() === '%PDF-') saved = buf;
      } catch { /* HTML cổng cookie hoặc favicon */ }
      try { await client.send('Fetch.continueResponse', { requestId: ev.requestId }); } catch { /* đã xong */ }
    });
    await page.goto(job.url, { waitUntil: 'networkidle0', timeout: 90000 });
    await page.close();
    if (!saved || saved.length !== job.bytes) {
      console.error(`${job.name} không khớp PDF ${job.bytes} byte (đang ${saved ? saved.length : 0})`);
      process.exit(1);
    }
    await writeFile(`${outDir}/${job.name}`, saved);
    console.log(`got ${job.name} ${saved.length}`);
  }
} finally {
  await browser.close();
}
