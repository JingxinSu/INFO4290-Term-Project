// backend/test/run-firestore.js
// Runs every test against Firestore ("test_" collections), one file at a time.
// On the emulator (npm run test:emulator) this is free. On the real project it needs
// "-- --use-cloud-quota", because a full run uses thousands of reads and writes.
import { spawnSync } from 'node:child_process';
import { exitUnlessCloudAllowed, loadSettings, usingEmulator } from '../src/lib/settings.js';

loadSettings();
exitUnlessCloudAllowed('npm run test:firestore');
console.log(usingEmulator() ? 'Firestore tests on the local EMULATOR' : 'Firestore tests on the REAL Firebase project');

const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'test/*.test.js'], {
  stdio: 'inherit',
  env: { ...process.env, TEST_STORE: 'firestore', ORBY_CLOUD_CONFIRMED: '1' },
});
process.exit(result.status ?? 1);
