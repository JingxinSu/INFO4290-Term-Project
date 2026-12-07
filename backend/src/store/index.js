// backend/src/store/index.js
// Picks the data store: memory (default) or firestore.
import { createMemoryStore } from './memoryStore.js';

// Returns the store for kind ('firestore' or memory).
export async function createStore(kind) {
  if (kind === 'firestore') {
    // Loaded only when needed, so memory mode needs no firebase-admin.
    const { createFirestoreStore } = await import('./firestoreStore.js');
    return createFirestoreStore();
  }
  return createMemoryStore();
}
