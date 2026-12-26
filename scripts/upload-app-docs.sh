#!/bin/bash
# Đẩy QĐ 614, QĐ 756, QĐ 108, QĐ 1372, QĐ 3474, QĐ 2369 và QĐ 1760 lên gs://hue-infra-data-us/docs/.
# Chạy trong GitHub Actions sau google-github-actions/auth (secret GCP_SA_KEY) và setup-gcloud.
# pull_request không nhận secret này. File có thể đã gỡ khỏi tip: lấy từ commit đã thêm.
# QĐ 1372 và QĐ 3474 không nằm trong git: tải từ trang review rồi đẩy, bỏ qua nếu bucket đã đúng số byte.
# QĐ 2369 (quyết định + đề án chi tiết) đưa vào git một lần rồi gỡ tip; upload_one lấy từ commit thêm.
set -euo pipefail

bucket=hue-infra-data-us
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

upload_one() {
  local file="$1" object="$2" bytes="$3"
  local tmp remote code
  tmp=$(mktemp)
  if [[ -f "public/docs/$file" ]]; then
    cp "public/docs/$file" "$tmp"
  else
    local commit
    commit=$(git log -1 --diff-filter=A --format=%H -- "public/docs/$file" || true)
    if [[ -z "$commit" ]]; then
      echo "Không thấy public/docs/$file trong git" >&2
      exit 1
    fi
    git show "$commit:public/docs/$file" > "$tmp"
  fi
  local size head
  size=$(wc -c < "$tmp" | tr -d ' ')
  head=$(head -c 5 "$tmp" || true)
  if [[ "$size" != "$bytes" || "$head" != "%PDF-" ]]; then
    echo "$file không khớp PDF $bytes byte (đang $size)" >&2
    exit 1
  fi
  remote=$(gcloud storage objects describe "gs://$bucket/$object" --format='value(size)' 2>/dev/null || true)
  if [[ "$remote" == "$bytes" ]]; then
    echo "skip $object $remote"
  else
    gcloud storage cp "$tmp" "gs://$bucket/$object" \
      --content-type=application/pdf \
      --cache-control="public, max-age=86400"
    echo "put $object $bytes"
  fi
  rm -f "$tmp"
  code=$(curl -sS -o /tmp/qh-pdf-head.bin -w '%{http_code}' -r 0-4 "https://storage.googleapis.com/$bucket/$object")
  echo "anon $object $code"
  test "$code" = "206" -o "$code" = "200"
  test "$(head -c 5 /tmp/qh-pdf-head.bin)" = "%PDF-"
  rm -f /tmp/qh-pdf-head.bin
}

upload_one 614-QD-UBND.pdf docs/614-QD-UBND.pdf 710578
upload_one 756-QD-UBND.pdf docs/756-QD-UBND.pdf 795367
upload_one 108-QD-TTg.pdf docs/108-QD-TTg.pdf 3401128
upload_one 2369-QD-UBND.pdf docs/2369-QD-UBND.pdf 672889
upload_one 2369-QD-UBND-de-an.pdf docs/2369-QD-UBND-de-an.pdf 1429483

# QĐ 1760 vào git một lần ở public/data/nguon-nuoc rồi gỡ tip. Worker không phục vụ PDF asset.
upload_1760() {
  local tmp commit size head remote code
  local bytes=876702
  tmp=$(mktemp)
  if [[ -f public/data/nguon-nuoc/qd-1760-2025.pdf ]]; then
    cp public/data/nguon-nuoc/qd-1760-2025.pdf "$tmp"
  else
    commit=$(git log -1 --diff-filter=A --format=%H -- public/data/nguon-nuoc/qd-1760-2025.pdf || true)
    if [[ -z "$commit" ]]; then
      echo "Không thấy PDF QĐ 1760 trong git" >&2
      exit 1
    fi
    git show "$commit:public/data/nguon-nuoc/qd-1760-2025.pdf" > "$tmp"
  fi
  size=$(wc -c < "$tmp" | tr -d ' ')
  head=$(head -c 5 "$tmp" || true)
  if [[ "$size" != "$bytes" || "$head" != "%PDF-" ]]; then
    echo "QĐ 1760 không khớp PDF $bytes byte (đang $size)" >&2
    exit 1
  fi
  remote=$(gcloud storage objects describe "gs://$bucket/docs/1760-QD-UBND.pdf" --format='value(size)' 2>/dev/null || true)
  if [[ "$remote" == "$bytes" ]]; then
    echo "skip docs/1760-QD-UBND.pdf $remote"
  else
    gcloud storage cp "$tmp" "gs://$bucket/docs/1760-QD-UBND.pdf" \
      --content-type=application/pdf \
      --cache-control="public, max-age=86400"
    echo "put docs/1760-QD-UBND.pdf $bytes"
  fi
  code=$(curl -sS -o /tmp/qh-pdf-head.bin -w '%{http_code}' -r 0-4 "https://storage.googleapis.com/$bucket/docs/1760-QD-UBND.pdf")
  echo "anon docs/1760-QD-UBND.pdf $code"
  test "$code" = "206" -o "$code" = "200"
  test "$(head -c 5 /tmp/qh-pdf-head.bin)" = "%PDF-"
  rm -f /tmp/qh-pdf-head.bin "$tmp"
}
upload_1760

remote_size() {
  gcloud storage objects describe "gs://$bucket/$1" --format='value(size)' 2>/dev/null || true
}

put_pdf() {
  local tmp="$1" object="$2" bytes="$3"
  local size head code
  size=$(wc -c < "$tmp" | tr -d ' ')
  head=$(head -c 5 "$tmp" || true)
  if [[ "$size" != "$bytes" || "$head" != "%PDF-" ]]; then
    echo "$(basename "$tmp") không khớp PDF $bytes byte (đang $size)" >&2
    exit 1
  fi
  local remote
  remote=$(remote_size "$object")
  if [[ "$remote" == "$bytes" ]]; then
    echo "skip $object $remote"
  else
    gcloud storage cp "$tmp" "gs://$bucket/$object" \
      --content-type=application/pdf \
      --cache-control="public, max-age=86400"
    echo "put $object $bytes"
  fi
  code=$(curl -sS -o /tmp/qh-pdf-head.bin -w '%{http_code}' -r 0-4 "https://storage.googleapis.com/$bucket/$object")
  echo "anon $object $code"
  test "$code" = "206" -o "$code" = "200"
  test "$(head -c 5 /tmp/qh-pdf-head.bin)" = "%PDF-"
  rm -f /tmp/qh-pdf-head.bin
}

ensure_chrome() {
  if command -v google-chrome >/dev/null 2>&1 || command -v google-chrome-stable >/dev/null 2>&1; then
    return
  fi
  local deb
  deb=$(mktemp --suffix=.deb)
  curl -fsSL -o "$deb" https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  sudo apt-get update -qq
  sudo apt-get install -y "$deb" || sudo apt-get install -y -f
  rm -f "$deb"
}

upload_chuong_trinh() {
  local specs=(
    "1372-QD-UBND.pdf|docs/1372-QD-UBND.pdf|2890860"
    "3474-QD-UBND.pdf|docs/3474-QD-UBND.pdf|586311"
    "3474-QD-UBND-thuyet-minh.pdf|docs/3474-QD-UBND-thuyet-minh.pdf|1486295"
    "3474-QD-UBND-ban-do-minh-hoa.pdf|docs/3474-QD-UBND-ban-do-minh-hoa.pdf|14360817"
  )
  local spec file object bytes remote missing=0
  for spec in "${specs[@]}"; do
    IFS='|' read -r file object bytes <<<"$spec"
    remote=$(remote_size "$object")
    if [[ "$remote" == "$bytes" ]]; then
      echo "skip $object $remote"
    else
      missing=1
    fi
  done
  if [[ "$missing" == "0" ]]; then
    return
  fi
  ensure_chrome
  local npm_dir dir
  npm_dir=$(mktemp -d)
  npm install --prefix "$npm_dir" puppeteer-core@24.15.0
  dir=$(mktemp -d)
  PUPPETEER_CORE="$npm_dir/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js" \
    node "$root/scripts/fetch-chuong-trinh-pdf.mjs" "$dir"
  for spec in "${specs[@]}"; do
    IFS='|' read -r file object bytes <<<"$spec"
    put_pdf "$dir/$file" "$object" "$bytes"
  done
  rm -rf "$dir" "$npm_dir"
}

upload_chuong_trinh
