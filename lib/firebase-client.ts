import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

// These values only identify the Firebase project, they are not secrets. Access is controlled by the
// server-side email allowlist (ADMIN_EMAILS) and by Firestore rules that deny all client access.
const firebaseConfig = {
    apiKey: 'AIzaSyCiC6MP0m6OolbuC7mfaOOufkFL2Y20Bg0',
    authDomain: 'devfesthr-2026.firebaseapp.com',
    projectId: 'devfesthr-2026',
    storageBucket: 'devfesthr-2026.firebasestorage.app',
    messagingSenderId: '572983513560',
    appId: '1:572983513560:web:79534196fa8f78c754a2ad',
};

/** Browser-only: call from effects or event handlers, never during server rendering. */
export function getFirebaseAuth() {
    return getAuth(getApps().length > 0 ? getApp() : initializeApp(firebaseConfig));
}
