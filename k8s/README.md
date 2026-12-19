# Panduan Kubernetes Kenangin.id (Tahap 1 UAS DevOps)

Folder ini berisi manifest Kubernetes untuk menjalankan aplikasi **Kenangin.id** secara *multi-container* dan *high-availability* di cluster Docker Desktop Kubernetes:

- **Namespace:** `kenangin`
- **Backend / App (`kenangin-app`):** `3` replika `docker.io/hwrdfarr/kenangin:sha-13078979d023cfe9d7ed2cd6898519bf29209e68` (port internal `3000`, non-root UID `1000`, `ClusterIP`).
- **Reverse Proxy (`kenangin-proxy`):** `2` replika `public.ecr.aws/nginx/nginx@sha256:91fc9c3924b93f76adc9cd36a0bb93e53885ff8e97df10233caa45bb432789a5` (NGINX 1.27 Alpine `linux/amd64`, port internal `80`, diekspos melalui `Service` `LoadBalancer` ke `http://localhost:3000`).

---

## 1. Menjalankan (Apply) Semua Manifest

Jalankan perintah berikut dari folder `D:\uas devops\k8s` (tidak langsung meng-apply `02-secret.example.yaml` agar tidak menimpa environment dengan string kosong):

```powershell
kubectl apply -f 00-namespace.yaml
kubectl apply -f 01-configmap.yaml
kubectl apply -f 03-kenangin-deployment.yaml
kubectl apply -f 04-kenangin-service.yaml
kubectl apply -f 05-nginx-proxy.yaml
kubectl apply -f 06-pdb.yaml
kubectl apply -f 07-maintenance-cronjob.yaml
```

Tunggu hingga seluruh rollout selesai:

```powershell
kubectl rollout status deployment/kenangin-app -n kenangin --timeout=180s
kubectl rollout status deployment/kenangin-proxy -n kenangin --timeout=120s
```

---

## 2. Memeriksa Status Cluster, Pod, dan Service

```powershell
kubectl get all,endpoints -n kenangin -o wide
```

Uji akses HTTP melalui NGINX proxy (`http://localhost:3000`):

```powershell
curl.exe -sI http://localhost:3000/nginx-health
curl.exe -sI http://localhost:3000/login
```

---

## 3. Memuat Secret Asli dari `.env.local` (Opsional / Saat Fitur Cloud Dipakai)

Setelah menyalin `.env.local` milik kelompok ke folder kerja (file `.env.local` diabaikan oleh `.gitignore`), jalankan `apply-secret.ps1` agar tanda kutip luar (seperti pada `FIREBASE_PRIVATE_KEY="..."` karena `kubectl --from-env-file` tidak otomatis menghapus kutip) dibersihkan sebelum masuk ke Kubernetes Secret, lalu restart Deployment `kenangin-app`:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\apply-secret.ps1
kubectl rollout restart deployment/kenangin-app -n kenangin
kubectl rollout status deployment/kenangin-app -n kenangin
```

---

## 4. Demo Self-Healing & Rolling Update

### Demo Self-Healing
Hapus salah satu Pod `kenangin-app` lalu lihat Kubernetes otomatis membuat penggantinya agar jumlah tetap 3:

```powershell
kubectl get pods -n kenangin
kubectl delete pod <NAMA_POD_KENANGIN_APP> -n kenangin
kubectl get pods -n kenangin -w
```

### Demo Rolling Update (Zero Downtime)
Ubah image ke tag baru dan pantau rollout bertahap (`maxSurge: 1`, `maxUnavailable: 0`):

```powershell
kubectl set image deployment/kenangin-app kenangin=docker.io/hwrdfarr/kenangin:<TAG_BARU> -n kenangin
kubectl rollout status deployment/kenangin-app -n kenangin
```

Untuk melihat riwayat revisi dan rollback ke versi sebelumnya (`BEFORE`):

```powershell
kubectl rollout history deployment/kenangin-app -n kenangin
kubectl rollout undo deployment/kenangin-app -n kenangin
```

---

## 5. Logging, Events, dan CronJob Maintenance

### Log Terstruktur (JSON) & Filtering Real-Time
`kenangin-proxy` (NGINX) mencetak log akses JSON (`info` untuk 2xx/3xx, `warn` untuk 4xx, `error` untuk 5xx):

```powershell
# Pantau seluruh request masuk secara real-time
kubectl logs -l app=kenangin-proxy -n kenangin --tail=20 -f

# Filter hanya error atau warning
kubectl logs -l app=kenangin-proxy -n kenangin --tail=50 | Select-String '"level":"warn"|"level":"error"'

# Pantau log aplikasi Next.js di semua replika Pod
kubectl logs -l app=kenangin-app -n kenangin --tail=20 -f
```

### Kubernetes Events (Lifecycle Pod, Rolling Update, Self-Healing)
```powershell
kubectl get events -n kenangin --sort-by=.lastTimestamp
kubectl get events -n kenangin --field-selector type=Warning
```

### Menjalankan CronJob Maintenance Secara Manual (DRY RUN)
```powershell
kubectl create job --from=cronjob/kenangin-maintenance kenangin-maintenance-manual -n kenangin
kubectl wait --for=condition=complete job/kenangin-maintenance-manual -n kenangin --timeout=90s
kubectl logs job/kenangin-maintenance-manual -n kenangin
kubectl delete job kenangin-maintenance-manual -n kenangin
```

---

## 6. Tahap 2: Horizontal Pod Autoscaler (HPA) & Uji Beban

### Memasang `metrics-server` (Lokal Docker Desktop)
```powershell
kubectl apply -f metrics-server-local.yaml
kubectl rollout status deployment/metrics-server -n kube-system --timeout=120s
kubectl top nodes
kubectl top pods -n kenangin
```

### Mengaktifkan HPA (`kenangin-app-hpa`)
Target CPU rata-rata `50%`, minimum `3` Pod, maksimum `6` Pod (`stabilizationWindowSeconds` scale-down `60s`):

```powershell
kubectl apply -f 08-hpa.yaml
kubectl get hpa -n kenangin
```

### Demo Uji Beban (*Auto-Scaling* Saat Traffic Ramai)
Buka 2 terminal terpisah untuk memantau:
```powershell
# Terminal 1: pantau HPA secara real-time
kubectl get hpa -n kenangin -w

# Terminal 2: pantau jumlah Pod naik & turun otomatis
kubectl get pods -n kenangin -w
```

Di Terminal 3, jalankan script uji beban ke `/login`:
```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\load-test.ps1 -Concurrency 20 -DurationSeconds 70
```

Lihat riwayat scaling HPA:
```powershell
kubectl describe hpa kenangin-app-hpa -n kenangin
```

---

## 7. Tahap 4: Monitoring Tool (Prometheus + Grafana + Loki)

### Memasang Stack Monitoring di Namespace `monitoring`
```powershell
kubectl apply -f monitoring
kubectl rollout status deployment/kube-state-metrics -n monitoring --timeout=120s
kubectl rollout status deployment/prometheus -n monitoring --timeout=120s
kubectl rollout status deployment/loki -n monitoring --timeout=120s
kubectl rollout status daemonset/promtail -n monitoring --timeout=120s
kubectl rollout status deployment/grafana -n monitoring --timeout=120s
```

### Akses Dashboard di Browser
- **Grafana Dashboard:** http://localhost:3001 *(langsung menampilkan dashboard **Kenangin.id — Kubernetes & HPA Monitoring** tanpa login; tersedia dropdown filter `App` dan `Level` [`info`/`warn`/`error`] untuk panel **Live Container Logs**; login admin opsional: `admin` / `kenangin123`)*
- **Prometheus UI:** http://localhost:9090

### Menghapus Stack Monitoring
```powershell
kubectl delete namespace monitoring
```

---

## 8. Tahap 3: CI/CD Self-Hosted Runner & Template Demo Berulang

Pipeline `.github/workflows/ci.yml` terhubung ke job **`deploy-k8s`** (`runs-on: [self-hosted, windows]`) untuk melakukan `RollingUpdate` zero-downtime ke Kubernetes dan auto-rollback apabila `rollout status` gagal.

- **Panduan setup Self-Hosted Runner:** [`setup-self-hosted-runner.md`](./setup-self-hosted-runner.md)
- **Template Pod/Deployment yang dapat diulang kapan saja:**
  - [`templates/03-kenangin-v1-before.yaml`](./templates/03-kenangin-v1-before.yaml) (baseline `v1 BEFORE` sebelum fitur Gift Vault)
  - [`templates/03-kenangin-v2-after.yaml`](./templates/03-kenangin-v2-after.yaml) (rilis `v2 AFTER` dengan fitur Gift Vault)
- **Skrip demo & reset satu perintah (`k8s/demo-rollout.ps1`):**

```powershell
# Cek status image aktif, daftar Pod, rollout history, dan /api/health
.\demo-rollout.ps1 -Action status

# Kembalikan Pod ke kondisi awal (v1 BEFORE) sebelum mulai demo
.\demo-rollout.ps1 -Action reset-before

# Jalankan Rolling Update zero-downtime ke template v2 AFTER (Gift Vault)
.\demo-rollout.ps1 -Action rolling-update

# Rollback instan kembali ke revisi sebelumnya
.\demo-rollout.ps1 -Action rollback
```

---

## 9. Membersihkan Deployment

```powershell
kubectl delete namespace kenangin
```
