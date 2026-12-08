/** UA Chrome thường — Worker /gcs chặn HeadlessChrome khi thiếu Origin/Referer cùng host. */
export const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const CHROME_PATH = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

export function launchOpts(extraArgs = []) {
  return {
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--use-gl=angle',
      '--ignore-gpu-blocklist',
      '--js-flags=--expose-gc',
      ...extraArgs
    ]
  };
}

export function pageOpts(viewport = { width: 1440, height: 900 }) {
  return {
    viewport,
    userAgent: CHROME_UA,
    extraHTTPHeaders: {
      'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8'
    }
  };
}
