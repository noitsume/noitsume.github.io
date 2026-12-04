param(
    [string]$EnvFile = (Join-Path $PSScriptRoot ".env.local"),
    [string]$Namespace = "kenangin"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $EnvFile)) {
    throw "File environment tidak ditemukan: $EnvFile"
}

$sanitizedLines = New-Object System.Collections.Generic.List[string]
foreach ($rawLine in (Get-Content -LiteralPath $EnvFile -Encoding UTF8)) {
    $trimmed = $rawLine.Trim()
    if ([string]::IsNullOrWhiteSpace($trimmed) -or $trimmed.StartsWith("#")) {
        continue
    }

    $eqIndex = $trimmed.IndexOf("=")
    if ($eqIndex -lt 1) {
        continue
    }

    $key = $trimmed.Substring(0, $eqIndex).Trim()
    $val = $trimmed.Substring($eqIndex + 1).Trim()

    if ($val.Length -ge 2) {
        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            $val = $val.Substring(1, $val.Length - 2)
        }
    }

    $sanitizedLines.Add("$key=$val")
}

$tempFile = [System.IO.Path]::GetTempFileName()
try {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllLines($tempFile, $sanitizedLines, $utf8NoBom)

    kubectl create secret generic kenangin-secret `
        --from-env-file="$tempFile" `
        -n $Namespace `
        --dry-run=client -o yaml | kubectl apply -f -

    if ($LASTEXITCODE -ne 0) {
        throw "Gagal menerapkan kenangin-secret ke namespace $Namespace."
    }

    Write-Host "Secret kenangin-secret berhasil dimuat ($($sanitizedLines.Count) variabel, kutipan luar dibersihkan)."
}
finally {
    if (Test-Path -LiteralPath $tempFile) {
        Remove-Item -LiteralPath $tempFile -Force -ErrorAction SilentlyContinue
    }
}
