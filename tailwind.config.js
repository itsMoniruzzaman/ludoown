/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      animation: {
        'dice-roll': 'diceRoll 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
        'token-pulse': 'tokenPulse 1.3s ease-in-out infinite',
      },
      keyframes: {
        diceRoll: {
          '0%': { transform: 'rotate(0deg) scale(1)' },
          '30%': { transform: 'rotate(-16deg) scale(1.12)' },
          '65%': { transform: 'rotate(14deg) scale(0.95)' },
          '100%': { transform: 'rotate(0deg) scale(1)' },
        },
        tokenPulse: {
          '0%, 100%': { transform: 'scale(1)' },
          '50%': { transform: 'scale(1.16)' },
        },
      },
    },
  },
  plugins: [],
};
