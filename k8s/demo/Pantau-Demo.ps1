param([ValidateRange(10,1800)][int]$Detik=810,[string]$Log='',[string]$StopFile='', [switch]$Web)
$ErrorActionPreference='Stop'
if ((kubectl config current-context) -ne 'docker-desktop') { throw 'Gunakan docker-desktop.' }
if($Log -and (Test-Path -LiteralPath $Log)){throw 'Pilih nama log baru.'}
function Write-Sample([string]$Line) {
    if ($Log) { Add-Content -LiteralPath $Log -Value $Line -Encoding UTF8 }
    Write-Output $Line
}
$stream = $null
$history = [System.Collections.Generic.List[string]]::new()
if ($Web) {
    $outFile=Join-Path $PSScriptRoot 'pantau-sesi.js'
    try {
        $stream=[IO.File]::Open((Join-Path $PSScriptRoot 'pantau-sesi.lock'),[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::Write,[IO.FileShare]::None)
    } catch { throw 'Folder ini sudah dipakai untuk pemantauan atau tidak dapat ditulis. Cek tab A.' }
}
function Export-Session([string]$entry,[bool]$finished) {
    if(!$Web){return}
    if($entry){$history.Add($entry)}
    $p=[ordered]@{at=[DateTimeOffset]::Now.ToUnixTimeMilliseconds();finished=$finished;lines=$history;total=$count;failed=$fail}
    $json=ConvertTo-Json -InputObject $p -Depth 4 -Compress
    $tmp=$outFile+'.tmp'
    [IO.File]::WriteAllText($tmp,"window.kenanginDemo($json);",[Text.UTF8Encoding]::new($false))
    try {
        if ([IO.File]::Exists($outFile)) { [IO.File]::Replace($tmp,$outFile,[System.Management.Automation.Language.NullString]::Value) }
        else { [IO.File]::Move($tmp,$outFile) }
    } catch {
        # A short file lock should not end the kubectl session. The next poll retries.
        if (!$script:warnedWeb) { Write-Warning 'Tab web belum bisa diperbarui. Periksa waktu terakhir di layar.'; $script:warnedWeb=$true }
    }
}
try {
$sw=[Diagnostics.Stopwatch]::StartNew()
$count=0; $fail=0; $minReady=999; $next=0
Write-Sample "Jam lokal   CPU / target   HPA   Ready   V1   Baru   Lain   HTTP   Sampel   Gagal   Revisi"
do {
    $http=curl.exe -sS -o NUL --max-time 4 -w '%{http_code}' 'http://localhost:3000/login'
    $count++
    if ($http -ne '200'){ $fail++ }
    if ($sw.Elapsed.TotalSeconds -ge $next -or $http -ne '200'){
        $items=(kubectl --context docker-desktop --request-timeout=8s -n kenangin get hpa/kenangin-app-hpa deployment/kenangin-app -o json | ConvertFrom-Json).items
        if($LASTEXITCODE){throw 'Gagal membaca HPA dan deployment.'}
        $h=$items | Where-Object kind -eq HorizontalPodAutoscaler
        $d=$items | Where-Object kind -eq Deployment
        $pods=kubectl --context docker-desktop --request-timeout=8s -n kenangin get pods -l app=kenangin-app -o json | ConvertFrom-Json
        if($LASTEXITCODE){throw 'Gagal membaca Pod.'}
        $live=@($pods.items | Where-Object { !$_.metadata.deletionTimestamp })
        $ready=@($live | Where-Object {$_.status.containerStatuses[0].ready})
        $v1=@($ready | Where-Object {$_.spec.containers[0].image -like '*kenangin:sha-13078979d023cfe9d7ed2cd6898519bf29209e68*'}).Count
        $now=@($ready | Where-Object {$_.spec.containers[0].image -match '(^|/)hwrdfarr/kenangin:sha-[0-9a-f]{40}(@sha256:[a-f0-9]{64})?$'}).Count-$v1
        $minReady=[Math]::Min([int]$minReady,[int]$ready.Count)
        $avg=$h.status.currentMetrics[0].resource.current.averageUtilization
        if ($null -eq $avg) { $avg='--' }
        $target=$h.spec.metrics[0].resource.target.averageUtilization
        if ($http -eq '000') { $http='---' }
        $line="{0:HH:mm:ss}   {1,3}% / {2}%     {3,1}      {4}/{5}    {6,1}     {7,1}      {8,1}     {9}     {10,4}       {11,2}       {12}" -f (Get-Date),$avg,$target,$h.status.desiredReplicas,$ready.Count,$live.Count,$v1,$now,($ready.Count-$now-$v1),$http,$count,$fail,$d.metadata.annotations.'deployment.kubernetes.io/revision'
        Write-Sample $line
        Export-Session $line $false
        $next=$sw.Elapsed.TotalSeconds+1.65
    }
    if ($StopFile -and (Test-Path -LiteralPath $StopFile)){break}
    Start-Sleep -Milliseconds 480
} while ($sw.Elapsed.TotalSeconds -lt $Detik)
Write-Sample ("{0:HH:mm:ss} | Total {1} | HTTP 200 {2} | Gagal {3} | Minimal Ready {4} | Durasi {5:N1} detik" -f (Get-Date),$count,($count-$fail),$fail,$minReady,$sw.Elapsed.TotalSeconds)
if($fail){Write-Warning 'Ada permintaan tanpa HTTP 200. Cek hasil curl. --- menandai tidak ada kode HTTP.'}
} finally {
    if ($stream) {
        try { Export-Session '' $true }
        finally { $stream.Dispose() }
    }
}
