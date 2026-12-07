// backend/src/store/firestoreStore.js
// Firestore store. Needs firebase-admin plus credentials or the emulator.
import { getFirebaseApp } from '../lib/firebaseAdmin.js';

// Creates the store on top of Firestore.
// prefix: added to every collection name (tests use "test_" to keep away from real data).
export async function createFirestoreStore({ prefix = '' } = {}) {
  const app = await getFirebaseApp();
  const { getFirestore } = await import('firebase-admin/firestore');
  const db = getFirestore(app);
  // Collection by name (with the prefix).
  const col = (name) => db.collection(prefix + name);

  // Snapshot -> plain object with id, or null.
  const snapToDoc = (snap) => (snap.exists ? { id: snap.id, ...snap.data() } : null);
  // Adds each [field, op, value] as a where() filter.
  const buildQuery = (name, conditions = []) =>
    conditions.reduce((q, [field, op, value]) => q.where(field, op, value), col(name));

  return {
    kind: 'firestore',
    async get(name, id) { return snapToDoc(await col(name).doc(id).get()); },
    async getMany(name, ids) {
      if (ids.length === 0) return [];
      const snaps = await db.getAll(...ids.map((id) => col(name).doc(id)));
      return snaps.map(snapToDoc);
    },
    async set(name, id, data) { await col(name).doc(id).set(data); },
    async update(name, id, data) { await col(name).doc(id).update(data); },
    async delete(name, id) { await col(name).doc(id).delete(); },
    async add(name, data) { return (await col(name).add(data)).id; },
    async query(name, conditions) {
      const snap = await buildQuery(name, conditions).get();
      return snap.docs.map(snapToDoc);
    },
    // Number of matching docs. Billed as 1 read per 1,000 matches, instead of 1 read per doc.
    async count(name, conditions) {
      const snap = await buildQuery(name, conditions).count().get();
      return snap.data().count;
    },
    // Random id; nothing is written.
    newId() { return db.collection('_ids').doc().id; },
    // Deletes every doc in these collections. Used by the seed --reset option and the tests.
    async clear(names) { await Promise.all(names.map((name) => db.recursiveDelete(col(name)))); },
    // Closes the connection so the process can exit.
    async close() { await db.terminate(); },

    // Same helpers as the store, but inside a Firestore transaction.
    async runTransaction(fn) {
      return db.runTransaction(async (t) => {
        const tx = {
          get: async (name, id) => snapToDoc(await t.get(col(name).doc(id))),
          query: async (name, conditions) => (await t.get(buildQuery(name, conditions))).docs.map(snapToDoc),
          set: (name, id, data) => t.set(col(name).doc(id), data),
          update: (name, id, data) => t.update(col(name).doc(id), data),
          delete: (name, id) => t.delete(col(name).doc(id)),
        };
        return fn(tx);
      });
    },
  };
}
