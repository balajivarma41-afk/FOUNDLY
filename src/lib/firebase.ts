import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const useEmulators = import.meta.env.VITE_FIREBASE_EMULATORS === 'true'
  && ['localhost', '127.0.0.1', '[::1]'].includes(globalThis.location?.hostname);
const config = useEmulators
  ? {
      ...firebaseConfig,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'demo-foundly',
      firestoreDatabaseId: import.meta.env.VITE_FIRESTORE_DATABASE_ID || '(default)',
    }
  : firebaseConfig;
const app = getApps().length ? getApp() : initializeApp(config);
export const db = getFirestore(app, config.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

if (useEmulators) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

export function observeAuth(listener: (user: User | null) => void) {
  return onAuthStateChanged(auth, listener);
}

export async function checkIsUserAdmin(user: User): Promise<boolean> {
  if (!user.emailVerified) return false;
  const token = await user.getIdTokenResult();
  return token.claims.admin === true || (await getDoc(doc(db, 'admins', user.uid))).exists();
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return {};
  return { Authorization: 'Bearer ' + await user.getIdToken() };
}

export const signInWithGoogle = () => signInWithPopup(auth, googleProvider);
export const signOutUser = () => signOut(auth);
