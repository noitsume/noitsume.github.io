# Panduan Setup GitHub Self-Hosted Runner (Windows) & Demo Rolling Update Berulang

Dokumen ini menjelaskan cara menghubungkan pipeline **GitHub Actions (`.github/workflows/ci.yml`)** langsung ke cluster **Docker Desktop Kubernetes** lokal memakai **GitHub Self-Hosted Runner** (Opsi A), serta cara mengulang demo **`BEFORE -> Rolling Update -> AFTER -> Rollback`** kapan saja tanpa perlu membuat kode baru lagi.

---

## 1. Prasyarat di Laptop Demo

1. **Docker Desktop** berjalan dan fitur **Kubernetes** aktif (`kubectl get nodes` menampilkan `desktop-control-plane Ready`).
2. Manifest inti `k8s/` sudah aktif (`2/2 kenangin-proxy` dan `3/3 kenangin-app` `Running`).
3. Di repository GitHub `noitsume/noitsume.github.io` (**Settings -> Secrets and variables -> Actions**):
   - Secret: `DOCKERHUB_TOKEN`
   - Variables: `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`.

---

## 2. Mendaftarkan Windows Self-Hosted Runner (Sekali Saja)

1. Buka repository GitHub di browser -> **Settings -> Actions -> Runners -> New self-hosted runner**.
2. Pilih **Runner image: Windows** dan **Architecture: x64**.
3. Buat folder terpisah di luar repository (misal `C:\actions-runner`), lalu jalankan perintah download & ekstrak dari halaman GitHub tersebut di PowerShell:
   ```powershell
   mkdir C:\actions-runner
   cd C:\actions-runner
   # Jalankan Invoke-WebRequest & Expand-Archive sesuai versi terbaru di halaman GitHub
   ```
4. Jalankan konfigurasi dengan token sementara dari halaman GitHub:
   ```powershell
   .\config.cmd --url https://github.com/noitsume/noitsume.github.io --token <TOKEN_DARI_GITHUB>
   ```
   - Saat ditanya **runner group**: tekan Enter (`Default`).
   - Saat ditanya **runner name**: isi nama bebas (mis. `laptop-k8s`).
   - Saat ditanya **additional labels**: tekan Enter (label bawaan `self-hosted, Windows, X64` sudah cocok dengan `runs-on: [self-hosted, windows]`).
   - Saat ditanya **run runner as service**: pilih `N` jika ingin menyalakannya manual saat demo (`.\run.cmd`), atau `Y` jika ingin selalu aktif di background.
5. Menyalakan runner sebelum demo/push:
   ```powershell
   cd C:\actions-runner
   .\run.cmd
   ```
   Pastikan muncul pesan **`Listening for Jobs`**.

---

## 3. Alur Demo CI/CD & Reset Template Pod Berulang

### A. Cara Mengembalikan Cluster ke Awal (`v1 BEFORE`) Sebelum Demo
Kapan pun sebelum mulai rekaman atau setelah selesai uji coba, jalankan dari folder `k8s/`:
```powershell
.\demo-rollout.ps1 -Action reset-before
```
Perintah di atas menerapkan template [`templates/03-kenangin-v1-before.yaml`](./templates/03-kenangin-v1-before.yaml) (`sha-1307897`, sebelum fitur Gift Vault).

### B. Cara Memicu Rolling Update `v1 -> v2 (Gift Vault)` Lewat CI/CD GitHub Actions
1. **Via `git push origin main` (saat push perubahan kode pertama kali):**
   Pipeline `.github/workflows/ci.yml` otomatis menjalankan:
   - `check-and-build`: ESLint, unit test (`npm test` termasuk `tests/vault.test.cjs`), TypeScript typecheck, Docker build & startup healthcheck.
   - `publish-dockerhub`: Build production image & push tag `sha-$GITHUB_SHA` dan `latest` ke Docker Hub.
   - `deploy-k8s` (jalan di Self-Hosted Runner laptop): Menjalankan `kubectl set image` + `kubectl rollout status` tanpa downtime (dan otomatis `kubectl rollout undo` bila rollout gagal).
2. **Via GitHub Actions tab -> `Run workflow` (untuk demo ulang tanpa ubah kode):**
   - Pilih **`deploy-latest`**: Build ulang + push + Rolling Update ke Kubernetes.
   - Pilih **`deploy-v1-before`**: Mengembalikan Pod ke baseline `v1` sebelum demo langsung dari GitHub Actions.
   - Pilih **`rollback`**: Menjalankan `kubectl rollout undo` langsung dari GitHub Actions.

### C. Cara Uji Cepat Lokal Tanpa Menunggu Build Cloud
Setelah image `v2` sudah ada di Docker Hub atau lokal:
```powershell
.\demo-rollout.ps1 -Action status          # cek image & Pod aktif + /api/health
.\demo-rollout.ps1 -Action reset-before    # balik ke v1 (sebelum Gift Vault)
.\demo-rollout.ps1 -Action rolling-update  # Rolling Update ke v2 (Gift Vault)
.\demo-rollout.ps1 -Action rollback        # Rollback instan ke revisi sebelumnya
```
