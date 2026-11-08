# Migrasi Neon ke Supabase PostgreSQL

KostKita menggunakan Prisma 6 dan Auth.js. Pergantian penyedia PostgreSQL tidak mengubah model Prisma, ID anggota, hash password, perhitungan BigInt, lampiran, atau riwayat audit. Tidak diperlukan Supabase JavaScript SDK atau perpindahan ke Supabase Auth.

## Status migrasi proyek, 8 November 2026

Database yang dirujuk `.env` lokal telah dipindahkan dari Neon PostgreSQL 18.6 ke Supabase PostgreSQL 17.11, tetap pada schema `kostkita`. Backup schema dan data dibuat sebelum restore, kemudian diuji pada PostgreSQL 17 lokal. Seluruh baris pada 13 tabel sumber diverifikasi dengan checksum SHA-256 sebelum dan sesudah pemindahan. Saldo setiap anggota cocok dan kedua household tetap berekonsiliasi nol.

Tujuan juga menerima perubahan additif yang sudah tersedia di `prisma/feature-changes.sql`: kolom `Transaction.version` serta tabel `MutationRequest`, `TransactionRevision`, dan `Attachment`. Total 16 tabel tujuan cocok dengan `prisma/schema.prisma`; Prisma schema diff kosong. Hak akses schema dan tabel untuk `PUBLIC`, `anon`, dan `authenticated` dicabut agar data hanya diakses melalui backend Prisma. Database Neon asal dipertahankan, termasuk schema lain di luar KostKita.

Verifikasi setelah migrasi: `pnpm db:generate`, `pnpm exec prisma validate`, `pnpm typecheck`, 117 unit/integration test melalui `pnpm test`, dan 13 test PostgreSQL lokal melalui `pnpm test:postgres` berhasil. Smoke test aplikasi dengan koneksi runtime Supabase memeriksa sesi tiga akun lama, 18 halaman keuangan, redirect pengguna tanpa sesi, manifest PWA, serta akses transaksi yang mendapat 200 pada household yang sesuai dan 404 pada konteks household lain. Pengujian sesi menggunakan JWT maintenance berumur pendek, tanpa mengubah password atau menulis transaksi uji ke Supabase.

Backup dan laporan verifikasi rinci disimpan privat di luar repository. Konfigurasi environment Vercel dikelola terpisah dari `.env` lokal; deployment yang sudah ada harus menggunakan URL Supabase yang sama dan diredeploy untuk beralih.

## 1. Siapkan koneksi tujuan

Buat atau pilih project Supabase. Di **Connect**, salin dua connection string:

| Variabel aplikasi | Koneksi Supabase | Penggunaan |
| --- | --- | --- |
| `DATABASE_URL` pada Vercel/serverless | Transaction pooler, port `6543` | Prisma Client pada fungsi serverless |
| `DATABASE_URL` pada server lokal persisten | Session pooler, port `5432` | Prisma Client pada `pnpm dev` / `pnpm start` |
| `DIRECT_URL` | Session pooler, port `5432` | Prisma CLI dan migrasi melalui IPv4 |

Gunakan format di `.env.example`. Untuk Prisma 6 pada Transaction pooler, tambahkan `pgbouncer=true&connection_limit=1` pada URL runtime. Runtime server lokal persisten memakai Session pooler dengan `connection_limit=5` tanpa `pgbouncer=true`, sehingga query independen dapat memakai koneksi berbeda dan prepared statements tetap tersedia. Kedua URL memakai `connect_timeout=30&sslmode=require&schema=kostkita`. Batas waktu koneksi 30 detik memberi ruang untuk koneksi awal yang lambat. Salin hostname pooler persis dari dashboard; hostname tidak bisa ditentukan hanya dari region. URL-encode karakter khusus pada password database. Direct connection dengan username `postgres` dapat menggantikan Session pooler jika lingkungan mendukung IPv6 atau project memiliki IPv4 add-on. Tetapkan konfigurasi Vercel/serverless secara terpisah dari `.env` lokal.

Schema `kostkita` dipertahankan agar data aplikasi terpisah dari schema Supabase seperti `auth`, `storage`, dan `public`. Biarkan `kostkita` di luar daftar **Exposed schemas** pada pengaturan Data API; aplikasi mengaksesnya melalui Prisma dengan otorisasi household di server. Data API dapat dinonaktifkan jika tidak dipakai oleh aplikasi lain.

Untuk migrasi database yang sudah berisi data, biarkan `DATABASE_URL` dan `DIRECT_URL` Neon tetap aktif sementara. Tambahkan dua variabel lokal di `.env`:

```dotenv
SUPABASE_DATABASE_URL="<Transaction pooler URL lengkap sesuai format DATABASE_URL di .env.example>"
SUPABASE_DIRECT_URL="<Session pooler URL lengkap sesuai format DIRECT_URL di .env.example>"
```

Variabel sementara ini belum dibaca aplikasi. Jangan menimpa `.env` dengan `.env.example` jika `.env` sudah berisi konfigurasi. Connection string dan backup berisi data privat; simpan di luar version control.

Jika `DATABASE_URL` dan `DIRECT_URL` sudah diganti ke Supabase, simpan URL direct Neon lama sebagai `NEON_DIRECT_URL` di `.env`. URL sumber tetap diperlukan untuk membaca dan menyalin data historis. Jangan mengarahkan pengguna ke database Supabase kosong sebelum data dipulihkan dan diverifikasi.

## 2. Pilih jalur sesuai kondisi data

### Instalasi baru tanpa data historis

Isi `DATABASE_URL` dan `DIRECT_URL` Supabase, lalu jalankan `pnpm exec prisma validate`, `pnpm db:generate`, dan `pnpm db:push` pada target baru yang kosong. Periksa target sebelum menjalankan perintah. Repo saat ini menggunakan `db push` dan `prisma/feature-changes.sql`, belum memiliki direktori riwayat `prisma/migrations`; `prisma migrate deploy` belum dapat membangun skema proyek ini.

### Database Neon yang sudah berisi data

Salin **schema beserta datanya** menggunakan `pg_dump` dan `pg_restore`. `prisma db push` hanya menyinkronkan skema dan tidak memindahkan data. Jangan membuat tabel tujuan dengan `db push` sebelum melakukan full restore.

1. Pastikan schema sumber benar-benar `kostkita` melalui `DIRECT_URL` Neon. Jika deployment lama memakai schema lain, sesuaikan rencana migrasi dan kedua URL; jangan memulihkan schema yang berbeda tanpa memetakannya.
2. Jadwalkan jeda tulis: hentikan semua deployment/proses aplikasi yang menulis ke Neon, termasuk request yang masih berjalan. Pertahankan jeda sampai restore, rekonsiliasi, dan pergantian koneksi selesai.
3. Pastikan schema `kostkita` belum ada di tujuan, menggunakan Supabase SQL Editor:

   ```sql
   SELECT schema_name
   FROM information_schema.schemata
   WHERE schema_name = 'kostkita';
   ```

   Hasil harus kosong. Jika schema sudah ada, periksa isinya dan tentukan target baru; jangan menghapus atau menimpa data yang ada.

4. Gunakan PostgreSQL client tools yang kompatibel dengan versi server sumber dan tujuan. `pg_dump` harus setidaknya setara dengan versi mayor sumber; uji pemulihan sebelum cutover, terutama jika tujuan memakai versi lebih lama. Contoh PowerShell berikut meminta password secara interaktif. Ganti placeholder host, user, database sumber, dan path backup; buat folder backup privat di luar repo terlebih dahulu.

   ```powershell
   $env:PGSSLMODE = "require"
   pg_dump --host="NEON_DIRECT_HOST" --port=5432 --username="NEON_USER" --dbname="neondb" --password --schema=kostkita --format=custom --no-owner --no-privileges --file="C:\private-backups\kostkita-neon.dump"
   if ($LASTEXITCODE -ne 0) { throw "Dump gagal; jangan lanjutkan restore." }

   pg_restore --host="SUPABASE_SESSION_HOST" --port=5432 --username="postgres.PROJECT_REF" --dbname=postgres --password --no-owner --no-privileges --single-transaction --exit-on-error "C:\private-backups\kostkita-neon.dump"
   if ($LASTEXITCODE -ne 0) { throw "Restore gagal; koneksi aplikasi tetap di Neon." }
   ```

   Gunakan host direct Neon untuk dump dan host Session pooler Supabase untuk restore. Jangan meneruskan URL Prisma langsung ke PostgreSQL tools karena parameter seperti `schema`, `pgbouncer`, dan `connection_limit` bukan parameter libpq. Dump dibatasi pada `kostkita`, tanpa ownership/ACL Neon, agar schema internal Supabase tidak tertimpa. Restore berlangsung dalam satu transaksi dan berhenti saat terjadi error, tanpa `--clean` atau penghapusan data sumber.

## 3. Verifikasi sebelum mengganti koneksi

Selama jeda tulis, jalankan query berikut pada kedua database menggunakan SQL Editor masing-masing:

```sql
SELECT 'User' AS entity, count(*) AS rows FROM kostkita."User"
UNION ALL SELECT 'Account', count(*) FROM kostkita."Account"
UNION ALL SELECT 'Session', count(*) FROM kostkita."Session"
UNION ALL SELECT 'VerificationToken', count(*) FROM kostkita."VerificationToken"
UNION ALL SELECT 'Household', count(*) FROM kostkita."Household"
UNION ALL SELECT 'HouseholdMember', count(*) FROM kostkita."HouseholdMember"
UNION ALL SELECT 'Category', count(*) FROM kostkita."Category"
UNION ALL SELECT 'Transaction', count(*) FROM kostkita."Transaction"
UNION ALL SELECT 'TransactionItem', count(*) FROM kostkita."TransactionItem"
UNION ALL SELECT 'ItemAllocation', count(*) FROM kostkita."ItemAllocation"
UNION ALL SELECT 'TransactionPayment', count(*) FROM kostkita."TransactionPayment"
UNION ALL SELECT 'Settlement', count(*) FROM kostkita."Settlement"
UNION ALL SELECT 'AuditLog', count(*) FROM kostkita."AuditLog"
UNION ALL SELECT 'MutationRequest', count(*) FROM kostkita."MutationRequest"
UNION ALL SELECT 'TransactionRevision', count(*) FROM kostkita."TransactionRevision"
UNION ALL SELECT 'Attachment', count(*) FROM kostkita."Attachment"
ORDER BY entity;

SELECT "householdId", status, count(*) AS transactions, sum("totalAmount") AS total_idr
FROM kostkita."Transaction"
GROUP BY "householdId", status
ORDER BY "householdId", status;

SELECT "householdId", status, count(*) AS settlements, sum(amount) AS total_idr
FROM kostkita."Settlement"
GROUP BY "householdId", status
ORDER BY "householdId", status;
```

Jumlah baris dan total harus sama. Jika sumber belum memiliki tabel fitur terbaru, cocokkan tabel yang tersedia terlebih dahulu, kemudian tinjau `prisma/feature-changes.sql` terhadap schema hasil restore dan terapkan hanya perubahan additif yang belum ada. SQL tersebut memakai nama tabel tanpa schema; di SQL Editor, jalankan `SET search_path TO kostkita;` pada sesi yang sama sebelum SQL additif agar perubahan masuk ke schema yang benar. Prisma memilih schema melalui URL, sedangkan SQL Editor tidak memakai konfigurasi itu. Penggantian provider sendiri tidak memerlukan perubahan DDL.

Periksa juga rincian alokasi/pembayaran, saldo **setiap anggota** termasuk anggota nonaktif, settlement parsial dan status pending/confirmed, revisi/audit, serta unduhan lampiran. Total transaksi harus sama dengan jumlah item, alokasi tiap item harus sama dengan subtotalnya, dan pembayaran harus mendanai transaksi sepenuhnya. Hanya settlement confirmed memengaruhi saldo; jumlah saldo household yang didanai penuh harus nol. Kesamaan jumlah baris dan total agregat saja belum membuktikan seluruh isi data identik.

## 4. Ganti koneksi dan validasi aplikasi

1. Setelah data cocok, simpan koneksi Neon di secret storage untuk pemulihan. Ganti **hanya** nilai `DATABASE_URL` dan `DIRECT_URL` di `.env` dengan dua nilai Supabase yang disiapkan tadi. Pertahankan `AUTH_SECRET`, `AUTH_URL`, dan konfigurasi aplikasi lainnya.
2. Jalankan `pnpm exec prisma validate`, `pnpm db:generate`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:postgres`, dan `pnpm build`. Pengujian PostgreSQL memakai database lokal terisolasi; keberhasilannya tidak membuktikan konektivitas Supabase.
3. Dengan konfigurasi Supabase, mulai aplikasi dan verifikasi login akun lama, daftar transaksi, saldo anggota, settlement, laporan, serta lampiran. Uji mutasi di household uji dan pastikan otorisasi lintas-household tetap ditolak.
4. Untuk Vercel, perbarui kedua environment variable pada environment deployment yang dituju, lalu redeploy. Mengubah `.env` lokal tidak mengubah environment Vercel. Jangan aktifkan deployment lama yang masih menulis ke Neon.
5. Buka kembali akses tulis setelah semua verifikasi berhasil. Pertahankan backup dan database sumber selama masa observasi.

Sebelum ada penulisan baru di Supabase, pemulihan dapat memakai URL Neon tersimpan dan redeploy. Setelah ada penulisan baru, hentikan penulisan dan rekonsiliasi perubahan terlebih dahulu; mengembalikan URL saja dapat menghilangkan akses ke transaksi yang baru dicatat.

## Referensi

- [Prisma dengan Supabase](https://supabase.com/docs/guides/database/prisma)
- [Troubleshooting Prisma dan parameter pooler](https://supabase.com/docs/guides/database/prisma/prisma-troubleshooting)
- [Pilihan koneksi PostgreSQL Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [Migrasi PostgreSQL ke Supabase](https://supabase.com/kb/guides/migrate-from-postgres)
