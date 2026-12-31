/** @type {import('tailwindcss').Config} */
// One brown hue (30°) for every shade, so utilities can't drift into cool greys.
// Red and "gain" green are the only other hues. They mark money that is worse or
// better than planned, always paired with words.
const shade = { 50: '#f8f7f6', 100: '#f2f0ee', 200: '#e5e0dc', 300: '#d3ccc5', 400: '#aea193', 500: '#7a6a5b', 600: '#6c5e51', 700: '#51473d', 800: '#3a332c', 900: '#231f1a', 950: '#171412' }
const soft = { 50: '#f9f7f6', 100: '#f3f0ec', 200: '#e8e0d9', 300: '#d8ccc0', 400: '#b7a18a', 500: '#917559', 600: '#755e48', 700: '#594736', 800: '#3f3327', 900: '#261f17', 950: '#191410' }
const attention = { 50: '#fcf5ed', 100: '#f8e6d3', 200: '#f2d1b0', 300: '#ebb884', 400: '#e08f3e', 500: '#c57320', 600: '#915418', 700: '#7b4714', 800: '#603810', 900: '#4b2b0c' }

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: { slate: shade, amber: attention, violet: soft, blue: soft, emerald: soft, gain: '#047857' },
      fontSize: { title: ['var(--size-title)', '36px'] },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}
