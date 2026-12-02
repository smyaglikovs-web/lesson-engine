/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      spacing: {
        '84': '21rem',
        '92': '23rem',
      },
      minWidth: {
        '10': '2.5rem',
        '14': '3.5rem',
        '24': '6rem',
        '28': '7rem',
        '32': '8rem',
      },
      minHeight: {
        '12': '3rem',
        '14': '3.5rem',
        '20': '5rem',
        '36': '9rem',
      },
      scale: {
        '98': '0.98',
        '101': '1.01',
        '102': '1.02',
        '115': '1.15',
      },
      lineHeight: {
        '3.5': '0.875rem',
      },
      boxShadow: {
        '2xs': '0 1px 2px 0 rgb(15 23 42 / 0.04)',
        'xs': '0 1px 3px 0 rgb(15 23 42 / 0.06), 0 1px 2px -1px rgb(15 23 42 / 0.04)',
        'soft': '0 10px 30px -10px rgb(15 23 42 / 0.08), 0 4px 12px -4px rgb(15 23 42 / 0.04)',
      },
      backdropBlur: {
        'xs': '2px',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(12px) scale(0.98)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        'fade-in': 'fadeIn 0.22s ease-out forwards',
        'slide-up': 'slideUp 0.24s cubic-bezier(0.16, 1, 0.3, 1) forwards',
      },
    },
  },
  plugins: [],
};
