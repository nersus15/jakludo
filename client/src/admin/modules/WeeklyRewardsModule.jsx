import React, { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../api';
import AdminIcon from '../components/AdminIcons';
import Badge from '../components/Badge';
import GlobalSettingsTab from '../components/weeklyRewards/GlobalSettingsTab';
import CampaignsTab from '../components/weeklyRewards/CampaignsTab';
import RouletteConfigTab from '../components/weeklyRewards/RouletteConfigTab';
import StreakConfigTab from '../components/weeklyRewards/StreakConfigTab';
import MysteryBoxConfigTab from '../components/weeklyRewards/MysteryBoxConfigTab';
import AnalyticsEconomyTab from '../components/weeklyRewards/AnalyticsEconomyTab';
import ClaimsHistoryTab from '../components/weeklyRewards/ClaimsHistoryTab';

const TABS = [
  { id: 'global', label: 'Pengaturan Global' },
  { id: 'campaigns', label: 'Kampanye & Jadwal' },
  { id: 'roulette', label: 'Daily Roulette' },
  { id: 'streak', label: 'Weekly Streak' },
  { id: 'mystery-box', label: 'Mystery Box' },
  { id: 'analytics', label: 'Ekonomi & Analitik' },
  { id: 'claims', label: 'Riwayat Klaim' }
];

const STATUS_BADGE = {
  draft: { label: 'Draft', tone: 'neutral' },
  scheduled: { label: 'Scheduled', tone: 'info' },
  active: { label: 'Active', tone: 'success' },
  paused: { label: 'Paused', tone: 'warning' },
  ended: { label: 'Ended', tone: 'danger' }
};

export default function WeeklyRewardsModule({ onToast }) {
  const [subTab, setSubTab] = useState('global');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [settings, setSettings] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [versions, setVersions] = useState([]);
  const [liveCatalog, setLiveCatalog] = useState({});
  const [rouletteAssets, setRouletteAssets] = useState([]);
  const [economyOverview, setEconomyOverview] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [analyticsFilters, setAnalyticsFilters] = useState({ campaignId: '', from: '', to: '' });

  const [claimsData, setClaimsData] = useState({ items: [], total: 0, page: 1, totalPages: 1 });
  const [claimsFilters, setClaimsFilters] = useState({
    player: '',
    campaignId: '',
    source: '',
    rewardType: '',
    page: 1
  });

  const [simulationResult, setSimulationResult] = useState(null);
  const [simulationBusy, setSimulationBusy] = useState(false);
  const [extraLoading, setExtraLoading] = useState(false);

  const selectedCampaign = campaigns.find(c => c.id === selectedCampaignId) || campaigns[0] || null;

  const loadBootstrap = useCallback(async (keepSelection = true) => {
    setLoading(true);
    try {
      const res = await adminApi.get('/api/admin/weekly-rewards/bootstrap');
      setSettings(res.settings);
      setCampaigns(res.campaigns || []);
      setLiveCatalog(res.liveCatalog || {});
      setRouletteAssets(res.rouletteAssets || []);
      setSelectedCampaignId(prev => {
        if (keepSelection && prev && (res.campaigns || []).some(c => c.id === prev)) return prev;
        return res.campaigns?.[0]?.id || '';
      });
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  const loadEconomyAndAnalytics = useCallback(async () => {
    setExtraLoading(true);
    try {
      const [ecoRes, anaRes] = await Promise.all([
        adminApi.get('/api/admin/weekly-rewards/economy', {
          campaignId: selectedCampaign?.id || ''
        }),
        adminApi.get('/api/admin/weekly-rewards/analytics', analyticsFilters)
      ]);
      setEconomyOverview(ecoRes);
      setAnalytics(anaRes.analytics);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setExtraLoading(false);
    }
  }, [selectedCampaign?.id, analyticsFilters, onToast]);

  const loadVersions = useCallback(async cid => {
    if (!cid) return;
    try {
      const res = await adminApi.get(`/api/admin/weekly-rewards/campaigns/${encodeURIComponent(cid)}/versions`);
      setVersions(res.versions || []);
    } catch {}
  }, []);

  const loadClaims = useCallback(async () => {
    setExtraLoading(true);
    try {
      const res = await adminApi.get('/api/admin/weekly-rewards/claims', {
        ...claimsFilters,
        limit: 25
      });
      setClaimsData(res);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setExtraLoading(false);
    }
  }, [claimsFilters, onToast]);

  useEffect(() => {
    loadBootstrap(true);
  }, [loadBootstrap]);

  useEffect(() => {
    if (selectedCampaign?.id) {
      loadVersions(selectedCampaign.id);
      adminApi
        .get('/api/admin/weekly-rewards/economy', { campaignId: selectedCampaign.id })
        .then(setEconomyOverview)
        .catch(() => {});
    }
  }, [selectedCampaign?.id, loadVersions]);

  useEffect(() => {
    if (subTab === 'analytics') loadEconomyAndAnalytics();
    if (subTab === 'claims') loadClaims();
  }, [subTab, loadEconomyAndAnalytics, loadClaims]);

  const updateSelectedCampaignLocal = updater => {
    if (!selectedCampaign) return;
    setCampaigns(prev =>
      prev.map(c => (c.id === selectedCampaign.id ? updater(c) : c))
    );
  };

  const handleUpdateField = (path, value) => {
    updateSelectedCampaignLocal(c => {
      const next = { ...c, draftConfig: { ...c.draftConfig } };
      if (path.startsWith('draftConfig.')) {
        const key = path.slice('draftConfig.'.length);
        next.draftConfig[key] = value;
      } else {
        next[path] = value;
      }
      return next;
    });
  };

  const handleSaveSettings = async () => {
    if (!settings) return;
    setBusy(true);
    try {
      const res = await adminApi.put('/api/admin/weekly-rewards/settings', settings);
      setSettings(res.settings);
      onToast?.('success', 'Pengaturan global Weekly Rewards disimpan.');
      if (selectedCampaign?.id) loadEconomyAndAnalytics();
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!selectedCampaign) return;
    setBusy(true);
    try {
      const res = await adminApi.put(
        `/api/admin/weekly-rewards/campaigns/${encodeURIComponent(selectedCampaign.id)}/draft`,
        {
          name: selectedCampaign.name,
          description: selectedCampaign.description,
          bannerUrl: selectedCampaign.bannerUrl,
          timezone: selectedCampaign.timezone,
          startAt: selectedCampaign.startAt,
          endAt: selectedCampaign.endAt,
          dailyResetTime: selectedCampaign.dailyResetTime,
          weeklyStartDay: selectedCampaign.weeklyStartDay,
          weeklyEndDay: selectedCampaign.weeklyEndDay,
          recurringEnabled: selectedCampaign.recurringEnabled,
          allowOverlapClaims: selectedCampaign.allowOverlapClaims,
          draftConfig: selectedCampaign.draftConfig
        }
      );
      setCampaigns(prev => prev.map(c => (c.id === res.campaign.id ? res.campaign : c)));
      onToast?.('success', 'Draft konfigurasi disimpan (konfigurasi live belum berubah sampai Publish).');
      const eco = await adminApi.get('/api/admin/weekly-rewards/economy', { campaignId: res.campaign.id });
      setEconomyOverview(eco);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handlePublishCampaign = async (cid, notes = '') => {
    setBusy(true);
    try {
      // Simpan draft terbaru sebelum mempublikasikan
      const target = campaigns.find(c => c.id === cid);
      if (target) {
        await adminApi.put(`/api/admin/weekly-rewards/campaigns/${encodeURIComponent(cid)}/draft`, {
          name: target.name,
          description: target.description,
          bannerUrl: target.bannerUrl,
          timezone: target.timezone,
          startAt: target.startAt,
          endAt: target.endAt,
          dailyResetTime: target.dailyResetTime,
          weeklyStartDay: target.weeklyStartDay,
          weeklyEndDay: target.weeklyEndDay,
          recurringEnabled: target.recurringEnabled,
          allowOverlapClaims: target.allowOverlapClaims,
          draftConfig: target.draftConfig
        });
      }
      const res = await adminApi.post(`/api/admin/weekly-rewards/campaigns/${encodeURIComponent(cid)}/publish`, { notes });
      setCampaigns(prev => prev.map(c => (c.id === res.campaign.id ? res.campaign : c)));
      loadVersions(cid);
      onToast?.('success', `Kampanye dipublikasikan sebagai versi v${res.version.version}!`);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCampaign = async name => {
    setBusy(true);
    try {
      const res = await adminApi.post('/api/admin/weekly-rewards/campaigns', { name });
      setCampaigns(prev => [res.campaign, ...prev]);
      setSelectedCampaignId(res.campaign.id);
      onToast?.('success', `Kampanye draft "${res.campaign.name}" dibuat.`);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicateCampaign = async cid => {
    setBusy(true);
    try {
      const res = await adminApi.post(`/api/admin/weekly-rewards/campaigns/${encodeURIComponent(cid)}/duplicate`, {});
      setCampaigns(prev => [res.campaign, ...prev]);
      setSelectedCampaignId(res.campaign.id);
      onToast?.('success', `Template "${res.campaign.name}" berhasil diduplikasi.`);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleChangeStatus = async (cid, status) => {
    setBusy(true);
    try {
      const res = await adminApi.post(`/api/admin/weekly-rewards/campaigns/${encodeURIComponent(cid)}/status`, { status });
      setCampaigns(prev => prev.map(c => (c.id === res.campaign.id ? res.campaign : c)));
      onToast?.('success', `Status kampanye diperbarui ke "${res.campaign.effectiveStatus}".`);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRunSimulation = async (boxId, iterations) => {
    if (!selectedCampaign) return;
    setSimulationBusy(true);
    try {
      // Pastikan draft terkini tersimpan dulu agar simulasi memakai bobot terbaru
      await adminApi.put(
        `/api/admin/weekly-rewards/campaigns/${encodeURIComponent(selectedCampaign.id)}/draft`,
        { draftConfig: selectedCampaign.draftConfig }
      );
      const res = await adminApi.post(
        `/api/admin/weekly-rewards/campaigns/${encodeURIComponent(selectedCampaign.id)}/mystery-boxes/${encodeURIComponent(boxId)}/simulate`,
        { iterations, useDraft: true }
      );
      setSimulationResult(res.simulation);
      onToast?.('success', `Simulasi ${iterations.toLocaleString('id-ID')} draw selesai (read-only).`);
    } catch (err) {
      onToast?.('error', err.message);
    } finally {
      setSimulationBusy(false);
    }
  };

  const handleUploadRouletteAsset = async file => {
    const res = await adminApi.uploadFile('/api/admin/weekly-rewards/assets/upload', file, 'file');
    if (Array.isArray(res.assets)) {
      setRouletteAssets(res.assets);
    }
    onToast?.('success', `Aset gambar "${res.asset?.label || 'SVG/PNG'}" berhasil diunggah.`);
    return res.asset;
  };

  const handleExportCsv = async () => {
    try {
      await adminApi.downloadCsv('/api/admin/weekly-rewards/claims/export.csv', claimsFilters);
      onToast?.('success', 'CSV riwayat klaim Weekly Rewards diunduh.');
    } catch (err) {
      onToast?.('error', err.message);
    }
  };

  const handleSeedDec2026 = async () => {
    setBusy(true);
    try {
      const res = await adminApi.post('/api/admin/weekly-rewards/seed-dec-2026', { deactivateDefault: true });
      await loadBootstrap(true);
      if (res?.campaign?.id) {
        setSelectedCampaignId(res.campaign.id);
      }
      onToast?.(
        'success',
        res?.created
          ? 'Kampanye Weekly Rewards 2–9 Desember 2026 berhasil dibuat & diaktifkan.'
          : 'Kampanye Weekly Rewards 2–9 Desember 2026 dipastikan aktif.'
      );
      return res;
    } catch (err) {
      onToast?.('error', err.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleEmailBlast = async (cid, payload = {}) => {
    const res = await adminApi.post(
      `/api/admin/weekly-rewards/campaigns/${encodeURIComponent(cid)}/email-blast`,
      payload
    );
    if (!payload.dryRun) {
      if (payload.testEmail) {
        onToast?.('success', `Email uji masuk antrean untuk ${payload.testEmail}.`);
      } else {
        onToast?.(
          'success',
          `Email blast masuk antrean: ${res.enqueued || 0} penerima baru (${res.alreadyQueued || 0} sudah dikirim sebelumnya).`
        );
      }
    }
    return res;
  };

  if (loading && !settings) {
    return (
      <div className="adm-loading-box" role="status">
        <span className="adm-spinner" /> Memuat konfigurasi Weekly Rewards...
      </div>
    );
  }

  const badge = STATUS_BADGE[selectedCampaign?.effectiveStatus] || STATUS_BADGE.draft;
  const draftEco = economyOverview?.draftEconomy;

  return (
    <div className="adm-stack-lg">
      {/* Header Status Bar */}
      <section className="adm-card adm-wr-topbar">
        <div className="adm-wr-topbar__left">
          <div className="adm-row-actions">
            <Badge tone={settings?.enabled ? 'success' : 'danger'}>
              {settings?.enabled ? 'Sistem Global: ON' : 'Sistem Global: OFF'}
            </Badge>
            {selectedCampaign && (
              <>
                <select
                  className="adm-select adm-select--sm"
                  aria-label="Pilih kampanye"
                  value={selectedCampaign.id}
                  onChange={e => setSelectedCampaignId(e.target.value)}
                >
                  {campaigns.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} (v{c.publishedVersion || 0})
                    </option>
                  ))}
                </select>
                <Badge tone={badge.tone}>{badge.label}</Badge>
              </>
            )}
          </div>
          {draftEco?.weeklyTotals && (
            <div className="adm-wr-budget-pill">
              Proyeksi Coins/Minggu: <strong>{draftEco.weeklyTotals.expectedCoins}</strong> ({draftEco.weeklyTotals.expectedCoinsPctOfC}% dari C={draftEco.referencePackageC?.coins})
            </div>
          )}
        </div>

        <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => loadBootstrap(true)}>
          <AdminIcon name="refresh" size={15} />
          Muat Ulang
        </button>
      </section>

      {/* Peringatan Validasi atau Ekonomi */}
      {selectedCampaign?.draftValidation && !selectedCampaign.draftValidation.valid && (
        <div className="adm-wr-alert adm-wr-alert--danger" role="alert">
          <AdminIcon name="alert" size={18} />
          <div>
            <strong>Konfigurasi Draft Belum Valid untuk Publish:</strong>{' '}
            {selectedCampaign.draftValidation.errors[0]}
          </div>
        </div>
      )}

      {draftEco?.weeklyTotals?.exceedsBudget && (
        <div className="adm-wr-alert adm-wr-alert--warning" role="status">
          <AdminIcon name="alert" size={18} />
          <div>{draftEco.weeklyTotals.warningMessage}</div>
        </div>
      )}

      {/* Subtabs */}
      <div className="adm-subtabs" role="tablist">
        {TABS.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={subTab === t.id}
            className={`adm-btn adm-btn--sm ${subTab === t.id ? 'adm-btn--primary' : 'adm-btn--secondary'}`}
            onClick={() => setSubTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'global' && (
        <GlobalSettingsTab
          settings={settings}
          onChangeSettings={setSettings}
          onSaveSettings={handleSaveSettings}
          busy={busy}
        />
      )}

      {subTab === 'campaigns' && (
        <CampaignsTab
          campaigns={campaigns}
          selectedCampaign={selectedCampaign}
          versions={versions}
          onSelectCampaign={setSelectedCampaignId}
          onUpdateDraftField={handleUpdateField}
          onSaveDraft={handleSaveDraft}
          onCreateCampaign={handleCreateCampaign}
          onDuplicateCampaign={handleDuplicateCampaign}
          onChangeStatus={handleChangeStatus}
          onPublishCampaign={handlePublishCampaign}
          onSeedDec2026={handleSeedDec2026}
          onEmailBlast={handleEmailBlast}
          onToast={onToast}
          busy={busy}
        />
      )}

      {subTab === 'roulette' && (
        <RouletteConfigTab
          campaign={selectedCampaign}
          liveCatalog={liveCatalog}
          rouletteAssets={rouletteAssets}
          onUploadAsset={handleUploadRouletteAsset}
          onToast={onToast}
          onUpdateSlots={slots => handleUpdateField('draftConfig.rouletteSlots', slots)}
          onSaveDraft={handleSaveDraft}
          onPublishCampaign={handlePublishCampaign}
          busy={busy}
        />
      )}

      {subTab === 'streak' && (
        <StreakConfigTab
          campaign={selectedCampaign}
          liveCatalog={liveCatalog}
          rouletteAssets={rouletteAssets}
          onUpdateStreak={streak => handleUpdateField('draftConfig.weeklyStreak', streak)}
          onSaveDraft={handleSaveDraft}
          onPublishCampaign={handlePublishCampaign}
          busy={busy}
        />
      )}

      {subTab === 'mystery-box' && (
        <MysteryBoxConfigTab
          campaign={selectedCampaign}
          liveCatalog={liveCatalog}
          rouletteAssets={rouletteAssets}
          simulationResult={simulationResult}
          simulationBusy={simulationBusy}
          onRunSimulation={handleRunSimulation}
          onUpdateMysteryBoxes={boxes => handleUpdateField('draftConfig.mysteryBoxes', boxes)}
          onSaveDraft={handleSaveDraft}
          onPublishCampaign={handlePublishCampaign}
          busy={busy}
        />
      )}

      {subTab === 'analytics' && (
        <AnalyticsEconomyTab
          campaigns={campaigns}
          analytics={analytics}
          economyOverview={economyOverview}
          filterCampaignId={analyticsFilters.campaignId}
          filterFrom={analyticsFilters.from}
          filterTo={analyticsFilters.to}
          onChangeFilter={patch => setAnalyticsFilters(prev => ({ ...prev, ...patch }))}
          onRefresh={loadEconomyAndAnalytics}
          loading={extraLoading}
        />
      )}

      {subTab === 'claims' && (
        <ClaimsHistoryTab
          claimsData={claimsData}
          campaigns={campaigns}
          filters={claimsFilters}
          onChangeFilters={patch => setClaimsFilters(prev => ({ ...prev, ...patch }))}
          onRefresh={loadClaims}
          onExportCsv={handleExportCsv}
          loading={extraLoading}
        />
      )}
    </div>
  );
}
