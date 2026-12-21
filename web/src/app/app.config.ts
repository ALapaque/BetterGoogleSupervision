import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding, withViewTransitions } from '@angular/router';
import { initializeApp, provideFirebaseApp } from '@angular/fire/app';
import { provideAuth, indexedDBLocalPersistence, initializeAuth, browserPopupRedirectResolver } from '@angular/fire/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, provideFirestore } from '@angular/fire/firestore';
import { getFunctions, provideFunctions } from '@angular/fire/functions';
import { getApp } from 'firebase/app';
import { routes } from './app.routes';
import { firebaseConfig, FUNCTIONS_REGION } from '../environments/firebase';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding(), withViewTransitions()),
    provideFirebaseApp(() => initializeApp(firebaseConfig)),
    provideAuth(() =>
      initializeAuth(getApp(), { persistence: indexedDBLocalPersistence, popupRedirectResolver: browserPopupRedirectResolver }),
    ),
    // Cache IndexedDB : la grille s'affiche instantanément depuis le cache, puis se met à jour.
    provideFirestore(() =>
      initializeFirestore(getApp(), { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }),
    ),
    provideFunctions(() => getFunctions(getApp(), FUNCTIONS_REGION)),
  ],
};
