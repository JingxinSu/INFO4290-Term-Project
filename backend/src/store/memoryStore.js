// backend/src/store/memoryStore.js
// In-memory store with the same API as the Firestore store.
// Transactions run one at a time and save their writes at the end.
import { randomUUID } from 'node:crypto';

// Copies data so callers cannot change stored docs.
const clone = (v) => (v === undefined ? v : structuredClone(v));

// True if a doc meets all [field, op, value] conditions.
function matches(doc, conditions) {
  return conditions.every(([field, op, value]) => {
    const actual = doc[field];
    switch (op) {
      case '==': return actual === value;
      case '!=': return actual !== value;
      case 'in': return value.includes(actual);
      case 'array-contains': return Array.isArray(actual) && actual.includes(value);
      case '>=': return actual >= value;
      default: throw new Error(`Unsupported operator ${op}`);
    }
  });
}

// Creates an empty store.
export function createMemoryStore() {
  // name -> Map(id -> doc)
  const collections = new Map();
  // The last transaction; the next one waits for it.
  let lock = Promise.resolve();

  // Gets a collection, creating it if needed.
  const col = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };

  // Doc with its id, or null.
  const read = (name, id) => {
    const doc = col(name).get(id);
    return doc ? { id, ...clone(doc) } : null;
  };

  // Replaces a whole doc.
  const write = (name, id, data) => col(name).set(id, clone(data));
  // Merges data into an existing doc.
  const patch = (name, id, data) => {
    const existing = col(name).get(id);
    if (!existing) throw new Error(`Document ${name}/${id} does not exist`);
    col(name).set(id, { ...existing, ...clone(data) });
  };

  // All docs that match the conditions.
  const query = (name, conditions = []) =>
    [...col(name).entries()].filter(([, d]) => matches(d, conditions)).map(([id, d]) => ({ id, ...clone(d) }));

  return {
    kind: 'memory',
    async get(name, id) { return read(name, id); },
    async getMany(name, ids) { return ids.map((id) => read(name, id)); },
    async set(name, id, data) { write(name, id, data); },
    async update(name, id, data) { patch(name, id, data); },
    async delete(name, id) { col(name).delete(id); },
    async add(name, data) { const id = randomUUID(); write(name, id, data); return id; },
    async query(name, conditions) { return query(name, conditions); },
    async count(name, conditions) { return query(name, conditions).length; },
    newId() { return randomUUID(); },

    // Runs fn with tx helpers. Writes wait until fn finishes.
    async runTransaction(fn) {
      const run = async () => {
        const writes = [];
        const tx = {
          get: async (name, id) => read(name, id),
          query: async (name, conditions) => query(name, conditions),
          set: (name, id, data) => writes.push(() => write(name, id, data)),
          update: (name, id, data) => writes.push(() => patch(name, id, data)),
          delete: (name, id) => writes.push(() => col(name).delete(id)),
        };
        // Writes are applied only if fn did not throw.
        const result = await fn(tx);
        writes.forEach((w) => w());
        return result;
      };
      // Run after the previous transaction, even if it failed.
      const next = lock.then(run, run);
      lock = next.catch(() => {});
      return next;
    },
  };
}
