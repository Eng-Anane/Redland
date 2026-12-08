/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './src/**/*.{js,ts,html}'
  ],
  theme: {
    extend: {
      fontFamily: {
        cairo: ['Cairo', 'sans-serif'],
        cinzel: ['Cinzel', 'Oswald', 'serif'],
        oswald: ['Oswald', 'sans-serif']
      }
    }
  },
  plugins: []
};
