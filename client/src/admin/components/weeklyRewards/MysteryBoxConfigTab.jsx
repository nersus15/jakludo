import React, { useState } from 'react';
import AdminIcon from '../AdminIcons';
import Badge from '../Badge';

const BOX_REWARD_TYPES = [
  { value: 'coins', label: 'Coins' },
  { value: 'diamonds', label: 'Diamonds' },
  { value: 'ludo_skin', label: 'Permanent JakLudo Skin' },
  { value: 'temp_ludo_skin', label: 'Temporary JakLudo Skin' },
  { value: 'shop_item', label: 'Item Toko Custom' }
];

const RARITIES = ['Common', 'Rare', 'Epic', 'Legendary'];

function toLocalInputValue(iso) {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  } catch {
    return '';
  }
}

export default function MysteryBoxConfigTab({
  campaign,
  liveCatalog,
  rouletteAssets = [],
  simulationResult,
  simulationBusy,
  onRunSimulation,
  onUpdateMysteryBoxes,
  onSaveDraft,
  onPublishCampaign,
  busy
}) {
  const boxes = campaign?.draftConfig?.mysteryBoxes || [];
  const [selectedBoxId, setSelectedBoxId] = useState(() => boxes[0]?.id || 'weekly_mystery_box');
  const [simIterations, setSimIterations] = useState(1000);

  const selectedIdx = Math.max(
    0,
    boxes.findIndex(b => b.id === selectedBoxId)
  );
  const currentBox = boxes[selectedIdx] || null;
  const skins = liveCatalog?.ludoSkins || [];
  const shopItems = liveCatalog?.shopItems || [];
  const assetOptions =
    rouletteAssets.length > 0
      ? rouletteAssets
      : [
          { id: 'coin_small', label: 'Small Coins (Vector SVG)', url: '/rewards/coin-small.svg' },
          { id: 'diamond', label: 'Diamond Gem (Vector SVG)', url: '/rewards/diamond.svg' },
          { id: 'diamond_bundle', label: 'Diamond Bundle (Vector SVG)', url: '/rewards/diamond-bundle.svg' },
          { id: 'ludo_skin', label: 'JakLudo Skin Pawn (Vector SVG)', url: '/rewards/ludo-skin.svg' },
          { id: 'mystery_box', label: 'Mystery Box Chest (Vector SVG)', url: '/rewards/mystery-box.svg' }
        ];

  const resolveRewardImg = rw => {
    const c = String(rw?.imageUrl || rw?.icon || '').trim();
    if (c.startsWith('/')) return c;
    return '/rewards/coin-small.svg';
  };

  const updateBox = patch => {
    if (!currentBox) return;
    const next = boxes.map((b, i) => (i === selectedIdx ? { ...b, ...patch } : b));
    onUpdateMysteryBoxes(next);
  };

  const addMysteryBox = () => {
    const id = `box_${Date.now().toString(36)}`;
    const newBox = {
      id,
      name: 'Premium Mystery Box',
      description: 'Mystery Box edisi khusus PlayGo.',
      imageUrl: '/rewards/mystery-box.svg',
      rarityTheme: 'Legendary',
      isActive: true,
      maxClaimsPerPlayer: 1,
      eligibilityType: 'open',
      requiredStreakDays: 7,
      startAt: null,
      endAt: null,
      rewards: [
        {
          id: `mbr_${Date.now().toString(36)}_1`,
          name: 'Coins Spesial',
          rewardType: 'coins',
          quantity: 5,
          probability: 80,
          icon: '/rewards/coin-large.svg',
          imageUrl: '/rewards/coin-large.svg',
          rarity: 'Common',
          inventoryRef: '',
          skinSelectionMode: 'individual',
          skinRarity: 'Common',
          trialDays: 7,
          duplicateCompensation: { enabled: false, rewardType: 'coins', quantity: 0 },
          isActive: true
        },
        {
          id: `mbr_${Date.now().toString(36)}_2`,
          name: '2 Diamonds',
          rewardType: 'diamonds',
          quantity: 2,
          probability: 20,
          icon: '/rewards/diamond-bundle.svg',
          imageUrl: '/rewards/diamond-bundle.svg',
          rarity: 'Epic',
          inventoryRef: '',
          skinSelectionMode: 'individual',
          skinRarity: 'Common',
          trialDays: 7,
          duplicateCompensation: { enabled: false, rewardType: 'coins', quantity: 0 },
          isActive: true
        }
      ]
    };
    onUpdateMysteryBoxes([...boxes, newBox]);
    setSelectedBoxId(id);
  };

  const updateReward = (rIdx, patch) => {
    const nextRewards = (currentBox.rewards || []).map((r, i) => (i === rIdx ? { ...r, ...patch } : r));
    updateBox({ rewards: nextRewards });
  };

  const addReward = () => {
    const nextRewards = [
      ...(currentBox?.rewards || []),
      {
        id: `mbr_${Date.now().toString(36)}`,
        name: 'Hadiah Box Baru',
        rewardType: 'coins',
        quantity: 1,
        probability: 0,
        icon: '/rewards/coin-small.svg',
        imageUrl: '/rewards/coin-small.svg',
        rarity: 'Common',
        inventoryRef: '',
        skinSelectionMode: 'individual',
        skinRarity: 'Common',
        trialDays: 7,
        duplicateCompensation: { enabled: false, rewardType: 'coins', quantity: 0 },
        isActive: true
      }
    ];
    updateBox({ rewards: nextRewards });
  };

  const removeReward = rIdx => {
    if (!currentBox || currentBox.rewards.length <= 1) return;
    updateBox({ rewards: currentBox.rewards.filter((_, i) => i !== rIdx) });
  };

  if (!currentBox) return null;

  const activeRewards = (currentBox.rewards || []).filter(r => r.isActive !== false);
  const totalBps = activeRewards.reduce((acc, r) => acc + Math.round(Number(r.probability || 0) * 100), 0);
  const totalPct = totalBps / 100;
  const probValid = totalBps === 10000 && activeRewards.length > 0;

  return (
    <div className="adm-stack">
      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Manajemen Tipe Mystery Box</h3>
            <p>Buat beberapa tipe kotak (Weekly, Premium, Special Event) beserta syarat kelayakan dan pool hadiah dinamis.</p>
          </div>
          <div className="adm-row-actions">
            <button type="button" className="adm-btn adm-btn--secondary" onClick={addMysteryBox}>
              <AdminIcon name="plus" size={15} />
              Tambah Tipe Box
            </button>
            <button type="button" className="adm-btn adm-btn--secondary" disabled={busy} onClick={onSaveDraft}>
              Simpan Draft
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              disabled={busy || !campaign?.draftValidation?.valid}
              onClick={() => onPublishCampaign(campaign.id, 'Update konfigurasi Mystery Box')}
            >
              Publish
            </button>
          </div>
        </div>

        <div className="adm-pills" style={{ marginBottom: 14 }}>
          {boxes.map(b => (
            <button
              key={b.id}
              type="button"
              className={`adm-btn adm-btn--sm ${b.id === currentBox.id ? 'adm-btn--primary' : 'adm-btn--secondary'}`}
              onClick={() => setSelectedBoxId(b.id)}
            >
              <img src={b.imageUrl || '/rewards/mystery-box.svg'} alt="" className="adm-wr-pill-img" />
              <span>{b.name} {!b.isActive && '(Nonaktif)'}</span>
            </button>
          ))}
        </div>

        <div className="adm-form-grid">
          <div className="adm-field">
            <label className="adm-label" htmlFor="mb-name">Nama Mystery Box</label>
            <input
              id="mb-name"
              type="text"
              className="adm-input"
              value={currentBox.name || ''}
              onChange={e => updateBox({ name: e.target.value })}
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="mb-rarity">Rarity / Tema Box</label>
            <select
              id="mb-rarity"
              className="adm-select"
              value={currentBox.rarityTheme || 'Epic'}
              onChange={e => updateBox({ rarityTheme: e.target.value })}
            >
              {RARITIES.map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="mb-elig">Syarat Kelayakan Klaim</label>
            <select
              id="mb-elig"
              className="adm-select"
              value={currentBox.eligibilityType || 'streak_day_7'}
              onChange={e => updateBox({ eligibilityType: e.target.value })}
            >
              <option value="streak_day_7">Login Streak Hari ke-7</option>
              <option value="roulette_drop">Drop dari Daily Roulette</option>
              <option value="open">Terbuka Langsung Selama Event</option>
            </select>
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="mb-max">Maks. Klaim per Pemain (per siklus)</label>
            <input
              id="mb-max"
              type="number"
              min="1"
              className="adm-input"
              value={currentBox.maxClaimsPerPlayer ?? 1}
              onChange={e => updateBox({ maxClaimsPerPlayer: Math.max(1, Math.trunc(Number(e.target.value))) })}
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="mb-start">Jadwal Mulai Box (Opsional)</label>
            <input
              id="mb-start"
              type="datetime-local"
              className="adm-input"
              value={toLocalInputValue(currentBox.startAt)}
              onChange={e => updateBox({ startAt: e.target.value ? new Date(e.target.value).toISOString() : null })}
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="mb-end">Jadwal Berakhir Box (Opsional)</label>
            <input
              id="mb-end"
              type="datetime-local"
              className="adm-input"
              value={toLocalInputValue(currentBox.endAt)}
              onChange={e => updateBox({ endAt: e.target.value ? new Date(e.target.value).toISOString() : null })}
            />
          </div>
        </div>

        <div className="adm-form-grid" style={{ marginTop: 12 }}>
          <div className="adm-field">
            <label className="adm-label" htmlFor="mb-desc">Deskripsi</label>
            <input
              id="mb-desc"
              type="text"
              className="adm-input"
              value={currentBox.description || ''}
              onChange={e => updateBox({ description: e.target.value })}
            />
          </div>

          <div className="adm-field">
            <label className="adm-label" htmlFor="mb-img">URL Gambar Box (Opsional)</label>
            <div className="adm-row-actions">
              <input
                id="mb-img"
                type="url"
                className="adm-input"
                value={currentBox.imageUrl || ''}
                onChange={e => updateBox({ imageUrl: e.target.value })}
              />
              <label className="adm-wr-check-item" style={{ whiteSpace: 'nowrap' }}>
                <input
                  type="checkbox"
                  checked={currentBox.isActive !== false}
                  onChange={e => updateBox({ isActive: e.target.checked })}
                />
                <span>Box Aktif</span>
              </label>
            </div>
          </div>
        </div>
      </section>

      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Pool Hadiah: {currentBox.name}</h3>
            <p>Pilih skin langsung dari katalog database `ludo_skins` beserta durasi & kompensasi duplikat.</p>
          </div>
          <div className="adm-row-actions">
            <Badge tone={probValid ? 'success' : 'danger'}>
              Total Pool Aktif: {totalPct.toFixed(2)}%
            </Badge>
            <button type="button" className="adm-btn adm-btn--secondary" onClick={addReward}>
              <AdminIcon name="plus" size={15} />
              Tambah Hadiah Pool
            </button>
          </div>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Ikon & Nama</th>
                <th>Tipe & Selektor Katalog</th>
                <th>Rarity</th>
                <th>Qty</th>
                <th>Prob (%)</th>
                <th>Kompensasi Duplikat</th>
                <th>Aktif</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {(currentBox.rewards || []).map((rw, idx) => (
                <tr key={rw.id} style={{ opacity: rw.isActive !== false ? 1 : 0.55 }}>
                  <td>
                    <div className="adm-stack" style={{ gap: 6 }}>
                      <div className="adm-row-actions">
                        <div className="adm-wr-asset-thumb">
                          <img src={resolveRewardImg(rw)} alt="" />
                        </div>
                        <input
                          type="text"
                          className="adm-input"
                          value={rw.name || ''}
                          onChange={e => updateReward(idx, { name: e.target.value })}
                        />
                      </div>
                      <select
                        className="adm-select adm-select--sm"
                        aria-label={`Aset gambar ${rw.name}`}
                        value={resolveRewardImg(rw)}
                        onChange={e => updateReward(idx, { icon: e.target.value, imageUrl: e.target.value })}
                      >
                        {assetOptions.map(a => (
                          <option key={a.id} value={a.url}>{a.label}</option>
                        ))}
                      </select>
                    </div>
                  </td>
                  <td>
                    <div className="adm-stack" style={{ gap: 6 }}>
                      <select
                        className="adm-select adm-select--sm"
                        value={rw.rewardType}
                        onChange={e => updateReward(idx, { rewardType: e.target.value })}
                      >
                        {BOX_REWARD_TYPES.map(t => (
                          <option key={t.value} value={t.value}>{t.label}</option>
                        ))}
                      </select>

                      {(rw.rewardType === 'ludo_skin' || rw.rewardType === 'temp_ludo_skin') && (
                        <div className="adm-stack" style={{ gap: 6 }}>
                          <select
                            className="adm-select adm-select--sm"
                            value={rw.skinSelectionMode || 'individual'}
                            onChange={e => updateReward(idx, { skinSelectionMode: e.target.value })}
                          >
                            <option value="individual">Pilih Skin Spesifik</option>
                            <option value="by_rarity">Acak Berdasarkan Rarity</option>
                            <option value="all">Acak Semua Katalog Skin</option>
                          </select>

                          {rw.skinSelectionMode === 'by_rarity' && (
                            <select
                              className="adm-select adm-select--sm"
                              value={rw.skinRarity || 'Common'}
                              onChange={e => updateReward(idx, { skinRarity: e.target.value })}
                            >
                              {RARITIES.map(r => (
                                <option key={r} value={r}>Rarity: {r}</option>
                              ))}
                            </select>
                          )}

                          {(!rw.skinSelectionMode || rw.skinSelectionMode === 'individual') && (
                            <select
                              className="adm-select adm-select--sm"
                              value={rw.inventoryRef || ''}
                              onChange={e => updateReward(idx, { inventoryRef: e.target.value })}
                            >
                              <option value="">-- Pilih Skin JakLudo --</option>
                              {skins.map(sk => (
                                <option key={sk.id} value={sk.id}>
                                  {sk.name} ({sk.rarity} · {sk.priceDiamonds} Diamonds)
                                </option>
                              ))}
                            </select>
                          )}

                          {rw.rewardType === 'temp_ludo_skin' && (
                            <div className="adm-row-actions">
                              <span style={{ fontSize: 11 }}>Durasi Trial (hari):</span>
                              <input
                                type="number"
                                min="1"
                                max="365"
                                className="adm-input adm-wr-num-sm"
                                value={rw.trialDays ?? 7}
                                onChange={e => updateReward(idx, { trialDays: Math.max(1, Math.trunc(Number(e.target.value))) })}
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {rw.rewardType === 'shop_item' && (
                        <select
                          className="adm-select adm-select--sm"
                          value={rw.inventoryRef || ''}
                          onChange={e => updateReward(idx, { inventoryRef: e.target.value })}
                        >
                          <option value="">Pilih Item...</option>
                          {shopItems.map(it => (
                            <option key={it.id} value={it.id}>{it.name} ({it.game})</option>
                          ))}
                        </select>
                      )}
                    </div>
                  </td>
                  <td>
                    <select
                      className="adm-select adm-select--sm"
                      value={rw.rarity || 'Common'}
                      onChange={e => updateReward(idx, { rarity: e.target.value })}
                    >
                      {RARITIES.map(r => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      className="adm-input adm-wr-num-sm"
                      value={rw.quantity ?? 1}
                      onChange={e => updateReward(idx, { quantity: Math.max(0, Math.trunc(Number(e.target.value))) })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      className="adm-input adm-wr-num-sm"
                      value={rw.probability ?? 0}
                      onChange={e => updateReward(idx, { probability: Number(e.target.value) })}
                    />
                  </td>
                  <td>
                    {(rw.rewardType === 'ludo_skin' || rw.rewardType === 'temp_ludo_skin') ? (
                      <div className="adm-stack" style={{ gap: 4 }}>
                        <label className="adm-wr-check-item">
                          <input
                            type="checkbox"
                            checked={Boolean(rw.duplicateCompensation?.enabled)}
                            onChange={e =>
                              updateReward(idx, {
                                duplicateCompensation: {
                                  ...(rw.duplicateCompensation || { rewardType: 'coins', quantity: 2 }),
                                  enabled: e.target.checked
                                }
                              })
                            }
                          />
                          <span>Aktifkan</span>
                        </label>
                        {rw.duplicateCompensation?.enabled && (
                          <div className="adm-row-actions">
                            <input
                              type="number"
                              min="1"
                              className="adm-input adm-wr-num-sm"
                              value={rw.duplicateCompensation?.quantity ?? 2}
                              onChange={e =>
                                updateReward(idx, {
                                  duplicateCompensation: {
                                    ...rw.duplicateCompensation,
                                    quantity: Math.max(1, Math.trunc(Number(e.target.value)))
                                  }
                                })
                              }
                            />
                            <select
                              className="adm-select adm-select--sm"
                              value={rw.duplicateCompensation?.rewardType || 'coins'}
                              onChange={e =>
                                updateReward(idx, {
                                  duplicateCompensation: {
                                    ...rw.duplicateCompensation,
                                    rewardType: e.target.value
                                  }
                                })
                              }
                            >
                              <option value="coins">Coins</option>
                              <option value="diamonds">Diamonds</option>
                            </select>
                          </div>
                        )}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--adm-text-3)', fontSize: 12 }}>N/A</span>
                    )}
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={rw.isActive !== false}
                      onChange={e => updateReward(idx, { isActive: e.target.checked })}
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="adm-icon-btn"
                      disabled={currentBox.rewards.length <= 1}
                      onClick={() => removeReward(idx)}
                      title="Hapus item"
                    >
                      <AdminIcon name="trash" size={16} />
                    </button>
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
            <h3>Pratinjau & Simulasi Virtual Draw (Read-Only)</h3>
            <p>Uji distribusi probabilitas tanpa memberikan hadiah sungguhan ataupun menulis ke ledger transaksi pemain. Simpan draft terlebih dahulu sebelum simulasi jika baru mengubah bobot.</p>
          </div>
          <div className="adm-row-actions">
            <select
              className="adm-select adm-select--sm"
              value={simIterations}
              onChange={e => setSimIterations(Number(e.target.value))}
            >
              <option value={100}>100 Draw</option>
              <option value={1000}>1.000 Draw</option>
              <option value={5000}>5.000 Draw</option>
              <option value={10000}>10.000 Draw</option>
            </select>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              disabled={simulationBusy}
              onClick={() => onRunSimulation(currentBox.id, simIterations)}
            >
              {simulationBusy ? 'Menjalankan...' : 'Jalankan Simulasi Virtual'}
            </button>
          </div>
        </div>

        {simulationResult && simulationResult.boxId === currentBox.id ? (
          <div className="adm-stack">
            <div className="adm-pills">
              <span className="adm-pill-info">Total Draw: <strong>{simulationResult.iterations.toLocaleString('id-ID')}</strong></span>
              <span className="adm-pill-info">Total Coins: <strong>{simulationResult.totals.coins.toLocaleString('id-ID')}</strong></span>
              <span className="adm-pill-info">Total Diamonds: <strong>{simulationResult.totals.diamonds.toLocaleString('id-ID')}</strong></span>
              <span className="adm-pill-info">Skin Permanen: <strong>{simulationResult.totals.permSkins}</strong></span>
              <span className="adm-pill-info">Skin Trial: <strong>{simulationResult.totals.tempSkins}</strong></span>
              <Badge tone="info">Mode Read-Only (Tanpa Efek Saldo)</Badge>
            </div>

            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Hadiah</th>
                    <th>Rarity</th>
                    <th>Qty</th>
                    <th>Bobot CMS</th>
                    <th>Hasil Simulasi</th>
                    <th>Total Hit</th>
                  </tr>
                </thead>
                <tbody>
                  {simulationResult.breakdown.map(row => (
                    <tr key={row.id}>
                      <td><strong>{row.name}</strong></td>
                      <td><Badge tone="neutral">{row.rarity}</Badge></td>
                      <td>{row.quantity}</td>
                      <td>{row.configuredProbability}%</td>
                      <td><strong>{row.simulatedProbability}%</strong></td>
                      <td>{row.hits.toLocaleString('id-ID')}x</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p style={{ color: 'var(--adm-text-3)', margin: 0 }}>
            Klik &quot;Jalankan Simulasi Virtual&quot; untuk melihat estimasi distribusi hadiah dari {currentBox.name}.
          </p>
        )}
      </section>
    </div>
  );
}
