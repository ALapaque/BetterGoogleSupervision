import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling, withViewTransitions } from '@angular/router';
import { initializeApp, provideFirebaseApp } from '@angular/fire/app';
import { provideAuth, indexedDBLocalPersistence, initializeAuth, browserPopupRedirectResolver } from '@angular/fire/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, provideFirestore } from '@angular/fire/firestore';
import { getFunctions, provideFunctions } from '@angular/fire/functions';
import { getStorage, provideStorage } from '@angular/fire/storage';
import { getMessaging, provideMessaging } from '@angular/fire/messaging';
import { provideServiceWorker } from '@angular/service-worker';
import { getApp } from 'firebase/app';
import { routes } from './app.routes';
import { firebaseConfig, FUNCTIONS_REGION } from '../environments/firebase';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ anchorScrolling: 'enabled' }), withViewTransitions()),
    provideFirebaseApp(() => initializeApp(firebaseConfig)),
    provideAuth(() =>
      initializeAuth(getApp(), { persistence: indexedDBLocalPersistence, popupRedirectResolver: browserPopupRedirectResolver }),
    ),
    // Cache IndexedDB : grille et historique s'affichent instantanément depuis le cache, puis se mettent à jour.
    provideFirestore(() =>
      initializeFirestore(getApp(), { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }),
    ),
    provideFunctions(() => getFunctions(getApp(), FUNCTIONS_REGION)),
    provideStorage(() => getStorage(getApp(), `gs://${firebaseConfig.storageBucket}`)),
    provideMessaging(() => getMessaging(getApp())),
    // sw.js = ngsw (cache offline) + affichage des notifications push.
    provideServiceWorker('sw.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerImmediately',
    }),
  ],
};
