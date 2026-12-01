import React from 'react';
import AdminIcon from '../AdminIcons';

const CATEGORY_LABELS = [
  { key: 'coins', label: 'Coins' },
  { key: 'diamonds', label: 'Diamonds' },
  { key: 'ludo_skin', label: 'JakLudo Skin (Permanen)' },
  { key: 'temp_ludo_skin', label: 'JakLudo Skin (Trial Sementara)' },
  { key: 'mystery_box', label: 'Mystery Box' },
  { key: 'shop_item', label: 'Item Toko (Custom/Inventory)' }
];

const TIMEZONES = [
  'Asia/Jakarta',
  'Asia/Makassar',
  'Asia/Jayapura',
  'Asia/Singapore',
  'UTC'
];

export default function GlobalSettingsTab({ settings, onChangeSettings, onSaveSettings, busy }) {
  if (!settings) return null;

  const toggleCategory = key => {
    onChangeSettings({
      ...settings,
      enabledCategories: {
        ...(settings.enabledCategories || {}),
        [key]: !(settings.enabledCategories?.[key] !== false)
      }
    });
  };

  return (
    <div className="adm-stack">
      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Kontrol Fitur Global Weekly Rewards</h3>
            <p>Aktifkan atau matikan sistem secara global maupun per modul tanpa mengubah kode sumber.</p>
          </div>
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={busy}
            onClick={onSaveSettings}
          >
            <AdminIcon name="check" size={15} />
            {busy ? 'Menyimpan...' : 'Simpan Pengaturan Global'}
          </button>
        </div>

        <div className="adm-wr-toggles">
          <label className="adm-wr-toggle-card">
            <div>
              <strong>Status Global Weekly Rewards</strong>
              <span>Menampilkan atau menyembunyikan seluruh fitur Weekly Rewards untuk pemain</span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.enabled)}
              onChange={e => onChangeSettings({ ...settings, enabled: e.target.checked })}
            />
          </label>

          <label className="adm-wr-toggle-card">
            <div>
              <strong>Daily Roulette</strong>
              <span>Mengizinkan putaran roda hadiah harian (1x per hari)</span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.dailyRouletteEnabled)}
              onChange={e => onChangeSettings({ ...settings, dailyRouletteEnabled: e.target.checked })}
            />
          </label>

          <label className="adm-wr-toggle-card">
            <div>
              <strong>Weekly Login Streak</strong>
              <span>Pelacakan progres 7 hari berturut-turut</span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.weeklyStreakEnabled)}
              onChange={e => onChangeSettings({ ...settings, weeklyStreakEnabled: e.target.checked })}
            />
          </label>

          <label className="adm-wr-toggle-card">
            <div>
              <strong>Mystery Box</strong>
              <span>Pembukaan kotak kejutan berhadiah Coins, Diamonds & Skin</span>
            </div>
            <input
              type="checkbox"
              checked={Boolean(settings.mysteryBoxEnabled)}
              onChange={e => onChangeSettings({ ...settings, mysteryBoxEnabled: e.target.checked })}
            />
          </label>

          <label className="adm-wr-toggle-card">
            <div>
              <strong>Cegah Klaim Ganda Lintas Kampanye</strong>
              <span>Mencegah pemain mengklaim hadiah harian ganda saat ada jadwal kampanye tumpang tindih</span>
            </div>
            <input
              type="checkbox"
              checked={settings.preventOverlappingClaims !== false}
              onChange={e => onChangeSettings({ ...settings, preventOverlappingClaims: e.target.checked })}
            />
          </label>
        </div>
      </section>

      <div className="adm-two-col">
        <section className="adm-card">
          <div className="adm-card__head">
            <div>
              <h3>Kategori Hadiah Aktif</h3>
              <p>Nonaktifkan jenis hadiah tertentu agar otomatis dilewati dalam undian pemain.</p>
            </div>
          </div>

          <div className="adm-wr-cat-grid">
            {CATEGORY_LABELS.map(cat => (
              <label key={cat.key} className="adm-wr-check-item">
                <input
                  type="checkbox"
                  checked={settings.enabledCategories?.[cat.key] !== false}
                  onChange={() => toggleCategory(cat.key)}
                />
                <span>{cat.label}</span>
              </label>
            ))}
          </div>
        </section>

        <section className="adm-card">
          <div className="adm-card__head">
            <div>
              <h3>Timezone & Batas Anggaran Ekonomi</h3>
              <p>Standar zona waktu default serta target persentase emisi Coins terhadap paket termurah C.</p>
            </div>
          </div>

          <div className="adm-form">
            <div className="adm-field">
              <label className="adm-label" htmlFor="wr-default-tz">Default Timezone</label>
              <select
                id="wr-default-tz"
                className="adm-select"
                value={settings.defaultTimezone || 'Asia/Jakarta'}
                onChange={e => onChangeSettings({ ...settings, defaultTimezone: e.target.value })}
              >
                {TIMEZONES.map(tz => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </select>
            </div>

            <div className="adm-form-grid">
              <div className="adm-field">
                <label className="adm-label" htmlFor="wr-budget-min">Target Min (% dari Paket C)</label>
                <input
                  id="wr-budget-min"
                  type="number"
                  step="0.5"
                  min="0"
                  max="500"
                  className="adm-input"
                  value={settings.weeklyCoinsBudgetMinPct ?? 10}
                  onChange={e => onChangeSettings({ ...settings, weeklyCoinsBudgetMinPct: Number(e.target.value) })}
                />
              </div>

              <div className="adm-field">
                <label className="adm-label" htmlFor="wr-budget-max">Batas Maks (% dari Paket C)</label>
                <input
                  id="wr-budget-max"
                  type="number"
                  step="0.5"
                  min="0"
                  max="500"
                  className="adm-input"
                  value={settings.weeklyCoinsBudgetMaxPct ?? 15}
                  onChange={e => onChangeSettings({ ...settings, weeklyCoinsBudgetMaxPct: Number(e.target.value) })}
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
