import React from 'react';

const FLAKES = [
  { id: 1, left: '3%', size: 10, dur: 17, delay: -4, drift: 18, opacity: 0.62, kind: 'crystal' },
  { id: 2, left: '9%', size: 5, dur: 14, delay: -11, drift: -14, opacity: 0.44, kind: 'dot' },
  { id: 3, left: '15%', size: 12, dur: 21, delay: -7, drift: 22, opacity: 0.56, kind: 'crystal' },
  { id: 4, left: '22%', size: 4, dur: 13, delay: -16, drift: -12, opacity: 0.38, kind: 'dot' },
  { id: 5, left: '28%', size: 9, dur: 19, delay: -2, drift: 15, opacity: 0.54, kind: 'crystal' },
  { id: 6, left: '34%', size: 6, dur: 15, delay: -13, drift: -18, opacity: 0.48, kind: 'dot' },
  { id: 7, left: '41%', size: 11, dur: 22, delay: -9, drift: 20, opacity: 0.52, kind: 'crystal' },
  { id: 8, left: '48%', size: 5, dur: 16, delay: -19, drift: -16, opacity: 0.4, kind: 'dot' },
  { id: 9, left: '54%', size: 13, dur: 23, delay: -5, drift: -22, opacity: 0.64, kind: 'crystal' },
  { id: 10, left: '61%', size: 4, dur: 12, delay: -14, drift: 12, opacity: 0.42, kind: 'dot' },
  { id: 11, left: '67%', size: 10, dur: 18, delay: -8, drift: 19, opacity: 0.58, kind: 'crystal' },
  { id: 12, left: '72%', size: 6, dur: 15, delay: -1, drift: -15, opacity: 0.46, kind: 'dot' },
  { id: 13, left: '78%', size: 8, dur: 20, delay: -12, drift: 16, opacity: 0.5, kind: 'crystal' },
  { id: 14, left: '83%', size: 5, dur: 14, delay: -17, drift: -20, opacity: 0.36, kind: 'dot' },
  { id: 15, left: '88%', size: 12, dur: 21, delay: -6, drift: 24, opacity: 0.68, kind: 'crystal' },
  { id: 16, left: '92%', size: 4, dur: 13, delay: -10, drift: -10, opacity: 0.4, kind: 'dot' },
  { id: 17, left: '96%', size: 9, dur: 19, delay: -15, drift: -24, opacity: 0.72, kind: 'crystal' },
  { id: 18, left: '44%', size: 5, dur: 16, delay: -3, drift: 14, opacity: 0.35, kind: 'dot' }
];

const CRYSTAL_PATH =
  'M8 1.5V14.5M2.37 4.75L13.63 11.25M13.63 4.75L2.37 11.25M6.3 2.7L8 4.4L9.7 2.7M6.3 13.3L8 11.6L9.7 13.3';

export default function SnowfallOverlay({ active, enabled, intensity = 'normal' }) {
  if (!active || !enabled) return null;

  return (
    <div className="snowfall-layer" data-intensity={intensity} aria-hidden="true">
      {FLAKES.map(flake => (
        <span
          key={flake.id}
          className={`snowflake snowflake--${flake.kind}`}
          style={{
            '--sf-left': flake.left,
            '--sf-size': `${flake.size}px`,
            '--sf-dur': `${flake.dur}s`,
            '--sf-delay': `${flake.delay}s`,
            '--sf-drift': `${flake.drift}px`,
            '--sf-op': flake.opacity
          }}
        >
          {flake.kind === 'crystal' && (
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
              <path
                d={CRYSTAL_PATH}
                stroke="currentColor"
                strokeWidth="1.35"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </span>
      ))}
    </div>
  );
}
