/** @type {import('tailwindcss').Config} */
// Tokens mirror docs/DESIGN-SYSTEM.md and mobile/src/constants/theme.ts.
const warm = {
  50: '#FAF7F0',
  100: '#F3EEE3',
  200: '#E4DBC8',
  300: '#D3C8B2',
  400: '#9A917F',
  500: '#6F6757',
  600: '#5B5346',
  700: '#463F34',
  800: '#2E2820',
  900: '#1B1712',
  950: '#100D09',
};

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#F3EEE3',
          100: '#E9E1D1',
          200: '#D9CEB8',
          500: '#463F34',
          600: '#2E2820',
          700: '#111111', // primary action
          800: '#000000',
          900: '#1B1712',
        },
        emergency: {
          50: '#FEF2F2',
          100: '#FEE2E2',
          600: '#DC2626',
          700: '#B91C1C',
          800: '#991B1B',
        },
        // Partner console accent: kept as an alias of the emergency red so the
        // existing partner markup keeps resolving to one token.
        accent: {
          DEFAULT: '#DC2626',
          hover: '#B91C1C',
        },
        status: {
          success: '#15803D',
          warning: '#B45309',
          danger: '#B91C1C',
          info: '#0369A1',
        },
        // Warm-paper palette shared with the landing page, so the app shell
        // (login, owner, partner, admin) matches the home page.
        ink: {
          DEFAULT: '#1B1712',
          soft: '#5B5346',
          muted: '#6F6757',
        },
        line: {
          DEFAULT: '#E4DBC8',
          subtle: '#F0EADB',
        },
        surface: '#FFFFFF',
        canvas: '#F6F1E6',
        paper: { DEFAULT: '#FAF7F0', card: '#FBF8F1' },
        // Tailwind's cool gray/slate scales remapped to warm neutrals, so the
        // many existing text-gray-* / bg-slate-* classes follow the same theme.
        gray: warm,
        slate: warm,
        pastel: {
          blue: '#AFCBEA', 'blue-deep': '#28486B',
          sage: '#C7DAB9', 'sage-deep': '#33502A',
          butter: '#F3D98B', 'butter-deep': '#6B4F0E',
          coral: '#F0BBA9', 'coral-deep': '#7A3421',
          mint: '#9BD8A9',
        },
      },
      fontFamily: {
        display: ['Fraunces', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: {
        control: '999px',
        card: '24px',
        sheet: '32px',
      },
      boxShadow: {
        '2xs': '0 1px rgb(0 0 0 / 0.05)',
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.05)',
        float: '0 12px 32px -8px rgba(15, 23, 42, 0.18)',
        card: '0 1px 2px rgba(15, 23, 42, 0.04)',
      },
      backdropBlur: {
        xs: '4px',
      },
      keyframes: {
        'pulse-ring': {
          '0%': { transform: 'scale(0.9)', opacity: '0.55' },
          '100%': { transform: 'scale(2.2)', opacity: '0' },
        },
      },
      animation: {
        'pulse-ring': 'pulse-ring 1.8s ease-out infinite',
      },
    },
  },
  plugins: [],
};
