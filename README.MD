Pixel Horse Racing

Game balap kuda pixel multiplayer lokal berbasis Node.js, Express, dan Socket.IO, dengan layar utama (PC/Host) dan kontroler interaktif di browser HP (controller.html).

Fitur Utama

Host & Mobile Controller via Socket.IO: PC menjalankan lintasan balap dan lobby, sedangkan pemain dapat memindai QR code atau membuka URL lokal di HP untuk memilih slot kuda (#1–#8) dan mengontrol gerakan secara real-time.

Mekanika Balapan:

Berpindah jalur (UP / DOWN), melompat (JUMP), dan sprint (HOLD SPRINT).

Manajemen stamina, kondisi kehabisan napas (exhausted), pengambilan Wortel (+Stamina), serta rintangan Pagar dan Lumpur yang bisa dilompati atau dihindari.

AI otomatis mengisi slot kuda yang tidak ditempati pemain HP.

Visual & Audio Retro:

Mini-map progres balapan, tribun penonton animatif, garis Start/Finish, dan scoreboard akhir lengkap dengan catatan waktu serta konfeti.

BGM sintetis berbasis Web Audio API (tanpa aset audio eksternal) dengan tombol toggle BGM: ON/OFF dan pola suara yang menyesuaikan fase (LOBBY, COUNTDOWN per detik 3..2..1..GO, RACING, dan FINISHED).

Layout luar kanvas dengan latar dot-grid, status jumlah HP terhubung, daftar pemain aktif, rekor waktu tercepat sesi, serta legenda item.

Struktur Proyek

.
├── server.js              # Server Node.js + Socket.IO & generator QR controller
└── public/
    ├── index.html         # Layar utama (Host / Canvas & Lobby)
    ├── style.css          # Styling layar utama & panel luar kanvas
    ├── game.js            # Logika balapan, AI, render kanvas, dan BGM Web Audio API
    └── controller.html    # Layar kontroler HP (join slot & tombol aksi)


Menjalankan Proyek Secara Lokal

Install dependensi:

npm install


Jalankan server:

node server.js


Buka game di PC:
Akses alamat host yang tampil di terminal/browser, lalu pindai QR code pada panel kontroler untuk menghubungkan HP di jaringan Wi-Fi yang sama.

Kontrol

HP Controller:

▲ UP / ▼ DOWN: Pindah jalur kuda.

JUMP: Melompati pagar atau lumpur.

HOLD SPRINT: Tahan untuk berlari lebih kencang (menguras stamina).

Host (PC):

Enter atau tombol START RACE: Memulai balapan dari lobby.

R: Mengulang balapan.

Tombol LOBBY: Kembali ke layar lobby.

Tombol BGM: ON/OFF: Mengaktifkan atau mematikan musik latar.