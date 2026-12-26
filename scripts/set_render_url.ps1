#Requires -Version 7.0
param([Parameter(Mandatory)][string]$RenderUrl)
$ErrorActionPreference = 'Stop'
if ($RenderUrl -notmatch '\Ahttps://[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.onrender\.com/?\z') {
    throw 'Expected the HTTPS origin of one Render service, without a path or credentials.'
}
$file = Join-Path $PSScriptRoot '../frontend/vercel.json'
$old = [IO.File]::ReadAllText($file)
$placeholder = 'https://replace-with-render-service.onrender.com'
$origin = $RenderUrl.TrimEnd('/').ToLowerInvariant()
if ($origin -eq $placeholder -or [regex]::Matches($old, [regex]::Escape($placeholder)).Count -ne 1) {
    throw 'Expected one placeholder and a real replacement origin.'
}
$new = $old.Replace($placeholder, $origin)
$config = $new | ConvertFrom-Json
if (@($config.rewrites | Where-Object {
    $_.source -eq '/api/:path*' -and $_.destination -eq "$origin/:path*"
}).Count -ne 1) { throw 'Unexpected rewrite layout.' }
[IO.File]::WriteAllText($file, $new)
git -C "$PSScriptRoot/.." diff -- frontend/vercel.json
if ($LASTEXITCODE) { throw 'Unable to show the rewrite diff.' }
