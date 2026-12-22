import { logger } from 'firebase-functions/v2';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { getStorage } from 'firebase-admin/storage';
import { MEDIA_BUCKET, TIMEZONE } from './lib/config';
import type { EventKind } from './events';

export interface UserSettings {
  /** Types notifiés par caméra. Caméra absente = aucune notification. */
  rules?: Record<string, EventKind[]>;
  /** Plages de silence, heure locale (Europe/Brussels), ex. { start: '23:00', end: '07:00' }. */
  quietHours?: { start: string; end: string }[];
  enabled?: boolean;
}

const LABELS: Record<EventKind, string> = {
  chime: 'On sonne à la porte',
  person: 'Personne détectée',
  motion: 'Mouvement détecté',
  sound: 'Son détecté',
};
const PRIORITY: EventKind[] = ['chime', 'person', 'motion', 'sound'];

function minutesNow(): number {
  const parts = new Intl.DateTimeFormat('fr-BE', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === 'hour')!.value) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')!.value);
  return h * 60 + m;
}
const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};
export function inQuietHours(ranges: UserSettings['quietHours'] = [], now = minutesNow()): boolean {
  return ranges.some(({ start, end }) => {
    const s = toMin(start);
    const e = toMin(end);
    return s <= e ? now >= s && now < e : now >= s || now < e; // plage qui passe minuit
  });
}

/** Envoie au plus une notification par thread et par compte, selon les règles de chacun. */
export async function notifyThread(threadId: string): Promise<void> {
  const db = getFirestore();
  const ref = db.doc(`events/${threadId}`);
  const settings = await db.collection('settings').get();

  const sendTo = await db.runTransaction(async (tx) => {
    const ev = (await tx.get(ref)).data();
    if (!ev) return null;
    const already: string[] = ev.notifiedUids ?? [];
    const types: EventKind[] = ev.types ?? [];
    const uids = settings.docs
      .filter((s) => !already.includes(s.id))
      .filter((s) => {
        const st = s.data() as UserSettings;
        if (st.enabled === false || inQuietHours(st.quietHours)) return false;
        const wanted = st.rules?.[ev.deviceId] ?? [];
        return types.some((t) => wanted.includes(t));
      })
      .map((s) => ({ uid: s.id, wanted: (s.data() as UserSettings).rules?.[ev.deviceId] ?? [] }));
    if (!uids.length) return null;
    tx.update(ref, { notifiedUids: FieldValue.arrayUnion(...uids.map((u) => u.uid)) });
    return { ev, uids };
  });
  if (!sendTo) return;

  const { ev, uids } = sendTo;
  const device = (await db.doc(`devices/${ev.deviceId}`).get()).data();
  const title = device?.name ?? 'Caméra';
  let image: string | undefined;
  if (ev.mediaKind === 'image' && ev.mediaPath) {
    try {
      [image] = await getStorage()
        .bucket(MEDIA_BUCKET)
        .file(ev.mediaPath)
        .getSignedUrl({ action: 'read', expires: Date.now() + 7 * 24 * 3600_000 });
    } catch (e) {
      logger.warn('URL signée impossible', { error: (e as Error).message });
    }
  }

  // Aucun appareil atteint : le compte redevient notifiable, le prochain message du même thread retentera.
  const release = (uid: string) => ref.update({ notifiedUids: FieldValue.arrayRemove(uid) });

  for (const { uid, wanted } of uids) {
    const kind = PRIORITY.find((k) => (ev.types as EventKind[]).includes(k) && wanted.includes(k)) ?? ev.types[0];
    const tokens = await db.collection('fcmTokens').where('uid', '==', uid).get();
    if (tokens.empty) {
      logger.warn('Notification impossible : aucun appareil enregistré', { threadId, uid });
      await release(uid);
      continue;
    }
    const res = await getMessaging().sendEachForMulticast({
      tokens: tokens.docs.map((d) => d.id),
      // Message « data » uniquement : c'est notre service worker qui affiche la notification (pas de doublon avec ngsw).
      data: {
        title,
        body: LABELS[kind as EventKind] ?? 'Événement',
        url: `/events/${threadId}`,
        tag: threadId,
        ...(image ? { image } : {}),
      },
      webpush: { headers: { Urgency: 'high', TTL: '600' } },
    }).catch(async (e: Error) => {
      logger.error('Envoi FCM impossible', { threadId, uid, error: e.message });
      await release(uid);
      return null;
    });
    if (!res) continue;
    if (!res.successCount) await release(uid);
    // Nettoie les jetons morts (app désinstallée, permission retirée…)
    await Promise.all(
      res.responses.map((r, i) =>
        r.error && /not-registered|invalid-registration/.test(r.error.code) ? tokens.docs[i].ref.delete() : null,
      ),
    );
    const summary = { threadId, uid, success: res.successCount, failure: res.failureCount };
    if (res.failureCount) {
      logger.warn('Notification en échec sur au moins un appareil', {
        ...summary,
        errors: res.responses.flatMap((r) => (r.error ? [`${r.error.code} : ${r.error.message}`] : [])),
      });
    } else {
      logger.info('Notification envoyée', summary);
    }
  }
}
