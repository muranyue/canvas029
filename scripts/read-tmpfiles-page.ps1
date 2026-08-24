param(
    [Parameter(Mandatory = $true)]
    [string]$ShareUrl
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$response = Invoke-WebRequest -UseBasicParsing -Uri $ShareUrl -Method Get -Headers @{ Accept = 'text/html' }
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::Write($response.Content)
