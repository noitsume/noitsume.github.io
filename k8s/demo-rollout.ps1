[CmdletBinding()]
param(
    [ValidateSet("status", "reset-before", "rolling-update", "rollback")]
    [string]$Action = "status",
    [string]$Image = "",
    [string]$Namespace = "kenangin"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$k8sDir = $PSScriptRoot
$beforeTemplate = Join-Path $k8sDir "templates\03-kenangin-v1-before.yaml"
$afterTemplate = Join-Path $k8sDir "templates\03-kenangin-v2-after.yaml"

function Show-ClusterState {
    Write-Host "`n=== Image aktif & daftar Pod kenangin-app ($Namespace) ===" -ForegroundColor Cyan
    $activeImage = kubectl get deployment kenangin-app -n $Namespace -o jsonpath='{.spec.template.spec.containers[0].image}'
    Write-Host "Image aktif : $activeImage"
    kubectl get pods -l app=kenangin-app -n $Namespace -o wide

    Write-Host "`n=== Riwayat Revisi Deployment ===" -ForegroundColor Cyan
    kubectl rollout history deployment/kenangin-app -n $Namespace

    Write-Host "`n=== Cek /api/health (indikator v1 BEFORE vs v2 AFTER) ===" -ForegroundColor Cyan
    try {
        $healthJson = curl.exe -s --max-time 5 http://localhost:3000/api/health
        if ($LASTEXITCODE -eq 0 -and $healthJson) {
            Write-Host $healthJson
        } else {
            Write-Warning "Endpoint http://localhost:3000/api/health belum merespons (pastikan proxy berjalan)."
        }
    } catch {
        Write-Warning "Gagal menghubungi http://localhost:3000/api/health: $($_.Exception.Message)"
    }
}

if ($Action -eq 'status') { Show-ClusterState; return }
. "$PSScriptRoot\runner\Lock.ps1"
Invoke-KenanginLocked {
    if ((kubectl config current-context) -ne 'docker-desktop') { throw 'Pilih context docker-desktop.' }
    switch ($Action) {
        "reset-before" {
            Write-Host "Mengembalikan cluster ke template v1 BEFORE ($beforeTemplate)..." -ForegroundColor Yellow
            kubectl apply -f $beforeTemplate
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            kubectl rollout status deployment/kenangin-app -n $Namespace --timeout=180s
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            Show-ClusterState
        }
        "rolling-update" {
            if ($Image) {
                Write-Host "Melakukan Rolling Update ke image: $Image ..." -ForegroundColor Green
                kubectl set image deployment/kenangin-app "kenangin=$Image" -n $Namespace
                if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                kubectl annotate deployment/kenangin-app "kubernetes.io/change-cause=v2-after: rolling-update ke $Image" --overwrite -n $Namespace
            } else {
                Write-Host "Menerapkan template v2 AFTER ($afterTemplate)..." -ForegroundColor Green
                kubectl apply -f $afterTemplate
            }
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            kubectl rollout status deployment/kenangin-app -n $Namespace --timeout=180s
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            Show-ClusterState
        }
        "rollback" {
            Write-Host "Menjalankan Rollback ke revisi sebelumnya..." -ForegroundColor Yellow
            kubectl rollout undo deployment/kenangin-app -n $Namespace
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            kubectl rollout status deployment/kenangin-app -n $Namespace --timeout=180s
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            Show-ClusterState
        }
    }
}
