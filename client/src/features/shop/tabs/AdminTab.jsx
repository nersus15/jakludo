import { SKIN_SKILL_PARAM_LABELS, formatDateTime, formatIdr } from '../utils';

export default function AdminTab({
  adminOverview,
  adminLoading,
  loadAdminOverview,
  adminSubTab,
  setAdminSubTab,
  adminSettingsForm,
  setAdminSettingsForm,
  saveAdminSettings,
  adminPkgForm,
  setAdminPkgForm,
  saveAdminPackage,
  adminSkinForm,
  setAdminSkinForm,
  saveAdminSkin,
  adminAdjustForm,
  setAdminAdjustForm,
  submitAdminAdjustment
}) {
  return (
    <section className="shop-section" aria-label="Dashboard Admin Ekonomi">
      <div className="shop-toolbar card">
        <div className="admin-subtabs">
          {[
            { id: 'config', label: '⚙️ Kurs Konversi' },
            { id: 'packages', label: '📦 Paket Top-Up' },
            { id: 'skins', label: '🎨 Kelola Skin' },
            { id: 'adjust', label: '💎 Penyesuaian Saldo' },
            { id: 'logs', label: '📋 Log Pembayaran' }
          ].map(s => (
            <button
              key={s.id}
              type="button"
              className={`btn btn--sm ${adminSubTab === s.id ? 'btn--primary' : 'btn--secondary'}`}
              onClick={() => setAdminSubTab(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn--ghost btn--sm" onClick={loadAdminOverview} disabled={adminLoading}>
          {adminLoading ? 'Memuat...' : 'Refresh'}
        </button>
      </div>

      {adminOverview?.summary && (
        <div className="shop-kpi-grid">
          <div className="shop-kpi card">
            <span className="muted">Diamonds Beredar</span>
            <strong>{adminOverview.summary.totalDiamondsCirculating.toLocaleString('id-ID')} 💎</strong>
          </div>
          <div className="shop-kpi card">
            <span className="muted">Order Top-Up Lunas</span>
            <strong>{adminOverview.summary.totalPaidOrders} Order</strong>
          </div>
          <div className="shop-kpi card">
            <span className="muted">Total Revenue</span>
            <strong>{formatIdr(adminOverview.summary.totalRevenueIdr)}</strong>
          </div>
          <div className="shop-kpi card">
            <span className="muted">Skin Terjual / Konversi</span>
            <strong>{adminOverview.summary.totalSkinsSold} Skin · {adminOverview.summary.totalConversions} Konv</strong>
          </div>
        </div>
      )}

      {adminSubTab === 'config' && (
        <form className="card admin-econ-form" onSubmit={saveAdminSettings}>
          <h3>Pengaturan Kurs Diamonds ↔ Coins</h3>
          <p className="muted">
            Konversi Diamonds → Coins ditutup untuk pemain. Kurs di bawah berlaku untuk API konversi.
          </p>
          <div className="admin-form-grid">
            <label>
              <span>Coins per 1 Diamond</span>
              <input
                type="number"
                className="input"
                min={1}
                value={adminSettingsForm.coinsPerDiamond}
                onChange={e => setAdminSettingsForm(f => ({ ...f, coinsPerDiamond: e.target.value }))}
              />
            </label>
            <label>
              <span>Minimum Konversi (Diamonds)</span>
              <input
                type="number"
                className="input"
                min={1}
                value={adminSettingsForm.minConvertDiamonds}
                onChange={e => setAdminSettingsForm(f => ({ ...f, minConvertDiamonds: e.target.value }))}
              />
            </label>
            <label>
              <span>Maksimum Konversi (Diamonds)</span>
              <input
                type="number"
                className="input"
                min={1}
                value={adminSettingsForm.maxConvertDiamonds}
                onChange={e => setAdminSettingsForm(f => ({ ...f, maxConvertDiamonds: e.target.value }))}
              />
            </label>
            <label className="admin-checkbox-label">
              <input
                type="checkbox"
                checked={Boolean(adminSettingsForm.conversionEnabled)}
                onChange={e => setAdminSettingsForm(f => ({ ...f, conversionEnabled: e.target.checked }))}
              />
              <span>Aktifkan Fitur Konversi</span>
            </label>
          </div>
          <button type="submit" className="btn btn--primary">Simpan Pengaturan</button>
        </form>
      )}

      {adminSubTab === 'packages' && (
        <div className="shop-section">
          <form className="card admin-econ-form" onSubmit={saveAdminPackage}>
            <h3>{adminPkgForm.id ? `Edit Paket (${adminPkgForm.id})` : 'Tambah Paket Diamond Baru'}</h3>
            <div className="admin-form-grid">
              <label>
                <span>Nama Paket</span>
                <input className="input" value={adminPkgForm.name} onChange={e => setAdminPkgForm(f => ({ ...f, name: e.target.value }))} required />
              </label>
              <label>
                <span>Diamonds</span>
                <input type="number" className="input" min={1} value={adminPkgForm.diamonds} onChange={e => setAdminPkgForm(f => ({ ...f, diamonds: e.target.value }))} required />
              </label>
              <label>
                <span>Bonus Diamonds</span>
                <input type="number" className="input" min={0} value={adminPkgForm.bonusDiamonds} onChange={e => setAdminPkgForm(f => ({ ...f, bonusDiamonds: e.target.value }))} />
              </label>
              <label>
                <span>Harga (IDR)</span>
                <input type="number" className="input" min={1000} value={adminPkgForm.priceIdr} onChange={e => setAdminPkgForm(f => ({ ...f, priceIdr: e.target.value }))} required />
              </label>
              <label>
                <span>Badge Promo</span>
                <input className="input" value={adminPkgForm.badge} onChange={e => setAdminPkgForm(f => ({ ...f, badge: e.target.value }))} />
              </label>
              <label className="admin-checkbox-label">
                <input type="checkbox" checked={Boolean(adminPkgForm.isActive)} onChange={e => setAdminPkgForm(f => ({ ...f, isActive: e.target.checked }))} />
                <span>Aktif Dijual</span>
              </label>
            </div>
            <div className="admin-form-actions">
              <button type="submit" className="btn btn--primary">Simpan Paket</button>
              {adminPkgForm.id && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setAdminPkgForm({ id: '', name: '', diamonds: 10, bonusDiamonds: 0, priceIdr: 5000, badge: '', sortOrder: 5, isActive: true })}
                >
                  Mode Tambah Baru
                </button>
              )}
            </div>
          </form>

          <div className="card tx-table-wrap">
            <table className="tx-table">
              <thead>
                <tr><th>Paket</th><th>Diamonds</th><th>Harga IDR</th><th>Status</th><th>Aksi</th></tr>
              </thead>
              <tbody>
                {(adminOverview?.packages || []).map(p => (
                  <tr key={p.id}>
                    <td><strong>{p.name}</strong> {p.badge && <span className="badge">{p.badge}</span>}</td>
                    <td>{p.diamonds}{p.bonusDiamonds > 0 ? ` (+${p.bonusDiamonds})` : ''} 💎</td>
                    <td>{formatIdr(p.priceIdr)}</td>
                    <td><span className={`badge ${p.isActive ? 'badge--success' : ''}`}>{p.isActive ? 'Aktif' : 'Nonaktif'}</span></td>
                    <td>
                      <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAdminPkgForm({ ...p })}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {adminSubTab === 'skins' && (
        <div className="shop-section">
          <form className="card admin-econ-form" onSubmit={saveAdminSkin}>
            <h3>{adminSkinForm.id ? `Edit Skin (${adminSkinForm.id})` : 'Tambah Skin Bidak Ludo Baru'}</h3>
            <div className="admin-form-grid">
              <label>
                <span>Nama Skin</span>
                <input className="input" value={adminSkinForm.name} onChange={e => setAdminSkinForm(f => ({ ...f, name: e.target.value }))} required />
              </label>
              <label>
                <span>Harga (10–50 Diamonds)</span>
                <input type="number" className="input" min={10} max={50} value={adminSkinForm.priceDiamonds} onChange={e => setAdminSkinForm(f => ({ ...f, priceDiamonds: e.target.value }))} required />
              </label>
              <label>
                <span>Rarity</span>
                <select className="input" value={adminSkinForm.rarity} onChange={e => setAdminSkinForm(f => ({ ...f, rarity: e.target.value }))}>
                  <option value="Common">Common</option>
                  <option value="Rare">Rare</option>
                  <option value="Epic">Epic</option>
                  <option value="Legendary">Legendary</option>
                </select>
              </label>
              <label>
                <span>Template Visual</span>
                <select className="input" value={adminSkinForm.assetKey} onChange={e => setAdminSkinForm(f => ({ ...f, assetKey: e.target.value }))}>
                  <option value="classic_gold">Classic Gold</option>
                  <option value="ruby_crystal">Ruby Crystal</option>
                  <option value="ocean_blue">Ocean Blue</option>
                  <option value="emerald_green">Emerald Green</option>
                  <option value="galaxy_purple">Galaxy Purple</option>
                  <option value="fire_phoenix">Fire Phoenix</option>
                  <option value="legendary_diamond">Legendary Diamond</option>
                </select>
              </label>
              <label>
                <span>Deskripsi</span>
                <input className="input" value={adminSkinForm.description} onChange={e => setAdminSkinForm(f => ({ ...f, description: e.target.value }))} />
              </label>
              <label className="admin-checkbox-label">
                <input type="checkbox" checked={Boolean(adminSkinForm.isActive)} onChange={e => setAdminSkinForm(f => ({ ...f, isActive: e.target.checked }))} />
                <span>Aktif di Shop</span>
              </label>
            </div>
            <fieldset className="admin-skin-skills">
              <legend>Skill Skin</legend>
              {(adminOverview?.skinSkillCatalog || []).map(def => {
                const current = (adminSkinForm.skills || []).find(k => k.id === def.id);
                const toggle = checked =>
                  setAdminSkinForm(f => {
                    const others = (f.skills || []).filter(k => k.id !== def.id);
                    return { ...f, skills: checked ? [...others, { id: def.id, ...def.defaults }] : others };
                  });
                const setParam = (key, value) =>
                  setAdminSkinForm(f => ({
                    ...f,
                    skills: (f.skills || []).map(k => (k.id === def.id ? { ...k, [key]: value === '' ? '' : Number(value) } : k))
                  }));
                return (
                  <div key={def.id} className="admin-skin-skill">
                    <label className="admin-checkbox-label">
                      <input type="checkbox" checked={Boolean(current)} onChange={e => toggle(e.target.checked)} />
                      <span>{def.icon} {def.label}</span>
                    </label>
                    {current &&
                      Object.keys(def.defaults).map(key => (
                        <label key={key} className="admin-skin-skill__param">
                          <span>{SKIN_SKILL_PARAM_LABELS[key] || key}</span>
                          <input
                            type="number"
                            className="input"
                            min={key === 'charges' ? 0 : 1}
                            max={5}
                            value={current[key] ?? ''}
                            onChange={e => setParam(key, e.target.value)}
                          />
                        </label>
                      ))}
                  </div>
                );
              })}
            </fieldset>
            <div className="admin-form-actions">
              <button type="submit" className="btn btn--primary">Simpan Skin</button>
              {adminSkinForm.id && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setAdminSkinForm({ id: '', name: '', description: '', priceDiamonds: 25, rarity: 'Rare', assetKey: 'classic_gold', accentColor: '#38bdf8', sortOrder: 8, isActive: true, skills: [] })}
                >
                  Mode Tambah Baru
                </button>
              )}
            </div>
          </form>

          <div className="card tx-table-wrap">
            <table className="tx-table">
              <thead>
                <tr><th>Skin</th><th>Rarity</th><th>Harga</th><th>Status</th><th>Aksi</th></tr>
              </thead>
              <tbody>
                {(adminOverview?.skins || []).map(s => (
                  <tr key={s.id}>
                    <td><strong>{s.name}</strong></td>
                    <td>{s.rarity}</td>
                    <td>{s.priceDiamonds} 💎</td>
                    <td><span className={`badge ${s.isActive ? 'badge--success' : ''}`}>{s.isActive ? 'Aktif' : 'Nonaktif'}</span></td>
                    <td>
                      <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAdminSkinForm({ ...s })}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {adminSubTab === 'adjust' && (
        <form className="card admin-econ-form" onSubmit={submitAdminAdjustment}>
          <h3>Penyesuaian / Refund Saldo Diamonds Pemain</h3>
          <div className="admin-form-grid">
            <label>
              <span>Username atau User ID Pemain</span>
              <input className="input" placeholder="contoh: alice" value={adminAdjustForm.userId} onChange={e => setAdminAdjustForm(f => ({ ...f, userId: e.target.value }))} required />
            </label>
            <label>
              <span>Tipe Transaksi</span>
              <select className="input" value={adminAdjustForm.txType} onChange={e => setAdminAdjustForm(f => ({ ...f, txType: e.target.value }))}>
                <option value="ADMIN_ADJUSTMENT">Penyesuaian Saldo (+ / -)</option>
                <option value="REFUND">Refund (+)</option>
              </select>
            </label>
            <label>
              <span>Jumlah Diamonds (+ tambah / - kurang)</span>
              <input type="number" className="input" value={adminAdjustForm.amount} onChange={e => setAdminAdjustForm(f => ({ ...f, amount: e.target.value }))} required />
            </label>
            <label>
              <span>Alasan Audit (Wajib)</span>
              <input className="input" placeholder="Alasan penyesuaian saldo" value={adminAdjustForm.reason} onChange={e => setAdminAdjustForm(f => ({ ...f, reason: e.target.value }))} required />
            </label>
          </div>
          <button type="submit" className="btn btn--primary">Eksekusi Penyesuaian Saldo</button>
        </form>
      )}

      {adminSubTab === 'logs' && (
        <div className="shop-section">
          <div className="card tx-table-wrap">
            <h4>Transaksi Diamonds Terbaru</h4>
            <table className="tx-table">
              <thead>
                <tr><th>Waktu</th><th>Pemain</th><th>Tipe</th><th>Jumlah</th><th>Keterangan</th></tr>
              </thead>
              <tbody>
                {(adminOverview?.transactions || []).slice(0, 25).map(t => (
                  <tr key={t.id}>
                    <td>{formatDateTime(t.createdAt)}</td>
                    <td>{t.username}</td>
                    <td>{t.txType}</td>
                    <td className={t.amount >= 0 ? 'tx-plus' : 'tx-minus'}>{t.amount >= 0 ? `+${t.amount}` : t.amount} 💎</td>
                    <td>{t.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card tx-table-wrap">
            <h4>Log Notifikasi Pembayaran</h4>
            <table className="tx-table">
              <thead>
                <tr><th>Waktu</th><th>Order ID</th><th>Sig Valid</th><th>Result</th><th>Status Proses</th></tr>
              </thead>
              <tbody>
                {(adminOverview?.callbackLogs || []).slice(0, 20).map(l => (
                  <tr key={l.id}>
                    <td>{formatDateTime(l.createdAt)}</td>
                    <td className="code-text">{l.orderId || '-'}</td>
                    <td>{l.signatureValid ? '✅ Valid' : '❌ Ditolak'}</td>
                    <td>{l.resultCode || '-'}</td>
                    <td>{l.processingStatus} — <span className="muted">{l.notes}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
