param(
    [string]$SourceDb = ''
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$sqlite = (Get-Command sqlite3.exe -ErrorAction Stop).Source
$node = (Get-Command node.exe -ErrorAction Stop).Source
$dataDirectory = Join-Path $env:LOCALAPPDATA 'JeongsanON\data'
$targetDb = Join-Path $dataDirectory 'accounting.db'
$targetJson = Join-Path $projectRoot 'public\inviz-data.json'
$targetManifest = Join-Path $projectRoot 'public\inviz-data-manifest.json'

if (-not $SourceDb) {
    $corporationRoot = Join-Path $env:USERPROFILE 'OneDrive - Inviz\5.Inviz_Corporation'
    $informationRoot = Get-ChildItem -LiteralPath $corporationRoot -Directory | Where-Object Name -Like '14.*' | Select-Object -First 1
    if ($informationRoot) {
        $SourceDb = Join-Path $informationRoot.FullName '.claude\Inviz-Management-Program-main\web_app\app.db'
    }
}

if (-not (Test-Path -LiteralPath $SourceDb)) { throw "원본 DB를 찾을 수 없습니다: $SourceDb" }
New-Item -ItemType Directory -Force -Path $dataDirectory | Out-Null

# SQLite 온라인 백업 API를 사용해 실행 중인 원본을 일관된 스냅숏으로 복제한다.
& $sqlite $SourceDb ".timeout 10000" ".backup '$($targetDb.Replace("'", "''"))'"
if ($LASTEXITCODE -ne 0) { throw 'SQLite 백업에 실패했습니다.' }

& $node (Join-Path $PSScriptRoot 'import-inviz.mjs') $targetDb $targetJson $targetManifest
if ($LASTEXITCODE -ne 0) { throw '정산ON 데이터 변환에 실패했습니다.' }

Push-Location $projectRoot
try { & npm.cmd run build } finally { Pop-Location }
if ($LASTEXITCODE -ne 0) { throw '정산ON 빌드에 실패했습니다.' }

Write-Host "정산ON 데이터 반입 완료: $targetDb"
