# Restrict existing local secret files without reading or changing their contents.
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$broadSids = @('S-1-1-0', 'S-1-5-11', 'S-1-5-32-545')
foreach ($relativePath in @('.env', '.env.local', 'backend/.env', 'discord-content-bot/.env')) {
    $secretPath = Join-Path $projectRoot $relativePath
    if (-not (Test-Path -LiteralPath $secretPath -PathType Leaf)) { continue }
    $originalAcl = Get-Acl -LiteralPath $secretPath
    $ownerSid = $originalAcl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value
    & icacls.exe $secretPath /grant:r "*$($ownerSid):(F)" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Cannot grant owner access: $relativePath" }
    & icacls.exe $secretPath /inheritance:d | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Cannot protect inheritance: $relativePath" }
    & icacls.exe $secretPath /remove:g '*S-1-1-0' '*S-1-5-11' '*S-1-5-32-545' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Cannot remove broad access: $relativePath" }
    $verified = Get-Acl -LiteralPath $secretPath
    if (-not $verified.AreAccessRulesProtected) { throw "Inheritance remains enabled: $relativePath" }
    foreach ($rule in $verified.Access) {
        $sid = $rule.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
        if ($sid -in $broadSids -and $rule.AccessControlType -eq 'Allow') { throw "Broad access remains: $relativePath" }
    }
    Write-Output "Protected: $relativePath"
}
