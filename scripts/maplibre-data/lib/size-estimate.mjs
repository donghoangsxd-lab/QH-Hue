/** Ước lượng kích thước PMTiles từ GeoJSON/NDJSON (heuristic, không tile). */

export function estimatePmtilesBytes({
  sourceBytes = 0,
  featureCount = 0,
  withGeometry = true,
  zoomSpan = 6
} = {}) {
  // Tippecanoe + gzip thường ~0.25–0.55 × GeoJSON; cộng overzoom.
  const base = withGeometry
    ? sourceBytes * 0.4
    : featureCount * 180; // attrs-only thô
  const zoomFactor = 1 + Math.max(0, zoomSpan - 3) * 0.12;
  return Math.round(base * zoomFactor);
}

export function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(2)} MiB`;
  return `${(n / 1024 ** 3).toFixed(2)} GiB`;
}

export function warnIfOverLimit(bytes, limit = 450 * 1024 * 1024) {
  if (bytes > limit) {
    return {
      warn: true,
      message: `WARN: ước lượng ${formatBytes(bytes)} > 450 MB — tách Bắc/Nam sông Hương`
    };
  }
  return { warn: false, message: null };
}
