# Demo CI/CD Kenangin di dua laptop

Di [GitHub Actions](https://github.com/noitsume/noitsume.github.io/actions/workflows/ci.yml), pilih **Kenangin - CI/CD Kubernetes**, lalu **Run workflow** dan branch `main`. Periksa kedua pilihan sebelum menjalankan.

| Target | Job yang dibuat | Runner |
| --- | --- | --- |
| Kevin | deploy-k8s (Kevin) | Linux sekali pakai, khusus ID run dan percobaan ini |
| Howard | deploy-k8s (Howard) | Windows dengan label tambahan `kenangin-howard` |
| Both | Kedua job, berjalan independen | Masing-masing terhubung ke cluster lokalnya sendiri |

| Mode | Hasil |
| --- | --- |
| `deploy-v2-demo` | Rolling update ke Gift Vault dari image yang dipublikasikan di run #20, SHA `65375a4`. |
| `deploy-v1-before` | Kembali ke kondisi sebelum Gift Vault, SHA `1307897`. |
| `rollback` | Kembalikan image aplikasi dari revisi ReplicaSet sebelumnya milik Deployment yang sama. Tidak memulihkan database atau mengubah Secret. |
| `deploy-latest` | Jalankan tes, build dan publikasi untuk commit main, lalu gunakan digest hasil publikasi yang sama pada semua target. |

Dua mode demo memeriksa digest tiap Pod terhadap image yang sudah diuji. Kedua job build sengaja dilewati pada demo dan rollback. Untuk menunjukkan ketiga tahap dalam satu run pilih `deploy-latest`.

## Kevin

Prasyarat di Windows adalah Docker Desktop Linux, cluster `docker-desktop` dengan aplikasi Kenangin dan proxy yang sudah siap, kubectl, Git Credential Manager dengan akun pemilik yang sudah masuk dan Python 3.11+. Buka PowerShell di folder utama repo. Sinkronkan main dengan `git pull --ff-only` setelah memeriksa perubahan lokal.

Untuk membuat **satu run baru** dan menjalankannya di laptop Kevin cukup ketik satu perintah berikut. Tunggu sampai muncul tautan job dan `success`. Jalankan baris selanjutnya ketika ingin melakukan rollback.

```powershell
python -B k8s/runner/kevin.py deploy-v2-demo
python -B k8s/runner/kevin.py rollback
```

Kalau sudah menekan **Run workflow** di web dengan target Kevin atau Both, hubungkan runner ke run yang sudah ada. Ganti 123456789 dengan angka setelah `/actions/runs/` pada URL, sesuaikan modenya. Tanpa `--run-id`, perintah membuat run baru khusus Kevin.

```powershell
python -B k8s/runner/kevin.py deploy-v2-demo --run-id 123456789
```

Gunakan `python -B k8s/runner/kevin.py deploy-v2-demo --check` untuk memeriksa prasyarat tanpa dispatch. Selama rekaman, pantau `kubectl --context docker-desktop -n kenangin get pods -l app=kenangin-app -w` dari terminal lain. Cek fitur dengan `(Invoke-RestMethod http://localhost:3000/api/health).data.release`.

Launcher hanya menerima run manual dari workflow di main pada commit lokal yang sama. Akses pemilik dipakai pada host untuk API GitHub. Jangan bagikan token atau berkas konfigurasi runner. Paket resmi yang diverifikasi SHA-256 disimpan di `~/.cache/kenangin-runner`. Sesuaikan versi beserta checksum di launcher ketika GitHub memperbarui persyaratan runner.

Runner dijalankan tanpa root di container dengan filesystem hanya baca dan ruang kerja sementara di RAM. Tidak ada mount profil, workspace, Docker socket atau kubeconfig. Runner tetap membutuhkan koneksi jaringan keluar. Job mengirim permintaan rilis, lalu menunggu hasilnya. Launcher memeriksa ID run, percobaan, job, runner, SHA dan mode melalui GitHub, lalu menjalankan skrip PowerShell tetap di host. Kubernetes hanya diakses melalui konteks lokal. GitHub melepas pendaftaran setelah satu job. Kondisi normal saat tidak ada demo adalah tidak ada runner Kevin yang aktif.

## Howard

Kalau runner Windows sudah ada, pertahankan nama dan registrasinya. Pemilik repo cukup menambahkan label `kenangin-howard` di **Settings → Actions → Runners** pada runner tersebut. Label standar `self-hosted` dan `Windows` harus tetap ada. Hanya Howard yang menyalakan runner di laptopnya. Kalau runner belum didaftarkan, ikuti [panduan GitHub](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/add-runners) dari lingkungan Windows khusus demo. Karena repo publik, hindari memasang runner persisten di akun Windows pribadi. Batasi akses ke cluster latihan dan aktifkan hanya saat dibutuhkan.

Sebelum menyalakan runner Windows, tinjau antrean lama dengan label generik `self-hosted, windows` yang mungkin masih bisa diterima olehnya. Pastikan `kubectl config current-context` menunjukkan `docker-desktop`, minimal dua replika, strategi RollingUpdate dengan maxUnavailable 0, dan akses ke http://localhost:3000/api/health. Job Howard mengunduh skrip rilis dari main dan memakai kubectl miliknya sendiri. Tidak perlu menjalankan launcher Kevin.

## Saat dua orang menjalankan demo

- GitHub mengantrekan rilis per laptop dengan `queue: max`. Kevin dan Howard bisa berjalan bersamaan. Job dari Both memakai antrean yang sama dengan job tunggal untuk tujuan itu. Kegagalan satu target tidak membatalkan target lain. Jika Howard offline, bagian Howard menunggu dan keseluruhan run belum selesai.
- Publikasi Docker Hub memakai antrean bersama. Pada push kode aplikasi, CI tetap menguji dan menerbitkan image. Hanya push yang masih berada di ujung main yang memperbarui tag latest. Deployment ke laptop dipilih manual. Jika disepakati, variabel repo `KENANGIN_AUTO_TARGET=Howard` mengaktifkan deploy otomatis ke runner Howard pada push main.
- Skrip rilis dan `k8s/demo-rollout.ps1` berbagi mutex Windows. Saat kunci sedang dipakai, skrip kedua berhenti dengan `KENANGIN_BUSY`. Setelah itu skrip memeriksa kesiapan, mengubah image dan label dengan syarat resourceVersion masih sama, lalu memverifikasi revisi, Pod dan kesehatan HTTP. Jika gagal, pemulihan otomatis hanya berjalan selama UID, generasi dan identitas rilis masih cocok.
- Perintah kubectl langsung tidak mengikuti mutex. Hindari mengubah Deployment secara manual saat demo. HPA tetap aktif. Jika generasi berubah selama rilis, periksa `kubectl -n kenangin rollout history deployment/kenangin-app` dan kondisi Pod sebelum mengulangi.
- Dua cluster tetap menggunakan layanan data cloud yang sama. Gunakan Room uji yang berbeda untuk demo tulis bersamaan.
