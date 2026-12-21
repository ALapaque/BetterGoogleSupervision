import { initializeApp } from 'firebase-admin/app';
import { onCall } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2';
import { REGION, SDM_SECRETS } from './lib/config';
import { assertOwner } from './lib/auth';
import { listDevices } from './lib/sdm';

initializeApp();
setGlobalOptions({ region: REGION, maxInstances: 3 });

/**
 * Étape 1 : vérifie la chaîne OAuth de bout en bout (refresh token → access token → SDM).
 * Remplacée à l'étape 2 par syncDevices.
 */
export const ping = onCall({ secrets: SDM_SECRETS }, async (req) => {
  assertOwner(req);
  const devices = await listDevices();
  return { ok: true, devices: devices.map((d) => ({ name: d.name, type: d.type, traits: Object.keys(d.traits) })) };
});
