#!/usr/bin/env node
/**
 * Prépare le dossier nas/ à copier sur le Synology (enregistrement Surveillance Station).
 *
 *  1. lit SDM_PROJECT_ID et OAUTH_CLIENT_ID dans functions/.env ;
 *  2. lit le client secret et le refresh token dans Secret Manager (gcloud) ;
 *  3. appelle devices.list une fois pour récupérer les caméras et leur protocole (WebRTC / RTSP) ;
 *  4. écrit nas/.env (identifiants, non versionné) et nas/config/<camera>.yaml (un go2rtc par caméra) ;
 *  5. écrit nas/docker-compose.yml et affiche les URL RTSP à saisir dans Surveillance Station.
 *
 * Un conteneur go2rtc par caméra : go2rtc garde l'état de renouvellement du flux Nest dans un objet
 * partagé par identifiants OAuth, donc plusieurs caméras Nest dans un même go2rtc se marchent dessus
 * (seule la dernière est renouvelée). Un processus par caméra évite le problème.
 *
 * Aucun secret n'est affiché. nas/.env et nas/config/ sont dans .gitignore.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const IMAGE = 'alexxit/go2rtc:1.11.0';
const RTSP_PORT_BASE = 8561; // 8561, 8562, ... sur le NAS
const API_PORT_BASE = 1991; //  1991, 1992, ... (interface web go2rtc, protégée par mot de passe)

const parseEnv = (file) =>
  existsSync(file)
    ? Object.fromEntries(
        readFileSync(file, 'utf8')
          .split(/\r?\n/)
          .filter((l) => l.trim() && !l.startsWith('#') && l.includes('='))
          .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
      )
    : {};

const { SDM_PROJECT_ID, OAUTH_CLIENT_ID } = parseEnv(path.join(root, 'functions', '.env'));
if (!SDM_PROJECT_ID || !OAUTH_CLIENT_ID) throw new Error('SDM_PROJECT_ID et OAUTH_CLIENT_ID requis dans functions/.env');

const gcloudProject = JSON.parse(readFileSync(path.join(root, '.firebaserc'), 'utf8')).projects.default;
const secret = (name) =>
  execFileSync('gcloud', ['secrets', 'versions', 'access', 'latest', `--secret=${name}`, `--project=${gcloudProject}`], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

const clientSecret = secret('SDM_OAUTH_CLIENT_SECRET');
const refreshToken = secret('SDM_REFRESH_TOKEN');

const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  body: new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: OAUTH_CLIENT_ID,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  }),
});
if (!tokenRes.ok) throw new Error(`OAuth : ${tokenRes.status}`);
const { access_token } = await tokenRes.json();

const devRes = await fetch(`https://smartdevicemanagement.googleapis.com/v1/enterprises/${SDM_PROJECT_ID}/devices`, {
  headers: { Authorization: `Bearer ${access_token}` },
});
if (!devRes.ok) throw new Error(`devices.list : ${devRes.status} ${await devRes.text()}`);
const { devices = [] } = await devRes.json();

const slugify = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const cameras = devices
  .map((d) => {
    const protocols = d.traits?.['sdm.devices.traits.CameraLiveStream']?.supportedProtocols ?? [];
    const label =
      d.traits?.['sdm.devices.traits.Info']?.customName ||
      d.parentRelations?.[0]?.displayName ||
      d.name.split('/').pop().slice(0, 8);
    return { id: d.name.split('/').pop(), label, protocol: protocols.includes('WEB_RTC') ? 'WEB_RTC' : protocols[0], type: d.type };
  })
  .filter((c) => c.protocol)
  .map((c) => ({ ...c, slug: slugify(c.label) || c.id.slice(0, 8) }))
  .sort((a, b) => a.slug.localeCompare(b.slug)); // ordre stable = ports stables

if (!cameras.length) throw new Error('Aucune caméra avec CameraLiveStream dans devices.list');

// nas/.env : on garde le mot de passe RTSP existant pour ne pas casser Surveillance Station.
const envFile = path.join(here, '.env');
const prev = parseEnv(envFile);
const env = {
  NEST_CLIENT_ID: OAUTH_CLIENT_ID,
  NEST_CLIENT_SECRET: clientSecret,
  NEST_REFRESH_TOKEN: refreshToken,
  NEST_PROJECT_ID: SDM_PROJECT_ID,
  RTSP_USER: prev.RTSP_USER || 'surveillance',
  RTSP_PASS: prev.RTSP_PASS || randomBytes(12).toString('base64url'),
};
writeFileSync(
  envFile,
  '# Généré par generate-config.mjs : NE PAS VERSIONNER\n' + Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n',
);

const cfgDir = path.join(here, 'config');
rmSync(cfgDir, { recursive: true, force: true });
mkdirSync(cfgDir);

const services = [];
cameras.forEach((c, i) => {
  const src =
    'nest:?client_id=${NEST_CLIENT_ID}&client_secret=${NEST_CLIENT_SECRET}&refresh_token=${NEST_REFRESH_TOKEN}' +
    `&project_id=\${NEST_PROJECT_ID}&device_id=${c.id}` +
    (c.protocol === 'RTSP' ? '&protocols=RTSP' : '');
  writeFileSync(
    path.join(cfgDir, `${c.slug}.yaml`),
    `# ${c.label} (${c.type?.split('.').pop()}, ${c.protocol})
log:
  level: info

api:
  listen: ":1984"
  username: \${RTSP_USER}
  password: \${RTSP_PASS}

rtsp:
  listen: ":8554"
  username: \${RTSP_USER}
  password: \${RTSP_PASS}
  default_query: "mp4"   # H264 + AAC : formats acceptés par Surveillance Station

streams:
  cam:
    - "${src}"
    - "ffmpeg:cam#audio=aac"   # Opus (Nest WebRTC) -> AAC
`,
  );
  services.push(`  ${c.slug}:
    image: ${IMAGE}
    container_name: go2rtc-${c.slug}
    restart: unless-stopped
    env_file: .env
    volumes:
      - ./config/${c.slug}.yaml:/config/go2rtc.yaml:ro
      - ./healthcheck.sh:/healthcheck.sh:ro
    healthcheck:   # flux Nest ouvert mais figé -> unhealthy -> redémarré par autoheal
      test: ["CMD", "sh", "/healthcheck.sh"]
      interval: 60s
      timeout: 15s
      retries: 3
      start_period: 120s
    labels:
      - autoheal=true
    ports:
      - "${RTSP_PORT_BASE + i}:8554"
      - "${API_PORT_BASE + i}:1984"
`);
  c.rtspPort = RTSP_PORT_BASE + i;
  c.apiPort = API_PORT_BASE + i;
});

writeFileSync(
  path.join(here, 'docker-compose.yml'),
  `# Généré par generate-config.mjs (pas de secret ici : ils sont dans .env)
# Un go2rtc par caméra, voir nas/README.md
services:
${services.join('\n')}
  autoheal:   # redémarre les conteneurs "unhealthy" (Docker ne le fait pas seul)
    image: willfarrell/autoheal:1.2.0
    container_name: go2rtc-autoheal
    restart: unless-stopped
    environment:
      - AUTOHEAL_CONTAINER_LABEL=autoheal
      - AUTOHEAL_INTERVAL=30
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
`,
);

console.log(`✓ ${cameras.length} caméras, fichiers écrits dans nas/ (.env, config/, docker-compose.yml)\n`);
console.log('Dans Surveillance Station (Ajouter > Type : Défini par l\'utilisateur / Flux RTSP) :');
for (const c of cameras) {
  console.log(`  ${c.label.padEnd(26)} rtsp://<IP_DU_NAS>:${c.rtspPort}/cam   (web : http://<IP_DU_NAS>:${c.apiPort})`);
}
console.log(`\nUtilisateur RTSP : ${env.RTSP_USER} ; mot de passe : voir RTSP_PASS dans nas/.env`);
