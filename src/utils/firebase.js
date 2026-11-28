import { initializeApp } from 'firebase/app';
import { initializeFirestore, collection, doc } from 'firebase/firestore';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';

// Firebase web config is public by design; access is controlled by firestore.rules.
// Provide it through REACT_APP_FIREBASE_* env vars (see .env.example).
// Public web config (same approach as Taskflow). Env vars override these defaults.
const config = {
  apiKey: process.env.REACT_APP_FIREBASE_API_KEY || 'AIzaSyBzheFmJxRaXAS-x_NxATO-C0b4mEof3QU',
  authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN || 'money-pop-family.firebaseapp.com',
  projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID || 'money-pop-family',
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET || 'money-pop-family.firebasestorage.app',
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID || '1009318556682',
  appId: process.env.REACT_APP_FIREBASE_APP_ID || '1:1009318556682:web:84d4d7078e1e00d16d9bf3',
};

export const isFirebaseEnabled = Boolean(config.apiKey && config.projectId);

const APP_ID = process.env.REACT_APP_FIREBASE_NAMESPACE || 'money-pop';

let app = null;
let db = null;
let auth = null;
if (isFirebaseEnabled) {
  app = initializeApp(config);
  db = initializeFirestore(app, { ignoreUndefinedProperties: true });
  auth = getAuth(app);
}

// Same namespace layout as Taskflow: artifacts/{appId}/public/data/{collection}
const base = ['artifacts', APP_ID, 'public', 'data'];
export const expensesCol = () => collection(db, ...base, 'expenses');
export const expenseDoc = (id) => doc(db, ...base, 'expenses', String(id));
export const metaDoc = () => doc(db, ...base, 'meta', 'db');

let authPromise = null;
export function ensureAuth() {
  if (!authPromise) {
    authPromise = new Promise((resolve, reject) => {
      const off = onAuthStateChanged(auth, (user) => {
        if (user) { off(); resolve(user); }
      });
      signInAnonymously(auth).catch(reject);
    });
  }
  return authPromise;
}

export { db };
