import React from 'react';
import KpiCard from '../KpiCard';
import Badge from '../Badge';
import { formatIdr, formatNumber } from '../../utils/format';

export default function AnalyticsEconomyTab({
  campaigns,
  analytics,
  economyOverview,
  filterCampaignId,
  filterFrom,
  filterTo,
  onChangeFilter,
  onRefresh,
  loading
}) {
  const part = analytics?.participation || {};
  const econ = analytics?.economy || {};
  const perf = analytics?.performance || {};
  const draftEco = economyOverview?.draftEconomy || economyOverview?.publishedEconomy || null;
  const refC = draftEco?.referencePackageC;

  return (
    <div className="adm-stack">
      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Filter Analitik & Validasi Ekonomi</h3>
            <p>Pantau partisipasi pemain, distribusi Coins/Diamonds/Skin, retensi kohort, dan kelayakan anggaran mingguan.</p>
          </div>
          <div className="adm-filters">
            <select
              className="adm-select adm-select--sm"
              value={filterCampaignId}
              onChange={e => onChangeFilter({ campaignId: e.target.value })}
            >
              <option value="">Semua Kampanye</option>
              {(campaigns || []).map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input
              type="date"
              className="adm-input adm-input--date"
              value={filterFrom}
              onChange={e => onChangeFilter({ from: e.target.value })}
            />
            <input
              type="date"
              className="adm-input adm-input--date"
              value={filterTo}
              onChange={e => onChangeFilter({ to: e.target.value })}
            />
            <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" disabled={loading} onClick={onRefresh}>
              {loading ? 'Memuat...' : 'Perbarui'}
            </button>
          </div>
        </div>

        {/* Statistik Partisipasi */}
        <div className="adm-kpi-grid" style={{ marginBottom: 14 }}>
          <KpiCard icon="users" tone="brand" label="Total Partisipan" value={formatNumber(part.totalParticipants || 0)} sub={`Dari ${formatNumber(part.totalRegisteredUsers || 0)} user terdaftar (${perf.conversionRatePct || 0}%)`} />
          <KpiCard icon="radio" tone="info" label="Partisipan Harian (DAU)" value={formatNumber(part.dauRewardParticipants || 0)} sub={`Mingguan (WAU): ${formatNumber(part.wauRewardParticipants || 0)}`} />
          <KpiCard icon="refresh" tone="success" label="Putaran Daily Roulette" value={formatNumber(part.dailySpinCount || 0)} sub="Total spin terselesaikan" />
          <KpiCard icon="gift" tone="warning" label="Mystery Box & Streak" value={formatNumber(part.mysteryBoxOpenCount || 0)} sub={`Streak 7 Hari tuntas: ${formatNumber(part.sevenDayStreakCompletions || 0)}`} />
        </div>

        {/* Statistik Ekonomi Distribusi */}
        <div className="adm-kpi-grid">
          <KpiCard icon="wallet" tone="brand" label="Total Coins Dibagikan" value={formatNumber(econ.totalCoinsDistributed || 0)} sub={`Rata-rata ${econ.averageCoinsPerPlayer || 0} Coins / pemain`} />
          <KpiCard icon="layers" tone="info" label="Total Diamonds Dibagikan" value={formatNumber(econ.totalDiamondsDistributed || 0)} sub="Terpisah dari saldo Coins" />
          <KpiCard icon="shield" tone="success" label="Skin JakLudo Dibagikan" value={`${formatNumber(econ.totalPermanentSkinsDistributed || 0)} Perm / ${formatNumber(econ.totalTempSkinsIssued || 0)} Trial`} sub={`Kompensasi duplikat: ${formatNumber(econ.duplicateSkinCompensations || 0)}x`} />
          <KpiCard icon="grid" tone="neutral" label="Estimasi Total Nilai" value={`${formatNumber(econ.totalEstimatedValueInCoins || 0)} Coins`} sub={`Kurs acuan: 1 Diamond = ${formatNumber(econ.coinsPerDiamondReference || 100)} Coins`} />
        </div>
      </section>

      <div className="adm-two-col">
        {/* Retensi & Performa */}
        <section className="adm-card">
          <div className="adm-card__head">
            <div>
              <h3>Performa Kampanye & Retensi Nyata</h3>
              <p>Retensi Day 1 / Day 7 / Day 30 dihitung dari kohort usia akun peserta yang sudah memenuhi rentang hari.</p>
            </div>
          </div>

          <div className="adm-game-bars">
            {[
              { label: 'Conversion Rate Partisipan', val: `${perf.conversionRatePct || 0}%`, note: `${part.totalParticipants || 0} dari ${part.totalRegisteredUsers || 0} user` },
              {
                label: 'Day 1 Retention',
                val: perf.retention?.day1?.ratePct !== null && perf.retention?.day1?.ratePct !== undefined ? `${perf.retention.day1.ratePct}%` : '—',
                note: `Kohort layak (>=1h): ${perf.retention?.day1?.eligibleCohort || 0}`
              },
              {
                label: 'Day 7 Retention',
                val: perf.retention?.day7?.ratePct !== null && perf.retention?.day7?.ratePct !== undefined ? `${perf.retention.day7.ratePct}%` : '—',
                note: `Kohort layak (>=7h): ${perf.retention?.day7?.eligibleCohort || 0}`
              },
              {
                label: 'Day 30 Retention',
                val: perf.retention?.day30?.ratePct !== null && perf.retention?.day30?.ratePct !== undefined ? `${perf.retention.day30.ratePct}%` : '—',
                note: `Kohort layak (>=30h): ${perf.retention?.day30?.eligibleCohort || 0}`
              }
            ].map(row => (
              <div key={row.label} className="adm-game-row">
                <div>
                  <strong>{row.label}</strong>
                  <div style={{ fontSize: 12, color: 'var(--adm-text-3)' }}>{row.note}</div>
                </div>
                <strong style={{ fontSize: 16 }}>{row.val}</strong>
              </div>
            ))}
          </div>
        </section>

        {/* Simulasi Anggaran Ekonomi Live vs Paket Termurah C */}
        <section className="adm-card">
          <div className="adm-card__head">
            <div>
              <h3>Validasi Anggaran Ekonomi Live</h3>
              <p>Perhitungan langsung terhadap harga & paket toko yang berjalan saat ini (paket paid tidak pernah diubah otomatis).</p>
            </div>
            {draftEco?.weeklyTotals && (
              <Badge tone={draftEco.weeklyTotals.exceedsBudget ? 'danger' : 'success'}>
                {draftEco.weeklyTotals.expectedCoinsPctOfC}% dari Paket C
              </Badge>
            )}
          </div>

          {draftEco ? (
            <div className="adm-game-bars">
              <div className="adm-game-row">
                <span>Paket Coins Termurah (C)</span>
                <strong>{refC?.name}: {refC?.coins} Coins ({formatIdr(refC?.priceIdr || 0)})</strong>
              </div>
              <div className="adm-game-row">
                <span>Expected Coins per Spin (1 hari)</span>
                <strong>{draftEco.dailyRoulette.expectedCoinsPerSpin} Coins ({draftEco.dailyRoulette.expectedCoinsPerSpinPctOfC}% dari C)</strong>
              </div>
              <div className="adm-game-row">
                <span>Expected Coins 7 Hari Spin</span>
                <strong>{draftEco.dailyRoulette.expectedCoins7Spins} Coins ({draftEco.dailyRoulette.expectedCoins7SpinsPctOfC}% dari C)</strong>
              </div>
              <div className="adm-game-row">
                <span>Expected Coins Mystery Box</span>
                <strong>{draftEco.mysteryBox.expectedCoins} Coins ({draftEco.mysteryBox.expectedCoinsPctOfC}% dari C)</strong>
              </div>
              <div className="adm-game-row">
                <span>Total Proyeksi Coins / Pemain / Minggu</span>
                <strong>{draftEco.weeklyTotals.expectedCoins} Coins ({draftEco.weeklyTotals.expectedCoinsPctOfC}% dari C)</strong>
              </div>
              <div className="adm-game-row">
                <span>Total Proyeksi Diamonds / Pemain / Minggu</span>
                <strong>{draftEco.weeklyTotals.expectedDiamonds} Diamonds (terpisah)</strong>
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {/* Tren Harian */}
      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Tren Partisipasi Harian</h3>
            <p>Ringkasan klaim harian, putaran roulette, Mystery Box, serta koin/diamond tersalurkan.</p>
          </div>
        </div>
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Peserta Unik</th>
                <th>Total Klaim</th>
                <th>Spin Roulette</th>
                <th>Mystery Box</th>
                <th>Coins</th>
                <th>Diamonds</th>
              </tr>
            </thead>
            <tbody>
              {(perf.dailyTrends || []).length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: 'var(--adm-text-3)' }}>
                    Belum ada klaim hadiah pada rentang filter ini.
                  </td>
                </tr>
              ) : (
                perf.dailyTrends.slice(-14).reverse().map(d => (
                  <tr key={d.dateKey}>
                    <td><code className="adm-code">{d.dateKey}</code></td>
                    <td>{d.uniqueParticipants}</td>
                    <td>{d.claims}</td>
                    <td>{d.spins}</td>
                    <td>{d.mysteryBoxes}</td>
                    <td>{d.coins}</td>
                    <td>{d.diamonds}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
