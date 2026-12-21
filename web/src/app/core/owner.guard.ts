import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const ownerGuard: CanActivateFn = async () => {
  // inject() doit être appelé avant tout await (contexte d'injection synchrone).
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.whenReady();
  return auth.isOwner() ? true : router.parseUrl('/login');
};
