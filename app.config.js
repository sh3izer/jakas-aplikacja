// Extends app.json. EXPO_PUBLIC_BASE_PATH lets the PWA be served from a
// sub-path (e.g. GitHub Pages project site "/jakas-aplikacja").
module.exports = ({ config }) => ({
  ...config,
  experiments: {
    ...config.experiments,
    ...(process.env.EXPO_PUBLIC_BASE_PATH ? { baseUrl: process.env.EXPO_PUBLIC_BASE_PATH } : {}),
  },
});
