import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/lib/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        canvas: '#F5F5F7',
        surface: '#FFFFFF',
        'surface-muted': '#F3F3F5',
        'surface-hover': '#ECECEF',
        'surface-pill': '#E8E8EC',
        obsidian: '#111315',
        graphite: '#232326',
        forest: {
          DEFAULT: '#0F5132',
          dark: '#003820',
          tint: '#2D6A48',
        },
        mint: {
          DEFAULT: '#EAF6EF',
          soft: '#CFE9D5',
          badge: '#D1F2DE',
          ink: '#092013',
          muted: '#354C3D',
        },
        ink: {
          DEFAULT: '#111315',
          secondary: '#404942',
          muted: '#6B7280',
        },
        danger: {
          DEFAULT: '#BA1A1A',
          soft: '#FFE4E6',
          ink: '#881337',
        },
        amber: {
          soft: '#FEF3C7',
          ink: '#92400E',
        },
      },
      fontFamily: {
        headline: ['var(--font-geist)', 'system-ui', 'sans-serif'],
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px rgba(15, 23, 42, 0.03)',
        pill: '0 1px 3px rgba(15, 23, 42, 0.07)',
        modal: '0 24px 64px rgba(15, 23, 42, 0.22)',
      },
      borderRadius: {
        squircle: '20px',
      },
    },
  },
  plugins: [],
};

export default config;
