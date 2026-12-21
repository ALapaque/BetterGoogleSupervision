import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { onCall } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2';
import { REGION, SDM_SECRETS } from './lib/config';
import { assertOwner } from './lib/auth';
import { syncAll } from './lib/devices';

initializeApp();
setGlobalOptions({ region: REGION, maxInstances: 3 });

/**
 * Pose le custom claim `owner` (utilisé par les règles Firestore/Storage) si l'appelant est le compte autorisé.
 * Le front l'appelle à la première connexion puis rafraîchit son ID token.
 */
export const claimOwner = onCall(async (req) => {
  assertOwner(req);
  if (req.auth!.token.owner !== true) await getAuth().setCustomUserClaims(req.auth!.uid, { owner: true });
  return { owner: true };
});

/** Liste les caméras (traits, protocoles) et les écrit dans Firestore. */
export const syncDevices = onCall({ secrets: SDM_SECRETS }, async (req) => {
  assertOwner(req);
  const devices = await syncAll();
  return {
    count: devices.length,
    devices: devices.map(({ name, type, protocols, media, events }) => ({ name, type, protocols, media, events })),
  };
});

export { startLive, extendLive, stopLive } from './live';
export { onSdmEvent } from './events';
