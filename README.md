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

`DATABASE_URL` memakai **Transaction pooler** Supabase pada port `6543`, dengan `pgbouncer=true`, `connection_limit=1`, `connect_timeout=30`, `sslmode=require`, dan `schema=kostkita` untuk Prisma 6 yang digunakan proyek ini. `DIRECT_URL` memakai **Session pooler** pada port `5432` agar Prisma CLI dapat bekerja melalui IPv4, juga dengan `connect_timeout=30`. Salin hostname dan username persis dari **Connect** di dashboard Supabase; kedua URL harus menunjuk project dan schema yang sama. Password database dengan karakter khusus perlu di-URL-encode.

Format runtime Transaction pooler di atas ditujukan untuk Vercel/serverless. Untuk server lokal yang berjalan terus (`pnpm dev` atau `pnpm start`), `.env` lokal menggunakan **Session pooler** port `5432` dengan `connection_limit=5` dan tanpa `pgbouncer=true`. Host, project, password, SSL, schema, dan timeout tetap sama. Mode ini mempertahankan prepared statements dan menyediakan beberapa koneksi untuk query yang independen. Jangan menyalin konfigurasi Session pooler lokal ke Vercel secara otomatis. Pilih pool sesuai [jenis lingkungan pada dokumentasi Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres).

Timeout koneksi 30 detik memberi waktu tambahan saat koneksi awal Supabase lambat. Pada development, singleton Prisma menggunakan URL koneksi sebagai penanda cache; hot reload setelah perubahan `.env` mengganti client yang masih memakai URL lama. Error jaringan yang melewati timeout tetap dilaporkan, tanpa mengulang mutasi keuangan secara otomatis.

Prisma tetap mengakses database dari server, dan login tetap memakai Auth.js. Schema `kostkita` harus tetap berada di luar daftar **Exposed schemas** Supabase Data API. Jika Data API tidak digunakan oleh project lain, nonaktifkan melalui pengaturan Supabase. Aplikasi ini tidak memerlukan Supabase anon/publishable key atau service-role key. Detail koneksi mengikuti [panduan Prisma Supabase](https://supabase.com/docs/guides/database/prisma) dan [troubleshooting Prisma 6](https://supabase.com/docs/guides/database/prisma/prisma-troubleshooting).

Database harus memiliki skema terbaru dari `prisma/schema.prisma`. Fitur idempotensi, riwayat versi, dan lampiran memerlukan kolom `Transaction.version` serta tabel `MutationRequest`, `TransactionRevision`, dan `Attachment`. SQL additif untuk ditinjau tersedia di `prisma/feature-changes.sql`; tidak ada perubahan atau penghapusan data historis di dalamnya. Terapkan melalui workflow database development tim sebelum memakai fitur baru (`pnpm db:push` untuk database development yang sesuai). Database dari `.env` tidak disentuh oleh runner pengujian di bawah.

## Menjalankan produksi lokal

Hentikan server `pnpm dev` maupun `pnpm start` dengan **Ctrl+C** terlebih dahulu, lalu buat build produksi sebelum menjalankan `start`:

```powershell
pnpm build
pnpm start
```

`pnpm start` menjalankan hasil build yang sudah ada di `.next`; perintah ini tidak membuat build. Untuk mengembangkan aplikasi dengan hot reload, gunakan `pnpm dev`. Jalankan build ulang setelah perubahan kode atau setelah `.next` dipakai oleh mode development. Hindari menjalankan `dev` dan `build` bersamaan karena keduanya memakai folder output yang sama. Lihat [penjelasan Next.js tentang production build](https://nextjs.org/docs/messages/production-start-no-build-id).

Pada Windows, server yang masih berjalan dapat mengunci `query_engine-windows.dll.node`. Jika build gagal saat `prisma generate` dengan `EPERM: operation not permitted, rename`, hentikan proses KostKita yang masih aktif sebelum menjalankan `pnpm build` ulang. Setelah selesai memakai server produksi, hentikan dengan Ctrl+C sebelum build berikutnya.

## Instalasi PWA (Android dan iOS)

KostKita menyediakan `/manifest.webmanifest` melalui `src/app/manifest.ts`, dengan identitas aplikasi yang stabil, cakupan `/`, dan tampilan `standalone`. Ikon PNG 192 dan 512 piksel, ikon maskable, serta Apple touch icon 180 piksel tersedia tanpa login di `/icons/`. Halaman dan API keuangan tetap memerlukan autentikasi.

- Android: buka situs melalui HTTPS di Chrome, lalu gunakan menu **Instal aplikasi** atau **Tambahkan ke layar utama**. Penawaran instalasi otomatis mengikuti keputusan browser, termasuk interaksi pengguna dan apakah aplikasi sudah terpasang.
- iOS: buka situs di Safari, pilih **Bagikan → Tambahkan ke Layar Utama**, lalu aktifkan **Buka sebagai App Web** jika tersedia.
- Pengujian lokal dapat memakai `localhost` atau `127.0.0.1`; alamat HTTP jaringan lokal seperti `http://192.168.x.x` bukan secure context untuk instalasi PWA. Gunakan HTTPS untuk pengujian pada ponsel.

Service worker `/sw.js` aktif pada build produksi dan menyimpan ikon, aset statis Next.js, serta halaman `/offline.html`. Ketika koneksi putus, navigasi menampilkan halaman offline tanpa menampilkan saldo lama. Halaman keuangan, respons RSC, API, sesi, lampiran privat, dan mutasi tetap membutuhkan internet serta tidak disimpan di Cache Storage. Middleware hanya membuka URL aset PWA yang spesifik; halaman dan API keuangan tetap memerlukan autentikasi.

Ikon aplikasi menggunakan logo K di `public/icons/icon.svg`, PNG `icon-192x192.png` dan `icon-512x512.png`, ikon maskable tersendiri, serta Apple touch icon 180 piksel. Manifest juga menyediakan pintasan untuk transaksi baru, saldo, dan daftar transaksi. Metadata viewport tetap mengizinkan zoom.

`tests/e2e/pwa.spec.ts` memeriksa manifest dan dimensi ikon tanpa login, metadata Apple, parsing manifest dan kriteria instalasi Chromium, perlindungan rute privat, serta fallback offline dan ketiadaan data keuangan di cache pada desktop/emulasi Android. Service worker diizinkan pada tes PWA; tes lainnya memblokir service worker agar penahanan request navigasi tetap dapat dikontrol, sesuai [panduan Playwright](https://playwright.dev/docs/service-workers#how-to-disable-service-workers). Jalankan `pnpm build`, lalu `pnpm test:e2e pwa.spec.ts`. Pengujian ini belum menggantikan verifikasi pemasangan pada perangkat Android/iOS fisik.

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
- `src/lib/dashboard-service.ts`: ringkasan dashboard, feed transaksi, dan agregasi split dengan query yang independen.

Dashboard memakai data household yang sudah terotorisasi, mengambil ringkasan saldo dan feed secara paralel, menghitung jumlah item di database, serta mengagregasi kategori split dengan `BigInt` di PostgreSQL. Halaman saldo memakai kembali anggota dari ringkasan ledger. Ringkasan saldo membaca relasi household melalui satu `SELECT` dengan `relationLoadStrategy: "join"`, termasuk anggota nonaktif, transaksi terkonfirmasi beserta alokasi/pembayaran, settlement terkonfirmasi, dan jumlah settlement pending. Hanya field yang dipakai perhitungan yang diambil; nominal tetap `BigInt`.

Satu statement membaca [snapshot PostgreSQL yang konsisten](https://www.postgresql.org/docs/17/transaction-iso.html#XACT-READ-COMMITTED), sehingga pembacaan saldo mandiri tidak memerlukan empat query terpisah beserta `BEGIN`, pengaturan isolasi, dan `COMMIT`. Pratinjau/mutasi memakai query yang sama melalui transaction client pemanggil, mengikuti isolasi transaksi serta melihat perubahan miliknya yang belum commit. Daftar transaksi beserta count/filter dan laporan bulanan masing-masing juga memakai satu statement, menggantikan transaksi baca interaktif yang dapat mengalami `P2028` ketika koneksi lambat. Hasil keuangan tidak disimpan dalam cache lintas-request.

Generator Prisma 6 mengaktifkan preview feature `relationJoins`, sehingga pembacaan relasi memakai JOIN di PostgreSQL dan tidak mengirim satu query terpisah untuk setiap tabel relasi. Ini mengubah strategi pembacaan client, tanpa perubahan tabel database. Jalankan `pnpm db:generate` setelah mengubah flag. Strategi `query` dan `join` telah dibandingkan pada snapshot data Supabase yang sama; relasi, tanggal, dan nilai `BigInt` identik. Rujukan: [strategi relasi Prisma 6](https://www.prisma.io/docs/orm/v6/prisma-client/queries/relation-queries).

Pengukuran produksi lokal pada 8 November 2026, dengan Supabase Singapore, dua household dan delapan transaksi: setiap halaman mendapat satu request warm-up, kemudian tiga request berurutan memakai akun dan household yang sama. Angka berikut adalah median waktu HTTP sampai seluruh body diterima; tidak mencakup rendering browser dan bukan load test.

| Halaman | Sebelum (ms) | Sesudah (ms) |
| --- | ---: | ---: |
| Dashboard | 2778 | 889 |
| Transaksi | 993 | 366 |
| Saldo | 1689 | 640 |
| Laporan | 1855 | 270 |

Waktu respons tetap dipengaruhi jaringan, koneksi awal, dan beban database. Selama pengukuran HTTP tersebut, request setelah warm-up berada pada rentang 255–1437 ms.

Optimasi lanjutan ringkasan saldo dibandingkan langsung pada Supabase yang sama: lima sampel per metode setelah warm-up, urutan lama/baru bergantian. Median waktu service (pembacaan dan perhitungan, bukan waktu halaman HTTP) turun dari 1183 ms menjadi 283 ms. Empat `SELECT` dan tiga perintah kontrol transaksi menjadi satu `SELECT`; hasil saldo lengkap untuk kedua household identik. Rentang sampel lama 262–5092 ms dan baru 135–1175 ms menunjukkan variasi jaringan yang masih ada. Audit `EXPLAIN ANALYZE` sebelumnya menunjukkan query utama selesai 0,05–1,44 ms di PostgreSQL dan seluruh 46 indeks valid; tidak ada penambahan indeks untuk optimasi ini.

Pengukuran HTTP setelah perubahan saldo, daftar transaksi, dan laporan (metode warm-up dan tiga sampel yang sama, tanpa pengujian browser berjalan bersamaan) menghasilkan median dashboard 500 ms, transaksi 354 ms, saldo 330 ms, dan laporan 620 ms. Body selesai diterima tanpa error Prisma atau error RSC streaming; daftar transaksi tidak lagi mengalami `P2028` dari transaksi baca interaktif. Rentang keseluruhan sampel 156–2958 ms, sehingga angka median ini tidak menjamin setiap request selesai di bawah dua detik.

Validasi mencakup lint, typecheck, build produksi, 120 unit/integration test, serta 17 test PostgreSQL yang memeriksa ledger, snapshot bersamaan, perubahan belum commit, ketepatan `BigInt` di atas batas integer aman JavaScript, status settlement, isolasi household, agregasi split, dan perubahan transaksi. Sepuluh pengujian browser keuangan pada desktop/mobile memeriksa alur transaksi/settlement, isolasi household, serta paginasi dan count dengan beberapa item/pembayar maupun filter tidak valid.

Setiap halaman keuangan dan ekspor CSV mengikuti pilihan **Rumah tangga aktif** di navigasi. Menu utama tetap tersedia pada layar mobile. Keanggotaan nonaktif hanya dapat dipulihkan oleh Admin.

## Pengujian dan batas verifikasi

Unit test mencakup split deterministik, alokasi personal/custom, beberapa pembayar, saldo, settlement parsial, status pending/rejected, void, rekonsiliasi nol, validasi nominal, dan provider login.

`tests/integration` memanggil Server Actions dan route ekspor yang asli dengan Prisma, sesi, dan cookie yang dimock. Pengujian mencakup akses lintas-household, admin terakhir, konflik serialisasi, referensi transaksi, pemilihan household, dan keputusan settlement bersamaan. Test ini tidak membuat koneksi atau mengubah data Supabase maupun database hosted lain.

`pnpm test:postgres` menjalankan PostgreSQL 17 asli secara lokal pada port 55432, dengan data di `test-results/postgres`. Runner menyiapkan skema pada database `kostkita_test`, menjalankan `tests/postgres`, lalu menghentikan server dengan bersih. Tidak ada reset, truncate, atau penghapusan data rumah tangga. Setiap test membuat fixture baru dengan identitas unik.

`pnpm test:e2e` membutuhkan hasil `pnpm build` terbaru. Runner memakai database lokal yang sama dan menjalankan aplikasi pada port 3100. Playwright memeriksa desktop dan mobile: input transaksi, lampiran, pratinjau dan edit saldo, versi lama, pelunasan anggota keluar, pergantian household, filter, laporan dan ekspor. Windows memakai Microsoft Edge jika tersedia; platform lain membutuhkan `pnpm exec playwright install chromium`. Screenshot dan trace tersimpan di `test-results/browser`, terpisah dari data PostgreSQL.

Untuk PostgreSQL yang sudah disediakan lokal atau CI, isi `TEST_DATABASE_URL` secara eksplisit. Runner menolak host selain localhost/127.0.0.1/postgres dan nama database selain `kostkita_test` atau `kostkita_test_*`. `DATABASE_URL` dan `DIRECT_URL` pada proses pengujian selalu diarahkan ke target ini. Gemini dinonaktifkan pada pengujian browser; parser AI diuji dengan respons contoh yang terkontrol.

Workflow `.github/workflows/tests.yml` menyiapkan PostgreSQL, unit test, pengujian database, build, serta Playwright. Workflow ini hanya menjalankan pemeriksaan dan tidak melakukan deployment.

## Navigasi dan skeleton loading

Desktop menggunakan navigasi di header; mobile menggunakan bilah bawah dengan keenam menu utama dan tombol Catat di header. Pemilih rumah tangga aktif tetap tersedia pada kedua ukuran layar. Area konten menyediakan ruang untuk bilah bawah agar formulir dan tombol terakhir tidak tertutup.

Setiap route utama serta halaman form, detail, edit, dan riwayat memiliki `loading.tsx` dengan skeleton yang mengikuti jenis kontennya. Navigasi internal dashboard memakai `NavigationLink` dan transisi optimistis untuk langsung menampilkan judul halaman tujuan, skeleton, dan menu aktif, termasuk ketika prefetch belum selesai. Header tetap interaktif agar pengguna bisa memilih halaman lain saat request sebelumnya masih berjalan. Setelah route dikomit, loading boundary bawaan Next.js mengambil alih sampai data siap.

State navigasi hanya menyimpan tujuan halaman; data dan saldo tetap dihitung di server. `Link` bawaan Next tetap menangani navigasi, prefetch, scroll, dan pembatalan; provider hanya menampilkan skeleton sampai URL berubah, serta membersihkan indikator ketika browser kembali/maju. Tidak ada penambahan cache data keuangan lintas-request atau paksaan full-page prefetch. Konten sebelumnya tetap terpasang dan mempertahankan ruang layout memakai `visibility: hidden`, `aria-hidden`, dan `inert`; skeleton tampil sebagai lapisan di atasnya. Ini menjaga state form ketika navigasi dibatalkan dan menghindari macetnya paginasi/filter mobile ketika konten memakai `display: none`. Navigasi dengan perilaku scroll default langsung membawa skeleton ke bagian atas halaman. Skeleton menyediakan status loading untuk pembaca layar dan animasinya mengikuti preferensi reduced motion.

`tests/e2e/navigation-loading.spec.ts` menahan respons halaman dan prefetch untuk memeriksa skeleton sebelum respons diterima, enam menu utama, perpindahan ulang saat loading, reset filter, history browser, reduced motion, serta lebar layout desktop/mobile. Jalankan `pnpm build`, lalu `pnpm test:e2e` untuk pengujian browser lengkap.

Halaman yang sudah mulai streaming dapat memakai HTTP 200 walaupun kemudian menampilkan `notFound()`, sesuai [perilaku streaming Next.js](https://nextjs.org/docs/15/app/api-reference/file-conventions/loading#status-codes). Pengujian akses detail lintas-household memeriksa tampilan penolakan, metadata `noindex`, dan ketiadaan judul transaksi privat dalam respons. Otorisasi server dan status HTTP API tetap berlaku seperti sebelumnya.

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
