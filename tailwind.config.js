const path = require('path');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    path.join(__dirname, 'src/**/*.{js,ts,html}')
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
