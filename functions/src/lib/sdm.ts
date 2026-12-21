import { HttpsError } from 'firebase-functions/v2/https';
import { OAUTH_CLIENT_ID, OAUTH_CLIENT_SECRET, SDM_PROJECT_ID, SDM_REFRESH_TOKEN } from './config';

const SDM_BASE = 'https://smartdevicemanagement.googleapis.com/v1';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

let cached: { token: string; expiresAt: number } | null = null;

/** Access token Google mis en cache par instance (valide 1 h, renouvelé 5 min avant). */
export async function getAccessToken(): Promise<string> {
  if (cached && cached.expiresAt - 5 * 60_000 > Date.now()) return cached.token;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: OAUTH_CLIENT_ID.value(),
      client_secret: OAUTH_CLIENT_SECRET.value(),
      refresh_token: SDM_REFRESH_TOKEN.value(),
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) throw new Error(`Token refresh failed: ${res.status} ${await res.text()}`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return cached.token;
}

export function enterprise(): string {
  return `enterprises/${SDM_PROJECT_ID.value()}`;
}

export async function sdmFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(`${SDM_BASE}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
  });
  if (res.status === 401) cached = null;
  // Quota Google (10 commandes/min/utilisateur, 5/min/appareil) : erreur explicite pour que le front patiente.
  if (res.status === 429) throw new HttpsError('resource-exhausted', 'Limite de commandes Google atteinte', { retryAfterMs: 30_000 });
  if (!res.ok) throw new Error(`SDM ${path} failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

export interface SdmDevice {
  name: string;
  type: string;
  traits: Record<string, any>;
  parentRelations?: { parent: string; displayName?: string }[];
}

export async function listDevices(): Promise<SdmDevice[]> {
  const r = await sdmFetch<{ devices?: SdmDevice[] }>(`${enterprise()}/devices`);
  return r.devices ?? [];
}

export async function executeCommand<T = any>(deviceName: string, command: string, params: object): Promise<T> {
  const r = await sdmFetch<{ results?: T }>(`${deviceName}:executeCommand`, {
    method: 'POST',
    body: JSON.stringify({ command, params }),
  });
  return (r.results ?? {}) as T;
}
