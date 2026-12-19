$ErrorActionPreference='Stop'
if((kubectl config current-context) -ne 'docker-desktop'){throw 'Pilih context docker-desktop.'}
$d=kubectl --context docker-desktop -n kenangin get deployment kenangin-app -o json | ConvertFrom-Json
if ($LASTEXITCODE -or !$d.metadata.uid){throw 'Deployment tidak ditemukan.'}
$health=(Invoke-RestMethod -Uri http://localhost:3000/api/health -TimeoutSec 6).data
$login=curl.exe -sS --max-time 6 -o NUL -w '%{http_code}' http://localhost:3000/login
$vault=curl.exe -sS --max-time 6 -o NUL -w '%{http_code}' http://localhost:3000/api/rooms/demo-lokal/vault
$feature=if($health.release.feature){$health.release.feature}else{'(belum ada)'}
$im=$d.spec.template.spec.containers[0].image
$ver=if($im -match 'sha-([0-9a-f]{7})'){$Matches[1]}else{$im}
$stamp=Get-Date -Format HH:mm:ss
"$stamp | r$($d.metadata.annotations.'deployment.kubernetes.io/revision') | image $ver | Ready $($d.status.readyReplicas)/$($d.spec.replicas)"
"GET /login           HTTP $login"
"GET /api/health      $($health.status) | fitur $feature"
"GET /api/.../vault   HTTP $vault tanpa sesi"
if ($login -ne '200' -or $health.status -ne 'ok'){throw 'Periksa aplikasi sebelum lanjut.'}
if ($d.status.updatedReplicas -ne $d.spec.replicas -or $d.status.readyReplicas -ne $d.spec.replicas -or $d.status.availableReplicas -ne $d.spec.replicas -or $d.status.observedGeneration -lt $d.metadata.generation){
    Write-Warning 'Transisi masih berlangsung. Ulangi setelah Pod siap.'
} elseif ($feature -eq 'gift-vault' -and $vault -eq '401') {
    'Gift Vault terdeteksi. Endpoint meminta autentikasi.'
} elseif ($feature -eq '(belum ada)' -and $vault -eq '404' -and $ver -eq '1307897'){
    'Versi awal terkonfirmasi. Endpoint Vault belum ada.'
} else {
    Write-Warning 'Hasil berbeda dari dua kondisi demo. Cek kembali Pod dan endpoint.'
}
