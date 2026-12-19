# Demo Kubernetes Kenangin.id

Buka PowerShell di folder utama proyek. Gunakan konteks docker-desktop milik laptop demo. Cluster dan pemantauan harus sudah berjalan. Berkas HTML dapat dibuka langsung di browser tanpa layanan web tambahan.

## Pertama kali membuka demo

1. Buka `k8s/demo/Peta-Kenangin.html` untuk memeriksa susunan container, alur permintaan, kueri CPU, dan urutan rilis.
2. Di terminal A jalankan `& .\k8s\demo\Pantau-Demo.ps1 -Detik 900 -Web`. Buka `k8s/demo/Pantau-Kenangin.html`. Tunggu status Langsung dan periksa jam sampelnya. Hentikan dengan Ctrl+C sesudah demo. Jangan jalankan dua pemantau web dari folder yang sama.
3. Tunjukkan Grafana di http://localhost:3001 sebelum uji beban. Gunakan 15 menit terakhir, lalu bandingkan CPU per Pod pada panel 6 dengan replika pada panel 5.
4. Di B jalankan `.\k8s\load-test.ps1 -Url http://localhost:3000/login -Concurrency 20 -DurationSeconds 70` sekali jika ingin menguji kenaikan dan penurunan Pod pada cluster lokal.
5. Pada halaman pantau, cocokkan HPA dengan Ready di tabel. Selama rilis, pilih **Rilis dan rollback** untuk membandingkan versi yang siap dengan hasil login. `& .\k8s\demo\Cek-Versi.ps1` memeriksa versi dan akses Gift Vault tanpa sesi.
6. Gunakan panduan runner kelompok untuk rilis dan rollback. Halaman ini hanya menampilkan data dan tidak memicu perubahan versi.

## Cara membaca hasil

- HPA adalah target replika. Ready menunjukkan Pod siap dibanding Pod aktif. CPU dihitung terhadap request. Panel CPU di Grafana menggunakan milicore.
- V1 memakai tag SHA 1307897. Baru mencakup Pod siap dengan tag SHA lain. Lain mencakup image tanpa tag SHA yang dikenali skrip.
- Nilai HTTP kosong atau --- menandakan tidak ada kode HTTP. Gagal mencakup sampel login yang tidak menghasilkan HTTP 200 dalam empat detik.
- File lokal pantau-sesi.js hanya memuat angka, waktu dan baris sampel dari pemantau. File ini diperbarui selama sesi dan tidak masuk Git. Muat ulang halaman jika perlu. Saat sesi berhenti, label berubah menjadi Sesi selesai atau Data tertunda.
- Tombol Arsip HPA, Arsip rilis, dan Bukti perintah menunjukkan pengujian 19 Desember 2026 di laptop Kevin. Perintah `& .\k8s\demo\Bukti-Video.ps1 -Bagian HPA` membaca kembali cuplikan. Pilihan lain tersedia untuk Beban, Monitoring, Actions, Rilis, Versi dan Rollback.
- Dalam paket latihan, file berada di sebelah Demo-Kenangin.html. Gunakan variabel $demo dari bagian Persiapan. Skrip Bukti-Video.ps1 membaca file di subfolder Bukti bila disertakan, lalu memakai salinan keluaran di bukti-latihan.js bila folder itu tidak tersedia.
