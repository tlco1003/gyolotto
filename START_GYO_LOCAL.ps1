$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$loader=Join-Path $env:LOCALAPPDATA 'GYO\Load-GyoApiEnvironment.ps1'
if(-not (Test-Path -LiteralPath $loader)){throw 'GYO encrypted credentials loader missing. Ask the owner to configure keys.'}
. $loader
$env:GYO_BROKER_MODE='paper'
$env:GYO_LIVE_ORDER_ENABLED='0'
node stock/local-server.cjs
exit $LASTEXITCODE
