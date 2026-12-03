import React, { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../api';
import AdminIcon from '../components/AdminIcons';
import AdminModal from '../components/AdminModal';
import ConfirmDialog from '../components/ConfirmDialog';
import KpiCard from '../components/KpiCard';
import Pagination from '../components/Pagination';
import Badge from '../components/Badge';
import { formatDateTime, formatNumber, formatRelativeTime } from '../utils/format';

const TYPE_LABELS = {
  friend_request: 'Permintaan Pertemanan',
  friend_accepted: 'Pertemanan Diterima',
  email_verification: 'Verifikasi Akun',
  weekly_rewards_campaign: 'Email Blast Weekly Rewards',
  echo_launch_campaign: 'Broadcast Game ECHO',
  feedback_request_campaign: 'Broadcast Rating & Masukan'
};

const STATUS_LABELS = {
  pending: 'Menunggu',
  processing: 'Mengirim',
  sent: 'Terkirim',
  failed: 'Gagal',
  cancelled: 'Dibatalkan'
};

const STATUS_TONES = {
  pending: 'warning',
  processing: 'info',
  sent: 'success',
  failed: 'danger',
  cancelled: 'neutral'
};

export default function EmailQueueModule({ onToast }) {
  const [data, setData] = useState({
    items: [],
    total: 0,
    page: 1,
    pageSize: 20,
    totalPages: 1,
    summary: {},
    worker: {},
    transport: {}
  });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [pollMs, setPollMs] = useState(5000);

  const [busyId, setBusyId] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [backfillBusy, setBackfillBusy] = useState(false);
  const [workerBusy, setWorkerBusy] = useState(false);

  const [detailJob, setDetailJob] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [previewMode, setPreviewMode] = useState('html');

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadQueue = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await adminApi.get('/api/admin/email-queue', {
        status: statusFilter,
        type: typeFilter,
        q: q.trim(),
        page,
        pageSize
      });
      setData(res);
    } catch (err) {
      if (!silent) onToast?.('error', err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [statusFilter, typeFilter, q, page, pageSize, onToast]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (!pollMs) return undefined;
    const timer = setInterval(() => loadQueue({ silent: true }), pollMs);
    return () => clearInterval(timer);
  }, [pollMs, loadQueue]);

  const openDetail = async job => {
    setDetailJob(job);
    setPreviewMode('html');
    setDetailLoading(true);
    try {
      const res = await adminApi.get(`/api/admin/email-queue/${encodeURIComponent(job.id)}`);
      setDetailJob(res.job);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleManualResend = async jobId => {
    setBusyId(jobId);
    try {
      const res = await adminApi.post(`/api/admin/email-queue/${encodeURIComponent(jobId)}/resend`, { immediate: true });
      onToast?.(res.sent ? 'success' : 'error', res.message);
      if (detailJob?.id === jobId && res.job) {
        setDetailJob(res.job);
      }
      await loadQueue({ silent: true });
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusyId('');
    }
  };

  const handleResendAllFailed = async () => {
    setBulkBusy(true);
    try {
      const res = await adminApi.post('/api/admin/email-queue/resend-failed', {});
      onToast?.('success', res.message);
      await loadQueue({ silent: true });
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBackfillPending = async () => {
    setBackfillBusy(true);
    try {
      const res = await adminApi.post('/api/admin/email-queue/backfill-friend-requests', {});
      onToast?.(res.enqueued > 0 ? 'success' : 'info', res.message);
      await loadQueue({ silent: true });
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBackfillBusy(false);
    }
  };

  const handleProcessNow = async () => {
    setWorkerBusy(true);
    try {
      const res = await adminApi.post('/api/admin/email-queue/process', {});
      onToast?.('info', res.message);
      await loadQueue({ silent: true });
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setWorkerBusy(false);
    }
  };

  const handleToggleWorker = async () => {
    setWorkerBusy(true);
    const action = data.worker?.paused ? 'resume' : 'pause';
    try {
      const res = await adminApi.post('/api/admin/email-queue/worker', { action });
      onToast?.('info', res.message);
      await loadQueue({ silent: true });
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setWorkerBusy(false);
    }
  };

  const handleCancelJob = async jobId => {
    setBusyId(jobId);
    try {
      const res = await adminApi.post(`/api/admin/email-queue/${encodeURIComponent(jobId)}/cancel`, {});
      onToast?.('info', res.message);
      if (detailJob?.id === jobId && res.job) {
        setDetailJob(res.job);
      }
      await loadQueue({ silent: true });
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteJob = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      const res = await adminApi.del(`/api/admin/email-queue/${encodeURIComponent(deleteTarget.id)}`);
      onToast?.('success', res.message);
      if (detailJob?.id === deleteTarget.id) setDetailJob(null);
      setDeleteTarget(null);
      await loadQueue({ silent: true });
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setDeleteBusy(false);
    }
  };

  const summary = data.summary || {};
  const worker = data.worker || {};
  const transport = data.transport || {};

  return (
    <div className="adm-stack-lg">
      {/* Status Transport & Kontrol Worker */}
      <div className="adm-toolbar adm-toolbar--between">
        <div className="adm-row-actions">
          <span className="adm-pill-info" title={`Pengirim: ${transport.from || '-'}`}>
            <span className={`adm-dot ${transport.configured ? 'adm-dot--online' : 'adm-dot--warn'}`} />
            Driver: <strong>{String(transport.driver || 'log').toUpperCase()}</strong>
            {transport.smtpHost ? ` (${transport.smtpHost})` : ''}
          </span>
          <span className="adm-pill-info">
            Worker: <strong>{worker.paused ? 'DIJEDA' : worker.started ? 'AKTIF' : 'MATI'}</strong>
            {' · '}Konkurensi {worker.concurrency || 2}
          </span>
        </div>

        <div className="adm-row-actions">
          <button
            type="button"
            className={`adm-btn adm-btn--sm ${worker.paused ? 'adm-btn--primary' : 'adm-btn--warning'}`}
            onClick={handleToggleWorker}
            disabled={workerBusy}
          >
            <AdminIcon name={worker.paused ? 'send' : 'stop'} size={14} />
            <span>{worker.paused ? 'Lanjutkan Worker' : 'Jeda Worker'}</span>
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--secondary adm-btn--sm"
            onClick={handleBackfillPending}
            disabled={backfillBusy}
            title="Masukkan permintaan pertemanan pending sebelumnya yang belum pernah dikirimi email"
          >
            <AdminIcon name="mail" size={14} />
            <span>{backfillBusy ? 'Menyinkronkan...' : 'Sinkronkan Request Lama'}</span>
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--secondary adm-btn--sm"
            onClick={handleProcessNow}
            disabled={workerBusy}
          >
            <AdminIcon name="send" size={14} />
            <span>Proses Antrean</span>
          </button>
          <button
            type="button"
            className="adm-btn adm-btn--secondary adm-btn--sm"
            onClick={() => loadQueue()}
            disabled={loading}
          >
            <AdminIcon name="refresh" size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="adm-kpi-grid" aria-label="Ringkasan Antrean Email">
        <KpiCard
          label="Menunggu Kirim"
          value={formatNumber((summary.pending || 0) + (summary.processing || 0))}
          sublabel={`${formatNumber(summary.processing || 0)} sedang diproses worker`}
          icon="mail"
          tone={summary.pending > 0 ? 'warning' : 'neutral'}
        />
        <KpiCard
          label="Berhasil Terkirim"
          value={formatNumber(summary.sent || 0)}
          sublabel={`${formatNumber(summary.sentLast24h || 0)} dalam 24 jam terakhir`}
          icon="check"
          tone="success"
        />
        <KpiCard
          label="Gagal Terkirim"
          value={formatNumber(summary.failed || 0)}
          sublabel={`${formatNumber(summary.failedLast24h || 0)} gagal dalam 24 jam`}
          icon="alert"
          tone={summary.failed > 0 ? 'warning' : 'neutral'}
        />
        <KpiCard
          label="Total Log Antrean"
          value={formatNumber(summary.total || 0)}
          sublabel={`${formatNumber(summary.cancelled || 0)} dibatalkan · maks ${worker.maxAttempts || 5}x coba`}
          icon="layers"
          tone="info"
        />
      </section>

      {/* Banner peringatan jika ada email gagal */}
      {(summary.failed || 0) > 0 && (
        <div className="adm-alert adm-alert--warning adm-banner-split" role="alert">
          <div>
            <strong>{formatNumber(summary.failed)} email gagal terkirim.</strong>{' '}
            <span>Periksa pesan error atau konfigurasi SMTP, lalu kirim ulang manual dari daftar di bawah.</span>
          </div>
          <button
            type="button"
            className="adm-btn adm-btn--warning adm-btn--sm"
            onClick={handleResendAllFailed}
            disabled={bulkBusy}
          >
            <AdminIcon name="send" size={14} />
            <span>{bulkBusy ? 'Memproses...' : `Kirim Ulang Semua Gagal (${summary.failed})`}</span>
          </button>
        </div>
      )}

      {/* Filter & Tabel */}
      <section className="adm-card">
        <div className="adm-toolbar adm-toolbar--between">
          <div className="adm-filters">
            <div className="adm-pills">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'pending', label: `Menunggu (${summary.pending || 0})` },
                { id: 'failed', label: `Gagal (${summary.failed || 0})` },
                { id: 'sent', label: `Terkirim (${summary.sent || 0})` },
                { id: 'cancelled', label: 'Batal' }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  className={`adm-btn adm-btn--sm ${statusFilter === tab.id ? 'adm-btn--primary' : 'adm-btn--secondary'}`}
                  onClick={() => {
                    setStatusFilter(tab.id);
                    setPage(1);
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              className="adm-select"
              aria-label="Filter tipe email"
              value={typeFilter}
              onChange={e => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">Semua Tipe</option>
              <option value="friend_request">Permintaan Pertemanan</option>
              <option value="friend_accepted">Pertemanan Diterima</option>
              <option value="email_verification">Verifikasi Akun</option>
              <option value="weekly_rewards_campaign">Email Blast Weekly Rewards</option>
              <option value="echo_launch_campaign">Broadcast Game ECHO</option>
              <option value="feedback_request_campaign">Broadcast Rating &amp; Masukan</option>
            </select>

            <div className="adm-search-box">
              <AdminIcon name="search" size={16} />
              <input
                type="search"
                className="adm-input adm-input--search"
                placeholder="Cari email, username, subjek, error..."
                value={q}
                onChange={e => {
                  setQ(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </div>

          <div className="adm-row-actions">
            <span className="adm-pill-info" title="Interval auto-refresh">
              {pollMs > 0 && <span className="adm-dot adm-dot--online" />}
              <select
                className="adm-select adm-select--inline"
                aria-label="Auto refresh antrean email"
                value={pollMs}
                onChange={e => setPollMs(Number(e.target.value))}
              >
                <option value={0}>Auto: Off</option>
                <option value={5000}>Live 5d</option>
                <option value={10000}>Live 10d</option>
                <option value={30000}>Live 30d</option>
              </select>
            </span>
          </div>
        </div>

        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Tipe &amp; Subjek</th>
                <th>Penerima</th>
                <th>Percobaan</th>
                <th>Waktu</th>
                <th className="adm-col-actions">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading && data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="adm-table__empty">
                    Memuat data antrean email...
                  </td>
                </tr>
              ) : data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="adm-table__empty">
                    Belum ada email di antrean untuk filter ini.
                  </td>
                </tr>
              ) : (
                data.items.map(job => {
                  const isBusy = busyId === job.id;
                  const canResend = job.status !== 'processing';
                  const canCancel = job.status === 'pending' || job.status === 'failed';
                  return (
                    <tr key={job.id}>
                      <td>
                        <Badge tone={STATUS_TONES[job.status] || 'neutral'}>
                          {STATUS_LABELS[job.status] || job.status}
                        </Badge>
                        {job.provider && (
                          <div className="adm-muted adm-cell-sub">{job.provider}</div>
                        )}
                      </td>
                      <td>
                        <div className="adm-cell-main">{job.subject}</div>
                        <div className="adm-muted adm-cell-sub">
                          {TYPE_LABELS[job.type] || job.type}
                        </div>
                        {job.lastError && (
                          <div className="adm-email-error-inline" title={job.lastError}>
                            ⚠ {job.lastError}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="adm-cell-main">{job.toEmail}</div>
                        {job.toName && <div className="adm-muted adm-cell-sub">{job.toName}</div>}
                      </td>
                      <td>
                        <strong>{job.attempts}</strong> / {job.maxAttempts}
                        {job.status === 'pending' && job.nextAttemptAt && (
                          <div className="adm-muted adm-cell-sub">
                            Jadwal: {formatRelativeTime(job.nextAttemptAt)}
                          </div>
                        )}
                      </td>
                      <td>
                        <div title={formatDateTime(job.createdAt)}>{formatRelativeTime(job.createdAt)}</div>
                        {job.sentAt && (
                          <div className="adm-muted adm-cell-sub" title={formatDateTime(job.sentAt)}>
                            Terkirim: {formatRelativeTime(job.sentAt)}
                          </div>
                        )}
                      </td>
                      <td className="adm-col-actions">
                        <div className="adm-row-actions adm-row-actions--end">
                          {canResend && (
                            <button
                              type="button"
                              className={`adm-btn adm-btn--xs ${job.status === 'failed' ? 'adm-btn--warning' : 'adm-btn--secondary'}`}
                              disabled={isBusy}
                              onClick={() => handleManualResend(job.id)}
                              title="Kirim ulang email ini secara manual"
                            >
                              <AdminIcon name="send" size={13} />
                              <span>{isBusy ? 'Mengirim...' : 'Kirim Ulang'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="adm-btn adm-btn--secondary adm-btn--xs"
                            onClick={() => openDetail(job)}
                            title="Lihat isi email, error & riwayat"
                          >
                            <AdminIcon name="eye" size={13} />
                            <span>Detail</span>
                          </button>
                          {canCancel && (
                            <button
                              type="button"
                              className="adm-btn adm-btn--ghost adm-btn--xs"
                              disabled={isBusy}
                              onClick={() => handleCancelJob(job.id)}
                              title="Batalkan pengiriman email ini"
                            >
                              Batal
                            </button>
                          )}
                          {job.status !== 'processing' && (
                            <button
                              type="button"
                              className="adm-btn adm-btn--danger-ghost adm-btn--xs"
                              disabled={isBusy}
                              onClick={() => setDeleteTarget(job)}
                              title="Hapus dari log antrean"
                              aria-label={`Hapus email ${job.id}`}
                            >
                              <AdminIcon name="trash" size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={data.page}
          totalPages={data.totalPages}
          total={data.total}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={sz => {
            setPageSize(sz);
            setPage(1);
          }}
        />
      </section>

      {/* Modal Detail & Preview Email */}
      <AdminModal
        isOpen={Boolean(detailJob)}
        onClose={() => setDetailJob(null)}
        title={detailJob ? detailJob.subject : 'Detail Email'}
        subtitle={detailJob ? `${TYPE_LABELS[detailJob.type] || detailJob.type} · Kepada: ${detailJob.toEmail}` : ''}
        size="lg"
        footer={
          detailJob && (
            <div className="adm-row-actions adm-row-actions--end">
              {detailJob.status !== 'processing' && (
                <button
                  type="button"
                  className="adm-btn adm-btn--primary adm-btn--sm"
                  disabled={busyId === detailJob.id}
                  onClick={() => handleManualResend(detailJob.id)}
                >
                  <AdminIcon name="send" size={14} />
                  <span>{busyId === detailJob.id ? 'Mengirim Ulang...' : 'Kirim Ulang Sekarang'}</span>
                </button>
              )}
              <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={() => setDetailJob(null)}>
                Tutup
              </button>
            </div>
          )
        }
      >
        {detailJob && (
          <div className="adm-stack-lg">
            <div className="adm-detail-grid">
              <div className="adm-detail-box">
                <span className="adm-muted">Status</span>
                <div>
                  <Badge tone={STATUS_TONES[detailJob.status] || 'neutral'}>
                    {STATUS_LABELS[detailJob.status] || detailJob.status}
                  </Badge>
                </div>
              </div>
              <div className="adm-detail-box">
                <span className="adm-muted">Percobaan</span>
                <strong>{detailJob.attempts} / {detailJob.maxAttempts}</strong>
              </div>
              <div className="adm-detail-box">
                <span className="adm-muted">Provider / Message ID</span>
                <strong>{detailJob.provider || '-'}</strong>
                {detailJob.providerMessageId && <div className="adm-code">{detailJob.providerMessageId}</div>}
              </div>
              <div className="adm-detail-box">
                <span className="adm-muted">Dibuat / Terkirim</span>
                <div>{formatDateTime(detailJob.createdAt)}</div>
                {detailJob.sentAt && <div className="adm-muted">{formatDateTime(detailJob.sentAt)}</div>}
              </div>
            </div>

            {detailJob.lastError && (
              <div className="adm-alert adm-alert--danger">
                <div>
                  <strong>Error Terakhir:</strong> {detailJob.lastError}
                </div>
              </div>
            )}

            <div>
              <div className="adm-toolbar adm-toolbar--between">
                <h3 style={{ margin: 0, fontSize: 14 }}>Pratinjau Isi Email</h3>
                <div className="adm-pills">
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

              {detailLoading ? (
                <div className="adm-loading-box">Memuat isi email...</div>
              ) : previewMode === 'html' ? (
                <iframe
                  title="Pratinjau Email HTML"
                  className="adm-email-preview"
                  sandbox=""
                  srcDoc={detailJob.html || ''}
                />
              ) : (
                <pre className="adm-email-text-preview">{detailJob.textBody || '-'}</pre>
              )}
            </div>

            {Array.isArray(detailJob.history) && detailJob.history.length > 0 && (
              <div>
                <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Riwayat Proses Antrean</h3>
                <ul className="adm-email-history">
                  {detailJob.history.map((h, idx) => (
                    <li key={`${h.at || idx}-${idx}`}>
                      <span className="adm-code">{h.event}</span>
                      <span>{h.note || '-'}</span>
                      <span className="adm-muted">{h.atIso ? formatDateTime(h.atIso) : '-'}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </AdminModal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteJob}
        title="Hapus Log Antrean Email?"
        message={deleteTarget ? `Log email ke ${deleteTarget.toEmail} (${deleteTarget.subject}) akan dihapus permanen.` : ''}
        confirmLabel="Hapus Permanen"
        variant="danger"
        busy={deleteBusy}
      />
    </div>
  );
}
