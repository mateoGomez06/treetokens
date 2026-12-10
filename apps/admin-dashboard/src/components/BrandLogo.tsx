import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

export function BrandLogo({ size = 'sm' }: BrandLogoProps) {
  const containerClass =
    size === 'lg'
      ? 'w-10 h-10 rounded-[12px]'
      : size === 'md'
        ? 'w-8 h-8 rounded-[10px]'
        : 'w-7 h-7 rounded-lg';

  const iconClass =
    size === 'lg' ? 'w-5 h-5' : size === 'md' ? 'w-4 h-4' : 'w-4 h-4';

  return (
    <div
      className={`${containerClass} bg-[#0F5132] text-white flex items-center justify-center shrink-0 shadow-sm`}
    >
      <svg
        aria-hidden="true"
        className={iconClass}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.1"
        viewBox="0 0 24 24"
      >
        <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
        <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
      </svg>
    </div>
  );
}
