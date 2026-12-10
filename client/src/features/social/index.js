// Pintu publik fitur sosial. Modul di luar features/social hanya boleh mengimpor dari sini, bukan dari file internalnya.
// Hanya helper avatar/media yang dipakai di luar fitur (shared, Ludo, hub, leaderboard).
export {
  isAvatarUrl,
  clampCropOffset,
  computeCropBounds,
  decodeImageFile,
  drawCroppedAvatar,
  exportCroppedAvatar
} from './components/media';
