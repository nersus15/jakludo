import React, { useState } from 'react';
import AdminIcon from '../AdminIcons';
import Badge from '../Badge';

const ROULETTE_TYPES = [
  { value: 'coins', label: 'Coins' },
  { value: 'diamonds', label: 'Diamonds' },
  { value: 'ludo_skin', label: 'JakLudo Skin (Permanen)' },
  { value: 'temp_ludo_skin', label: 'JakLudo Skin (Trial Sementara)' },
  { value: 'mystery_box', label: 'Mystery Box' },
  { value: 'shop_item', label: 'Item Toko Custom' }
];

const FALLBACK_ASSETS = [
  { id: 'coin_small', label: 'Small Coins (SVG)', url: '/rewards/coin-small.svg', format: 'svg', builtin: true },
  { id: 'coin_medium', label: 'Medium Coins (SVG)', url: '/rewards/coin-medium.svg', format: 'svg', builtin: true },
  { id: 'coin_large', label: 'Large Coins Pouch (SVG)', url: '/rewards/coin-large.svg', format: 'svg', builtin: true },
  { id: 'coin_jackpot', label: 'Jackpot Trophy (SVG)', url: '/rewards/coin-jackpot.svg', format: 'svg', builtin: true },
  { id: 'coin_mega', label: 'Mega Jackpot Crown (SVG)', url: '/rewards/coin-mega.svg', format: 'svg', builtin: true },
  { id: 'diamond', label: 'Diamond Gem (SVG)', url: '/rewards/diamond.svg', format: 'svg', builtin: true },
  { id: 'mystery_box', label: 'Mystery Box (SVG)', url: '/rewards/mystery-box.svg', format: 'svg', builtin: true },
  { id: 'ludo_skin', label: 'JakLudo Skin Pawn (SVG)', url: '/rewards/ludo-skin.svg', format: 'svg', builtin: true },
  { id: 'shop_item', label: 'Item Toko (SVG)', url: '/rewards/shop-item.svg', format: 'svg', builtin: true }
];

function resolveSlotPreviewUrl(slot) {
  const candidate = String(slot?.imageUrl || slot?.icon || '').trim();
  if (/^(\/|https?:\/\/)/i.test(candidate)) return candidate;
  return '/rewards/coin-small.svg';
}

export default function RouletteConfigTab({
  campaign,
  liveCatalog,
  rouletteAssets = [],
  onUploadAsset,
  onToast,
  onUpdateSlots,
  onSaveDraft,
  onPublishCampaign,
  busy
}) {
  const [uploadingSlotIdx, setUploadingSlotIdx] = useState(-1);
  const slots = campaign?.draftConfig?.rouletteSlots || [];
  const boxes = campaign?.draftConfig?.mysteryBoxes || [];
  const skins = liveCatalog?.ludoSkins || [];
  const shopItems = liveCatalog?.shopItems || [];
  const assetOptions = rouletteAssets.length > 0 ? rouletteAssets : FALLBACK_ASSETS;

  const activeSlots = slots.filter(s => s.isActive !== false);
  const totalActiveBps = activeSlots.reduce((acc, s) => acc + Math.round(Number(s.probability || 0) * 100), 0);
  const totalActivePct = totalActiveBps / 100;
  const isProbValid = totalActiveBps === 10000 && activeSlots.length > 0;

  const updateSlot = (idx, patch) => {
    const next = slots.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    onUpdateSlots(next);
  };

  const addSlot = () => {
    const nextOrder = slots.reduce((m, s) => Math.max(m, Number(s.displayOrder || 0)), 0) + 1;
    onUpdateSlots([
      ...slots,
      {
        id: `slot_${Date.now().toString(36)}`,
        name: 'Hadiah Baru',
        rewardType: 'coins',
        icon: '/rewards/coin-small.svg',
        imageUrl: '/rewards/coin-small.svg',
        quantity: 1,
        probability: 0,
        displayColor: '#38bdf8',
        displayOrder: nextOrder,
        isActive: true,
        description: '',
        inventoryRef: '',
        skinSelectionMode: 'individual',
        skinRarity: 'Common',
        trialDays: 7,
        metadata: {}
      }
    ]);
  };

  const removeSlot = idx => {
    if (slots.length <= 1) return;
    onUpdateSlots(slots.filter((_, i) => i !== idx));
  };

  const handleFileChange = async (idx, e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadAsset) return;
    setUploadingSlotIdx(idx);
    try {
      const uploaded = await onUploadAsset(file);
      if (uploaded?.url) {
        updateSlot(idx, { imageUrl: uploaded.url, icon: uploaded.url });
      }
    } catch (err) {
      onToast?.('error', err.message || 'Gagal mengunggah aset gambar SVG/PNG.');
    } finally {
      setUploadingSlotIdx(-1);
    }
  };

  return (
    <div className="adm-stack">
      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Konfigurasi Daily Roulette ({slots.length} Slot)</h3>
            <p>Gunakan aset gambar SVG/PNG bawaan atau unggah aset kustom. Total probabilitas slot aktif wajib tepat 100%.</p>
          </div>
          <div className="adm-row-actions">
            <Badge tone={isProbValid ? 'success' : 'danger'}>
              Total Aktif: {totalActivePct.toFixed(2)}%
            </Badge>
            <button type="button" className="adm-btn adm-btn--secondary" onClick={addSlot}>
              <AdminIcon name="plus" size={15} />
              Tambah Slot
            </button>
            <button type="button" className="adm-btn adm-btn--secondary" disabled={busy} onClick={onSaveDraft}>
              Simpan Draft
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              disabled={busy || !campaign?.draftValidation?.valid}
              onClick={() => onPublishCampaign(campaign.id, 'Update konfigurasi Daily Roulette')}
            >
              Publish
            </button>
          </div>
        </div>

        {/* Visual Probability Distribution Preview */}
        <div className="adm-wr-prob-box">
          <div className="adm-wr-prob-box__head">
            <span>Pratinjau Distribusi Probabilitas (Slot Aktif)</span>
            <strong>{isProbValid ? 'Valid (100%)' : `Perlu ${totalActivePct > 100 ? 'kurangi' : 'tambah'} ${Math.abs(100 - totalActivePct).toFixed(2)}%`}</strong>
          </div>
          <div className="adm-wr-prob-bar" aria-label="Distribusi probabilitas Daily Roulette">
            {activeSlots.map(s => (
              <div
                key={s.id}
                className="adm-wr-prob-seg"
                title={`${s.name}: ${s.probability}%`}
                style={{
                  width: `${Math.max(0, Number(s.probability || 0))}%`,
                  background: s.displayColor || '#f59e0b'
                }}
              >
                {Number(s.probability) >= 7 ? `${s.probability}%` : ''}
              </div>
            ))}
          </div>
          <div className="adm-wr-prob-legend">
            {activeSlots.map(s => (
              <span key={s.id} className="adm-wr-legend-item">
                <i style={{ background: s.displayColor || '#f59e0b' }} />
                <img
                  src={resolveSlotPreviewUrl(s)}
                  alt=""
                  className="adm-wr-legend-img"
                />
                <span>{s.name} ({s.probability}%)</span>
              </span>
            ))}
          </div>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Urutan</th>
                <th>Warna & Aset Gambar (SVG/PNG)</th>
                <th>Nama Hadiah</th>
                <th>Tipe & Referensi</th>
                <th>Qty</th>
                <th>Prob (%)</th>
                <th>Aktif</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {slots.map((s, idx) => {
                const imgUrl = resolveSlotPreviewUrl(s);
                const isCustomPreset = assetOptions.some(a => a.url === imgUrl);
                return (
                  <tr key={s.id} style={{ opacity: s.isActive !== false ? 1 : 0.55 }}>
                    <td>
                      <input
                        type="number"
                        className="adm-input adm-wr-num-sm"
                        value={s.displayOrder ?? idx + 1}
                        onChange={e => updateSlot(idx, { displayOrder: Math.trunc(Number(e.target.value)) })}
                      />
                    </td>
                    <td>
                      <div className="adm-wr-asset-cell">
                        <div className="adm-row-actions">
                          <input
                            type="color"
                            aria-label={`Warna ${s.name}`}
                            value={s.displayColor || '#f59e0b'}
                            onChange={e => updateSlot(idx, { displayColor: e.target.value })}
                            style={{ width: 32, height: 36, padding: 2, borderRadius: 6, border: '1px solid var(--adm-border)', flexShrink: 0 }}
                          />
                          <div className="adm-wr-asset-thumb">
                            <img src={imgUrl} alt={s.name || 'Reward asset'} />
                          </div>
                          <label className="adm-btn adm-btn--secondary adm-btn--xs adm-wr-upload-btn">
                            <span>{uploadingSlotIdx === idx ? 'Mengunggah...' : 'Upload SVG/PNG'}</span>
                            <input
                              type="file"
                              accept=".svg,.png,image/svg+xml,image/png"
                              disabled={uploadingSlotIdx === idx}
                              onChange={e => handleFileChange(idx, e)}
                            />
                          </label>
                        </div>

                        <select
                          className="adm-select adm-select--sm"
                          aria-label={`Pilih aset gambar untuk ${s.name}`}
                          value={isCustomPreset ? imgUrl : ''}
                          onChange={e => {
                            if (e.target.value) {
                              updateSlot(idx, { imageUrl: e.target.value, icon: e.target.value });
                            }
                          }}
                        >
                          {!isCustomPreset && <option value="">URL Kustom Aktif</option>}
                          {assetOptions.map(asset => (
                            <option key={asset.id} value={asset.url}>
                              {asset.label}
                            </option>
                          ))}
                        </select>

                        <input
                          type="text"
                          className="adm-input adm-wr-url-input"
                          placeholder="/rewards/coin-small.svg atau URL .svg/.png"
                          aria-label={`URL aset gambar untuk ${s.name}`}
                          value={s.imageUrl || s.icon || ''}
                          onChange={e => updateSlot(idx, { imageUrl: e.target.value, icon: e.target.value })}
                        />
                      </div>
                    </td>
                    <td>
                      <input
                        type="text"
                        className="adm-input"
                        value={s.name || ''}
                        onChange={e => updateSlot(idx, { name: e.target.value })}
                      />
                    </td>
                    <td>
                      <div className="adm-stack" style={{ gap: 6 }}>
                        <select
                          className="adm-select adm-select--sm"
                          value={s.rewardType}
                          onChange={e => updateSlot(idx, { rewardType: e.target.value })}
                        >
                          {ROULETTE_TYPES.map(t => (
                            <option key={t.value} value={t.value}>{t.label}</option>
                          ))}
                        </select>

                        {(s.rewardType === 'ludo_skin' || s.rewardType === 'temp_ludo_skin') && (
                          <div className="adm-row-actions">
                            <select
                              className="adm-select adm-select--sm"
                              value={s.inventoryRef || ''}
                              onChange={e => updateSlot(idx, { inventoryRef: e.target.value, skinSelectionMode: e.target.value ? 'individual' : 'by_rarity' })}
                            >
                              <option value="">Acak Rarity: {s.skinRarity || 'Common'}</option>
                              {skins.map(sk => (
                                <option key={sk.id} value={sk.id}>{sk.name} ({sk.rarity})</option>
                              ))}
                            </select>
                            {s.rewardType === 'temp_ludo_skin' && (
                              <input
                                type="number"
                                min="1"
                                max="365"
                                className="adm-input adm-wr-num-sm"
                                title="Durasi trial (hari)"
                                value={s.trialDays ?? 7}
                                onChange={e => updateSlot(idx, { trialDays: Math.max(1, Math.trunc(Number(e.target.value))) })}
                              />
                            )}
                          </div>
                        )}

                        {s.rewardType === 'shop_item' && (
                          <select
                            className="adm-select adm-select--sm"
                            value={s.inventoryRef || ''}
                            onChange={e => updateSlot(idx, { inventoryRef: e.target.value })}
                          >
                            <option value="">Pilih Item...</option>
                            {shopItems.map(it => (
                              <option key={it.id} value={it.id}>{it.name} ({it.game})</option>
                            ))}
                          </select>
                        )}

                        {s.rewardType === 'mystery_box' && (
                          <select
                            className="adm-select adm-select--sm"
                            value={s.inventoryRef || ''}
                            onChange={e => updateSlot(idx, { inventoryRef: e.target.value })}
                          >
                            {boxes.map(b => (
                              <option key={b.id} value={b.id}>{b.name}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        className="adm-input adm-wr-num-sm"
                        value={s.quantity ?? 0}
                        onChange={e => updateSlot(idx, { quantity: Math.max(0, Math.trunc(Number(e.target.value))) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        className="adm-input adm-wr-num-sm"
                        value={s.probability ?? 0}
                        onChange={e => updateSlot(idx, { probability: Number(e.target.value) })}
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={s.isActive !== false}
                        onChange={e => updateSlot(idx, { isActive: e.target.checked })}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="adm-icon-btn"
                        title="Hapus slot"
                        disabled={slots.length <= 1}
                        onClick={() => removeSlot(idx)}
                      >
                        <AdminIcon name="trash" size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
