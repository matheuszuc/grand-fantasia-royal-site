# Restrict existing local secret files without reading or changing their contents.
# Allowlist, not denylist: only SYSTEM, Administrators and the file owner keep access.
# Any other principal (sandbox groups, orphaned SIDs, Users, Everyone...) is removed.
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$systemSid = 'S-1-5-18'
$administratorsSid = 'S-1-5-32-544'
foreach ($relativePath in @('.env', '.env.local', 'backend/.env', 'discord-content-bot/.env')) {
    $secretPath = Join-Path $projectRoot $relativePath
    if (-not (Test-Path -LiteralPath $secretPath -PathType Leaf)) { continue }
    $originalAcl = Get-Acl -LiteralPath $secretPath
    $ownerSid = $originalAcl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value
    $allowedSids = @($systemSid, $administratorsSid, $ownerSid)

    & icacls.exe $secretPath /grant:r "*$($ownerSid):(F)" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Cannot grant owner access: $relativePath" }
    & icacls.exe $secretPath /inheritance:d | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Cannot protect inheritance: $relativePath" }

    # icacls cannot remove orphaned SIDs (exit 52), so edit the ACL object directly.
    $item = Get-Item -LiteralPath $secretPath
    $acl = $item.GetAccessControl('Access')
    foreach ($rule in $acl.GetAccessRules($true, $false, [System.Security.Principal.SecurityIdentifier])) {
        if ($rule.IdentityReference.Value -notin $allowedSids) { [void]$acl.RemoveAccessRuleAll($rule) }
    }
    $item.SetAccessControl($acl)

    $verified = Get-Acl -LiteralPath $secretPath
    if (-not $verified.AreAccessRulesProtected) { throw "Inheritance remains enabled: $relativePath" }
    foreach ($rule in $verified.Access) {
        $sid = $rule.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
        if ($sid -notin $allowedSids -and $rule.AccessControlType -eq 'Allow') { throw "Unexpected access remains ($sid): $relativePath" }
    }
    Write-Output "Protected: $relativePath"
}
