// Aturan hadiah Coins per game (tahap 1: config di kode).
// Nilainya harus sama persis dengan perilaku sebelum B4; tes match-rewards*.test.js mengunci angka ini.
// Tahap 2 (B9) memindahkan nilai yang sama ke database, dengan config ini sebagai nilai awal.
//
// Bentuk aturan:
// - kind 'placement' (Ludo): hadiah menurut peringkat; placement[jumlahPemain][peringkat]
//   (peringkat terakhir memakai nilai terakhir tabel). dailyBonus: sekali per hari WIB.
// - kind 'winner' (Quiz, Catur, Ular Tangga): hadiah untuk pemenang; win = jumlah Coins.
//   draw (Catur): { amount, minSteps } untuk seri.
// - botOpponent: 'matchmaking' (lawan bot hanya jika match dari bot matchmaking Ludo),
//   'min-humans' (minimal 2 pemain manusia, bot boleh ikut), 'none' (tidak boleh ada bot di match).
// - winnerMustBeHuman: pemenang bot tidak mendapat hadiah.
// - exit: pertandingan berakhir karena pemain keluar/forfeit. reasons = alasan selesai yang dihitung;
//   minSteps / minTurns = ambang langkah / giliran. Hadiah ditolak bila alasan cocok DAN semua
//   ambang yang didefinisikan belum tercapai. Tanpa ambang berarti selalu ditolak.
'use strict';

const GAMES = Object.freeze({
  ludo: Object.freeze({
    kind: 'placement',
    placement: Object.freeze({
      2: Object.freeze([30, 5]),
      3: Object.freeze([30, 15, 5]),
      4: Object.freeze([30, 20, 15, 5])
    }),
    dailyBonus: 5,
    botOpponent: 'matchmaking',
    exit: Object.freeze({ reasons: Object.freeze(['forfeit']) })
  }),

  quiz: Object.freeze({
    kind: 'winner',
    win: 10,
    botOpponent: 'min-humans',
    winnerMustBeHuman: false,
    exit: Object.freeze({ reasons: Object.freeze(['forfeit']) })
  }),

  chess: Object.freeze({
    kind: 'winner',
    win: 15,
    draw: Object.freeze({ amount: 5, minSteps: 6 }),
    botOpponent: 'none',
    winnerMustBeHuman: true,
    exit: Object.freeze({
      reasons: Object.freeze(['resigned', 'abandonment']),
      minSteps: 4
    })
  }),

  snakes: Object.freeze({
    kind: 'winner',
    win: 15,
    botOpponent: 'min-humans',
    winnerMustBeHuman: true,
    exit: Object.freeze({
      reasons: Object.freeze(['opponent_left', 'disconnect_forfeit', 'afk_timeout_3']),
      minTurns: 6,
      minSteps: 6
    })
  })
});

module.exports = { GAMES };
