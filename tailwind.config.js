/**
 * Tailwind lee los tokens de Haluro como variables CSS (src/styles/tokens.css).
 * Los colores se guardan como canales "R G B" para que funcionen los modificadores
 * de opacidad (bg-signal/20). Cambiar de tema = cambiar data-theme en <html>.
 */
const c = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      surface: { 0: c('surface-000'), 100: c('surface-100'), 200: c('surface-200'), 300: c('surface-300') },
      line: { DEFAULT: c('line'), strong: c('line-strong') },
      ink: { DEFAULT: c('ink'), muted: c('ink-muted'), faint: c('ink-faint') },
      signal: c('signal'),
      'on-signal': c('on-signal'),
      ok: c('ok'),
      warn: c('warn'),
      danger: c('danger'),
      'sun-golden': c('sun-golden'),
      'sun-blue': c('sun-blue'),
      'safelight-red': c('safelight-red'),
      black: '#000000',
    },
    fontFamily: {
      sans: ['Inter', '"Helvetica Neue"', 'Helvetica', 'Arial', 'sans-serif'],
      mono: ['"JetBrains Mono"', '"IBM Plex Mono"', 'ui-monospace', 'Menlo', 'monospace'],
    },
    fontSize: {
      'readout-xl': ['64px', { lineHeight: '64px', letterSpacing: '-0.02em', fontWeight: '500' }],
      'readout-lg': ['36px', { lineHeight: '40px', letterSpacing: '-0.01em', fontWeight: '500' }],
      'readout-md': ['22px', { lineHeight: '28px', fontWeight: '500' }],
      data: ['13px', { lineHeight: '20px' }],
      title: ['24px', { lineHeight: '30px', letterSpacing: '-0.01em', fontWeight: '600' }],
      heading: ['17px', { lineHeight: '24px', fontWeight: '600' }],
      body: ['15px', { lineHeight: '22px' }],
      label: ['11px', { lineHeight: '16px', letterSpacing: '0.12em', fontWeight: '600' }],
      caption: ['12px', { lineHeight: '16px' }],
    },
    borderRadius: { none: '0', sm: '3px', md: '8px', full: '9999px' },
    extend: {
      spacing: { hit: '48px', tabbar: '64px', rail: '88px', lamp: '10px' },
      minHeight: { hit: '48px' },
      minWidth: { hit: '48px' },
      boxShadow: { float: 'var(--shadow-float)', focus: 'var(--focus-ring)' },
    },
  },
  plugins: [],
};
