[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('deploy-v1-before','deploy-v2-demo','deploy-latest','rollback')][string]$Mode,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{40}$')][string]$Commit,
    [Parameter(Mandatory)][ValidatePattern('^[0-9]+$')][string]$RunId,
    [string]$Digest = '',
    [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\Lock.ps1"
$repository = 'docker.io/hwrdfarr/kenangin'
$v1 = $repository + ':sha-13078979d023cfe9d7ed2cd6898519bf29209e68'
$v2 = $repository + ':sha-65375a4808c091fa1b0e4655d72781ebb2d2404f'
$known = @{
    $v1 = 'sha256:d3f1f7d9b344244bc49f29036b41351f95255cd0f9e4730dcc6c3f892b9b636b'
    $v2 = 'sha256:69141c63faa5dcce7e26403cd28f374ff6f0dde15f87ec31814db41122961009'
}
$resource = 'deployment/kenangin-app'
$revisionKey = 'deployment.kubernetes.io/revision'

function Invoke-Cluster {
    $result = & kubectl --context docker-desktop --namespace kenangin --request-timeout=15s @args
    if ($LASTEXITCODE -ne 0) { throw "kubectl $($args[0]) gagal." }
    return $result
}
function Read-Deployment {
    $d = Invoke-Cluster get $resource -o json | ConvertFrom-Json
    if ($d.spec.template.spec.containers.Count -ne 1 -or $d.spec.template.spec.containers[0].name -ne 'kenangin' -or
        $d.spec.strategy.type -ne 'RollingUpdate' -or "$($d.spec.strategy.rollingUpdate.maxUnavailable)" -ne '0' -or
        $d.spec.paused -or $d.spec.replicas -lt 2) { throw 'Deployment tidak sesuai profil Kenangin.' }
    return $d
}
function Assert-Ready($d) {
    $n = $d.spec.replicas
    if ($d.status.observedGeneration -lt $d.metadata.generation -or $d.status.availableReplicas -ne $n -or
        $d.status.readyReplicas -ne $n -or $d.status.updatedReplicas -ne $n -or $d.status.replicas -ne $n) {
        throw 'Deployment belum stabil. Tunggu sampai rollout atau scaling selesai.'
    }
}
function Get-Track($image) {
    if ($image -eq $v1) { return 'v1-before' }
    if ($image -eq $v2 -or $image -eq 'kenangin:v2-gift-vault') { return 'v2-after' }
    if ($image -cmatch '^docker\.io/hwrdfarr/kenangin:sha-[0-9a-f]{40}(@sha256:[a-f0-9]{64})?$') { return 'release' }
    throw 'Image di luar daftar rilis Kenangin. Periksa secara manual.'
}
function Get-PreviousImage($before) {
    $rev = [int]$before.metadata.annotations.$revisionKey
    $sets = Invoke-Cluster get replicasets -l app=kenangin-app -o json | ConvertFrom-Json
    $prev = $sets.items | Where-Object {
        $_.metadata.ownerReferences.uid -contains $before.metadata.uid -and
        [int]$_.metadata.annotations.$revisionKey -lt $rev
    } | Sort-Object { [int]$_.metadata.annotations.$revisionKey } -Descending | Select-Object -First 1
    if (!$prev -or $prev.spec.template.spec.containers[0].name -ne 'kenangin') { throw 'Revisi sebelumnya tidak tersedia.' }
    return $prev.spec.template.spec.containers[0].image
}
function Set-Release($from, $image, $reason) {
    $track = Get-Track $image
    # A server-side compare-and-swap protects against changes after the readiness check.
    $patch = @(
        @{op='test'; path='/metadata/resourceVersion'; value=$from.metadata.resourceVersion}
        @{op='test'; path='/metadata/uid'; value=$from.metadata.uid}
        @{op='replace'; path='/spec/template/spec/containers/0/image'; value=$image}
        @{op='add'; path='/spec/template/metadata/labels/release-track'; value=$track}
        @{op='add'; path='/metadata/annotations/kubernetes.io~1change-cause'; value=$reason}
    )
    $file = [IO.Path]::GetTempFileName()
    try {
        [IO.File]::WriteAllText($file, (ConvertTo-Json -InputObject $patch -Depth 5 -Compress))
        return Invoke-Cluster patch $resource --type=json --patch-file $file -o json | ConvertFrom-Json
    } finally { Remove-Item -LiteralPath $file -Force }
}
function Test-Ownership($current, $receipt) {
    return ($current.metadata.uid -eq $receipt.metadata.uid -and
        $current.metadata.generation -eq $receipt.metadata.generation -and
        $current.metadata.annotations.'kubernetes.io/change-cause' -eq $receipt.metadata.annotations.'kubernetes.io/change-cause')
}
function Wait-Release($receipt, $image, $timeout) {
    $until = [DateTime]::UtcNow.AddSeconds($timeout)
    do {
        $state = Read-Deployment
        if (!(Test-Ownership $state $receipt)) { throw 'Deployment berubah di luar run ini. Hentikan tanpa menimpa versi lain.' }
        if ($state.status.observedGeneration -ge $receipt.metadata.generation) { break }
        Start-Sleep -Seconds 2
    } while ([DateTime]::UtcNow -lt $until)
    $rev = [int]$state.metadata.annotations.$revisionKey
    if (!$rev -or $state.status.observedGeneration -lt $receipt.metadata.generation) { throw 'Controller belum membaca revisi baru.' }
    $left = [Math]::Max(1, [int]($until - [DateTime]::UtcNow).TotalSeconds)
    & kubectl --context docker-desktop -n kenangin rollout status $resource "--revision=$rev" "--timeout=$($left)s" | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Rollout gagal atau melewati waktu tunggu.' }
    $d = Read-Deployment
    Assert-Ready $d
    if (!(Test-Ownership $d $receipt) -or $d.spec.template.spec.containers[0].image -ne $image) { throw 'Target rollout berubah.' }
    $expected = $known[$image]
    if ($image -match '@(sha256:[a-f0-9]{64})$') { $expected = $Matches[1] }
    $pods = Invoke-Cluster get pods -l app=kenangin-app -o json | ConvertFrom-Json
    $active = @($pods.items | Where-Object { !$_.metadata.deletionTimestamp })
    if ($active.Count -ne $d.spec.replicas) { throw 'Jumlah Pod aktif tidak sesuai.' }
    foreach ($pod in $active) {
        $status = $pod.status.containerStatuses[0]
        if (!$status.ready -or ($expected -and !$status.imageID.EndsWith($expected))) { throw 'Pod belum siap atau digest keliru.' }
    }
    $health = Invoke-RestMethod -Uri http://localhost:3000/api/health -TimeoutSec 8
    if ($health.data.status -ne 'ok' -or ($image -eq $v2 -and $health.data.release.feature -ne 'gift-vault') -or
        ($image -eq $v1 -and $health.data.release.feature -eq 'gift-vault')) { throw 'Health check atau fitur versi tidak cocok.' }
    "Revision $rev | Ready $($d.status.readyReplicas)/$($d.spec.replicas) | /api/health OK"
    "Image $image"
    if ($expected) { "Verified digest $expected" }
}
Invoke-KenanginLocked {
    if ((kubectl config current-context) -ne 'docker-desktop') { throw 'Pilih context docker-desktop terlebih dahulu.' }
    $before = Read-Deployment
    Assert-Ready $before
    $old = $before.spec.template.spec.containers[0].image
    $null = Get-Track $old
    if ($CheckOnly -and $Mode -eq 'deploy-latest') {
        "Plan $repository | sha-$Commit | digest dari publish-dockerhub"
        return
    }
    $image = switch ($Mode) {
        'deploy-v1-before' { $v1 }
        'deploy-v2-demo'   { $v2 }
        'rollback'         { Get-PreviousImage $before }
        'deploy-latest'    {
            if ($Digest -cnotmatch '^sha256:[0-9a-f]{64}$') { throw 'Digest hasil publish tidak valid.' }
            $repository + ':sha-' + $Commit + '@' + $Digest
        }
    }
    $track = Get-Track $image
    "Run $RunId | $Mode | docker-desktop/kenangin | kenangin-app"
    "Before r$($before.metadata.annotations.$revisionKey) $old"
    if ($CheckOnly) { "Plan $image"; return }
    $receipt = $null
    try {
        if ($old -eq $image -and $before.spec.template.metadata.labels.'release-track' -eq $track) {
            Wait-Release $before $image 60
        } else {
            $receipt = Set-Release $before $image "GitHub Actions $RunId $Mode"
            Wait-Release $receipt $image 180
        }
    } catch {
        if ($receipt) {
            $now = Read-Deployment
            if (Test-Ownership $now $receipt) {
                Write-Warning 'Verifikasi gagal. Mengembalikan image awal run ini.'
                $undo = Set-Release $now $old "Recovery GitHub Actions $RunId"
                Wait-Release $undo $old 120
            } else { Write-Warning 'Deployment berubah. Pemulihan otomatis dibatalkan.' }
        }
        throw
    }
    'ROLLOUT_OK'
}
