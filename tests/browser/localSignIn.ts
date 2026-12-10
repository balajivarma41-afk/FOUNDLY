import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '../../src/lib/firebase.ts';

export async function signInFixture(email: string, password: string) {
  if (import.meta.env.VITE_FIREBASE_EMULATORS !== 'true' || location.hostname !== '127.0.0.1' ||
      auth.emulatorConfig?.host !== '127.0.0.1') {
    throw new Error('Browser fixture authentication requires the loopback Auth emulator.');
  }
  await signInWithEmailAndPassword(auth, email, password);
}
