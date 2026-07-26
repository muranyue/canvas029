/** @type {import('tailwindcss').Config} */
export default {
  // Scanning is now what decides which utilities exist at all, so every file that can
  // contribute a class name must be listed. App.tsx was missing while the CDN runtime
  // generated CSS on the fly and covered for it; with build-time generation its classes
  // would simply never be emitted.
  content: [
    "./index.html",
    "./index.tsx",
    "./App.tsx",
    "./components/**/*.{js,ts,jsx,tsx}",
    "./hooks/**/*.{js,ts,jsx,tsx}",
    "./services/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
  safelist: [
    'xl:hidden',
    'md:hidden',
    'lg:hidden',
    'sm:hidden',
  ],
}
