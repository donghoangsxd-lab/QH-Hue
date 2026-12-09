# Khóa đọc công khai tiền tố `maplibre/` (GCS)

Giai đoạn 1 (PR này): Worker đọc `/gcs/maplibre/*` có xác thực SA khi bật cờ; **chưa** đổi IAM/public access trên bucket.

Bucket: `hue-infra-data-us` (Singapore). Các tiền tố khác (`phanTich3d`/gba, `roads/v2`, script ~33 file…) vẫn đọc công khai như cũ.

## Cơ chế Worker đã chọn

- Cờ `GCS_MAPLIBRE_AUTH=1` (var Worker).
- Secret `GCS_READER_SA_JSON` = nội dung JSON khóa service account (chỉ đọc).
- Worker ký JWT RS256 (WebCrypto) → đổi OAuth access token (`devstorage.read_only`) → gắn `Authorization: Bearer …` khi `fetch` `storage.googleapis.com/…/maplibre/…`.
- Token cache trong isolate tới gần hết hạn (~60 s trước `expires_in`).
- **Không** trả signed URL / token cho trình duyệt; client vẫn chỉ gọi `/gcs/maplibre/…`.
- Giữ nguyên bot guard (`shouldBlockMaplibreBot` → 403), rate limit CF/`GCS_MAPLIBRE_MAX`, `gcsCachePolicy`, Range, nén/cache mép.
- Thiếu secret khi cờ = 1 → fallback đọc công khai + `console.warn` (production không gãy).
- Cờ tắt / không đặt → hành vi cũ (đọc công khai).

### Rollback Worker (không đụng IAM)

```powershell
# Tắt auth trên preview hoặc production (dashboard Vars, hoặc):
npx wrangler versions secret list   # kiểm tra
# Đặt GCS_MAPLIBRE_AUTH=0 trên dashboard Cloudflare Worker → Deploy/Save
# Hoặc xóa var GCS_MAPLIBRE_AUTH; secret GCS_READER_SA_JSON có thể giữ hoặc xóa sau.
```

Sau khi tắt cờ, Worker lại đọc maplibre không Bearer (cần bucket vẫn public với tiền tố đó).

---

## Bước Dong tự làm: tạo SA + secret (preview trước)

Agent **không** tạo SA/khóa và **không** in/commit khóa. Chạy trên máy có `gcloud` + quyền IAM project chứa bucket.

### 1) Tạo service account chỉ đọc object

```powershell
$PROJECT = "PROJECT_ID_CHUA_BUCKET"   # thay bằng project id thật
$SA = "qh-hue-gcs-maplibre-reader"
$SA_EMAIL = "$SA@$PROJECT.iam.gserviceaccount.com"
$BUCKET = "hue-infra-data-us"

gcloud config set project $PROJECT

gcloud iam service-accounts create $SA `
  --display-name="QH-Hue Worker read maplibre"

# Quyền tối thiểu: xem object trên bucket (đủ GET Range). Không cấp editor/admin.
gcloud storage buckets add-iam-policy-binding gs://$BUCKET `
  --member="serviceAccount:$SA_EMAIL" `
  --role="roles/storage.objectViewer"
```

### 2) Tạo key file tạm (local), đưa vào Wrangler secret, xóa file

```powershell
$KEY = Join-Path $env:TEMP "qh-hue-gcs-reader-sa.json"

gcloud iam service-accounts keys create $KEY `
  --iam-account=$SA_EMAIL

# Preview trước (Workers Builds preview / môi trường staging nếu có).
# Production: chỉ sau khi preview ổn. Thêm --name nếu dùng worker name khác.
Get-Content -Raw $KEY | npx wrangler secret put GCS_READER_SA_JSON

# Bật cờ trên dashboard Cloudflare → Worker → Settings → Variables:
#   GCS_MAPLIBRE_AUTH = 1
# (keep_vars=true: biến dashboard không bị xóa khi deploy từ git.)

# Xóa key local ngay — không commit, không gửi chat.
Remove-Item -Force $KEY
```

Kiểm tra nhanh (sau khi deploy preview có secret + cờ):

```powershell
# App-like: có Origin cùng host → 206 (Bearer phía Worker, trình duyệt không thấy token)
curl.exe -sI -H "Origin: https://PREVIEW_HOST" -H "Range: bytes=0-15" `
  "https://PREVIEW_HOST/gcs/maplibre/data-manifest.json"

# Bot UA không Origin → vẫn 403 (guard cũ)
curl.exe -sI -A "curl/8.5.0" -H "Range: bytes=0-15" `
  "https://PREVIEW_HOST/gcs/maplibre/data-manifest.json"
```

---

## Nghiên cứu: bỏ đọc công khai CHỈ tiền tố `maplibre/`

Bối cảnh: bucket đang cấp `allUsers` → `roles/storage.objectViewer` **ở mức bucket**. Quyền IAM allow là **cộng dồn**; managed folder **không thể thu hồi** quyền bucket đã cấp cho cùng principal.

| Phương án | Khả thi với allUsers bucket? | Ưu | Nhược | Chi phí | Rủi ro |
|-----------|------------------------------|----|-------|---------|--------|
| **A. Conditional allow** trên binding `allUsers` (loại trừ `maplibre/`) | **Có** — điều kiện allow hỗ trợ `resource.name` | Giữ một bucket; prefix khác vẫn public; rollback = bỏ điều kiện | Cần uniform bucket-level access + policy version 3; `objects.list` vẫn liệt kê tên object maplibre (không GET được) | Gần 0 (chỉ IAM) | Sai CEL → khóa nhầm prefix khác; cần QA GET public roads/gba |
| **B. Bucket riêng** không public cho maplibre | **Có** (sạch nhất dài hạn) | Tách blast radius; không lệ thuộc CEL | Copy/đồng bộ object; đổi URL upstream trong Worker (`GCS` maplibre → bucket mới) | Class A copy + lưu trữ trùng tạm thời | Deploy Worker lệch trước/sau copy → 404 |
| **C. Managed folder IAM** trên `maplibre/` | **Không đủ** khi allUsers vẫn ở bucket | Hữu ích để *cấp thêm* quyền SA/folder | Không gỡ được public bucket | Thấp | Tưởng đã khóa nhưng curl thẳng GCS vẫn 206 |
| **D. IAM Deny + `resource.name`** | **Không** | — | Điều kiện deny **chỉ** nhận hàm tag; không dùng `resource.name.startsWith` cho object | — | Không làm được đúng yêu cầu prefix |
| **E. IAM Deny + tag** trên mọi object `maplibre/**` | Có (workaround) | Deny thắng allow | Gắn/duy trì tag hàng loạt; object mới phải tag | Class A metadata | Object quên tag → vẫn public |

### Đề xuất giai đoạn 2 (chưa làm trong PR này)

1. Preview: bật `GCS_MAPLIBRE_AUTH=1` + secret; xác nhận app MapLibre qua Worker ổn.
2. Khóa public prefix bằng **A (conditional allow)** — ít đụng nhất; hoặc **B** nếu muốn tách bucket.
3. Xác minh: `curl` thẳng `https://storage.googleapis.com/hue-infra-data-us/maplibre/...` → **403**; `/gcs/maplibre/...` qua Worker (có Origin) → **206**; `roads/v2` và object ngoài maplibre vẫn **200/206** public.

#### Lệnh mẫu phương án A (chỉ khi Dong chủ động chạy — không chạy trong giai đoạn 1)

```powershell
$PROJECT = "PROJECT_ID_CHUA_BUCKET"
$BUCKET = "hue-infra-data-us"

# 1) Sao lưu policy hiện tại
gcloud storage buckets get-iam-policy gs://$BUCKET --format=json > bucket-iam-backup.json

# 2) Gỡ binding allUsers objectViewer không điều kiện (làm tay trên Console
#    hoặc set-iam-policy từ file đã sửa), rồi thêm lại có điều kiện:
# CEL (allow condition, resource.name):
#   resource.name.startsWith("projects/_/buckets/hue-infra-data-us/objects/") &&
#   !resource.name.startsWith("projects/_/buckets/hue-infra-data-us/objects/maplibre/")
#
# Principal: allUsers
# Role: roles/storage.objectViewer
# Condition title: exclude-maplibre-public
#
# Lưu ý: dùng IAM policy version 3; bật uniform bucket-level access trước.
# SA Worker (objectViewer) không bị ảnh hưởng — vẫn GET được maplibre/.
```

**Rollback IAM A:**

```powershell
# Khôi phục policy đã sao lưu (trả allUsers không điều kiện)
gcloud storage buckets set-iam-policy gs://$BUCKET bucket-iam-backup.json
# Đồng thời có thể đặt GCS_MAPLIBRE_AUTH=0 nếu muốn Worker bỏ Bearer.
```

#### Lệnh mẫu phương án B (bucket riêng)

```powershell
$PROJECT = "PROJECT_ID_CHUA_BUCKET"
$SRC = "hue-infra-data-us"
$DST = "hue-infra-maplibre"   # tên mới, không public

gcloud storage buckets create gs://$DST --project=$PROJECT --location=asia-southeast1 `
  --uniform-bucket-level-access

# Không gắn allUsers. Chỉ SA reader (+ admin deploy) objectViewer/objectAdmin.
gcloud storage cp -r gs://$SRC/maplibre gs://$DST/maplibre

# Đổi Worker trỏ maplibre → bucket $DST (thay đổi code riêng), giữ /gcs/maplibre/* công khai qua proxy.
# Xóa hoặc giữ bản maplibre trên $SRC sau khi cắt public (A hoặc xóa object).
```

**Rollback B:** trỏ Worker về bucket cũ; khôi phục public trên `gs://$SRC/maplibre` nếu đã gỡ; có thể `gcloud storage cp -r` ngược lại.

---

## Thứ tự an toàn

1. PR này merge → deploy Worker (cờ **tắt** mặc định) → không đổi hành vi.
2. Dong: SA + `wrangler secret put GCS_READER_SA_JSON` trên **preview** → đặt `GCS_MAPLIBRE_AUTH=1` preview → smoke MapLibre.
3. Lặp secret/cờ trên production Worker.
4. (Giai đoạn 2, PR/ops riêng) Conditional allow hoặc bucket riêng + kiểm tra curl thẳng GCS 403.
5. Mọi lúc: tắt `GCS_MAPLIBRE_AUTH` và/hoặc `set-iam-policy` từ backup để rollback.
