import { WritableSignal } from '@angular/core';
import { DesktopDragDropEvent, DesktopIpcService } from '@shared/desktop/desktop-ipc.service';
import { DesktopUnlisten } from '@shared/desktop/desktop-ipc.service';

import { LibraryDialogsService } from './library.dialogs.service';
import { UploadKind } from './library.models';

export function handleLibraryDragDrop(
  event: DesktopDragDropEvent,
  dragging: WritableSignal<boolean>,
  dialogs: LibraryDialogsService,
  kind: UploadKind,
): void {
  if (dialogs.uploadOpen()) {
    dragging.set(false);
    return;
  }
  if (event.type === 'enter' || event.type === 'over') {
    dragging.set(true);
    return;
  }
  if (event.type === 'leave') {
    dragging.set(false);
    return;
  }
  if (event.type === 'drop') {
    dragging.set(false);
    dialogs.openUpload(event.paths, kind);
  }
}

function dispatchLibraryDragDrop(
  dragging: WritableSignal<boolean>,
  dialogs: LibraryDialogsService,
  kind: UploadKind,
  event: DesktopDragDropEvent,
): void {
  handleLibraryDragDrop(event, dragging, dialogs, kind);
}

export function listenForLibraryDrops(
  ipc: DesktopIpcService,
  dragging: WritableSignal<boolean>,
  dialogs: LibraryDialogsService,
  kind: UploadKind,
): Promise<DesktopUnlisten> {
  return ipc.onDragDrop(dispatchLibraryDragDrop.bind(null, dragging, dialogs, kind));
}
