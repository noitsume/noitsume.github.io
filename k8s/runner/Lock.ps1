# Share one Windows lock with the manual demo scripts, even across sessions.
function Invoke-KenanginLocked {
    param([Parameter(Mandatory)][scriptblock]$ActionBlock)
    $gate = [System.Threading.Mutex]::new($false, 'Global\Kenangin-DockerDesktop-kenangin-app')
    $owned = $false
    try {
        try { $owned = $gate.WaitOne(0) }
        catch [System.Threading.AbandonedMutexException] { $owned = $true }
        if (-not $owned) { throw 'KENANGIN_BUSY - Laptop ini sedang melakukan rollout. Coba lagi setelah selesai.' }
        & $ActionBlock
    } finally {
        if ($owned) { $gate.ReleaseMutex() }
        $gate.Dispose()
    }
}
