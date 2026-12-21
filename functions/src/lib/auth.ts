import { HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import { ALLOWED_EMAIL } from './config';

/** Comptes autorisés : ALLOWED_EMAIL accepte une liste séparée par des virgules. */
export function allowedEmails(): string[] {
  return ALLOWED_EMAIL.value()
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Refuse tout appel qui ne vient pas d'un compte autorisé (e-mail vérifié). */
export function assertOwner(req: CallableRequest<unknown>): void {
  const token = req.auth?.token;
  if (!token) throw new HttpsError('unauthenticated', 'Connexion requise');
  if (!token.email_verified || !allowedEmails().includes(token.email?.toLowerCase() ?? '')) {
    throw new HttpsError('permission-denied', 'Compte non autorisé');
  }
}
