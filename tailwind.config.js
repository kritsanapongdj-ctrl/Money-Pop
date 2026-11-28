/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./public/index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"IBM Plex Sans Thai"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        ink: '#12161A',
        paper: '#F5F6F0',
        paperDim: '#EAECE1',
        paperCard: '#FFFFFF',
        vaultBlue: '#2554FF',
        vaultEmerald: '#059669',
        vaultAmber: '#D97706',
        vaultCoral: '#E11D48',
        vaultPurple: '#7C3AED',
      },
      boxShadow: {
        'brutal-sm': '2px 2px 0px #12161A',
        'brutal': '3px 3px 0px #12161A',
        'brutal-lg': '5px 5px 0px #12161A',
        'brutal-xl': '8px 8px 0px #12161A',
      },
    },
  },
  plugins: [],
};
