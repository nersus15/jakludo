import React from 'react';

export function HolidayHatAccent({ className = '' }) {
  return (
    <svg
      width="24"
      height="20"
      viewBox="0 0 24 20"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M3 15C4.5 7.5 10.5 3.5 17 4.2C18.8 4.4 20.5 5.4 21.3 7.2L18.2 9.2C17.4 8.2 16.4 7.7 15.1 7.6C13.6 7.5 12.2 8.7 11.4 10.6L16.5 15H3Z"
        fill="#c81e1e"
        stroke="#1f343d"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <rect
        x="1.5"
        y="13.5"
        width="16"
        height="4.4"
        rx="2.2"
        fill="#fbfdff"
        stroke="#1f343d"
        strokeWidth="1.4"
      />
      <circle
        cx="20.4"
        cy="8.3"
        r="2.4"
        fill="#fbfdff"
        stroke="#1f343d"
        strokeWidth="1.4"
      />
    </svg>
  );
}

export function WinterTreeEmblem({ className = '' }) {
  return (
    <svg
      width="40"
      height="44"
      viewBox="0 0 40 44"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect x="16.5" y="34" width="7" height="7" rx="1.5" fill="#7c4a26" stroke="#1f343d" strokeWidth="1.8" />
      <path d="M5.5 34.5L20 17.5L34.5 34.5H5.5Z" fill="#1b6b45" stroke="#1f343d" strokeWidth="2" strokeLinejoin="round" />
      <path d="M8.5 25.5L20 11L31.5 25.5H8.5Z" fill="#238456" stroke="#1f343d" strokeWidth="2" strokeLinejoin="round" />
      <path d="M12.5 16.5L20 6.5L27.5 16.5H12.5Z" fill="#2f9e69" stroke="#1f343d" strokeWidth="2" strokeLinejoin="round" />
      <path
        d="M20 2.5L21.3 5.2L24.2 5.6L22.1 7.6L22.6 10.5L20 9.1L17.4 10.5L17.9 7.6L15.8 5.6L18.7 5.2L20 2.5Z"
        fill="#f5b82e"
        stroke="#1f343d"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="15" cy="29.5" r="2.2" fill="#c81e1e" stroke="#1f343d" strokeWidth="1.2" />
      <circle cx="24.5" cy="28" r="2" fill="#fbbf24" stroke="#1f343d" strokeWidth="1.2" />
      <circle cx="20" cy="21" r="2" fill="#c81e1e" stroke="#1f343d" strokeWidth="1.2" />
      <circle cx="14.5" cy="21.5" r="1.4" fill="#fbfdff" />
      <circle cx="25.5" cy="31.5" r="1.4" fill="#fbfdff" />
    </svg>
  );
}

export function SnowflakeIcon({ size = 16, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M8 1.5V14.5M2.37 4.75L13.63 11.25M13.63 4.75L2.37 11.25M6.3 2.7L8 4.4L9.7 2.7M6.3 13.3L8 11.6L9.7 13.3M2.85 6.8L5.1 6.2L4.5 3.95M11.5 12.05L10.9 9.8L13.15 9.2M13.15 6.8L10.9 6.2L11.5 3.95M4.5 12.05L5.1 9.8L2.85 9.2"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
