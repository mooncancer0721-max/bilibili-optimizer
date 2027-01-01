<#
  打包脚本 —— 生成可直接上传商店 / 直接拖进 chrome://extensions 的 zip

  用法（在本目录下）：
    pwsh -File build.ps1                  # 输出到 dist/
    pwsh -File build.ps1 -OutDir D:\pkgs  # 自定义输出目录

  版本号只有一个来源：manifest.json。改了版本号直接跑，文件名自动跟着变，
  不会再出现"弹窗写着 v1.1.1、manifest 是 1.2.0"这种事。
#>
param(
  [string]$OutDir = "dist"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = $PSScriptRoot
$manifestPath = Join-Path $root "manifest.json"
if (-not (Test-Path $manifestPath)) { throw "找不到 manifest.json：$manifestPath" }

$manifest = Get-Content $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $manifest.version
$displayName = $manifest.name
if ($displayName -match '^__MSG_(.+)__$' -and $manifest.default_locale) {
  $msgKey = $Matches[1]
  $msgPath = Join-Path (Join-Path (Join-Path $root "_locales") $manifest.default_locale) "messages.json"
  if (Test-Path $msgPath) {
    $msgs = Get-Content $msgPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($msgs.$msgKey -and $msgs.$msgKey.message) {
      $displayName = $msgs.$msgKey.message
    }
  }
}
$slug = ($displayName -replace '[\\/:*?"<>|\s]', '-')

if (-not [System.IO.Path]::IsPathRooted($OutDir)) { $OutDir = Join-Path $root $OutDir }
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }

$zipPath = Join-Path $OutDir "$slug-v$version.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

# 需要打进包里的：扩展运行时真正会读到的文件
$patterns = @(
  "manifest.json",
  "*.js", "*.css", "*.html",
  "README.md", "CHANGELOG.md"
)

$files = @()
foreach ($p in $patterns) {
  $full = Join-Path $root $p
  if ($p -match "\*") {
    $files += Get-ChildItem -Path (Split-Path $full -Parent) -Filter (Split-Path $full -Leaf) -File -ErrorAction SilentlyContinue
  } elseif (Test-Path $full -PathType Leaf) {
    $files += Get-Item $full
  }
}
$iconDir = Join-Path $root "icons"
if (Test-Path $iconDir) {
  # 只打运行时用到的图标；icons/icon_source.png 这类设计源文件不该进包
  $files += Get-ChildItem $iconDir -File -Filter "icon*.png" | Where-Object { $_.Name -notmatch "_source" }
}


# 运行时会读到的子目录（ML 内核、DL 权重、多语言资源）：manifest 里引用了 ml/interest-ml.js 与 _locales，
# 顶层通配抓不到它们，漏打进去扩展一装就废。测试脚本和训练用的 .py 不进包。
foreach ($dirName in @("ml", "dl", "assets", "_locales")) {
  $dir = Join-Path $root $dirName
  if (Test-Path $dir) {
    $files += Get-ChildItem $dir -Recurse -File | Where-Object {
      $_.Extension -notin @(".py", ".pyc", ".md5") -and $_.Name -notmatch '(?i)-test\.js$|^\.'
    }
  }
}

$files = $files | Sort-Object FullName -Unique
if (-not $files) { throw "没有可打包的文件" }

$zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($f in $files) {
    $rel = $f.FullName.Substring($root.Length).TrimStart('\', '/') -replace '\\', '/'
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
      $zip, $f.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal
    )
  }
} finally {
  $zip.Dispose()
}

# 校验：zip 里必须有 manifest.json，且版本号和源文件一致
$check = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
try {
  $names = $check.Entries | ForEach-Object { $_.FullName }
  if ($names -notcontains "manifest.json") { throw "打包结果里没有 manifest.json" }
  $entry = $check.Entries | Where-Object { $_.FullName -eq "manifest.json" }
  $reader = New-Object System.IO.StreamReader($entry.Open())
  $zipped = $reader.ReadToEnd() | ConvertFrom-Json
  $reader.Close()
  if ($zipped.version -ne $version) { throw "包内版本 $($zipped.version) 与源文件 $version 不一致" }
} finally {
  $check.Dispose()
}

$size = [math]::Round((Get-Item $zipPath).Length / 1KB, 1)
Write-Host "✅ 已生成 $zipPath" -ForegroundColor Green
Write-Host "   版本 $version · $($files.Count) 个文件 · $size KB"
