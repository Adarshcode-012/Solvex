export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'Consolas', 'monospace'],
      },
      colors: {
        bg: '#f5f6f8',
        surface: '#ffffff',
        surface2: '#fafbfc',
        surface3: '#edf0f4',
        border: '#e3e6eb',
        border2: '#d3d8df',
        accent: '#1262da',
        green: '#087653',
        red: '#bb3434',
        yellow: '#965406',
        blue: '#1468cc',
        purple: '#505cb4',
        dim: '#657184',
        mid: '#465366',
      },
    },
  },
  plugins: [],
}
