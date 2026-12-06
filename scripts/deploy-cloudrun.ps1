# Triển khai API lên Cloud Run (Windows PowerShell).
# Không dùng --set-env-vars (lệnh đó xóa biến cũ trên dịch vụ).
# Không in secret. Cần: gcloud đã đăng nhập, biến GCP_PROJECT.
#
# Một lệnh (từ gốc repo):
#   $env:GCP_PROJECT='<id>'; .\scripts\deploy-cloudrun.ps1
#
# Tùy chọn: $env:REGION (mặc định asia-southeast1), $env:SERVICE (qh-hue-api), $env:REPO (qh-hue)

$ErrorActionPreference = 'Stop'

$Root = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $Root

if (-not $env:GCP_PROJECT) {
  Write-Error "Dat `$env:GCP_PROJECT (id du an Earth Engine / bucket hue-infra-data-us)."
}

$Region = if ($env:REGION) { $env:REGION } else { 'asia-southeast1' }
$Service = if ($env:SERVICE) { $env:SERVICE } else { 'qh-hue-api' }
$Repo = if ($env:REPO) { $env:REPO } else { 'qh-hue' }

if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
  Write-Error 'Chua co gcloud. Cai Google Cloud SDK roi chay lai.'
}

$Sha = (git rev-parse --short HEAD 2>$null)
if (-not $Sha) { $Sha = Get-Date -Format 'yyyyMMddHHmmss' }
$Image = "$Region-docker.pkg.dev/$($env:GCP_PROJECT)/$Repo/api:$Sha"

Write-Host "Du an: $($env:GCP_PROJECT)"
Write-Host "Vung:  $Region"
Write-Host "Anh:   $Image"
Write-Host 'Luu y: asia-southeast1 khong thuoc han muc Cloud Run luon mien phi (chi us-central1, us-east1, us-west1). Dat $env:REGION=''us-central1'' neu muon o trong han muc do.'

gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project $env:GCP_PROJECT | Out-Null

$desc = gcloud artifacts repositories describe $Repo --location $Region --project $env:GCP_PROJECT 2>$null
if (-not $?) {
  gcloud artifacts repositories create $Repo `
    --repository-format=docker `
    --location $Region `
    --project $env:GCP_PROJECT `
    --description 'Anh API ban do Hue'
}

gcloud builds submit --project $env:GCP_PROJECT --config cloudrun/cloudbuild.yaml --substitutions "_IMAGE=$Image" .

# Khong truyen --set-env-vars: giu nguyen bien/secret da dat tren Console.
gcloud run deploy $Service `
  --project $env:GCP_PROJECT `
  --region $Region `
  --image $Image `
  --platform managed `
  --allow-unauthenticated `
  --min-instances 0 `
  --max-instances 3 `
  --concurrency 80 `
  --cpu 1 `
  --memory 1Gi `
  --timeout 60 `
  --cpu-boost `
  --port 8080 `
  --quiet

$Url = gcloud run services describe $Service --project $env:GCP_PROJECT --region $Region --format='value(status.url)'
Write-Host "URL Cloud Run: $Url"
Write-Host "Kiem tra: curl -fsS `"$Url/api/health`""
Write-Host 'Khong goi /healthz tren run.app: Google frontend giu duong nay va tra 404.'
Write-Host "Dat bien: Console → Cloud Run → vung $Region → $Service → tab Containers → Edit → Variables & Secrets."
Write-Host 'Khong dung --set-env-vars khi deploy lai: lenh do xoa bien cu.'
Write-Host '  GEE_PRIVATE_KEY  GAS_BASE_URL  GAS_SECRET  GOOGLE_CLIENT_ID  ALLOWED_ORIGINS'
Write-Host 'ALLOWED_ORIGINS phai co https://qh-hue.donghoangsxd.workers.dev.'
Write-Host "Tren Cloudflare Workers dat API_UPSTREAM=$Url"
