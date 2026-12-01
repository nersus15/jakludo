import React, { useEffect, useState } from 'react';
import AdminIcon from '../AdminIcons';
import AdminModal from '../AdminModal';
import ConfirmDialog from '../ConfirmDialog';
import Badge from '../Badge';
import { formatDateTime } from '../../utils/format';

const WEEKDAY_OPTIONS = [
  { value: 0, label: 'Minggu' },
  { value: 1, label: 'Senin' },
  { value: 2, label: 'Selasa' },
  { value: 3, label: 'Rabu' },
  { value: 4, label: 'Kamis' },
  { value: 5, label: 'Jumat' },
  { value: 6, label: 'Sabtu' }
];

const STATUS_BADGE = {
  draft: { label: 'Draft', tone: 'neutral' },
  scheduled: { label: 'Scheduled', tone: 'info' },
  active: { label: 'Active', tone: 'success' },
  paused: { label: 'Paused', tone: 'warning' },
  ended: { label: 'Ended', tone: 'danger' }
};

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

export default function CampaignsTab({
  campaigns,
  selectedCampaign,
  versions,
  onSelectCampaign,
  onUpdateDraftField,
  onSaveDraft,
  onCreateCampaign,
  onDuplicateCampaign,
  onChangeStatus,
  onPublishCampaign,
  onSeedDec2026,
  onEmailBlast,
  onToast,
  busy
}) {
  const [newName, setNewName] = useState('');
  const [publishNotes, setPublishNotes] = useState('');
  const [blastBusy, setBlastBusy] = useState(false);
  const [blastPreview, setBlastPreview] = useState(null);
  const [blastResult, setBlastResult] = useState(null);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState('html');
  const [testEmail, setTestEmail] = useState('');
  const [confirmBlastOpen, setConfirmBlastOpen] = useState(false);

  const selectedId = selectedCampaign?.id;
  useEffect(() => {
    setBlastPreview(null);
    setBlastResult(null);
  }, [selectedId]);

  if (!selectedCampaign) return null;

  const badge = STATUS_BADGE[selectedCampaign.effectiveStatus] || STATUS_BADGE.draft;

  const handleCreate = e => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateCampaign(newName.trim());
    setNewName('');
  };

  const handleDryRun = async openModal => {
    if (!onEmailBlast) return;
    setBlastBusy(true);
    try {
      const res = await onEmailBlast(selectedCampaign.id, { dryRun: true });
      setBlastPreview(res);
      if (openModal) {
        setPreviewModalOpen(true);
      }
    } catch (err) {
      onToast?.('error', err.message || 'Gagal memuat pratinjau email blast.');
    } finally {
      setBlastBusy(false);
    }
  };

  const handleSendTest = async e => {
    e.preventDefault();
    if (!onEmailBlast || !testEmail.trim()) return;
    setBlastBusy(true);
    try {
      const res = await onEmailBlast(selectedCampaign.id, { dryRun: false, testEmail: testEmail.trim() });
      setBlastResult(res);
    } catch (err) {
      onToast?.('error', err.message || 'Gagal mengirim email uji.');
    } finally {
      setBlastBusy(false);
    }
  };

  const handleConfirmBlast = async () => {
    if (!onEmailBlast) return;
    setBlastBusy(true);
    try {
      const res = await onEmailBlast(selectedCampaign.id, { dryRun: false });
      setBlastResult(res);
      setConfirmBlastOpen(false);
      // Refresh recipient estimate right away so admin sees dedupe state
      const preview = await onEmailBlast(selectedCampaign.id, { dryRun: true });
      setBlastPreview(preview);
    } catch (err) {
      onToast?.('error', err.message || 'Gagal menjadwalkan email blast.');
    } finally {
      setBlastBusy(false);
    }
  };

  return (
    <div className="adm-stack">
      <div className="adm-two-col">
        <section className="adm-card">
          <div className="adm-card__head">
            <div>
              <h3>Daftar Kampanye & Template</h3>
              <p>Kelola beberapa kampanye terjadwal sekaligus, duplikasi template, atau beralih antar kampanye.</p>
            </div>
            {onSeedDec2026 && (
              <button
                type="button"
                className="adm-btn adm-btn--secondary adm-btn--sm"
                disabled={busy}
                onClick={onSeedDec2026}
              >
                <AdminIcon name="check" size={14} />
                Aktifkan Jadwal 2–9 Des 2026
              </button>
            )}
          </div>

          <form className="adm-toolbar" onSubmit={handleCreate}>
            <input
              type="text"
              className="adm-input"
              placeholder="Nama kampanye baru (mis. Event Spesial Akhir Tahun)..."
              value={newName}
              onChange={e => setNewName(e.target.value)}
            />
            <button type="submit" className="adm-btn adm-btn--secondary" disabled={busy || !newName.trim()}>
              <AdminIcon name="plus" size={15} />
              Buat Kampanye
            </button>
          </form>

          <div className="adm-wr-camp-list">
            {campaigns.map(c => {
              const st = STATUS_BADGE[c.effectiveStatus] || STATUS_BADGE.draft;
              const isSelected = c.id === selectedCampaign.id;
              return (
                <div
                  key={c.id}
                  className={`adm-wr-camp-item ${isSelected ? 'is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="adm-wr-camp-item__main"
                    onClick={() => onSelectCampaign(c.id)}
                  >
                    <div className="adm-wr-camp-item__top">
                      <strong>{c.name}</strong>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <div className="adm-wr-camp-item__meta">
                      <span className="adm-mono">{c.id}</span>
                      <span>· v{c.publishedVersion || 0}</span>
                      <span>· {c.timezone}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--xs"
                    disabled={busy}
                    title="Duplikasi sebagai template"
                    onClick={() => onDuplicateCampaign(c.id)}
                  >
                    Duplikat
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <section className="adm-card">
          <div className="adm-card__head">
            <div>
              <h3>Kontrol Identitas & Jadwal Kampanye</h3>
              <p>Perubahan draft hanya tersimpan di draft hingga Anda menekan tombol Publish.</p>
            </div>
            <Badge tone={badge.tone}>{badge.label}</Badge>
          </div>

          <div className="adm-form">
            <div className="adm-field">
              <label className="adm-label" htmlFor="wr-camp-name">Nama Event / Kampanye</label>
              <input
                id="wr-camp-name"
                type="text"
                className="adm-input"
                value={selectedCampaign.draftConfig?.eventName ?? selectedCampaign.name}
                onChange={e => {
                  onUpdateDraftField('name', e.target.value);
                  onUpdateDraftField('draftConfig.eventName', e.target.value);
                }}
              />
            </div>

            <div className="adm-field">
              <label className="adm-label" htmlFor="wr-camp-desc">Deskripsi Event (Tampil di UI Pemain)</label>
              <textarea
                id="wr-camp-desc"
                rows={2}
                className="adm-textarea"
                value={selectedCampaign.draftConfig?.eventDescription ?? selectedCampaign.description}
                onChange={e => {
                  onUpdateDraftField('description', e.target.value);
                  onUpdateDraftField('draftConfig.eventDescription', e.target.value);
                }}
              />
            </div>

            <div className="adm-field">
              <label className="adm-label" htmlFor="wr-camp-banner">URL Banner Opsional</label>
              <input
                id="wr-camp-banner"
                type="url"
                className="adm-input"
                placeholder="https://playgo.devgate.my.id/assets/..."
                value={selectedCampaign.draftConfig?.bannerUrl ?? selectedCampaign.bannerUrl}
                onChange={e => {
                  onUpdateDraftField('bannerUrl', e.target.value);
                  onUpdateDraftField('draftConfig.bannerUrl', e.target.value);
                }}
              />
            </div>

            <div className="adm-form-grid">
              <div className="adm-field">
                <label className="adm-label" htmlFor="wr-start-at">Mulai Kampanye (Opsional)</label>
                <input
                  id="wr-start-at"
                  type="datetime-local"
                  className="adm-input"
                  value={toLocalInputValue(selectedCampaign.startAt)}
                  onChange={e => onUpdateDraftField('startAt', e.target.value ? new Date(e.target.value).toISOString() : null)}
                />
              </div>

              <div className="adm-field">
                <label className="adm-label" htmlFor="wr-end-at">Berakhir Kampanye (Opsional)</label>
                <input
                  id="wr-end-at"
                  type="datetime-local"
                  className="adm-input"
                  value={toLocalInputValue(selectedCampaign.endAt)}
                  onChange={e => onUpdateDraftField('endAt', e.target.value ? new Date(e.target.value).toISOString() : null)}
                />
              </div>
            </div>

            <div className="adm-form-grid">
              <div className="adm-field">
                <label className="adm-label" htmlFor="wr-tz">Timezone Kampanye</label>
                <select
                  id="wr-tz"
                  className="adm-select"
                  value={selectedCampaign.timezone || 'Asia/Jakarta'}
                  onChange={e => onUpdateDraftField('timezone', e.target.value)}
                >
                  <option value="Asia/Jakarta">Asia/Jakarta (WIB)</option>
                  <option value="Asia/Makassar">Asia/Makassar (WITA)</option>
                  <option value="Asia/Jayapura">Asia/Jayapura (WIT)</option>
                  <option value="Asia/Singapore">Asia/Singapore</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>

              <div className="adm-field">
                <label className="adm-label" htmlFor="wr-reset-time">Jam Reset Harian (HH:MM)</label>
                <input
                  id="wr-reset-time"
                  type="time"
                  className="adm-input"
                  value={selectedCampaign.dailyResetTime || '00:00'}
                  onChange={e => onUpdateDraftField('dailyResetTime', e.target.value)}
                />
              </div>
            </div>

            <div className="adm-form-grid">
              <div className="adm-field">
                <label className="adm-label" htmlFor="wr-week-start">Hari Mulai Siklus Mingguan</label>
                <select
                  id="wr-week-start"
                  className="adm-select"
                  value={selectedCampaign.weeklyStartDay ?? 1}
                  onChange={e => onUpdateDraftField('weeklyStartDay', Number(e.target.value))}
                >
                  {WEEKDAY_OPTIONS.map(d => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </div>

              <div className="adm-field">
                <label className="adm-label" htmlFor="wr-week-end">Hari Akhir Siklus Mingguan</label>
                <select
                  id="wr-week-end"
                  className="adm-select"
                  value={selectedCampaign.weeklyEndDay ?? 0}
                  onChange={e => onUpdateDraftField('weeklyEndDay', Number(e.target.value))}
                >
                  {WEEKDAY_OPTIONS.map(d => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="adm-wr-cat-grid">
              <label className="adm-wr-check-item">
                <input
                  type="checkbox"
                  checked={selectedCampaign.recurringEnabled !== false}
                  onChange={e => onUpdateDraftField('recurringEnabled', e.target.checked)}
                />
                <span>Siklus Berulang Mingguan (Reset otomatis setiap minggu)</span>
              </label>

              <label className="adm-wr-check-item">
                <input
                  type="checkbox"
                  checked={Boolean(selectedCampaign.allowOverlapClaims)}
                  onChange={e => onUpdateDraftField('allowOverlapClaims', e.target.checked)}
                />
                <span>Izinkan klaim harian meski ada kampanye lain di hari yang sama</span>
              </label>
            </div>

            <div className="adm-toolbar adm-toolbar--between">
              <div className="adm-row-actions">
                <button type="button" className="adm-btn adm-btn--secondary" disabled={busy} onClick={onSaveDraft}>
                  Simpan Draft
                </button>
                {selectedCampaign.effectiveStatus !== 'paused' && selectedCampaign.effectiveStatus !== 'ended' && (
                  <button
                    type="button"
                    className="adm-btn adm-btn--warning"
                    disabled={busy}
                    onClick={() => onChangeStatus(selectedCampaign.id, 'paused')}
                  >
                    Jeda Event
                  </button>
                )}
                {selectedCampaign.effectiveStatus === 'paused' && (
                  <button
                    type="button"
                    className="adm-btn adm-btn--primary"
                    disabled={busy}
                    onClick={() => onChangeStatus(selectedCampaign.id, 'active')}
                  >
                    Lanjutkan Event
                  </button>
                )}
                {selectedCampaign.effectiveStatus !== 'ended' && (
                  <button
                    type="button"
                    className="adm-btn adm-btn--danger-ghost"
                    disabled={busy}
                    onClick={() => onChangeStatus(selectedCampaign.id, 'ended')}
                  >
                    Akhiri Event
                  </button>
                )}
                {selectedCampaign.effectiveStatus === 'ended' && (
                  <button
                    type="button"
                    className="adm-btn adm-btn--secondary"
                    disabled={busy}
                    onClick={() => onChangeStatus(selectedCampaign.id, 'active')}
                  >
                    Aktifkan Kembali
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Email Blast Kampanye ke Pemain Terdaftar</h3>
            <p>
              Kirim pengumuman editorial Weekly Rewards untuk kampanye <strong>{selectedCampaign.name}</strong> dengan header anti-spam
              (RFC 8058 One-Click Unsubscribe, plain-text twin, dan pengiriman bertahap 1,5 detik per penerima).
            </p>
          </div>
          <div className="adm-row-actions">
            <button
              type="button"
              className="adm-btn adm-btn--secondary adm-btn--sm"
              disabled={busy || blastBusy}
              onClick={() => handleDryRun(true)}
            >
              {blastBusy ? 'Memuat...' : 'Cek Penerima & Pratinjau'}
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary adm-btn--sm"
              disabled={busy || blastBusy}
              onClick={async () => {
                if (!blastPreview) {
                  await handleDryRun(false);
                }
                setConfirmBlastOpen(true);
              }}
            >
              <AdminIcon name="send" size={14} />
              Kirim Email Blast
            </button>
          </div>
        </div>

        <div className="adm-stack">
          {blastPreview && (
            <div className="adm-alert adm-alert--info" role="status">
              <div>
                <strong>Estimasi Audiens ({blastPreview.periodText}):</strong>{' '}
                {blastPreview.eligibleCount} email siap dikirim dari total {blastPreview.totalUsers} akun terdaftar
                {' '}({blastPreview.skippedOptOut || 0} opt-out, {blastPreview.skippedDuplicateEmail || 0} duplikat/bot, {blastPreview.skippedInvalid || 0} tidak valid).{' '}
                <button
                  type="button"
                  className="adm-btn adm-btn--ghost adm-btn--xs"
                  onClick={() => setPreviewModalOpen(true)}
                >
                  Lihat Pratinjau Surat
                </button>
              </div>
            </div>
          )}

          {blastResult && !blastResult.dryRun && (
            <div className="adm-alert adm-alert--success" role="status">
              <div>
                {blastResult.mode === 'test'
                  ? `Email uji dijadwalkan untuk ${blastPreview?.preview?.subject ? 'kampanye ini' : blastResult.eventName}. Cek status pengirimannya di menu Antrean Email.`
                  : `${blastResult.enqueued} email masuk antrean pengiriman bertahap (${blastResult.alreadyQueued || 0} dilewati karena sudah pernah dikirim untuk kampanye ini). Pantau progres di Antrean Email.`}
              </div>
            </div>
          )}

          <form className="adm-toolbar" onSubmit={handleSendTest}>
            <input
              type="email"
              className="adm-input"
              placeholder="Alamat email uji sebelum blast massal (mis. admin@playgo.my.id)..."
              value={testEmail}
              onChange={e => setTestEmail(e.target.value)}
            />
            <button
              type="submit"
              className="adm-btn adm-btn--secondary"
              disabled={busy || blastBusy || !testEmail.trim()}
            >
              <AdminIcon name="send" size={14} />
              Kirim Email Uji
            </button>
          </form>
        </div>
      </section>

      <AdminModal
        isOpen={previewModalOpen && Boolean(blastPreview?.preview)}
        onClose={() => setPreviewModalOpen(false)}
        title={blastPreview?.preview?.subject || 'Pratinjau Email Blast Weekly Rewards'}
        subtitle={`Periode: ${blastPreview?.periodText || '-'} · ${blastPreview?.eligibleCount || 0} penerima memenuhi syarat`}
        size="lg"
        footer={
          <div className="adm-row-actions adm-row-actions--end">
            <button
              type="button"
              className="adm-btn adm-btn--secondary adm-btn--sm"
              onClick={() => setPreviewModalOpen(false)}
            >
              Tutup
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary adm-btn--sm"
              disabled={busy || blastBusy}
              onClick={() => {
                setPreviewModalOpen(false);
                setConfirmBlastOpen(true);
              }}
            >
              <AdminIcon name="send" size={14} />
              Lanjutkan Kirim Blast
            </button>
          </div>
        }
      >
        {blastPreview?.preview && (
          <div className="adm-stack">
            <div className="adm-toolbar adm-toolbar--between">
              <strong>Subjek: {blastPreview.preview.subject}</strong>
              <div className="adm-row-actions">
                <button
                  type="button"
                  className={`adm-btn adm-btn--xs ${previewMode === 'html' ? 'adm-btn--primary' : 'adm-btn--secondary'}`}
                  onClick={() => setPreviewMode('html')}
                >
                  HTML
                </button>
                <button
                  type="button"
                  className={`adm-btn adm-btn--xs ${previewMode === 'text' ? 'adm-btn--primary' : 'adm-btn--secondary'}`}
                  onClick={() => setPreviewMode('text')}
                >
                  Teks Polos
                </button>
              </div>
            </div>
            {previewMode === 'html' ? (
              <iframe
                title="Pratinjau HTML Email Blast Weekly Rewards"
                className="adm-email-preview"
                sandbox=""
                srcDoc={blastPreview.preview.html}
              />
            ) : (
              <pre className="adm-email-text-preview">{blastPreview.preview.text}</pre>
            )}
          </div>
        )}
      </AdminModal>

      <ConfirmDialog
        isOpen={confirmBlastOpen}
        onClose={() => setConfirmBlastOpen(false)}
        onConfirm={handleConfirmBlast}
        title="Kirim Email Blast Weekly Rewards?"
        message={
          blastPreview
            ? `Email pengumuman kampanye "${selectedCampaign.name}" (${blastPreview.periodText}) akan dikirim bertahap ke ${blastPreview.eligibleCount} email pemain terdaftar yang belum opt-out. Pemain yang sudah menerima email kampanye ini otomatis dilewati.`
            : `Email pengumuman kampanye "${selectedCampaign.name}" akan dimasukkan ke antrean pengiriman bertahap untuk seluruh pemain terdaftar yang belum opt-out.`
        }
        confirmLabel="Ya, Jadwalkan Blast"
        variant="primary"
        busy={blastBusy}
      />

      <section className="adm-card">
        <div className="adm-card__head">
          <div>
            <h3>Publikasi Snapshot & Riwayat Versi Konfigurasi</h3>
            <p>Setiap publikasi menghasilkan versi baru yang immutable; transaksi historis pemain selalu mereferensikan versi saat klaim terjadi.</p>
          </div>
          {selectedCampaign.hasUnpublishedChanges && (
            <Badge tone="warning">Ada Perubahan Draft Belum Dipublikasikan</Badge>
          )}
        </div>

        <div className="adm-toolbar">
          <input
            type="text"
            className="adm-input"
            placeholder="Catatan perubahan versi (mis. Penyesuaian jackpot akhir pekan)..."
            value={publishNotes}
            onChange={e => setPublishNotes(e.target.value)}
          />
          <button
            type="button"
            className="adm-btn adm-btn--primary"
            disabled={busy || !selectedCampaign.draftValidation?.valid}
            onClick={() => {
              onPublishCampaign(selectedCampaign.id, publishNotes);
              setPublishNotes('');
            }}
          >
            <AdminIcon name="check" size={15} />
            Publish ke Versi v{(selectedCampaign.publishedVersion || 0) + 1}
          </button>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Versi</th>
                <th>Dipublikasikan Oleh</th>
                <th>Waktu Publikasi</th>
                <th>Catatan</th>
              </tr>
            </thead>
            <tbody>
              {(versions || []).length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', color: 'var(--adm-text-3)' }}>
                    Belum ada versi yang dipublikasikan untuk kampanye ini.
                  </td>
                </tr>
              ) : (
                versions.map(v => (
                  <tr key={v.id}>
                    <td><Badge tone="info">v{v.version}</Badge></td>
                    <td>@{v.publishedBy || 'system'}</td>
                    <td>{formatDateTime(v.publishedAt)}</td>
                    <td>{v.notes || '-'}</td>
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
