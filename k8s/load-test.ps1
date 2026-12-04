param(
    [string]$Url = "http://localhost:3000/login",
    [int]$Concurrency = 16,
    [int]$DurationSeconds = 60
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Net.Http

$handler = New-Object System.Net.Http.HttpClientHandler
$client = New-Object System.Net.Http.HttpClient($handler)
$client.Timeout = [TimeSpan]::FromSeconds(10)

Write-Host "Mulai load test ke $Url | Concurrency=$Concurrency | Duration=${DurationSeconds}s"

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$nextReport = 5.0
$total = 0
$ok200 = 0
$errors = 0

try {
    $tasks = New-Object 'System.Collections.Generic.List[System.Threading.Tasks.Task[System.Net.Http.HttpResponseMessage]]'
    for ($i = 0; $i -lt $Concurrency; $i++) {
        $tasks.Add($client.GetAsync($Url))
    }

    while ($tasks.Count -gt 0) {
        $taskArray = $tasks.ToArray()
        $idx = [System.Threading.Tasks.Task]::WaitAny($taskArray)
        $doneTask = $tasks[$idx]
        $tasks.RemoveAt($idx)

        $total++
        try {
            $resp = $doneTask.GetAwaiter().GetResult()
            if ([int]$resp.StatusCode -eq 200) {
                $ok200++
            }
            else {
                $errors++
            }
            $resp.Dispose()
        }
        catch {
            $errors++
        }

        if ($sw.Elapsed.TotalSeconds -lt $DurationSeconds) {
            $tasks.Add($client.GetAsync($Url))
        }

        if ($sw.Elapsed.TotalSeconds -ge $nextReport) {
            $elapsed = [Math]::Max(0.1, $sw.Elapsed.TotalSeconds)
            $rps = [Math]::Round($total / $elapsed, 1)
            Write-Host ("[{0,3:N0}s] Total={1} | HTTP200={2} | Errors={3} | RPS={4}" -f $elapsed, $total, $ok200, $errors, $rps)
            $nextReport += 5.0
        }
    }
}
finally {
    $sw.Stop()
    $client.Dispose()
    $handler.Dispose()
}

$finalSec = [Math]::Max(0.1, $sw.Elapsed.TotalSeconds)
$finalRps = [Math]::Round($total / $finalSec, 1)
Write-Host ("Selesai ({0:N1}s): Total={1} | HTTP200={2} | Errors={3} | Rata-rata RPS={4}" -f $finalSec, $total, $ok200, $errors, $finalRps)
