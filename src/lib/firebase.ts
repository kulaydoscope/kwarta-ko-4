import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  setPersistence,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(app);

// Keep Firebase Google sessions persistent across refreshes and tabs.
void setPersistence(firebaseAuth, browserLocalPersistence).catch(() => {});

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGooglePopup() {
  return signInWithPopup(firebaseAuth, googleAuthProvider);
}

export async function signOutFirebase() {
  if (firebaseAuth.currentUser) {
    await signOut(firebaseAuth);
  }
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  await firebaseAuth.authStateReady();
  const user = firebaseAuth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function requestFirebasePasswordReset(email: string) {
  await sendPasswordResetEmail(firebaseAuth, email.trim());
}
