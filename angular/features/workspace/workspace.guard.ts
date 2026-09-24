import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { WorkspaceContextService } from '@services/workspace-context.service';

export const homeGuard: CanActivateFn = async () => {
  const context = inject(WorkspaceContextService);
  const router = inject(Router);
  return (await hasCurrentWorkspace(context)) || router.createUrlTree(['/']);
};

async function hasCurrentWorkspace(context: WorkspaceContextService): Promise<boolean> {
  if (context.current() !== null) {
    return true;
  }
  try {
    return (await context.restore()) !== null;
  } catch {
    return false;
  }
}
