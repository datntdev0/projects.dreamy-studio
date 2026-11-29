import { ChangeDetectionStrategy, Component, computed, HostListener, inject } from '@angular/core';
import { Icon } from '@components/icon';
import { formatStamp } from '@features/novel/novel.rules';
import { CoreModule } from '@shared/core.module';

import { CanvasNode, CanvasResult } from '../canvas.models';
import { CanvasService } from '../canvas.service';
import { versionOf } from '../canvas.versions';
import { VersionNav, versionNav } from './outputs.rules';

interface PreviewView {
  node: CanvasNode;
  result: CanvasResult;
  no: number | null;
  at: string;
  active: boolean;
  nav: VersionNav;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-canvas-preview-dialog',
  host: { 'data-testid': 'cv-preview-dialog' },
  imports: [Icon, CoreModule],
  templateUrl: './preview.dialog.html',
})
export class CanvasPreviewDialog {
  private readonly canvas = inject(CanvasService);

  readonly view = computed(this.buildView.bind(this));

  close(): void {
    this.canvas.closePreview();
  }

  show(no: number | null): void {
    if (no !== null) {
      this.canvas.showPreviewVersion(no);
    }
  }

  use(): void {
    const preview = this.canvas.preview();
    if (preview && preview.no !== null) {
      this.canvas.selectVersion(preview.projectId, preview.nodeId, preview.no);
    }
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const view = this.view();
    if (!view) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.show(view.nav.prev);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.show(view.nav.next);
    }
  }

  private buildView(): PreviewView | null {
    const preview = this.canvas.preview();
    const node = preview ? this.canvas.node(preview.projectId, preview.nodeId) : undefined;
    if (!preview || !node) {
      return null;
    }
    const version = versionOf(node, preview.no);
    const result = version?.result ?? node.result;
    if (!result) {
      return null;
    }
    return {
      node,
      result,
      no: version?.no ?? null,
      at: version ? formatStamp(version.at) : '',
      active: version ? node.version === version.no : true,
      nav: versionNav(node, version?.no ?? null),
    };
  }
}
