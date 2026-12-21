import { HttpsError, CallableRequest } from 'firebase-functions/v2/https';
import { ALLOWED_EMAIL } from './config';

/** Refuse tout appel qui ne vient pas du compte autorisé (e-mail vérifié). */
export function assertOwner(req: CallableRequest<unknown>): void {
  const token = req.auth?.token;
  if (!token) throw new HttpsError('unauthenticated', 'Connexion requise');
  if (!token.email_verified || token.email?.toLowerCase() !== ALLOWED_EMAIL.value().toLowerCase()) {
    throw new HttpsError('permission-denied', 'Compte non autorisé');
  }
}
