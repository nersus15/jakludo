import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal';
import { sound } from '../sound';

function formatCountdown(targetIso, nowMs) {
  if (!targetIso) return '';
  const diff = Date.parse(targetIso) - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return 'Segera reset';
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}h ${String(h).padStart(2, '0')}j ${String(m).padStart(2, '0')}m`;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatDateId(iso, tz = 'Asia/Jakarta') {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('id-ID', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

export default function WeeklyRewardsModal({
  isOpen,
  onClose,
  currentUser,
  authToken,
  onOpenAuth,
  onRewardClaimed
}) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('roulette');
  const [spinning, setSpinning] = useState(false);
  const [openingBoxId, setOpeningBoxId] = useState('');
  const [claimingStreak, setClaimingStreak] = useState(false);
  const [wheelDeg, setWheelDeg] = useState(0);
  const [rewardBanner, setRewardBanner] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const spinTimerRef = useRef(null);

  const loadStatus = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const headers = authToken ? { Authorization: `Bearer ${authToken}` } : {};
      const res = await fetch('/api/weekly-rewards/status', { headers });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Gagal memuat Weekly Rewards.');
      }
      setStatus(data);
    } catch (err) {
      setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    if (!isOpen) return undefined;
    loadStatus();
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      if (spinTimerRef.current) clearTimeout(spinTimerRef.current);
    };
  }, [isOpen, loadStatus]);

  const availableTabs = useMemo(() => {
    if (!status?.features) return [];
    const list = [];
    if (status.features.dailyRouletteEnabled) {
      list.push({
        id: 'roulette',
        label: 'Daily Roulette',
        img: '/rewards/daily-spin.svg',
        badge: status.dailySpinState === 'available' ? 'Siap!' : status.dailySpinState === 'completed' ? 'Selesai' : null,
        badgeTone: status.dailySpinState === 'available' ? 'success' : 'neutral'
      });
    }
    if (status.features.weeklyStreakEnabled && status.weeklyStreak) {
      const done = status.weeklyStreak.completedCount || 0;
      list.push({
        id: 'streak',
        label: 'Login Streak',
        img: '/rewards/streak-flame.svg',
        badge: `${done}/7`,
        badgeTone: status.weeklyStreakState === 'completed' ? 'success' : 'brand'
      });
    }
    if (status.features.mysteryBoxEnabled && (status.mysteryBoxes || []).length > 0) {
      list.push({
        id: 'mystery-box',
        label: 'Mystery Box',
        img: '/rewards/mystery-box.svg',
        badge: status.mysteryBoxState === 'available' ? 'Buka!' : status.mysteryBoxState === 'completed' ? 'Selesai' : 'Terkunci',
        badgeTone: status.mysteryBoxState === 'available' ? 'success' : 'neutral'
      });
    }
    return list;
  }, [status]);

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some(t => t.id === activeTab)) {
      setActiveTab(availableTabs[0].id);
    }
  }, [availableTabs, activeTab]);

  const slots = status?.rouletteSlots || [];
  const wheelGradient = useMemo(() => {
    if (slots.length === 0) return 'var(--surface-2)';
    const slice = 360 / slots.length;
    const stops = slots.map((s, idx) => {
      const start = (idx * slice).toFixed(2);
      const end = ((idx + 1) * slice).toFixed(2);
      return `${s.displayColor || '#f59e0b'} ${start}deg ${end}deg`;
    });
    return `conic-gradient(${stops.join(', ')})`;
  }, [slots]);

  const handleSpin = async () => {
    if (!currentUser || !authToken) {
      onOpenAuth?.();
      return;
    }
    if (spinning) return;
    setError('');
    setRewardBanner(null);
    setSpinning(true);
    sound.playClick();

    try {
      const idemKey = `spin_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await fetch('/api/weekly-rewards/spin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Idempotency-Key': idemKey
        },
        body: JSON.stringify({ idempotencyKey: idemKey })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Gagal memutar Daily Roulette.');
      }

      const winIdx = Math.max(0, slots.findIndex(s => s.id === data.winningSlotId));
      const slice = slots.length > 0 ? 360 / slots.length : 60;
      const targetCenter = winIdx * slice + slice / 2;
      setWheelDeg(prev => {
        const base = prev - (prev % 360);
        return base + 360 * 5 + (360 - targetCenter);
      });

      spinTimerRef.current = setTimeout(() => {
        setSpinning(false);
        setStatus(prev => (data.status ? { success: true, ...data.status } : prev));
        setRewardBanner({
          title: data.claim?.rewardName || 'Hadiah Diterima!',
          source: 'Daily Roulette',
          rewardType: data.claim?.rewardType,
          quantity: data.claim?.rewardQuantity,
          imageUrl: data.claim?.metadata?.imageUrl || slots[winIdx]?.imageUrl || '',
          extra: data.streakClaims?.find(c => c.source === 'streak_bonus' || c.rewardType === 'mystery_box')
        });
        sound.playWin();
        if (data.user && onRewardClaimed) {
          onRewardClaimed(data.user);
        }
      }, 2800);
    } catch (err) {
      setSpinning(false);
      setError(err.message);
    }
  };

  const handleClaimStreakDirect = async () => {
    if (!currentUser || !authToken) {
      onOpenAuth?.();
      return;
    }
    setClaimingStreak(true);
    setError('');
    setRewardBanner(null);
    sound.playClick();
    try {
      const idemKey = `streak_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await fetch('/api/weekly-rewards/streak/claim', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Idempotency-Key': idemKey
        },
        body: JSON.stringify({ idempotencyKey: idemKey })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Gagal mencatat login streak hari ini.');
      }
      setStatus(prev => (data.status ? { success: true, ...data.status } : prev));
      setRewardBanner({
        title: data.claims?.[0]?.rewardName || 'Login Streak Tercatat!',
        source: 'Weekly Login Streak',
        rewardType: data.claims?.[0]?.rewardType,
        quantity: data.claims?.[0]?.rewardQuantity
      });
      sound.playWin();
      if (data.user && onRewardClaimed) {
        onRewardClaimed(data.user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setClaimingStreak(false);
    }
  };

  const handleOpenBox = async boxId => {
    if (!currentUser || !authToken) {
      onOpenAuth?.();
      return;
    }
    setOpeningBoxId(boxId);
    setError('');
    setRewardBanner(null);
    sound.playClick();
    try {
      const idemKey = `box_${boxId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await fetch('/api/weekly-rewards/mystery-box/open', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'X-Idempotency-Key': idemKey
        },
        body: JSON.stringify({ boxId, idempotencyKey: idemKey })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Gagal membuka Mystery Box.');
      }
      setStatus(prev => (data.status ? { success: true, ...data.status } : prev));
      setRewardBanner({
        title: data.claim?.rewardName || 'Hadiah Mystery Box!',
        source: 'Mystery Box',
        rewardType: data.claim?.rewardType,
        quantity: data.claim?.rewardQuantity,
        imageUrl: '/rewards/mystery-box.svg'
      });
      sound.playWin();
      if (data.user && onRewardClaimed) {
        onRewardClaimed(data.user);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setOpeningBoxId('');
    }
  };

  const camp = status?.campaign;
  const eventState = status?.eventState || 'unavailable';
  const tz = camp?.timezone || 'Asia/Jakarta';
  const streakCount = status?.weeklyStreak?.completedCount || 0;
  const streakPct = Math.min(100, Math.round((streakCount / 7) * 100));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={camp?.name || 'PlayGo Weekly Rewards'}
      subtitle={camp?.dailyResetTime ? `Reset harian ${camp.dailyResetTime} (${tz})` : undefined}
      icon={<img src="/rewards/mystery-box.svg" alt="" className="wr-modal-header-art" />}
      size="lg"
      className="wr-dialog"
    >
      <div className="wr-modal">
        {loading && !status ? (
          <div className="wr-loading" role="status">
            <span className="spinner" aria-hidden="true" /> Memuat event Weekly Rewards...
          </div>
        ) : eventState === 'unavailable' ? (
          <div className="wr-state-box">
            <strong>Weekly Rewards Sedang Tidak Tersedia</strong>
            <p className="muted">Belum ada event Weekly Rewards aktif saat ini. Nantikan event spesial berikutnya di PlayGo!</p>
          </div>
        ) : (
          <>
            {camp?.bannerUrl && (
              <div className="wr-banner">
                <img src={camp.bannerUrl} alt={camp.name} />
              </div>
            )}

            {/* Header Info & Reset Countdown */}
            <div className="wr-hero">
              <div className="wr-hero__info">
                <div className="wr-hero__badges">
                  <span
                    className={`badge ${
                      eventState === 'active'
                        ? 'badge--success'
                        : eventState === 'paused'
                        ? 'badge--warning'
                        : eventState === 'upcoming'
                        ? 'badge--info'
                        : 'badge--neutral'
                    }`}
                  >
                    {eventState === 'active'
                      ? 'Event Aktif'
                      : eventState === 'paused'
                      ? 'Event Dijeda'
                      : eventState === 'upcoming'
                      ? 'Segera Hadir'
                      : 'Event Berakhir'}
                  </span>
                  <span className="badge">Streak {streakCount}/7 Hari</span>
                </div>
                {camp?.description && <p className="muted wr-hero__desc">{camp.description}</p>}
              </div>

              {eventState === 'active' && camp?.nextResetAt && (
                <div className="wr-countdown">
                  <span>Reset berikutnya</span>
                  <strong>{formatCountdown(camp.nextResetAt, nowMs)}</strong>
                </div>
              )}
            </div>

            {eventState === 'upcoming' && (
              <div className="wr-notice wr-notice--info">
                <strong>Kampanye Akan Dimulai</strong>
                <span>Jadwal mulai: {formatDateId(camp?.startAt, tz)} ({tz})</span>
              </div>
            )}

            {eventState === 'paused' && (
              <div className="wr-notice wr-notice--warning">
                <strong>Event Sedang Dijeda Sementara</strong>
                <span>Putaran baru dan klaim hadiah dihentikan sementara oleh admin. Seluruh Coins, Diamonds, dan Skin yang sudah kamu raih tetap aman.</span>
              </div>
            )}

            {eventState === 'ended' && (
              <div className="wr-notice wr-notice--neutral">
                <strong>Event Telah Berakhir</strong>
                <span>Klaim hadiah untuk periode ini sudah ditutup otomatis. Semua hadiah yang sudah kamu terima tetap berlaku.</span>
              </div>
            )}

            {error && (
              <div className="wr-notice wr-notice--danger" role="alert">
                <strong>Perhatian:</strong>
                <span>{error}</span>
              </div>
            )}

            {rewardBanner && (
              <div className="wr-reward-pop" role="status">
                <div className="wr-reward-pop__icon">
                  <img
                    src={rewardBanner.imageUrl || '/rewards/coin-jackpot.svg'}
                    alt=""
                    className="wr-reward-pop__img"
                  />
                </div>
                <div className="wr-reward-pop__body">
                  <span className="wr-reward-pop__src">{rewardBanner.source}</span>
                  <strong>Kamu mendapatkan: {rewardBanner.title}</strong>
                  {rewardBanner.extra && (
                    <div className="wr-reward-pop__extra">Bonus terbuka: {rewardBanner.extra.rewardName}!</div>
                  )}
                </div>
              </div>
            )}

            {/* Segmented Tab Bar */}
            {availableTabs.length > 1 && (
              <div className="wr-tabs" role="tablist" aria-label="Menu Weekly Rewards">
                {availableTabs.map(t => {
                  const isActive = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`wr-tab ${isActive ? 'is-active' : ''}`}
                      onClick={() => {
                        sound.playClick();
                        setActiveTab(t.id);
                      }}
                    >
                      <img src={t.img} alt="" className="wr-tab__img" />
                      <span className="wr-tab__label">{t.label}</span>
                      {t.badge && (
                        <span className={`badge badge--${t.badgeTone} wr-tab__badge`}>{t.badge}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* TAB 1: DAILY ROULETTE */}
            {activeTab === 'roulette' && status?.features?.dailyRouletteEnabled && (
              <section className="wr-section" aria-label="Daily Roulette">
                <div className="wr-section__head">
                  <div>
                    <h3>Daily Roulette</h3>
                  </div>
                  <span className={`badge ${status.dailySpinState === 'available' ? 'badge--success' : 'badge--neutral'}`}>
                    {status.dailySpinState === 'available'
                      ? 'Siap Diputar'
                      : status.dailySpinState === 'completed'
                      ? 'Sudah Spin Hari Ini'
                      : 'Terkunci'}
                  </span>
                </div>

                <div className="wr-roulette-grid">
                  <div className="wr-wheel-wrap">
                    <div className="wr-wheel-stage">
                      <div className="wr-wheel-pointer" aria-hidden="true" />
                      <div
                        className="wr-wheel"
                        style={{
                          background: wheelGradient,
                          transform: `rotate(${wheelDeg}deg)`
                        }}
                      >
                        {slots.map((s, idx) => {
                          const angle = (360 / slots.length) * (idx + 0.5);
                          const imgSrc = s.imageUrl || (s.icon?.startsWith('/') ? s.icon : '/rewards/coin-small.svg');
                          return (
                            <div
                              key={s.id}
                              className="wr-wheel__label"
                              style={{ transform: `rotate(${angle}deg) translateY(calc(-1 * var(--wr-wheel-radius)))` }}
                              title={s.name}
                            >
                              <img
                                src={imgSrc}
                                alt={s.name}
                                className="wr-wheel__img"
                                style={{ transform: `rotate(${-angle}deg)` }}
                              />
                            </div>
                          );
                        })}
                        <div className="wr-wheel__hub">GO</div>
                      </div>
                    </div>

                    {!currentUser ? (
                      <button type="button" className="btn btn--primary btn--block" onClick={() => onOpenAuth?.()}>
                        Masuk untuk Spin
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--primary btn--block wr-spin-btn"
                        disabled={spinning || eventState !== 'active' || status.dailySpinState !== 'available'}
                        onClick={handleSpin}
                      >
                        {spinning
                          ? 'Memutar Roda...'
                          : status.dailySpinState === 'completed'
                          ? `Reset dalam ${formatCountdown(camp?.nextResetAt, nowMs)}`
                          : eventState !== 'active'
                          ? 'Tidak Tersedia'
                          : 'Putar Daily Roulette!'}
                      </button>
                    )}
                  </div>

                  <div className="wr-slot-panel">
                    <div className="wr-slot-panel__title">Daftar Hadiah</div>
                    <ul className="wr-slot-list">
                      {slots.map(s => {
                        const imgSrc = s.imageUrl || (s.icon?.startsWith('/') ? s.icon : '/rewards/coin-small.svg');
                        return (
                          <li key={s.id} className="wr-slot-item">
                            <span className="wr-slot-dot" style={{ background: s.displayColor }} />
                            <img src={imgSrc} alt="" className="wr-slot-img" />
                            <div className="wr-slot-meta">
                              <strong>{s.name}</strong>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </section>
            )}

            {/* TAB 2: WEEKLY LOGIN STREAK */}
            {activeTab === 'streak' && status?.features?.weeklyStreakEnabled && status?.weeklyStreak && (
              <section className="wr-section" aria-label="Weekly Login Streak">
                <div className="wr-section__head">
                  <div>
                    <h3>Weekly Login Streak ({streakCount}/7 Hari)</h3>
                    <p className="muted">
                      Siklus {camp?.weekStartDate} s/d {camp?.weekEndDate}
                    </p>
                  </div>
                  <div className="wr-streak-head-actions">
                    <span className={`badge ${status.weeklyStreakState === 'completed' ? 'badge--success' : 'badge--brand'}`}>
                      {status.weeklyStreakState === 'completed' ? 'Streak 7 Hari Tuntas!' : 'Dalam Progres'}
                    </span>
                    {status.canClaimStreakDirect && !status.features?.dailyRouletteEnabled && (
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        disabled={claimingStreak}
                        onClick={handleClaimStreakDirect}
                      >
                        {claimingStreak ? 'Mencatat...' : 'Klaim Hari Ini'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="wr-progress-wrap" aria-label={`Progres streak ${streakCount} dari 7 hari`}>
                  <div className="wr-progress-track">
                    <div className="wr-progress-fill" style={{ width: `${streakPct}%` }} />
                  </div>
                  <span className="wr-progress-label">{streakCount}/7 Hari</span>
                </div>

                <div className="wr-streak-grid">
                  {(status.weeklyStreak.days || []).map(d => {
                    const isMilestone = Number(d.dayNumber) === 7;
                    const dayImg =
                      d.imageUrl ||
                      (d.icon && d.icon.startsWith('/') ? d.icon : isMilestone ? '/rewards/mystery-box.svg' : '/rewards/daily-spin.svg');
                    return (
                      <div
                        key={d.dayNumber}
                        className={`wr-day-card ${d.claimed ? 'is-claimed' : ''} ${d.isCurrent ? 'is-current' : ''} ${!d.enabled ? 'is-disabled' : ''} ${isMilestone ? 'wr-day-card--milestone' : ''}`}
                      >
                        <span className="wr-day-card__num">Hari {d.dayNumber}</span>
                        <img src={dayImg} alt="" className="wr-day-card__img" />
                        <strong className="wr-day-card__desc">{d.description || `${d.quantity} ${d.rewardType}`}</strong>
                        <span className="wr-day-card__state">
                          {d.claimed ? '✓ Diklaim' : d.isCurrent ? 'Hari Ini' : 'Menunggu'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {status.weeklyStreak.completionBonus && (
                  <div className="wr-bonus-strip">
                    <span>
                      Bonus Penyelesaian 7 Hari: <strong>{status.weeklyStreak.completionBonus.rewardName}</strong> ({status.weeklyStreak.completionBonus.quantity} {status.weeklyStreak.completionBonus.rewardType})
                    </span>
                    <span className={`badge ${status.weeklyStreak.bonusClaimed ? 'badge--success' : 'badge--neutral'}`}>
                      {status.weeklyStreak.bonusClaimed ? 'Diterima' : 'Saat Hari 7 Tuntas'}
                    </span>
                  </div>
                )}
              </section>
            )}

            {/* TAB 3: MYSTERY BOX */}
            {activeTab === 'mystery-box' && status?.features?.mysteryBoxEnabled && (status?.mysteryBoxes || []).length > 0 && (
              <section className="wr-section" aria-label="Mystery Box">
                <div className="wr-section__head">
                  <div>
                    <h3>Mystery Box</h3>
                    <p className="muted">Buka kotak kejutan saat syarat kelayakan terpenuhi.</p>
                  </div>
                  <span
                    className={`badge ${
                      status.mysteryBoxState === 'available'
                        ? 'badge--success'
                        : status.mysteryBoxState === 'completed'
                        ? 'badge--info'
                        : 'badge--neutral'
                    }`}
                  >
                    {status.mysteryBoxState === 'available'
                      ? 'Siap Dibuka'
                      : status.mysteryBoxState === 'completed'
                      ? 'Sudah Dibuka'
                      : 'Terkunci'}
                  </span>
                </div>

                <div className="wr-boxes-list">
                  {status.mysteryBoxes.map(box => (
                    <div key={box.id} className={`wr-box-card ${box.canOpen ? 'is-ready' : ''}`}>
                      <div className="wr-box-card__top">
                        <div className="wr-box-card__head-left">
                          <div className="wr-box-card__art">
                            <img src={box.imageUrl || '/rewards/mystery-box.svg'} alt={box.name} />
                          </div>
                          <div className="wr-box-card__title">
                            <span className="badge badge--brand">{box.rarityTheme}</span>
                            <h4>{box.name}</h4>
                            <p className="muted">{box.description}</p>
                          </div>
                        </div>

                        {!currentUser ? (
                          <button type="button" className="btn btn--secondary btn--sm wr-box-cta" onClick={() => onOpenAuth?.()}>
                            Masuk untuk Buka
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={`btn btn--sm wr-box-cta ${box.canOpen ? 'btn--primary' : 'btn--secondary'}`}
                            disabled={!box.canOpen || openingBoxId === box.id || eventState !== 'active'}
                            onClick={() => handleOpenBox(box.id)}
                          >
                            {openingBoxId === box.id
                              ? 'Membuka...'
                              : box.canOpen
                              ? 'Buka Mystery Box!'
                              : box.state === 'completed'
                              ? 'Sudah Diklaim'
                              : 'Terkunci'}
                          </button>
                        )}
                      </div>

                      {box.lockReason && !box.canOpen && (
                        <div className="wr-box-lock">{box.lockReason}</div>
                      )}

                      <div className="wr-pool-chips">
                        {(box.rewardsPreview || []).map(rw => {
                          const rwImg = rw.imageUrl || (rw.icon && rw.icon.startsWith('/') ? rw.icon : '/rewards/coin-small.svg');
                          return (
                            <span key={rw.id} className="wr-pool-chip">
                              <img src={rwImg} alt="" className="wr-pool-chip__img" />
                              <span>{rw.name}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
