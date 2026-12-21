import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { enterprise, listDevices, SdmDevice } from './sdm';

const T = 'sdm.devices.traits.';

export interface DeviceDoc {
  name: string;
  room: string | null;
  type: string;
  protocols: string[];
  audioCodecs: string[];
  traits: string[];
  canExtend: boolean;
  media: 'clip' | 'image' | null;
  events: string[];
  sdmName: string;
}

export function deviceId(sdmName: string): string {
  return sdmName.split('/').pop()!;
}

export function toDoc(d: SdmDevice): DeviceDoc {
  const t = d.traits ?? {};
  const live = t[`${T}CameraLiveStream`];
  const room = d.parentRelations?.[0]?.displayName ?? null;
  const type = d.type.split('.').pop() ?? d.type;
  const traitNames = Object.keys(t).map((k) => k.replace(T, ''));
  return {
    name: t[`${T}Info`]?.customName || room || type,
    room,
    type,
    protocols: live?.supportedProtocols ?? [],
    audioCodecs: live?.audioCodecs ?? [],
    traits: traitNames,
    // Tous les appareils de l'utilisateur sont filaires ; la doc réserve ExtendWebRtcStream aux appareils filaires.
    canExtend: (live?.supportedProtocols ?? []).includes('WEB_RTC') && type !== 'DOORBELL_BATTERY',
    media: traitNames.includes('CameraClipPreview') ? 'clip' : traitNames.includes('CameraEventImage') ? 'image' : null,
    events: traitNames.filter((n) => /^(CameraMotion|CameraPerson|CameraSound|DoorbellChime)$/.test(n)),
    sdmName: d.name,
  };
}

export async function syncAll(): Promise<DeviceDoc[]> {
  const devices = (await listDevices()).filter((d) => d.traits?.[`${T}CameraLiveStream`] || d.traits?.[`${T}CameraEventImage`]);
  const db = getFirestore();
  const batch = db.batch();
  const docs = devices.map(toDoc);
  const keep = new Set<string>();
  docs.forEach((doc) => {
    const id = deviceId(doc.sdmName);
    keep.add(id);
    batch.set(db.doc(`devices/${id}`), { ...doc, lastSync: FieldValue.serverTimestamp() });
  });
  const existing = await db.collection('devices').listDocuments();
  existing.filter((ref) => !keep.has(ref.id)).forEach((ref) => batch.delete(ref));
  await batch.commit();
  return docs;
}

/** Reconstruit le nom SDM à partir de l'id Firestore en le validant (pas d'injection de chemin). */
export function sdmDeviceName(id: unknown): string {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{10,200}$/.test(id)) {
    throw new HttpsError('invalid-argument', 'deviceId invalide');
  }
  return `${enterprise()}/devices/${id}`;
}
