import React from 'react';
import AdminIcon from '../AdminIcons';
import Badge from '../Badge';

const STREAK_TYPES = [
  { value: 'daily_spin', label: 'Daily Spin' },
  { value: 'coins', label: 'Coins' },
  { value: 'diamonds', label: 'Diamonds' },
  { value: 'mystery_box', label: 'Mystery Box' },
  { value: 'ludo_skin', label: 'JakLudo Skin (Permanen)' },
  { value: 'temp_ludo_skin', label: 'JakLudo Skin (Trial)' }
];

export default function StreakConfigTab({
  campaign,
  liveCatalog,
  rouletteAssets = [],
  onUpdateStreak,
  onSaveDraft,
  onPublishCampaign,
  busy
}) {
  const streak = campaign?.draftConfig?.weeklyStreak || { days: [], completionBonus: {} };
  const days = streak.days || [];
  const bonus = streak.completionBonus || {};
  const boxes = campaign?.draftConfig?.mysteryBoxes || [];
  const skins = liveCatalog?.ludoSkins || [];
  const assetOptions =
    rouletteAssets.length > 0
      ? rouletteAssets
      : [
          { id: 'daily_spin', label: 'Daily Spin Wheel (Vector SVG)', url: '/rewards/daily-spin.svg' },
          { id: 'mystery_box', label: 'Mystery Box Chest (Vector SVG)', url: '/rewards/mystery-box.svg' },
          { id: 'coin_small', label: 'Small Coins (Vector SVG)', url: '/rewards/coin-small.svg' },
          { id: 'diamond', label: 'Diamond Gem (Vector SVG)', url: '/rewards/diamond.svg' }
        ];

  const resolveDayImg = d => {
    if (d.icon && d.icon.startsWith('/')) return d.icon;
    return Number(d.dayNumber) === 7 ? '/rewards/mystery-box.svg' : '/rewards/daily-spin.svg';
  };

  const updateDay = (idx, patch) => {
    const nextDays = days.map((d, i) => (i === idx ? { ...d, ...patch } : d));
    onUpdateStreak({ ...streak, days: nextDays });
  };

  const updateBonus = patch => {
    onUpdateStreak({ ...streak, completionBonus: { ...bonus, ...patch } });
  };

  return (
    <div className="adm-stack">
      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Pratinjau 7 Hari Login Streak</h3>
            <p>Konfigurasi setiap hari secara independen beserta bonus penyelesaian penuh 7 hari.</p>
          </div>
          <div className="adm-row-actions">
            <button type="button" className="adm-btn adm-btn--secondary" disabled={busy} onClick={onSaveDraft}>
              Simpan Draft
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              disabled={busy || !campaign?.draftValidation?.valid}
              onClick={() => onPublishCampaign(campaign.id, 'Update konfigurasi Weekly Login Streak')}
            >
              <AdminIcon name="check" size={15} />
              Publish
            </button>
          </div>
        </div>

        <div className="adm-wr-streak-preview">
          {days
            .slice()
            .sort((a, b) => Number(a.displayOrder) - Number(b.displayOrder))
            .map(d => (
              <div
                key={d.dayNumber}
                className={`adm-wr-streak-card ${d.enabled === false ? 'is-off' : ''}`}
              >
                <span className="adm-wr-streak-card__day">Hari {d.dayNumber}</span>
                <img src={resolveDayImg(d)} alt="" className="adm-wr-streak-card__img" />
                <strong>{d.description || `${d.quantity} ${d.rewardType}`}</strong>
                <Badge tone={d.enabled !== false ? 'success' : 'neutral'}>
                  {d.enabled !== false ? 'Aktif' : 'Nonaktif'}
                </Badge>
              </div>
            ))}
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Hari</th>
                <th>Urutan</th>
                <th>Aset Vector</th>
                <th>Tipe Hadiah</th>
                <th>Qty</th>
                <th>Referensi / Box / Skin</th>
                <th>Deskripsi</th>
                <th>+ Daily Spin?</th>
                <th>Aktif</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d, idx) => (
                <tr key={d.dayNumber}>
                  <td><strong>Hari {d.dayNumber}</strong></td>
                  <td>
                    <input
                      type="number"
                      className="adm-input adm-wr-num-sm"
                      value={d.displayOrder ?? d.dayNumber}
                      onChange={e => updateDay(idx, { displayOrder: Math.trunc(Number(e.target.value)) })}
                    />
                  </td>
                  <td>
                    <div className="adm-row-actions">
                      <div className="adm-wr-asset-thumb">
                        <img src={resolveDayImg(d)} alt="" />
                      </div>
                      <select
                        className="adm-select adm-select--sm"
                        aria-label={`Aset Hari ${d.dayNumber}`}
                        value={resolveDayImg(d)}
                        onChange={e => updateDay(idx, { icon: e.target.value })}
                      >
                        {assetOptions.map(a => (
                          <option key={a.id} value={a.url}>{a.label}</option>
                        ))}
                      </select>
                    </div>
                  </td>
                  <td>
                    <select
                      className="adm-select adm-select--sm"
                      value={d.rewardType}
                      onChange={e => updateDay(idx, { rewardType: e.target.value })}
                    >
                      {STREAK_TYPES.map(t => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      className="adm-input adm-wr-num-sm"
                      value={d.quantity ?? 1}
                      onChange={e => updateDay(idx, { quantity: Math.max(0, Math.trunc(Number(e.target.value))) })}
                    />
                  </td>
                  <td>
                    {d.rewardType === 'mystery_box' ? (
                      <select
                        className="adm-select adm-select--sm"
                        value={d.rewardReference || ''}
                        onChange={e => updateDay(idx, { rewardReference: e.target.value })}
                      >
                        {boxes.map(b => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    ) : d.rewardType === 'ludo_skin' || d.rewardType === 'temp_ludo_skin' ? (
                      <select
                        className="adm-select adm-select--sm"
                        value={d.rewardReference || ''}
                        onChange={e => updateDay(idx, { rewardReference: e.target.value })}
                      >
                        <option value="">Acak dari Katalog</option>
                        {skins.map(sk => (
                          <option key={sk.id} value={sk.id}>{sk.name} ({sk.rarity})</option>
                        ))}
                      </select>
                    ) : (
                      <span style={{ color: 'var(--adm-text-3)', fontSize: 12 }}>-</span>
                    )}
                  </td>
                  <td>
                    <input
                      type="text"
                      className="adm-input"
                      value={d.description || ''}
                      onChange={e => updateDay(idx, { description: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={Boolean(d.includesDailySpin)}
                      onChange={e => updateDay(idx, { includesDailySpin: e.target.checked })}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={d.enabled !== false}
                      onChange={e => updateDay(idx, { enabled: e.target.checked })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Bonus Penyelesaian Streak 7 Hari (Opsional)</h3>
            <p>Hadiah ekstra otomatis diberikan ketika pemain menuntaskan seluruh 7 hari siklus mingguan.</p>
          </div>
          <label className="adm-wr-check-item">
            <input
              type="checkbox"
              checked={Boolean(bonus.enabled)}
              onChange={e => updateBonus({ enabled: e.target.checked })}
            />
            <span>Aktifkan Bonus 7 Hari</span>
          </label>
        </div>

        <div className="adm-form-grid">
          <div className="adm-field">
            <label className="adm-label" htmlFor="wr-bonus-name">Nama Bonus</label>
            <input
              id="wr-bonus-name"
              type="text"
              className="adm-input"
              value={bonus.rewardName || ''}
              onChange={e => updateBonus({ rewardName: e.target.value })}
            />
          </div>
          <div className="adm-field">
            <label className="adm-label" htmlFor="wr-bonus-type">Tipe Hadiah</label>
            <select
              id="wr-bonus-type"
              className="adm-select"
              value={bonus.rewardType || 'coins'}
              onChange={e => updateBonus({ rewardType: e.target.value })}
            >
              <option value="coins">Coins</option>
              <option value="diamonds">Diamonds</option>
              <option value="ludo_skin">JakLudo Skin (Permanen)</option>
              <option value="temp_ludo_skin">JakLudo Skin (Trial)</option>
            </select>
          </div>
          <div className="adm-field">
            <label className="adm-label" htmlFor="wr-bonus-qty">Jumlah</label>
            <input
              id="wr-bonus-qty"
              type="number"
              min="0"
              className="adm-input"
              value={bonus.quantity ?? 0}
              onChange={e => updateBonus({ quantity: Math.max(0, Math.trunc(Number(e.target.value))) })}
            />
          </div>
          <div className="adm-field">
            <label className="adm-label" htmlFor="wr-bonus-desc">Deskripsi</label>
            <input
              id="wr-bonus-desc"
              type="text"
              className="adm-input"
              value={bonus.description || ''}
              onChange={e => updateBonus({ description: e.target.value })}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
