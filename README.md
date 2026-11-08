# KostKita

Aplikasi keuangan bersama untuk penghuni kost: transaksi multi-item, alokasi tanggung jawab, pembayaran oleh beberapa anggota, saldo, dan settlement terkonfirmasi.

## Pengembangan lokal

Gunakan Node.js 22 dan pnpm. Untuk instalasi baru, salin `.env.example` menjadi `.env`, lalu isi koneksi Supabase PostgreSQL dan konfigurasi Auth.js. Untuk database Neon yang sudah berisi data, ikuti [panduan migrasi ke Supabase](docs/DATABASE-MIGRATION.md) sebelum mengganti koneksi. `GEMINI_API_KEY` diperlukan untuk scan struk dan penyesuaian draft dengan AI.

```powershell
Copy-Item .env.example .env
pnpm install
pnpm db:generate
pnpm dev
```

`DATABASE_URL` memakai **Transaction pooler** Supabase pada port `6543`, dengan `pgbouncer=true`, `connection_limit=1`, `sslmode=require`, dan `schema=kostkita` untuk Prisma 6 yang digunakan proyek ini. `DIRECT_URL` memakai **Session pooler** pada port `5432` agar Prisma CLI dapat bekerja melalui IPv4. Salin hostname dan username persis dari **Connect** di dashboard Supabase; kedua URL harus menunjuk project dan schema yang sama. Password database dengan karakter khusus perlu di-URL-encode.

Prisma tetap mengakses database dari server, dan login tetap memakai Auth.js. Schema `kostkita` harus tetap berada di luar daftar **Exposed schemas** Supabase Data API. Jika Data API tidak digunakan oleh project lain, nonaktifkan melalui pengaturan Supabase. Aplikasi ini tidak memerlukan Supabase anon/publishable key atau service-role key. Detail koneksi mengikuti [panduan Prisma Supabase](https://supabase.com/docs/guides/database/prisma) dan [troubleshooting Prisma 6](https://supabase.com/docs/guides/database/prisma/prisma-troubleshooting).

Database harus memiliki skema terbaru dari `prisma/schema.prisma`. Fitur idempotensi, riwayat versi, dan lampiran memerlukan kolom `Transaction.version` serta tabel `MutationRequest`, `TransactionRevision`, dan `Attachment`. SQL additif untuk ditinjau tersedia di `prisma/feature-changes.sql`; tidak ada perubahan atau penghapusan data historis di dalamnya. Terapkan melalui workflow database development tim sebelum memakai fitur baru (`pnpm db:push` untuk database development yang sesuai). Database dari `.env` tidak disentuh oleh runner pengujian di bawah.

## Instalasi PWA (Android dan iOS)

KostKita menyediakan `/manifest.webmanifest` melalui `src/app/manifest.ts`, dengan identitas aplikasi yang stabil, cakupan `/`, dan tampilan `standalone`. Ikon PNG 192 dan 512 piksel, ikon maskable, serta Apple touch icon 180 piksel tersedia tanpa login di `/icons/`. Halaman dan API keuangan tetap memerlukan autentikasi.

- Android: buka situs melalui HTTPS di Chrome, lalu gunakan menu **Instal aplikasi** atau **Tambahkan ke layar utama**. Penawaran instalasi otomatis mengikuti keputusan browser, termasuk interaksi pengguna dan apakah aplikasi sudah terpasang.
- iOS: buka situs di Safari, pilih **Bagikan → Tambahkan ke Layar Utama**, lalu aktifkan **Buka sebagai App Web** jika tersedia.
- Pengujian lokal dapat memakai `localhost` atau `127.0.0.1`; alamat HTTP jaringan lokal seperti `http://192.168.x.x` bukan secure context untuk instalasi PWA. Gunakan HTTPS untuk pengujian pada ponsel.

Fitur ini menyediakan instalasi aplikasi; data dan mutasi keuangan tetap membutuhkan internet. Tidak ada service worker atau cache offline untuk halaman, API, sesi, dan lampiran privat. Chrome modern tidak mensyaratkan service worker untuk penawaran instalasi ([kriteria Chrome](https://web.dev/articles/install-criteria)).

Sumber ikon mengikuti logo huruf K aplikasi di `public/icons/kostkita.svg`. Setelah mengubahnya, jalankan `node scripts/generate-pwa-icons.mjs` untuk membuat ulang PNG memakai pemroses gambar bawaan Next.js. Simbol berada dalam area aman maskable.

`tests/e2e/pwa.spec.ts` memeriksa manifest dan dimensi ikon tanpa login, metadata Apple, parsing manifest dan kriteria instalasi Chromium, serta perlindungan rute privat pada desktop dan emulasi Android. Jalankan `pnpm build`, lalu `pnpm test:e2e pwa.spec.ts`. Pengujian ini belum menggantikan verifikasi pemasangan pada perangkat Android/iOS fisik.

## Pemeriksaan

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm test:postgres
pnpm exec prisma validate
pnpm build
pnpm test:e2e
```

`pnpm lint` memakai ESLint CLI dengan konfigurasi Next.js Core Web Vitals. TypeScript diperiksa dalam mode strict melalui `pnpm typecheck`.

## Arsitektur

- `src/app`: halaman Server Components dan API routes.
- `src/actions`: Server Actions, validasi input, dan orkestrasi mutasi.
- `src/schemas`: validasi Zod, termasuk batas integer IDR.
- `src/lib/financial-engine`: perhitungan murni dengan BigInt; pembayaran dan tanggung jawab dicatat terpisah.
- `src/lib/settlement-service.ts`: transisi settlement bersyarat beserta audit dalam satu transaksi database.
- `src/lib/active-household.ts`: resolusi household aktif dari keanggotaan yang terotorisasi.
- `src/lib/db-transaction.ts`: transaksi serializable dengan maksimal tiga percobaan pada konflik serialisasi.
- `src/lib/idempotency.ts`: reservasi permintaan dan mutasi finansial yang commit atau rollback bersama.
- `src/lib/transaction-service.ts`: validasi referensi, pratinjau saldo, dan penyimpanan revisi transaksi.
- `src/lib/monthly-report.ts`: agregasi pengeluaran bulanan dari snapshot database yang konsisten.

Setiap halaman keuangan dan ekspor CSV mengikuti pilihan **Rumah tangga aktif** di navigasi. Menu utama tetap tersedia pada layar mobile. Keanggotaan nonaktif hanya dapat dipulihkan oleh Admin.

## Pengujian dan batas verifikasi

Unit test mencakup split deterministik, alokasi personal/custom, beberapa pembayar, saldo, settlement parsial, status pending/rejected, void, rekonsiliasi nol, validasi nominal, dan provider login.

`tests/integration` memanggil Server Actions dan route ekspor yang asli dengan Prisma, sesi, dan cookie yang dimock. Pengujian mencakup akses lintas-household, admin terakhir, konflik serialisasi, referensi transaksi, pemilihan household, dan keputusan settlement bersamaan. Test ini tidak membuat koneksi atau mengubah data Supabase maupun database hosted lain.

`pnpm test:postgres` menjalankan PostgreSQL 17 asli secara lokal pada port 55432, dengan data di `test-results/postgres`. Runner menyiapkan skema pada database `kostkita_test`, menjalankan `tests/postgres`, lalu menghentikan server dengan bersih. Tidak ada reset, truncate, atau penghapusan data rumah tangga. Setiap test membuat fixture baru dengan identitas unik.

`pnpm test:e2e` membutuhkan hasil `pnpm build` terbaru. Runner memakai database lokal yang sama dan menjalankan aplikasi pada port 3100. Playwright memeriksa desktop dan mobile: input transaksi, lampiran, pratinjau dan edit saldo, versi lama, pelunasan anggota keluar, pergantian household, filter, laporan dan ekspor. Windows memakai Microsoft Edge jika tersedia; platform lain membutuhkan `pnpm exec playwright install chromium`. Screenshot dan trace tersimpan di `test-results/browser`, terpisah dari data PostgreSQL.

Untuk PostgreSQL yang sudah disediakan lokal atau CI, isi `TEST_DATABASE_URL` secara eksplisit. Runner menolak host selain localhost/127.0.0.1/postgres dan nama database selain `kostkita_test` atau `kostkita_test_*`. `DATABASE_URL` dan `DIRECT_URL` pada proses pengujian selalu diarahkan ke target ini. Gemini dinonaktifkan pada pengujian browser; parser AI diuji dengan respons contoh yang terkontrol.

Workflow `.github/workflows/tests.yml` menyiapkan PostgreSQL, unit test, pengujian database, build, serta Playwright. Workflow ini hanya menjalankan pemeriksaan dan tidak melakukan deployment.

## Alur transaksi dan anggota keluar

- Awal form transaksi menawarkan **Foto struk**, **Tulis cerita**, dan **Isi manual** dalam satu panel. Foto dipratinjau dahulu, lalu baru diunggah dan dibaca setelah pengguna menekan **Baca struk**. Mengganti rincian yang sudah terisi ditandai jelas; retry foto yang sama memakai lampiran yang sudah diunggah.
- Mode cerita memakai kolom beberapa baris dan contoh yang mengisi teks tanpa langsung mengirimnya. Enter membuat baris baru; Ctrl/Cmd+Enter memproses instruksi. Foto dan teks tetap ada saat berpindah mode. Form dikunci selama pemrosesan untuk menghindari perubahan tertimpa hasil yang datang belakangan.
- Bukti foto/PDF tanpa pembacaan otomatis tersedia melalui **Lampirkan bukti saja**. Ketika AI belum tersedia atau gagal, input tetap dipertahankan dan pengguna bisa melanjutkan secara manual. `tests/e2e/transaction-entry.spec.ts` memeriksa alur ini pada desktop dan mobile; pengujian browser memakai AI yang dinonaktifkan dan database lokal terisolasi.
- Form transaksi terdiri dari informasi pembelian, item dan tanggung jawab, pembayar, lampiran, serta pratinjau saldo. Pratinjau dihitung ulang di server sebelum tombol simpan tersedia.
- Hasil scan mempertahankan total tercetak. Jika berbeda dari jumlah item, pengguna harus memperbaiki rincian atau memberikan penjelasan yang ikut disimpan dalam audit.
- Edit hanya tersedia bagi pencatat atau Admin. Versi sebelumnya menyimpan rincian pembayaran dan alokasi secara utuh. Perubahan yang memakai versi lama ditolak agar tidak menimpa edit pengguna lain.
- Request simpan memiliki UUID yang dipertahankan pada retry. Permintaan yang sama tidak membuat transaksi atau settlement kedua; pemakaian kunci sama untuk data berbeda ditolak.
- Anggota keluar tetap memiliki identitas dan saldo historis. Halaman `/household/departures` membantu menyelesaikan saldo; Admin dapat mencatat transfer atas nama mereka. Transfer tetap perlu konfirmasi penerima atau Admin dan tidak mengaktifkan kembali keanggotaan.
- Lampiran PNG/JPG/WEBP/PDF maksimal 2 MB disimpan privat di PostgreSQL. Endpoint lampiran memeriksa keanggotaan sebelum mengirim konten. Melepas lampiran dari draft tidak menghapus berkas atau audit unggahan.
- Pencarian dan filter transaksi mencakup judul/item/catatan, tanggal, kategori, anggota, tipe split dan status, dengan 20 transaksi per halaman.
- Laporan bulanan memakai batas hari Asia/Jakarta dan hanya memasukkan transaksi aktif. Pembayaran belanja dipisahkan dari tanggung jawab; settlement tidak dihitung sebagai pengeluaran baru. Ekspor bulanan mengikuti filter dan household aktif yang sama.

PRD dan aturan ledger tersedia di `docs/PRD.md` dan `docs/BUSINESS-RULES.md`.
