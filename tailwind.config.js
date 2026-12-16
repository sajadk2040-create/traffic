/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Vazirmatn', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        paper: '#efeee8',
        ink: '#1a1e21',
        meadow: '#b8ef97',
        river: '#78d4f2',
        signal: {
          green: '#5bc13d',
          yellow: '#f2c94c',
          red: '#d9483b',
        },
      },
      boxShadow: {
        hud: '0 8px 30px rgba(24, 30, 34, 0.08), 0 1px 3px rgba(24, 30, 34, 0.06)',
        pill: '0 4px 16px rgba(24, 30, 34, 0.09), 0 1px 2px rgba(24, 30, 34, 0.05)',
      },
    },
  },
  plugins: [],
};
