// mobile/scripts/start-demo.js
// Development only: starts Expo with the password-less demo login (EXPO_PUBLIC_ORBY_DEMO=1),
// for use with the demo server (`npm run start:demo` in backend/). The normal app (`npm start`)
// never shows demo accounts. --clear rebuilds the bundle so the setting is applied.
// Run: npm run start:demo  (extra Expo options go after --, e.g. npm run start:demo -- --web)
const { spawn } = require('node:child_process');

const child = spawn('npx', ['expo', 'start', '--clear', ...process.argv.slice(2)], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, EXPO_PUBLIC_ORBY_DEMO: '1' },
});
child.on('exit', (code) => process.exit(code ?? 0));
