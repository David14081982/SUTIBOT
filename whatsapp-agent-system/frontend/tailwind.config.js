/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Inter"', 'sans-serif'],
        mono:    ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        // Fondos
        surface: {
          DEFAULT: '#f0f2f5',   // fondo general gris clarito
          card:    '#ffffff',   // tarjetas blancas
          border:  '#e5e7eb',   // bordes suaves
          hover:   '#f9fafb',   // hover en items
          input:   '#f9fafb',   // inputs
        },
        // Verde lima - acento principal
        lime: {
          DEFAULT: '#84cc16',
          50:  '#f7fee7',
          100: '#ecfccb',
          200: '#d9f99d',
          400: '#a3e635',
          500: '#84cc16',
          600: '#65a30d',
          700: '#4d7c0f',
        },
        // Textos
        text: {
          primary:   '#0f172a',
          secondary: '#475569',
          muted:     '#94a3b8',
          light:     '#cbd5e1',
        },
        // Semánticos
        accent: {
          green:  '#84cc16',
          blue:   '#3b82f6',
          red:    '#ef4444',
          yellow: '#f59e0b',
          purple: '#8b5cf6',
          teal:   '#14b8a6',
        },
      },
      boxShadow: {
        card:   '0 1px 3px 0 rgba(0,0,0,0.06), 0 1px 2px -1px rgba(0,0,0,0.04)',
        'card-md': '0 4px 6px -1px rgba(0,0,0,0.07), 0 2px 4px -2px rgba(0,0,0,0.05)',
        'card-lg': '0 10px 15px -3px rgba(0,0,0,0.08), 0 4px 6px -4px rgba(0,0,0,0.05)',
      },
      animation: {
        'slide-in': 'slideIn 0.2s ease-out',
        'fade-in':  'fadeIn 0.3s ease-out',
      },
      keyframes: {
        slideIn: { '0%': { transform: 'translateX(-8px)', opacity: '0' }, '100%': { transform: 'translateX(0)', opacity: '1' } },
        fadeIn:  { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
      },
    },
  },
  plugins: [],
};
