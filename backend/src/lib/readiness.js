// backend/src/lib/readiness.js
// Can the server create profiles now? Used by GET /health/ready before sign-up.

import { C } from '../domain/constants.js';

// Returns a function that gives null (ready) or the error.
// The answer is kept for 60 s (10 s if bad), so the check costs few reads.
export function createReadiness(store, checkAuth) {
  let last = { at: 0, error: null };
  return async () => {
    const age = Date.now() - last.at;
    if (age < (last.error ? 10_000 : 60_000)) return last.error;
    let error = null;
    try {
      await store.get(C.users, 'orby-readiness-check'); // one read; fails if the quota is used up
      if (checkAuth) await checkAuth(); // can we check sign-ins?
    } catch (e) {
      error = e;
    }
    last = { at: Date.now(), error };
    return error;
  };
}
