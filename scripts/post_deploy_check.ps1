#Requires -Version 7.0
param([Parameter(Mandatory)][string]$VercelUrl)
$ErrorActionPreference = 'Stop'
if ($VercelUrl -notmatch '\A(?:https://[a-z0-9.-]+|http://127\.0\.0\.1:[0-9]{1,5})/?\z') {
    throw 'Supply an HTTPS origin or a local loopback test server.'
}
$base = $VercelUrl.TrimEnd('/')
$session = [Microsoft.PowerShell.Commands.WebRequestSession]::new()
$script:failed = 0
function Test-Result([string]$Name, [bool]$Ok) {
    if ($Ok) { Write-Host "PASS $Name" }
    else { Write-Host "FAIL $Name"; $script:failed++ }
}
function Invoke-Probe([string]$Path, [string]$Method='GET', [hashtable]$Headers=@{}) {
    $options = @{
        Uri = "$base$Path"
        Method = $Method
        Headers = $Headers
        WebSession = $session
        MaximumRedirection = 0
        SkipHttpErrorCheck = $true
        TimeoutSec = 120
    }
    if ($Method -eq 'POST') {
        $options.ContentType = 'application/json'
        $options.Body = '{"problem":"Deployment check"}'
    }
    try { $r = Invoke-WebRequest @options }
    catch { throw "Request failed for $Method $Path" }
    if ($Path.StartsWith('/api/')) {
        Test-Result "$Method $Path no-store" (($r.Headers['Cache-Control'] -join ',') -match '\bno-store\b')
    }
    return $r
}
foreach ($path in '/api/health','/docs','/openapi.json','/api/docs','/api/openapi.json','/api/health/detailed','/api/usage/reset','/api/ai-config') {
    $expected = if ($path -in '/api/health','/api/ai-config') { 200 } else { 404 }
    $method = if ($path -eq '/api/usage/reset') { 'POST' } else { 'GET' }
    $r = Invoke-Probe $path $method
    Test-Result "$method $path $($r.StatusCode)" ($r.StatusCode -eq $expected)
}
$cookies = $session.Cookies.GetCookies([uri]"$base/api/solve/jobs")
foreach ($name in 'solvex_guest','solvex_csrf') {
    $cookie = $cookies[$name]
    Test-Result "$name on host" ($cookie -and $cookie.Value -and $cookie.Domain -eq ([uri]$base).Host -and
        ($cookie.Secure -or ([uri]$base).IsLoopback) -and ($cookie.HttpOnly -eq ($name -eq 'solvex_guest')))
}
if (!$cookies['solvex_csrf']) { throw 'Missing CSRF cookie.' }
$r = Invoke-Probe '/api/health' OPTIONS @{Origin='https://foreign.invalid'; 'Access-Control-Request-Method'='GET'}
Test-Result 'foreign CORS preflight denied' ($r.StatusCode -eq 400 -and !$r.Headers['Access-Control-Allow-Origin'])
$r = Invoke-Probe '/api/solve/jobs' POST
Test-Result "without CSRF $($r.StatusCode)" ($r.StatusCode -eq 403)
$headers = @{'X-CSRF-Token'=$cookies['solvex_csrf'].Value}
$r = Invoke-Probe '/api/solve/jobs' POST $headers
Test-Result "without key $($r.StatusCode)" ($r.StatusCode -eq 401)
if ($r.StatusCode -ne 401) { throw 'Expected a fresh keyless rate window. Wait a minute before retrying.' }
for ($i=1; $i -le 12; $i++) {
    $headers['X-Forwarded-For'] = "192.0.2.$i"
    $r = Invoke-Probe '/api/solve/jobs' POST $headers
    $ok = if ($i -le 9) { $r.StatusCode -eq 401 }
          else { $r.StatusCode -eq 429 -and [int]($r.Headers['Retry-After'] -join '') -gt 0 }
    Test-Result "spoof $i status $($r.StatusCode)" $ok
}
if ($script:failed) { throw "$script:failed deployment checks failed." }
