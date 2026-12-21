import { defineSecret, defineString } from 'firebase-functions/params';

/** Région des functions (proche de l'utilisateur). Le bucket, lui, est en us-central1 (quota gratuit). */
export const REGION = 'europe-west1';
/** Bucket média (us-central1, quota gratuit). */
export const MEDIA_BUCKET = 'nest-cam-93711-media';
/** Fuseau des plages de silence. */
export const TIMEZONE = 'Europe/Brussels';

/** ID du projet Device Access (UUID de console.nest.google.com, pas l'ID GCP). */
export const SDM_PROJECT_ID = defineString('SDM_PROJECT_ID');
/** ID client OAuth « Application Web » (public, pas un secret). */
export const OAUTH_CLIENT_ID = defineString('OAUTH_CLIENT_ID');
/** E-mails autorisés à utiliser l'app (séparés par des virgules). */
export const ALLOWED_EMAIL = defineString('ALLOWED_EMAIL');

export const OAUTH_CLIENT_SECRET = defineSecret('SDM_OAUTH_CLIENT_SECRET');
export const SDM_REFRESH_TOKEN = defineSecret('SDM_REFRESH_TOKEN');
export const SDM_SECRETS = [OAUTH_CLIENT_SECRET, SDM_REFRESH_TOKEN];
