import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { adminApi } from '../api';
import AdminIcon from '../components/AdminIcons';
import AdminModal from '../components/AdminModal';
import ConfirmDialog from '../components/ConfirmDialog';
import KpiCard from '../components/KpiCard';
import Badge from '../components/Badge';
import { formatDateTime, formatNumber, formatRelativeTime } from '../utils/format';

const GAME_LABELS = {
  general: 'Platform Umum',
  ludo: 'Ludo Nusantara',
  quiz: 'Monster Quiz',
  chess: 'Catur Nusantara',
  snakes: 'Ular Tangga',
  echo: 'ECHO Companion',
  echo_runner: 'ECHO: Dash Runner',
  echo_car_race: 'ECHO: Balap Mobil'
};

const STATUS_LABELS = {
  new: 'Baru',
  read: 'Dibaca',
  resolved: 'Selesai'
};

const STATUS_TONES = {
  new: 'warning',
  read: 'info',
  resolved: 'success'
};

function StarDisplay({ rating }) {
  const safe = Math.max(0, Math.min(5, Number(rating) || 0));
  return (
    <span
      style={{ color: '#f59e0b', letterSpacing: 1, fontWeight: 700, whiteSpace: 'nowrap' }}
      aria-label={`${safe} dari 5 bintang`}
    >
      {'★'.repeat(safe)}
      <span style={{ color: 'rgba(148,163,184,0.45)' }}>{'★'.repeat(5 - safe)}</span>
    </span>
  );
}

export default function FeedbackModule({ onToast }) {
  const [tab, setTab] = useState('list');
  const [items, setItems] = useState([]);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [summary, setSummary] = useState({
    total: 0,
    averageRating: 0,
    newCount: 0,
    withCommentCount: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  });
  const [loading, setLoading] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);

  const [statusFilter, setStatusFilter] = useState('');
  const [ratingFilter, setRatingFilter] = useState('');
  const [gameFilter, setGameFilter] = useState('');
  const [search, setSearch] = useState('');

  const [busyId, setBusyId] = useState('');
  const [detailItem, setDetailItem] = useState(null);
  const [adminNoteDraft, setAdminNoteDraft] = useState('');
  const [savingDetail, setSavingDetail] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [blastForm, setBlastForm] = useState({
    campaignKey: 'feedback_request_v1',
    testEmail: '',
    customSubject: 'Boleh minta pendapatmu sebentar soal game PlayGo?',
    customIntro: '',
    excludeSubmitted: false
  });
  const [blastBusy, setBlastBusy] = useState(false);
  const [blastPreview, setBlastPreview] = useState(null);
  const [blastResult, setBlastResult] = useState(null);

  const filtersRef = useRef({ statusFilter, ratingFilter, gameFilter, search });
  filtersRef.current = { statusFilter, ratingFilter, gameFilter, search };

  const loadFeedback = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const res = await adminApi.get('/api/admin/feedback', {
          status: statusFilter,
          rating: ratingFilter,
          gameType: gameFilter,
          search: search.trim(),
          limit: 80,
          offset: 0
        });
        setItems(Array.isArray(res.items) ? res.items : []);
        setTotalFiltered(Number(res.totalFiltered || 0));
        if (res.summary) setSummary(res.summary);
      } catch (err) {
        if (!silent) onToast?.('error', err.message || 'Gagal memuat feedback pemain.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [statusFilter, ratingFilter, gameFilter, search, onToast]
  );

  useEffect(() => {
    loadFeedback();
  }, [loadFeedback]);

  // Koneksi Socket.IO realtime agar masukan baru langsung tampil tanpa refresh
  useEffect(() => {
    const token = adminApi.getToken();
    if (!token) return undefined;

    const socket = io({
      auth: { token },
      transports: ['websocket', 'polling']
    });

    const subscribeRoom = () => {
      socket.emit('admin:feedback:subscribe', { token }, ack => {
        setLiveConnected(Boolean(ack?.ok));
        if (ack?.summary) setSummary(ack.summary);
      });
    };

    const matchesCurrentFilters = item => {
      if (!item) return false;
      const f = filtersRef.current;
      if (f.statusFilter && item.status !== f.statusFilter) return false;
      if (f.ratingFilter && Number(item.rating) !== Number(f.ratingFilter)) return false;
      if (f.gameFilter && item.gameType !== f.gameFilter) return false;
      if (f.search.trim()) {
        const hay = `${item.playerName} ${item.playerEmail} ${item.comment} ${item.gameType}`.toLowerCase();
        if (!hay.includes(f.search.trim().toLowerCase())) return false;
      }
      return true;
    };

    const onNew = payload => {
      const item = payload?.item;
      if (!item) return;
      onToast?.('info', `Masukan baru ${item.rating}★ dari ${item.playerName}`);
      setItems(prev => {
        if (!matchesCurrentFilters(item)) return prev;
        if (prev.some(existing => existing.id === item.id)) return prev;
        return [item, ...prev].slice(0, 80);
      });
      loadFeedback({ silent: true });
    };

    const onUpdated = payload => {
      const item = payload?.item;
      if (!item) return;
      setItems(prev => prev.map(cur => (cur.id === item.id ? item : cur)));
      setDetailItem(prev => (prev && prev.id === item.id ? item : prev));
      loadFeedback({ silent: true });
    };

    const onDeleted = payload => {
      const removedId = payload?.id;
      if (!removedId) return;
      setItems(prev => prev.filter(cur => cur.id !== removedId));
      setDetailItem(prev => (prev && prev.id === removedId ? null : prev));
      loadFeedback({ silent: true });
    };

    socket.on('connect', subscribeRoom);
    if (socket.connected) subscribeRoom();
    socket.on('disconnect', () => setLiveConnected(false));
    socket.on('admin:feedback:new', onNew);
    socket.on('admin:feedback:updated', onUpdated);
    socket.on('admin:feedback:deleted', onDeleted);

    return () => {
      socket.emit('admin:feedback:unsubscribe');
      socket.off('connect', subscribeRoom);
      socket.off('admin:feedback:new', onNew);
      socket.off('admin:feedback:updated', onUpdated);
      socket.off('admin:feedback:deleted', onDeleted);
      socket.disconnect();
    };
  }, [loadFeedback, onToast]);

  const handleStatusChange = async (item, nextStatus) => {
    setBusyId(item.id);
    try {
      const res = await adminApi.patch(`/api/admin/feedback/${encodeURIComponent(item.id)}`, {
        status: nextStatus
      });
      if (res.item) {
        setItems(prev => prev.map(cur => (cur.id === item.id ? res.item : cur)));
        setDetailItem(prev => (prev && prev.id === item.id ? res.item : prev));
      }
      onToast?.('success', `Status diubah menjadi "${STATUS_LABELS[nextStatus] || nextStatus}".`);
      loadFeedback({ silent: true });
    } catch (err) {
      onToast?.('error', err.message || 'Gagal memperbarui status.');
    } finally {
      setBusyId('');
    }
  };

  const handleSaveDetail = async e => {
    e.preventDefault();
    if (!detailItem || savingDetail) return;
    setSavingDetail(true);
    try {
      const nextStatus = detailItem.status === 'new' ? 'read' : detailItem.status;
      const res = await adminApi.patch(`/api/admin/feedback/${encodeURIComponent(detailItem.id)}`, {
        status: nextStatus,
        adminNote: adminNoteDraft.trim()
      });
      if (res.item) {
        setItems(prev => prev.map(cur => (cur.id === detailItem.id ? res.item : cur)));
        setDetailItem(res.item);
      }
      onToast?.('success', 'Catatan admin & status berhasil disimpan.');
      loadFeedback({ silent: true });
    } catch (err) {
      onToast?.('error', err.message || 'Gagal menyimpan catatan.');
    } finally {
      setSavingDetail(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await adminApi.del(`/api/admin/feedback/${encodeURIComponent(deleteTarget.id)}`);
      setItems(prev => prev.filter(cur => cur.id !== deleteTarget.id));
      setDeleteTarget(null);
      onToast?.('success', 'Masukan berhasil dihapus.');
      loadFeedback({ silent: true });
    } catch (err) {
      onToast?.('error', err.message || 'Gagal menghapus masukan.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleBlastDryRun = async () => {
    setBlastBusy(true);
    try {
      const res = await adminApi.post('/api/admin/feedback/email-blast', {
        dryRun: true,
        testEmail: blastForm.testEmail.trim(),
        campaignKey: blastForm.campaignKey,
        customSubject: blastForm.customSubject,
        customIntro: blastForm.customIntro,
        excludeSubmitted: Boolean(blastForm.excludeSubmitted)
      });
      setBlastPreview(res);
      setBlastResult(null);
      onToast?.('success', `Dry run selesai: ${res.eligibleCount || 0} penerima memenuhi syarat (${res.pendingToSend ?? res.recipientCount ?? 0} akan dikirim).`);
    } catch (err) {
      onToast?.('error', err.message || 'Gagal menjalankan preview broadcast.');
    } finally {
      setBlastBusy(false);
    }
  };

  const handleBlastTest = async () => {
    const email = String(blastForm.testEmail || '').trim();
    if (!email) {
      onToast?.('error', 'Masukkan alamat email uji coba terlebih dahulu.');
      return;
    }
    setBlastBusy(true);
    try {
      const res = await adminApi.post('/api/admin/feedback/email-blast', {
        dryRun: false,
        testEmail: email,
        campaignKey: blastForm.campaignKey,
        customSubject: blastForm.customSubject,
        customIntro: blastForm.customIntro,
        excludeSubmitted: Boolean(blastForm.excludeSubmitted)
      });
      setBlastResult(res);
      onToast?.('success', `Email uji coba diantrekan ke ${email}.`);
    } catch (err) {
      onToast?.('error', err.message || 'Gagal mengirim test email.');
    } finally {
      setBlastBusy(false);
    }
  };

  const handleBlastAll = async () => {
    if (!window.confirm(`Kirim email broadcast rating, kritik & saran PlayGo ("${blastForm.campaignKey}") ke seluruh pengguna yang memenuhi syarat?`)) {
      return;
    }
    setBlastBusy(true);
    try {
      const res = await adminApi.post('/api/admin/feedback/email-blast', {
        dryRun: false,
        campaignKey: blastForm.campaignKey,
        customSubject: blastForm.customSubject,
        customIntro: blastForm.customIntro,
        excludeSubmitted: Boolean(blastForm.excludeSubmitted)
      });
      setBlastResult(res);
      onToast?.('success', `Broadcast selesai diantrekan: ${res.enqueued || 0} email baru (${res.alreadyQueued || 0} sudah pernah dikirim).`);
    } catch (err) {
      onToast?.('error', err.message || 'Gagal mengirim broadcast email.');
    } finally {
      setBlastBusy(false);
    }
  };

  const dist = summary.distribution || {};

  return (
    <div className="adm-stack-lg">
      {/* Tab Navigasi Rating & Masukan vs Broadcast Email */}
      <div className="adm-tabs">
        {[
          { id: 'list', label: 'Daftar & Realtime' },
          { id: 'broadcast', label: 'Broadcast Email' }
        ].map(t => (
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

      {tab === 'broadcast' ? (
        <div className="adm-stack">
          <div className="adm-card adm-stack">
            <div>
              <h3>Broadcast Email: Rating, Kritik &amp; Saran PlayGo</h3>
              <p className="adm-muted" style={{ margin: '4px 0 0' }}>
                Kirim ajakan mengisi rating bintang (1–5) serta kritik &amp; saran PlayGo ke seluruh pengguna terdaftar. Menggunakan format surat personal ringan agar masuk ke Kotak Masuk Utama dan otomatis melewati akun bot, opt-out, serta duplikat.
              </p>
            </div>

            <div className="adm-form-grid">
              <label>
                <span>Campaign Key (untuk deduplikasi per gelombang)</span>
                <input
                  className="adm-input"
                  value={blastForm.campaignKey}
                  onChange={e => setBlastForm(f => ({ ...f, campaignKey: e.target.value }))}
                  placeholder="feedback_request_v1"
                />
              </label>
              <label>
                <span>Email Uji Coba (opsional, untuk kirim 1 test email)</span>
                <input
                  type="email"
                  className="adm-input"
                  value={blastForm.testEmail}
                  onChange={e => setBlastForm(f => ({ ...f, testEmail: e.target.value }))}
                  placeholder="nama@email.com"
                />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                <span>Subject Email</span>
                <input
                  className="adm-input"
                  value={blastForm.customSubject}
                  onChange={e => setBlastForm(f => ({ ...f, customSubject: e.target.value }))}
                  placeholder="Boleh minta pendapatmu sebentar soal game PlayGo?"
                />
              </label>
              <label style={{ gridColumn: '1 / -1' }}>
                <span>Paragraf Pembuka Kustom (kosongkan untuk memakai teks ajakan bawaan)</span>
                <textarea
                  rows={3}
                  className="adm-input"
                  value={blastForm.customIntro}
                  onChange={e => setBlastForm(f => ({ ...f, customIntro: e.target.value }))}
                  placeholder="Contoh: Hai! Terima kasih sudah main di PlayGo. Kami sangat menantikan rating, kritik, dan saranmu..."
                />
              </label>
              <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, flexDirection: 'row' }}>
                <input
                  type="checkbox"
                  checked={Boolean(blastForm.excludeSubmitted)}
                  onChange={e => setBlastForm(f => ({ ...f, excludeSubmitted: e.target.checked }))}
                />
                <span>Lewati pemain yang sudah pernah mengirim rating/masukan sebelumnya</span>
              </label>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button type="button" className="adm-btn adm-btn--secondary" disabled={blastBusy} onClick={handleBlastDryRun}>
                {blastBusy ? 'Memproses...' : 'Preview & Cek Penerima (Dry Run)'}
              </button>
              <button type="button" className="adm-btn adm-btn--secondary" disabled={blastBusy} onClick={handleBlastTest}>
                Kirim Test Email
              </button>
              <button type="button" className="adm-btn adm-btn--primary" disabled={blastBusy} onClick={handleBlastAll}>
                Broadcast ke Semua User
              </button>
            </div>
          </div>

          {(blastPreview || blastResult) && (
            <div className="adm-kpi-grid">
              <div className="adm-card">
                <span className="adm-muted">Total Akun</span>
                <strong style={{ fontSize: '1.3rem' }}>{(blastResult || blastPreview).totalUsers ?? 0}</strong>
              </div>
              <div className="adm-card">
                <span className="adm-muted">Penerima Eligible</span>
                <strong style={{ fontSize: '1.3rem' }}>{(blastResult || blastPreview).eligibleCount ?? 0}</strong>
              </div>
              <div className="adm-card">
                <span className="adm-muted">{blastResult ? 'Berhasil Diantrekan' : 'Akan Dikirim'}</span>
                <strong style={{ fontSize: '1.3rem' }}>
                  {blastResult ? (blastResult.enqueued ?? 0) : (blastPreview?.pendingToSend ?? blastPreview?.recipientCount ?? 0)}
                </strong>
              </div>
              <div className="adm-card">
                <span className="adm-muted">Sudah Pernah / Dilewati</span>
                <strong style={{ fontSize: '1.05rem' }}>
                  {(blastResult || blastPreview).alreadyQueued ?? 0} duplikat · {(blastResult || blastPreview).skippedAlreadySubmitted ?? 0} sdh isi · {(blastResult || blastPreview).skippedOptOut ?? 0} opt-out · {(blastResult || blastPreview).skippedInvalid ?? 0} invalid
                </strong>
              </div>
            </div>
          )}

          {blastPreview?.preview?.html && (
            <div className="adm-card adm-stack">
              <div>
                <strong>Preview Email</strong>
                <div className="adm-muted" style={{ marginTop: 4 }}>
                  Subject: <strong>{blastPreview.preview.subject}</strong>
                </div>
              </div>
              <iframe
                title="Preview Email Broadcast Rating & Masukan"
                srcDoc={blastPreview.preview.html}
                sandbox=""
                style={{ width: '100%', height: 440, border: '1px solid #e2d9c8', borderRadius: 12, background: '#ffffff' }}
              />
            </div>
          )}
        </div>
      ) : (
        <>
      {/* Status Realtime & Refresh */}
      <div className="adm-toolbar adm-toolbar--between">
        <div className="adm-row-actions">
          <span className="adm-pill-info">
            <span className={`adm-dot ${liveConnected ? 'adm-dot--online' : 'adm-dot--warn'}`} />
            Streaming Realtime: <strong>{liveConnected ? 'TERHUBUNG' : 'MENGHUBUNGKAN...'}</strong>
          </span>
          <span className="adm-pill-info">
            Distribusi: 5★ ({formatNumber(dist[5] || 0)}) · 4★ ({formatNumber(dist[4] || 0)}) · 3★ ({formatNumber(dist[3] || 0)}) · ≤2★ ({formatNumber((dist[2] || 0) + (dist[1] || 0))})
          </span>
        </div>

        <button
          type="button"
          className="adm-btn adm-btn--secondary adm-btn--sm"
          onClick={() => loadFeedback()}
          disabled={loading}
        >
          <AdminIcon name="refresh" size={14} />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Cards */}
      <section className="adm-kpi-grid" aria-label="Ringkasan Rating & Masukan">
        <KpiCard
          label="Rata-rata Rating"
          value={summary.total > 0 ? `${summary.averageRating} ★` : '—'}
          sublabel={`Dari ${formatNumber(summary.total || 0)} penilaian pemain`}
          icon="star"
          tone="warning"
        />
        <KpiCard
          label="Total Masukan"
          value={formatNumber(summary.total || 0)}
          sublabel={`${formatNumber(summary.withCommentCount || 0)} berisi saran/kritik tertulis`}
          icon="layers"
          tone="info"
        />
        <KpiCard
          label="Belum Dibaca (Baru)"
          value={formatNumber(summary.newCount || 0)}
          sublabel={summary.newCount > 0 ? 'Perlu ditinjau admin' : 'Semua sudah ditinjau'}
          icon="alert"
          tone={summary.newCount > 0 ? 'warning' : 'success'}
        />
        <KpiCard
          label="Bintang 5"
          value={formatNumber(dist[5] || 0)}
          sublabel={
            summary.total > 0
              ? `${Math.round(((dist[5] || 0) / summary.total) * 100)}% sangat puas`
              : 'Belum ada data'
          }
          icon="check"
          tone="success"
        />
      </section>

      {/* Tabel Filter & Daftar Feedback */}
      <section className="adm-card">
        <div className="adm-toolbar adm-toolbar--between">
          <div className="adm-row-actions">
            {[
              { id: '', label: `Semua (${summary.total || 0})` },
              { id: 'new', label: `Baru (${summary.newCount || 0})` },
              { id: 'read', label: 'Dibaca' },
              { id: 'resolved', label: 'Selesai' }
            ].map(tab => (
              <button
                key={tab.id || 'all'}
                type="button"
                className={`adm-btn adm-btn--sm ${statusFilter === tab.id ? 'adm-btn--primary' : 'adm-btn--secondary'}`}
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="adm-row-actions">
            <select
              className="adm-select"
              aria-label="Filter bintang rating"
              value={ratingFilter}
              onChange={e => setRatingFilter(e.target.value)}
            >
              <option value="">Semua Bintang</option>
              <option value="5">5 Bintang ★★★★★</option>
              <option value="4">4 Bintang ★★★★</option>
              <option value="3">3 Bintang ★★★</option>
              <option value="2">2 Bintang ★★</option>
              <option value="1">1 Bintang ★</option>
            </select>

            <select
              className="adm-select"
              aria-label="Filter game"
              value={gameFilter}
              onChange={e => setGameFilter(e.target.value)}
            >
              <option value="">Semua Game</option>
              {Object.entries(GAME_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>

            <div className="adm-search-box">
              <AdminIcon name="search" size={16} />
              <input
                type="search"
                className="adm-input adm-input--search"
                placeholder="Cari nama, email, saran/kritik..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Rating</th>
                <th>Pemain</th>
                <th>Game &amp; Sumber</th>
                <th>Saran &amp; Kritik</th>
                <th>Waktu</th>
                <th className="adm-col-actions">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="adm-table__empty">
                    Memuat data rating &amp; masukan pemain...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="adm-table__empty">
                    Belum ada rating atau masukan yang cocok ({formatNumber(totalFiltered)} hasil).
                  </td>
                </tr>
              ) : (
                items.map(item => (
                  <tr key={item.id}>
                    <td>
                      <Badge tone={STATUS_TONES[item.status] || 'neutral'}>
                        {STATUS_LABELS[item.status] || item.status}
                      </Badge>
                    </td>
                    <td>
                      <StarDisplay rating={item.rating} />
                    </td>
                    <td>
                      <strong>{item.playerName}</strong>
                      <div className="adm-muted" style={{ fontSize: 12 }}>
                        {item.isGuest ? 'Pemain Tamu' : item.playerEmail || 'Akun Terdaftar'}
                      </div>
                    </td>
                    <td>
                      <div>{GAME_LABELS[item.gameType] || item.gameType}</div>
                      <div className="adm-muted" style={{ fontSize: 12 }}>
                        {item.source === 'post_game_modal' ? 'Popup Pasca-Game' : 'Tombol Beranda'}
                      </div>
                    </td>
                    <td style={{ maxWidth: 320 }}>
                      {item.comment ? (
                        <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                          {item.comment.length > 140 ? `${item.comment.slice(0, 140)}…` : item.comment}
                        </span>
                      ) : (
                        <span className="adm-muted">Hanya rating bintang</span>
                      )}
                      {item.adminNote && (
                        <div className="adm-muted" style={{ fontSize: 12, marginTop: 4 }}>
                          Catatan: {item.adminNote}
                        </div>
                      )}
                    </td>
                    <td>
                      <div>{formatRelativeTime(item.createdAt)}</div>
                      <div className="adm-muted" style={{ fontSize: 12 }}>
                        {formatDateTime(item.createdAt)}
                      </div>
                    </td>
                    <td className="adm-col-actions">
                      <div className="adm-row-actions">
                        <button
                          type="button"
                          className="adm-btn adm-btn--secondary adm-btn--sm"
                          title="Lihat detail & beri catatan"
                          onClick={() => {
                            setDetailItem(item);
                            setAdminNoteDraft(item.adminNote || '');
                          }}
                        >
                          <AdminIcon name="eye" size={14} />
                        </button>
                        {item.status !== 'resolved' && (
                          <button
                            type="button"
                            className="adm-btn adm-btn--primary adm-btn--sm"
                            title="Tandai Selesai"
                            disabled={busyId === item.id}
                            onClick={() => handleStatusChange(item, 'resolved')}
                          >
                            <AdminIcon name="check" size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="adm-btn adm-btn--danger adm-btn--sm"
                          title="Hapus masukan"
                          disabled={busyId === item.id}
                          onClick={() => setDeleteTarget(item)}
                        >
                          <AdminIcon name="trash" size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal Detail & Catatan Admin */}
      <AdminModal
        isOpen={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title="Detail Rating & Masukan"
        subtitle={detailItem ? `${detailItem.playerName} · ${GAME_LABELS[detailItem.gameType] || detailItem.gameType}` : ''}
      >
        {detailItem && (
          <form className="adm-stack-md" onSubmit={handleSaveDetail}>
            <div className="adm-row-actions">
              <StarDisplay rating={detailItem.rating} />
              <Badge tone={STATUS_TONES[detailItem.status] || 'neutral'}>
                {STATUS_LABELS[detailItem.status] || detailItem.status}
              </Badge>
              <span className="adm-muted">{formatDateTime(detailItem.createdAt)}</span>
            </div>

            <div>
              <strong>Saran &amp; Kritik Pemain:</strong>
              <p style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>
                {detailItem.comment || '(Tidak ada komentar teks, hanya rating bintang)'}
              </p>
            </div>

            <div>
              <label htmlFor="adm-feedback-note" style={{ display: 'block', fontWeight: 700, marginBottom: 6 }}>
                Catatan Tindak Lanjut Admin
              </label>
              <textarea
                id="adm-feedback-note"
                className="adm-input"
                rows={3}
                maxLength={500}
                style={{ width: '100%' }}
                placeholder="Tulis catatan internal atau status perbaikan..."
                value={adminNoteDraft}
                onChange={e => setAdminNoteDraft(e.target.value)}
              />
            </div>

            <div className="adm-row-actions" style={{ justifyContent: 'space-between' }}>
              <div className="adm-row-actions">
                {['new', 'read', 'resolved'].map(st => (
                  <button
                    key={st}
                    type="button"
                    className={`adm-btn adm-btn--sm ${detailItem.status === st ? 'adm-btn--primary' : 'adm-btn--secondary'}`}
                    disabled={busyId === detailItem.id}
                    onClick={() => handleStatusChange(detailItem, st)}
                  >
                    {STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
              <button type="submit" className="adm-btn adm-btn--primary" disabled={savingDetail}>
                {savingDetail ? 'Menyimpan...' : 'Simpan Catatan'}
              </button>
            </div>
          </form>
        )}
      </AdminModal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Hapus Masukan Pemain?"
        message={
          deleteTarget
            ? `Yakin ingin menghapus rating ${deleteTarget.rating}★ dari ${deleteTarget.playerName}? Tindakan ini tidak dapat dibatalkan.`
            : ''
        }
        confirmLabel="Ya, Hapus"
        busy={deleteBusy}
      />
        </>
      )}
    </div>
  );
}
