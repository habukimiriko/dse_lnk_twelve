# Windows PowerShell 本機網頁與學生分數 API 伺服器
param(
  [int]$Port = 8080
)

$Root = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
$DataDir = Join-Path $Root "data"
$RecordsPath = Join-Path $DataDir "records.json"

if (-not (Test-Path $DataDir)) { New-Item -ItemType Directory -Path $DataDir | Out-Null }
if (-not (Test-Path $RecordsPath)) { "[]" | Set-Content -Path $RecordsPath -Encoding UTF8 }

$Listener = New-Object System.Net.HttpListener
$Prefix = "http://localhost:$Port/"
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "DSE 文言經典互動學習伺服器已啟動" -ForegroundColor Green
Write-Host "本機網址: $Prefix" -ForegroundColor Yellow
Write-Host "按 Ctrl+C 停止伺服器" -ForegroundColor Gray
Write-Host "==========================================" -ForegroundColor Cyan

function Send-Json($Response, [int]$Status, $Obj) {
  $Response.Headers.Add("Access-Control-Allow-Origin", "*")
  $Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
  $Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type")
  $Response.StatusCode = $Status
  $Response.ContentType = "application/json; charset=utf-8"
  $Json = ($Obj | ConvertTo-Json -Depth 12 -Compress)
  $Bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
  $Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
  $Response.Close()
}

function Read-AllRecords {
  $raw = Get-Content -Path $RecordsPath -Raw -Encoding UTF8
  if ([string]::IsNullOrWhiteSpace($raw)) { return @() }
  $parsed = $raw | ConvertFrom-Json
  if ($null -eq $parsed) { return @() }
  if ($parsed -is [System.Array]) { return @($parsed) }
  return @($parsed)
}

function Write-AllRecords($Arr) {
  $json = ConvertTo-Json -InputObject @($Arr) -Depth 12
  $json | Set-Content -Path $RecordsPath -Encoding UTF8
}

$MimeMap = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
}

try {
  while ($Listener.IsListening) {
    $Ctx = $Listener.GetContext()
    $Req = $Ctx.Request
    $Res = $Ctx.Response
    $Path = $Req.Url.AbsolutePath

    if ($Req.HttpMethod -eq "OPTIONS") {
      $Res.Headers.Add("Access-Control-Allow-Origin", "*")
      $Res.Headers.Add("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
      $Res.Headers.Add("Access-Control-Allow-Headers", "Content-Type")
      $Res.StatusCode = 204
      $Res.Close()
      continue
    }

    if ($Path -eq "/api/health" -and $Req.HttpMethod -eq "GET") {
      $list = Read-AllRecords
      Send-Json $Res 200 @{ ok = $true; count = $list.Count }
      continue
    }

    if ($Path -eq "/api/records" -and $Req.HttpMethod -eq "GET") {
      $list = Read-AllRecords
      Send-Json $Res 200 @{ records = @($list) }
      continue
    }

    if ($Path -eq "/api/records" -and $Req.HttpMethod -eq "POST") {
      $reader = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
      $body = $reader.ReadToEnd() | ConvertFrom-Json
      $list = [System.Collections.ArrayList]@(Read-AllRecords)
      $null = $list.Insert(0, $body)
      Write-AllRecords $list
      Send-Json $Res 201 @{ ok = $true; record = $body }
      continue
    }

    if ($Path -eq "/api/records/import" -and $Req.HttpMethod -eq "POST") {
      $reader = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
      $body = $reader.ReadToEnd() | ConvertFrom-Json
      $incoming = if ($body.records) { @($body.records) } else { @($body) }
      $map = @{}
      foreach ($item in @(Read-AllRecords)) { if ($item.id) { $map[$item.id] = $item } }
      foreach ($item in $incoming) { if ($item.id) { $map[$item.id] = $item } }
      $merged = @($map.Values)
      Write-AllRecords $merged
      Send-Json $Res 200 @{ ok = $true; total = $merged.Count }
      continue
    }

    if ($Path -eq "/api/records" -and $Req.HttpMethod -eq "DELETE") {
      Write-AllRecords @()
      Send-Json $Res 200 @{ ok = $true }
      continue
    }

    if ($Path.StartsWith("/api/records/") -and $Req.HttpMethod -eq "DELETE") {
      $id = [System.Uri]::UnescapeDataString($Path.Substring("/api/records/".Length))
      $kept = @(Read-AllRecords | Where-Object { $_.id -ne $id })
      Write-AllRecords $kept
      Send-Json $Res 200 @{ ok = $true; remaining = $kept.Count }
      continue
    }

    $Rel = if ($Path -eq "/") { "index.html" } else { $Path.TrimStart("/") }
    $FullPath = Join-Path $Root $Rel
    if (Test-Path $FullPath -PathType Leaf) {
      $Ext = [System.IO.Path]::GetExtension($FullPath).ToLower()
      $Res.ContentType = if ($MimeMap.ContainsKey($Ext)) { $MimeMap[$Ext] } else { "application/octet-stream" }
      $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
      $Res.StatusCode = 200
      $Res.OutputStream.Write($Bytes, 0, $Bytes.Length)
      $Res.Close()
    } else {
      $Res.StatusCode = 404
      $Res.Close()
    }
  }
} finally {
  $Listener.Stop()
}
