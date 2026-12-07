// backend/src/store/firestoreStore.js
// Firestore store. Needs firebase-admin plus credentials or the emulator.
import { getFirebaseApp } from '../lib/firebaseAdmin.js';

// Creates the store on top of Firestore.
export async function createFirestoreStore() {
  const app = await getFirebaseApp();
  const { getFirestore } = await import('firebase-admin/firestore');
  const db = getFirestore(app);

  // Snapshot -> plain object with id, or null.
  const snapToDoc = (snap) => (snap.exists ? { id: snap.id, ...snap.data() } : null);
  // Adds each [field, op, value] as a where() filter.
  const buildQuery = (name, conditions = []) =>
    conditions.reduce((q, [field, op, value]) => q.where(field, op, value), db.collection(name));

  return {
    kind: 'firestore',
    async get(name, id) { return snapToDoc(await db.collection(name).doc(id).get()); },
    async getMany(name, ids) {
      if (ids.length === 0) return [];
      const snaps = await db.getAll(...ids.map((id) => db.collection(name).doc(id)));
      return snaps.map(snapToDoc);
    },
    async set(name, id, data) { await db.collection(name).doc(id).set(data); },
    async update(name, id, data) { await db.collection(name).doc(id).update(data); },
    async delete(name, id) { await db.collection(name).doc(id).delete(); },
    async add(name, data) { return (await db.collection(name).add(data)).id; },
    async query(name, conditions) {
      const snap = await buildQuery(name, conditions).get();
      return snap.docs.map(snapToDoc);
    },
    // Random id; nothing is written.
    newId() { return db.collection('_ids').doc().id; },

    // Same helpers as the store, but inside a Firestore transaction.
    async runTransaction(fn) {
      return db.runTransaction(async (t) => {
        const tx = {
          get: async (name, id) => snapToDoc(await t.get(db.collection(name).doc(id))),
          query: async (name, conditions) => (await t.get(buildQuery(name, conditions))).docs.map(snapToDoc),
          set: (name, id, data) => t.set(db.collection(name).doc(id), data),
          update: (name, id, data) => t.update(db.collection(name).doc(id), data),
          delete: (name, id) => t.delete(db.collection(name).doc(id)),
        };
        return fn(tx);
      });
    },
  };
}
