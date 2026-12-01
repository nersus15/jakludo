import React from 'react';
import AdminIcon from '../AdminIcons';
import Badge from '../Badge';
import Pagination from '../Pagination';
import { formatDateTime } from '../../utils/format';

export default function ClaimsHistoryTab({
  claimsData,
  campaigns,
  filters,
  onChangeFilters,
  onRefresh,
  onExportCsv,
  loading
}) {
  const items = claimsData?.items || [];

  return (
    <section className="adm-card">
      <div className="adm-card__head">
        <div>
          <h3>Riwayat Klaim Hadiah (Immutable Audit Ledger)</h3>
          <p>Setiap klaim merekam versi konfigurasi & probabilitas saat transaksi terjadi. Catatan historis tidak dapat diubah.</p>
        </div>
        <button type="button" className="adm-btn adm-btn--secondary" onClick={onExportCsv}>
          <AdminIcon name="download" size={15} />
          Ekspor CSV
        </button>
      </div>

      <div className="adm-toolbar">
        <div className="adm-filters">
          <input
            type="search"
            className="adm-input"
            placeholder="Cari Player ID atau username..."
            value={filters.player}
            onChange={e => onChangeFilters({ player: e.target.value, page: 1 })}
          />
          <select
            className="adm-select adm-select--sm"
            value={filters.campaignId}
            onChange={e => onChangeFilters({ campaignId: e.target.value, page: 1 })}
          >
            <option value="">Semua Kampanye</option>
            {(campaigns || []).map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            className="adm-select adm-select--sm"
            value={filters.source}
            onChange={e => onChangeFilters({ source: e.target.value, page: 1 })}
          >
            <option value="">Semua Sumber</option>
            <option value="daily_roulette">Daily Roulette</option>
            <option value="weekly_streak">Weekly Streak</option>
            <option value="streak_bonus">Bonus Streak</option>
            <option value="mystery_box">Mystery Box</option>
            <option value="duplicate_compensation">Kompensasi Duplikat</option>
          </select>
          <select
            className="adm-select adm-select--sm"
            value={filters.rewardType}
            onChange={e => onChangeFilters({ rewardType: e.target.value, page: 1 })}
          >
            <option value="">Semua Tipe Hadiah</option>
            <option value="coins">Coins</option>
            <option value="diamonds">Diamonds</option>
            <option value="ludo_skin">JakLudo Skin</option>
            <option value="temp_ludo_skin">Temp Skin</option>
            <option value="mystery_box">Mystery Box</option>
            <option value="shop_item">Shop Item</option>
          </select>
          <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" disabled={loading} onClick={onRefresh}>
            {loading ? 'Memuat...' : 'Filter'}
          </button>
        </div>
      </div>

      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              <th>Waktu Klaim</th>
              <th>Pemain</th>
              <th>Kampanye (Ver)</th>
              <th>Sumber</th>
              <th>Hadiah & Referensi</th>
              <th>Qty</th>
              <th>Prob (%)</th>
              <th>Tx Ref</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', color: 'var(--adm-text-3)' }}>
                  Belum ada transaksi klaim hadiah yang cocok dengan filter.
                </td>
              </tr>
            ) : (
              items.map(cl => (
                <tr key={cl.id}>
                  <td>{formatDateTime(cl.claimedAt)}</td>
                  <td>
                    <div><strong>@{cl.username || cl.userId}</strong></div>
                    <div className="adm-mono" style={{ color: 'var(--adm-text-3)' }}>{cl.userId}</div>
                  </td>
                  <td>
                    <div>{cl.campaignName}</div>
                    <Badge tone="neutral">v{cl.configVersion}</Badge>
                  </td>
                  <td>
                    <Badge tone={cl.isDuplicateCompensation ? 'warning' : 'info'}>{cl.source}</Badge>
                  </td>
                  <td>
                    <div><strong>{cl.rewardName}</strong></div>
                    <div style={{ fontSize: 12, color: 'var(--adm-text-3)' }}>
                      {cl.rewardType}{cl.rewardReference ? ` · ${cl.rewardReference}` : ''}
                    </div>
                  </td>
                  <td><strong>{cl.rewardQuantity}</strong></td>
                  <td>{cl.probabilityAtSelection !== null && cl.probabilityAtSelection !== undefined ? `${cl.probabilityAtSelection}%` : '-'}</td>
                  <td><code className="adm-code">{cl.transactionRef || cl.id}</code></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        page={claimsData?.page || 1}
        totalPages={claimsData?.totalPages || 1}
        total={claimsData?.total || 0}
        onPageChange={page => onChangeFilters({ page })}
      />
    </section>
  );
}
