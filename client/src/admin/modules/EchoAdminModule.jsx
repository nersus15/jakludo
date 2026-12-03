import React, { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../api';
import Badge from '../components/Badge';

const TABS = [
  { id: 'overview', label: 'Analitik & Pengaturan' },
  { id: 'species', label: 'Spesies & Lokasi' },
  { id: 'economy', label: 'Material, Resep & Toko' },
  { id: 'memories', label: 'Memori & Hadiah' }
];

export default function EchoAdminModule({ onToast }) {
  const [tab, setTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState(null);

  const [settingsForm, setSettingsForm] = useState({
    enabled: true,
    xpMultiplier: 1,
    affectionMultiplier: 1,
    maxActiveExplorations: 1,
    talkCooldownSeconds: 20,
    playCooldownSeconds: 60,
    walkCooldownSeconds: 120,
    observeCooldownSeconds: 15,
    giftCoinsCost: 100,
    seasonalEventActive: true,
    seasonalEventName: 'Winter Lantern Memories'
  });

  const [speciesForm, setSpeciesForm] = useState({
    id: '',
    name: '',
    title: '',
    personality: 'Curious and Cheerful',
    element: 'Starlight',
    rarity: 'Common',
    description: '',
    discoveryLocationId: '',
    discoveryHint: '',
    customImageUrl: '',
    isStarter: false,
    isActive: true
  });

  const [locForm, setLocForm] = useState({
    id: '',
    name: '',
    description: '',
    themeKey: 'forest',
    costCoins: 100,
    durationSeconds: 300,
    minLevel: 1,
    minAffection: 0,
    rewardCoinsMin: 70,
    rewardCoinsMax: 130,
    rewardXp: 30,
    rewardAffection: 12,
    isActive: true
  });

  const [shopForm, setShopForm] = useState({
    id: '',
    name: '',
    description: '',
    category: 'habitat_decorations',
    subSlot: 'decoration',
    currency: 'coins',
    price: 150,
    rarity: 'Common',
    previewKey: 'simple_flower',
    isFeatured: false,
    isActive: true
  });

  const [memForm, setMemForm] = useState({
    id: '',
    title: '',
    description: '',
    category: 'Discovery',
    rarity: 'Rare',
    triggerType: 'manual',
    artKey: 'first_meeting',
    isSeasonal: false,
    isActive: true
  });

  const [rewardForm, setRewardForm] = useState({
    id: '',
    rewardScope: 'daily',
    dayIndex: 1,
    title: '',
    description: '',
    rewardType: 'coins',
    rewardRef: '',
    quantity: 100,
    isActive: true
  });

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.get('/api/admin/echo/overview');
      setData(res);
      if (res.settings) setSettingsForm(res.settings);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSaveSettings = async e => {
    e.preventDefault();
    setBusy(true);
    try {
      await adminApi.put('/api/admin/echo/settings', settingsForm);
      onToast?.('success', 'Konfigurasi global ECHO berhasil disimpan.');
      await loadOverview();
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitPost = async (url, body, msg, resetFn = null) => {
    setBusy(true);
    try {
      await adminApi.post(url, body);
      onToast?.('success', msg);
      resetFn?.();
      await loadOverview();
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSoftDelete = async (url, label) => {
    setBusy(true);
    try {
      await adminApi.delete(url);
      onToast?.('success', `${label} dinonaktifkan.`);
      await loadOverview();
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return <div className="adm-loading-box"><span className="adm-spinner" /> Memuat data ECHO Companion...</div>;
  }

  const analytics = data?.analytics || {};

  return (
    <div className="adm-stack">
      <div className="adm-tabs">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            className={`adm-tab ${tab === t.id ? 'is-active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <div className="adm-kpi-grid">
            <div className="adm-card">
              <span className="adm-muted">Total Pemain ECHO</span>
              <strong style={{ fontSize: '1.5rem' }}>{analytics.totalPlayers || 0}</strong>
            </div>
            <div className="adm-card">
              <span className="adm-muted">Aktif Harian / Mingguan</span>
              <strong style={{ fontSize: '1.5rem' }}>{analytics.dailyActivePlayers || 0} / {analytics.weeklyActivePlayers || 0}</strong>
            </div>
            <div className="adm-card">
              <span className="adm-muted">Total Eksplorasi / Memori</span>
              <strong style={{ fontSize: '1.5rem' }}>{analytics.totalExplorations || 0} / {analytics.totalMemoriesCollected || 0}</strong>
            </div>
            <div className="adm-card">
              <span className="adm-muted">Coins &amp; Diamonds Terpakai</span>
              <strong style={{ fontSize: '1.2rem' }}>{analytics.coinsSpentTotal || 0} Coins · {analytics.diamondsSpentTotal || 0} 💎</strong>
            </div>
          </div>

          <form className="adm-card adm-stack" onSubmit={handleSaveSettings}>
            <h3>Konfigurasi Game ECHO</h3>
            <div className="adm-form-grid">
              <label className="adm-checkbox">
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.enabled)}
                  onChange={e => setSettingsForm(s => ({ ...s, enabled: e.target.checked }))}
                />
                <span>Aktifkan Game ECHO untuk Pemain</span>
              </label>
              <label className="adm-checkbox">
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.seasonalEventActive)}
                  onChange={e => setSettingsForm(s => ({ ...s, seasonalEventActive: e.target.checked }))}
                />
                <span>Aktifkan Event Musiman</span>
              </label>
              <label>
                <span>XP Multiplier</span>
                <input type="number" step="0.1" className="adm-input" value={settingsForm.xpMultiplier} onChange={e => setSettingsForm(s => ({ ...s, xpMultiplier: e.target.value }))} />
              </label>
              <label>
                <span>Affection Multiplier</span>
                <input type="number" step="0.1" className="adm-input" value={settingsForm.affectionMultiplier} onChange={e => setSettingsForm(s => ({ ...s, affectionMultiplier: e.target.value }))} />
              </label>
              <label>
                <span>Maks Eksplorasi Aktif</span>
                <input type="number" className="adm-input" value={settingsForm.maxActiveExplorations} onChange={e => setSettingsForm(s => ({ ...s, maxActiveExplorations: e.target.value }))} />
              </label>
              <label>
                <span>Biaya Gift Coins</span>
                <input type="number" className="adm-input" value={settingsForm.giftCoinsCost} onChange={e => setSettingsForm(s => ({ ...s, giftCoinsCost: e.target.value }))} />
              </label>
              <label>
                <span>Cooldown Talk / Play (detik)</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input type="number" className="adm-input" value={settingsForm.talkCooldownSeconds} onChange={e => setSettingsForm(s => ({ ...s, talkCooldownSeconds: e.target.value }))} />
                  <input type="number" className="adm-input" value={settingsForm.playCooldownSeconds} onChange={e => setSettingsForm(s => ({ ...s, playCooldownSeconds: e.target.value }))} />
                </div>
              </label>
              <label>
                <span>Nama Event Musiman</span>
                <input className="adm-input" value={settingsForm.seasonalEventName || ''} onChange={e => setSettingsForm(s => ({ ...s, seasonalEventName: e.target.value }))} />
              </label>
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>Simpan Konfigurasi ECHO</button>
          </form>
        </>
      )}

      {tab === 'species' && (
        <div className="adm-stack">
          <form
            className="adm-card adm-stack"
            onSubmit={e => {
              e.preventDefault();
              submitPost('/api/admin/echo/species', speciesForm, 'Spesies ECHO disimpan.');
            }}
          >
            <h3>Kelola Spesies Echo</h3>
            <div className="adm-form-grid">
              <label><span>ID (opsional saat baru)</span><input className="adm-input" value={speciesForm.id} onChange={e => setSpeciesForm(s => ({ ...s, id: e.target.value }))} /></label>
              <label><span>Nama Spesies</span><input className="adm-input" required value={speciesForm.name} onChange={e => setSpeciesForm(s => ({ ...s, name: e.target.value }))} /></label>
              <label><span>Kepribadian</span><input className="adm-input" value={speciesForm.personality} onChange={e => setSpeciesForm(s => ({ ...s, personality: e.target.value }))} /></label>
              <label><span>Rarity</span>
                <select className="adm-input" value={speciesForm.rarity} onChange={e => setSpeciesForm(s => ({ ...s, rarity: e.target.value }))}>
                  {['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'].map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <label><span>URL Ilustrasi Custom</span><input className="adm-input" value={speciesForm.customImageUrl} onChange={e => setSpeciesForm(s => ({ ...s, customImageUrl: e.target.value }))} /></label>
              <label><span>Deskripsi</span><input className="adm-input" value={speciesForm.description} onChange={e => setSpeciesForm(s => ({ ...s, description: e.target.value }))} /></label>
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>Simpan Spesies</button>
          </form>

          <div className="adm-card">
            <h4>Daftar Spesies ({(data?.species || []).length})</h4>
            <table className="adm-table">
              <thead><tr><th>Nama</th><th>Rarity</th><th>Kepribadian</th><th>Aksi</th></tr></thead>
              <tbody>
                {(data?.species || []).map(sp => (
                  <tr key={sp.id}>
                    <td><strong>{sp.name}</strong></td>
                    <td><Badge tone="brand">{sp.rarity}</Badge></td>
                    <td>{sp.personality}</td>
                    <td>
                      <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setSpeciesForm(sp)}>Edit</button>
                      {sp.id !== 'lumi' && (
                        <button type="button" className="adm-btn adm-btn--ghost" onClick={() => handleSoftDelete(`/api/admin/echo/species/${sp.id}`, sp.name)}>Hapus</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form
            className="adm-card adm-stack"
            onSubmit={e => {
              e.preventDefault();
              submitPost('/api/admin/echo/locations', locForm, 'Lokasi eksplorasi disimpan.');
            }}
          >
            <h3>Kelola Lokasi Eksplorasi</h3>
            <div className="adm-form-grid">
              <label><span>ID Lokasi</span><input className="adm-input" value={locForm.id} onChange={e => setLocForm(s => ({ ...s, id: e.target.value }))} /></label>
              <label><span>Nama Lokasi</span><input className="adm-input" required value={locForm.name} onChange={e => setLocForm(s => ({ ...s, name: e.target.value }))} /></label>
              <label><span>Biaya Coins</span><input type="number" className="adm-input" value={locForm.costCoins} onChange={e => setLocForm(s => ({ ...s, costCoins: Number(e.target.value) }))} /></label>
              <label><span>Durasi (detik)</span><input type="number" className="adm-input" value={locForm.durationSeconds} onChange={e => setLocForm(s => ({ ...s, durationSeconds: Number(e.target.value) }))} /></label>
              <label><span>Level Min</span><input type="number" className="adm-input" value={locForm.minLevel} onChange={e => setLocForm(s => ({ ...s, minLevel: Number(e.target.value) }))} /></label>
              <label><span>Deskripsi</span><input className="adm-input" value={locForm.description} onChange={e => setLocForm(s => ({ ...s, description: e.target.value }))} /></label>
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>Simpan Lokasi</button>
          </form>

          <div className="adm-card">
            <h4>Daftar Lokasi ({(data?.locations || []).length})</h4>
            <table className="adm-table">
              <thead><tr><th>Nama</th><th>Biaya</th><th>Durasi</th><th>Aksi</th></tr></thead>
              <tbody>
                {(data?.locations || []).map(loc => (
                  <tr key={loc.id}>
                    <td><strong>{loc.name}</strong></td>
                    <td>{loc.costCoins} Coins</td>
                    <td>{loc.durationSeconds}s</td>
                    <td>
                      <button type="button" className="adm-btn adm-btn--secondary" onClick={() => setLocForm(loc)}>Edit</button>
                      <button type="button" className="adm-btn adm-btn--ghost" onClick={() => handleSoftDelete(`/api/admin/echo/locations/${loc.id}`, loc.name)}>Nonaktifkan</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'economy' && (
        <div className="adm-stack">
          <form
            className="adm-card adm-stack"
            onSubmit={e => {
              e.preventDefault();
              submitPost('/api/admin/echo/shop-items', shopForm, 'Item toko ECHO disimpan.');
            }}
          >
            <h3>Kelola Katalog Toko ECHO</h3>
            <div className="adm-form-grid">
              <label><span>ID Produk</span><input className="adm-input" value={shopForm.id} onChange={e => setShopForm(s => ({ ...s, id: e.target.value }))} /></label>
              <label><span>Nama Produk</span><input className="adm-input" required value={shopForm.name} onChange={e => setShopForm(s => ({ ...s, name: e.target.value }))} /></label>
              <label><span>Kategori</span>
                <select className="adm-input" value={shopForm.category} onChange={e => setShopForm(s => ({ ...s, category: e.target.value }))}>
                  {['outfits', 'accessories', 'habitat_decorations', 'memory_themes', 'special_animations', 'premium_experiences'].map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label><span>Mata Uang</span>
                <select className="adm-input" value={shopForm.currency} onChange={e => setShopForm(s => ({ ...s, currency: e.target.value }))}>
                  <option value="coins">Coins</option>
                  <option value="diamonds">Diamonds</option>
                </select>
              </label>
              <label><span>Harga</span><input type="number" className="adm-input" value={shopForm.price} onChange={e => setShopForm(s => ({ ...s, price: Number(e.target.value) }))} /></label>
              <label><span>Slot</span><input className="adm-input" value={shopForm.subSlot} onChange={e => setShopForm(s => ({ ...s, subSlot: e.target.value }))} /></label>
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>Simpan Produk Toko</button>
          </form>

          <div className="adm-card">
            <h4>Produk Toko ECHO ({(data?.shopItems || []).length})</h4>
            <table className="adm-table">
              <thead><tr><th>Nama</th><th>Kategori</th><th>Harga</th><th>Aksi</th></tr></thead>
              <tbody>
                {(data?.shopItems || []).map(si => (
                  <tr key={si.id}>
                    <td><strong>{si.name}</strong></td>
                    <td>{si.category}</td>
                    <td>{si.price} {si.currency}</td>
                    <td><button type="button" className="adm-btn adm-btn--secondary" onClick={() => setShopForm(si)}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'memories' && (
        <div className="adm-stack">
          <form
            className="adm-card adm-stack"
            onSubmit={e => {
              e.preventDefault();
              submitPost('/api/admin/echo/memories', memForm, 'Template Memory ECHO disimpan.');
            }}
          >
            <h3>Kelola Template Memory Moments</h3>
            <div className="adm-form-grid">
              <label><span>ID Template</span><input className="adm-input" value={memForm.id} onChange={e => setMemForm(s => ({ ...s, id: e.target.value }))} /></label>
              <label><span>Judul Memory</span><input className="adm-input" required value={memForm.title} onChange={e => setMemForm(s => ({ ...s, title: e.target.value }))} /></label>
              <label><span>Kategori</span>
                <select className="adm-input" value={memForm.category} onChange={e => setMemForm(s => ({ ...s, category: e.target.value }))}>
                  {['Adventure', 'Friendship', 'Discovery', 'Milestone', 'Seasonal'].map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label><span>Deskripsi</span><input className="adm-input" value={memForm.description} onChange={e => setMemForm(s => ({ ...s, description: e.target.value }))} /></label>
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>Simpan Template Memory</button>
          </form>

          <form
            className="adm-card adm-stack"
            onSubmit={e => {
              e.preventDefault();
              submitPost('/api/admin/echo/rewards', rewardForm, 'Jadwal Hadiah ECHO disimpan.');
            }}
          >
            <h3>Kelola Hadiah Harian &amp; Mingguan ECHO</h3>
            <div className="adm-form-grid">
              <label><span>ID Hadiah</span><input className="adm-input" value={rewardForm.id} onChange={e => setRewardForm(s => ({ ...s, id: e.target.value }))} /></label>
              <label><span>Periode</span>
                <select className="adm-input" value={rewardForm.rewardScope} onChange={e => setRewardForm(s => ({ ...s, rewardScope: e.target.value }))}>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </select>
              </label>
              <label><span>Judul Hadiah</span><input className="adm-input" required value={rewardForm.title} onChange={e => setRewardForm(s => ({ ...s, title: e.target.value }))} /></label>
              <label><span>Tipe</span>
                <select className="adm-input" value={rewardForm.rewardType} onChange={e => setRewardForm(s => ({ ...s, rewardType: e.target.value }))}>
                  <option value="coins">Coins</option>
                  <option value="diamonds">Diamonds</option>
                  <option value="item">Item</option>
                </select>
              </label>
              <label><span>Jumlah</span><input type="number" className="adm-input" value={rewardForm.quantity} onChange={e => setRewardForm(s => ({ ...s, quantity: Number(e.target.value) }))} /></label>
            </div>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>Simpan Jadwal Hadiah</button>
          </form>
        </div>
      )}
    </div>
  );
}
