#Requires -Version 7.0
function New-SessionSecret {
    $bytes = [byte[]]::new(32)
    [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}
Write-Output "GUEST_SESSION_SECRET=$(New-SessionSecret)"
Write-Output 'REDIS_PASSWORD is managed by the Redis provider. Use the complete TLS TCP URL in both fields below.'
Write-Output 'REDIS_URL=<authenticated-tls-url>'
Write-Output 'RATE_LIMIT_STORAGE_URI=<same-authenticated-tls-url>'
Write-Output 'CORS_ORIGINS=https://example.invalid'
Write-Output 'TRUSTED_PROXIES=<verified-proxy-cidrs-or-empty>'
Write-Output 'Leave ADMIN_TOKEN unset for a public deploy. Never put credentials into Vercel.'
