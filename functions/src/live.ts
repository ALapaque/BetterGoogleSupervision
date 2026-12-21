import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { SDM_SECRETS } from './lib/config';
import { assertOwner } from './lib/auth';
import { sdmDeviceName } from './lib/devices';
import { executeCommand } from './lib/sdm';

const CMD = 'sdm.devices.commands.CameraLiveStream.';
const opts = { secrets: SDM_SECRETS, memory: '256MiB' as const, concurrency: 20 };

function str(v: unknown, field: string, max = 20_000): string {
  if (typeof v !== 'string' || !v || v.length > max) throw new HttpsError('invalid-argument', `${field} invalide`);
  return v;
}

/** Signalisation uniquement : le navigateur envoie son offre SDP, on renvoie la réponse de la caméra. */
export const startLive = onCall(opts, async (req) => {
  assertOwner(req);
  const data = (req.data ?? {}) as Record<string, unknown>;
  const device = sdmDeviceName(data.deviceId);
  let offerSdp = str(data.offerSdp, 'offerSdp');
  if (!offerSdp.endsWith('\n')) offerSdp += '\r\n'; // exigé par l'API
  const r = await executeCommand<{ answerSdp: string; mediaSessionId: string; expiresAt: string }>(
    device, `${CMD}GenerateWebRtcStream`, { offerSdp },
  );
  return { answerSdp: r.answerSdp, mediaSessionId: r.mediaSessionId, expiresAt: r.expiresAt };
});

export const extendLive = onCall(opts, async (req) => {
  assertOwner(req);
  const data = (req.data ?? {}) as Record<string, unknown>;
  const r = await executeCommand<{ mediaSessionId: string; expiresAt: string }>(
    sdmDeviceName(data.deviceId), `${CMD}ExtendWebRtcStream`, { mediaSessionId: str(data.mediaSessionId, 'mediaSessionId', 2000) },
  );
  return { mediaSessionId: r.mediaSessionId, expiresAt: r.expiresAt };
});

export const stopLive = onCall(opts, async (req) => {
  assertOwner(req);
  const data = (req.data ?? {}) as Record<string, unknown>;
  await executeCommand(sdmDeviceName(data.deviceId), `${CMD}StopWebRtcStream`, {
    mediaSessionId: str(data.mediaSessionId, 'mediaSessionId', 2000),
  });
  return { ok: true };
});
