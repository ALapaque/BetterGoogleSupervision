import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { logger } from 'firebase-functions/v2';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { MEDIA_BUCKET, SDM_SECRETS } from './lib/config';
import { deviceId } from './lib/devices';
import { executeCommand, getAccessToken } from './lib/sdm';
import { notifyThread } from './notify';

export type EventKind = 'person' | 'motion' | 'sound' | 'chime';

const KINDS: Record<string, EventKind> = {
  'sdm.devices.events.CameraPerson.Person': 'person',
  'sdm.devices.events.CameraMotion.Motion': 'motion',
  'sdm.devices.events.CameraSound.Sound': 'sound',
  'sdm.devices.events.DoorbellChime.Chime': 'chime',
};
const CLIP = 'sdm.devices.events.CameraClipPreview.ClipPreview';

interface SdmEventMessage {
  eventId: string;
  timestamp: string;
  eventThreadId?: string;
  eventThreadState?: 'STARTED' | 'UPDATED' | 'ENDED';
  resourceUpdate?: {
    name: string;
    events?: Record<string, { eventSessionId: string; eventId?: string; previewUrl?: string }>;
  };
}

/**
 * Pipeline d'événements : notre topic Pub/Sub (sdm-publisher@googlegroups.com y publie).
 * Un même événement arrive en plusieurs messages (STARTED → UPDATED → ENDED) : tout est regroupé par thread.
 */
export const onSdmEvent = onMessagePublished(
  { topic: 'sdm-events', secrets: SDM_SECRETS, memory: '512MiB', timeoutSeconds: 60, retry: false },
  async (msg) => {
    const data = msg.data.message.json as SdmEventMessage;
    logger.info('SDM', { device: data.resourceUpdate?.name?.split('/').pop()?.slice(0, 12), events: Object.keys(data.resourceUpdate?.events ?? {}), thread: data.eventThreadState, traits: Object.keys((data.resourceUpdate as { traits?: object })?.traits ?? {}) });
    const events = data.resourceUpdate?.events;
    if (!events || !data.resourceUpdate) return; // changement de trait, relation… ignorés ici

    const devId = deviceId(data.resourceUpdate.name);
    const kinds = Object.keys(events)
      .map((k) => KINDS[k])
      .filter((k): k is EventKind => !!k);
    const clip = events[CLIP];
    const firstEvent = Object.values(events)[0];
    const threadId = data.eventThreadId ?? firstEvent.eventSessionId ?? data.eventId;
    const at = Timestamp.fromDate(new Date(data.timestamp));
    const db = getFirestore();
    const ref = db.doc(`events/${threadId}`);

    // 1. Upsert du thread (dédup) et décision « faut-il récupérer un média ? »
    const needMedia = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const prev = snap.data();
      const startedAt = prev?.startedAt && prev.startedAt.toMillis() < at.toMillis() ? prev.startedAt : at;
      tx.set(
        ref,
        {
          deviceId: devId,
          ...(kinds.length ? { types: FieldValue.arrayUnion(...kinds) } : prev ? {} : { types: [] }),
          sessionId: firstEvent.eventSessionId,
          startedAt,
          updatedAt: at,
          state: data.eventThreadState ?? 'ENDED',
          ...(data.eventThreadState === 'ENDED' || !data.eventThreadId ? { endedAt: at } : {}),
          ...(prev ? {} : { notifiedUids: [], mediaPath: null, mediaKind: null }),
        },
        { merge: true },
      );
      return !prev?.mediaPath;
    });

    // 2. Média, à récupérer immédiatement (image : 30 s de validité ; aperçu : durée non documentée)
    let media: { path: string; kind: 'image' | 'clip' } | null = null;
    if (needMedia) {
      try {
        if (clip?.previewUrl) {
          media = await saveMedia(threadId, 'clip', clip.previewUrl, `Bearer ${await getAccessToken()}`);
        } else {
          const imageEvent = Object.entries(events).find(([k, v]) => KINDS[k] && v.eventId);
          const device = (await db.doc(`devices/${devId}`).get()).data();
          if (imageEvent && device?.media === 'image') {
            const r = await executeCommand<{ url: string; token: string }>(
              data.resourceUpdate.name,
              'sdm.devices.commands.CameraEventImage.GenerateImage',
              { eventId: imageEvent[1].eventId },
            );
            media = await saveMedia(threadId, 'image', `${r.url}?width=960`, `Basic ${r.token}`);
          }
        }
        if (media) await ref.update({ mediaPath: media.path, mediaKind: media.kind });
      } catch (e) {
        logger.warn('Média indisponible', { threadId, error: (e as Error).message });
      }
    }

    // 3. Notification (une seule par thread, filtrée par compte)
    if (kinds.length) await notifyThread(threadId);
  },
);

async function saveMedia(threadId: string, kind: 'image' | 'clip', url: string, auth: string) {
  const res = await fetch(url, { headers: { Authorization: auth } });
  if (!res.ok) throw new Error(`Téléchargement ${kind} : ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const path = `events/${threadId}.${kind === 'clip' ? 'mp4' : 'jpg'}`;
  await getStorage()
    .bucket(MEDIA_BUCKET)
    .file(path)
    .save(buf, {
      contentType: kind === 'clip' ? 'video/mp4' : 'image/jpeg',
      metadata: { cacheControl: 'private, max-age=31536000, immutable' },
    });
  return { path, kind };
}
