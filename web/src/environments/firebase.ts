// Config web Firebase : publique par nature (la sécurité repose sur Auth + règles + vérifs côté functions).
export const firebaseConfig = {
  apiKey: 'AIzaSyAZNhhYuDs9vnYQB54mto_9TYgrWxmcyJc',
  // En prod, le handler d'auth est servi par notre domaine (rewrite Vercel /__/auth → firebaseapp.com),
  // indispensable pour signInWithRedirect sur Safari / PWA iOS.
  authDomain:
    typeof location !== 'undefined' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)
      ? location.host
      : 'nest-cam-93711.firebaseapp.com',
  projectId: 'nest-cam-93711',
  storageBucket: 'nest-cam-93711-media',
  messagingSenderId: '706115891241',
  appId: '1:706115891241:web:8e5dfe6b029a252d48ec38',
};
export const FUNCTIONS_REGION = 'europe-west1';
