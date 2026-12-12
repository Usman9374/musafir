$ErrorActionPreference = "Stop"
$env:GENERIC_TIMEZONE = "Asia/Karachi"
$env:N8N_SECURE_COOKIE = "false"
Write-Host "Starting local n8n (no Docker) on http://localhost:5678 ..."
n8n start
