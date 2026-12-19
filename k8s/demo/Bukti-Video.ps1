param(
    [Parameter(Mandatory=$true)]
    [ValidateSet('Beban','HPA','Monitoring','Actions','Rilis','Versi','Rollback')]
    [string]$Bagian
)
$ErrorActionPreference='Stop'
$dir=Join-Path $PSScriptRoot 'Bukti'
if (!(Test-Path -LiteralPath (Join-Path $dir '02-pemantauan.txt'))) {
    $archive=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'bukti-latihan.js') -Raw -Encoding UTF8
    $data=($archive -replace '^window\.arsipKenangin=', '' -replace ';\s*$', '') | ConvertFrom-Json
    $data.outputs.$Bagian[2]
    return
}
function Read-DemoLog([string]$File) {
    Get-Content -LiteralPath (Join-Path $dir $File) -Encoding UTF8
}
function Show-LogRows([string]$File,[string]$Pattern) {
    Read-DemoLog $File | Where-Object {$_ -match $Pattern} | ForEach-Object {$_ -replace '^(\d\d:\d\d:\d\d)\.\d+ \| T\+[\d.]+s \| ', '$1  '}
}
switch ($Bagian) {
    'Beban' {
        Show-LogRows '03-beban.txt' 'Mulai load test|\[\s+(5|35|70)s\]|Selesai \('
    }
    'HPA' {
        Read-DemoLog '02-pemantauan.txt' | Where-Object {$_ -match '^(Jam|09:57:01|09:58:07|09:58:20|09:58:23|09:58:33|10:00:23|10:00:53|10:01:23)'}
    }
    'Monitoring' {
        Show-LogRows '05-monitoring.txt' ' up$|Grafana [569] |HTTP 404'
    }
    'Actions' {
        Import-Csv -LiteralPath (Join-Path $dir '15-durasi-job.csv') | Where-Object { $_.Tahap -eq 'Total job' } |
          Format-Table Run,Job,Status,'Mulai WIB','Selesai WIB',Detik -AutoSize | Out-String -Width 105 | ForEach-Object {$_.Trim()}
    }
    'Rilis' {
        Read-DemoLog '02-pemantauan.txt' | Where-Object {$_ -match '^(Jam|10:04:12|10:05:24|10:05:35|10:05:49)'}
        Show-LogRows '04-rilis.txt' 'Job terverifikasi|Revision 10 |Verified digest|ROLLOUT_OK'
    }
    'Versi' {
        foreach($f in @('01-versi-awal.txt','08-versi-baru.txt','11-akhir.txt')) {
            Show-LogRows $f '\| r\d+ \| image |GET /login |GET /api/health |GET /api/\.\.\./vault '
            ''
        }
    }
    'Rollback' {
        Read-DemoLog '02-pemantauan.txt' | Where-Object {$_ -match '^(Jam|10:07:45|10:07:58|10:08:05|10:08:19|10:08:31|10:09:28 \|)'}
        Show-LogRows '11-akhir.txt' 'GitHub Actions 5043(4812646|5662470)'
    }
}
