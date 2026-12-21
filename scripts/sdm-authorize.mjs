#!/usr/bin/env node
/**
 * Autorisation OAuth Device Access (à lancer une fois, puis si le refresh token est révoqué).
 *
 *  1. lit SDM_PROJECT_ID et OAUTH_CLIENT_ID dans functions/.env ;
 *  2. demande le client secret (s'il n'est pas déjà dans Secret Manager) et l'y enregistre ;
 *  3. affiche l'URL Partner Connections Manager : tu choisis tes caméras ;
 *  4. tu colles l'URL https://www.google.com/?code=... sur laquelle Google te renvoie ;
 *  5. échange le code, enregistre le refresh token dans Secret Manager ;
 *  6. appelle devices.list (obligatoire pour finaliser l'autorisation) et affiche les appareils.
 *
 * Aucun secret n'est écrit sur disque ni affiché.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REDIRECT_URI = 'https://www.google.com';
const SCOPE = 'https://www.googleapis.com/auth/sdm.service';

const env = Object.fromEntries(
  readFileSync(path.join(root, 'functions', '.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
);
const { SDM_PROJECT_ID, OAUTH_CLIENT_ID } = env;
if (!SDM_PROJECT_ID || !OAUTH_CLIENT_ID) throw new Error('SDM_PROJECT_ID et OAUTH_CLIENT_ID requis dans functions/.env');

const gcloudProject = JSON.parse(readFileSync(path.join(root, '.firebaserc'), 'utf8')).projects.default;
const gcloud = (args, input) =>
  execFileSync('gcloud', [...args, `--project=${gcloudProject}`], {
    input,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
  }).trim();

const readSecret = (name) => {
  try {
    return gcloud(['secrets', 'versions', 'access', 'latest', `--secret=${name}`]);
  } catch {
    return '';
  }
};
const writeSecret = (name, value) => gcloud(['secrets', 'versions', 'add', name, '--data-file=-'], value);

const rl = createInterface({ input: process.stdin, output: process.stdout });

let clientSecret = readSecret('SDM_OAUTH_CLIENT_SECRET');
if (!clientSecret) {
  clientSecret = (await rl.question('Client secret OAuth (collé, non affiché ensuite) : ')).trim();
  writeSecret('SDM_OAUTH_CLIENT_SECRET', clientSecret);
  console.log('✓ Client secret enregistré dans Secret Manager');
}

const authUrl = new URL(`https://nestservices.google.com/partnerconnections/${SDM_PROJECT_ID}/auth`);
authUrl.search = new URLSearchParams({
  redirect_uri: REDIRECT_URI,
  access_type: 'offline',
  prompt: 'consent',
  client_id: OAUTH_CLIENT_ID,
  response_type: 'code',
  scope: SCOPE,
}).toString();

if (!process.argv[2]) console.log('\nOuvre cette URL, choisis TOUTES tes caméras, puis copie l’URL google.com sur laquelle tu arrives :\n');
if (!process.argv[2]) console.log(authUrl.toString(), '\n');
const pasted = (process.argv[2] ?? (await rl.question('URL (ou code) : '))).trim();
rl.close();
const code = pasted.startsWith('http') ? new URL(pasted).searchParams.get('code') : pasted;
if (!code) throw new Error('Aucun code trouvé');

const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    client_id: OAUTH_CLIENT_ID,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: REDIRECT_URI,
  }),
});
const tokens = await tokenRes.json();
if (!tokenRes.ok || !tokens.refresh_token) throw new Error(`Échange du code refusé : ${JSON.stringify(tokens)}`);
writeSecret('SDM_REFRESH_TOKEN', tokens.refresh_token);
console.log('✓ Refresh token enregistré dans Secret Manager');

const devRes = await fetch(`https://smartdevicemanagement.googleapis.com/v1/enterprises/${SDM_PROJECT_ID}/devices`, {
  headers: { Authorization: `Bearer ${tokens.access_token}` },
});
const devJson = await devRes.json();
if (!devRes.ok) throw new Error(`devices.list a échoué : ${JSON.stringify(devJson)}`);

console.log(`\n✓ Autorisation finalisée, ${devJson.devices?.length ?? 0} appareil(s) :\n`);
for (const d of devJson.devices ?? []) {
  const t = d.traits ?? {};
  const name = t['sdm.devices.traits.Info']?.customName || d.parentRelations?.[0]?.displayName || '(sans nom)';
  const live = t['sdm.devices.traits.CameraLiveStream'];
  const events = Object.keys(t)
    .filter((k) => /CameraMotion|CameraPerson|CameraSound|DoorbellChime|CameraClipPreview|CameraEventImage/.test(k))
    .map((k) => k.split('.').pop());
  console.log(`• ${name} — ${d.type.split('.').pop()}`);
  console.log(`    live : ${live?.supportedProtocols?.join(', ') ?? 'aucun'} | audio : ${live?.audioCodecs?.join(', ') ?? '-'}`);
  console.log(`    événements/média : ${events.join(', ') || 'aucun'}`);
}
