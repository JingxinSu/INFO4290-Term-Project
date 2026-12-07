// backend/src/lib/firebaseAdmin.js
// Creates the Firebase Admin app once.
let appPromise;

// Returns the Firebase Admin app (made on first use).
export function getFirebaseApp() {
  appPromise ??= (async () => {
    let admin;
    // firebase-admin is optional, so it is loaded only when needed.
    try {
      admin = await import('firebase-admin/app');
    } catch {
      throw new Error('firebase-admin is not installed. Run `npm install firebase-admin` in backend/.');
    }
    // Reuse the app if it already exists.
    if (admin.getApps().length) return admin.getApps()[0];
    // Credentials come from the environment (or Cloud Run).
    const projectId = process.env.FIREBASE_PROJECT_ID;
    return admin.initializeApp(projectId ? { projectId } : undefined);
  })();
  return appPromise;
}
