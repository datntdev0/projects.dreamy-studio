import { ChangeDetectionStrategy, Component, effect, HostListener, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { LibraryCollectionDialog } from '@features/library/_dialogs/collection.dialog';
import { LibraryImagePreviewDialog } from '@features/library/_dialogs/image-preview.dialog';
import { LibraryPromptPreviewDialog } from '@features/library/_dialogs/prompt-preview.dialog';
import { LibrarySoundPreviewDialog } from '@features/library/_dialogs/sound-preview.dialog';
import { LibraryUploadDialog } from '@features/library/_dialogs/upload.dialog';
import { LibraryVideoPreviewDialog } from '@features/library/_dialogs/video-preview.dialog';
import { NovelCreateDialog } from '@features/novel/_dialogs/create.dialog';
import { NovelImportDialog } from '@features/novel/_dialogs/import.dialog';
import { ExporterAssembleDialog } from '@features/postproduction/exporter/_dialogs/assemble.dialog';
import { ExporterEpisodesDialog } from '@features/postproduction/exporter/_dialogs/episodes.dialog';
import { ExportDialog } from '@features/postproduction/exporter/_dialogs/export.dialog';
import { ExporterSpectrumDialog } from '@features/postproduction/exporter/_dialogs/spectrum.dialog';
import { LookbookDescribeDialog } from '@features/preproduction/lookbook/_dialogs/describe.dialog';
import { LookbookImportDialog } from '@features/preproduction/lookbook/_dialogs/import.dialog';
import { LookbookLibraryDialog } from '@features/preproduction/lookbook/_dialogs/library.dialog';
import { LookbookPreviewDialog } from '@features/preproduction/lookbook/_dialogs/preview.dialog';
import { LookbookVisualDialog } from '@features/preproduction/lookbook/_dialogs/visual.dialog';
import { ScriptingDefaultDialog } from '@features/preproduction/scripting/_dialogs/default.dialog';
import { ScriptingWriteDialog } from '@features/preproduction/scripting/_dialogs/write.dialog';
import { AudiobookGenerateDialog } from '@features/production/audiobook/_dialogs/generate.dialog';
import { CanvasPreviewDialog } from '@features/production/canvas/components/preview.dialog';
import { StorybookBeatsDialog } from '@features/production/storybook/_dialogs/beats.dialog';
import { StorybookImagesDialog } from '@features/production/storybook/_dialogs/images.dialog';
import { ProjectCreateDialog } from '@features/project/_dialogs/create.dialog';
import { SettingsDialog } from '@features/settings/_dialogs/settings.dialog';
import { SettingsDialogsService } from '@features/settings/settings.dialogs.service';
import { WorkspaceSwitchDialog } from '@features/workspace/_dialogs/switch.dialog';
import { WorkspaceDialogsService } from '@features/workspace/workspace.dialogs.service';
import { LayoutModule } from '@layout/layout.module';
import { LayoutService } from '@layout/layout.service';
import { CurrentWorkspace } from '@services/models/workspace.models';
import { WorkspaceContextService } from '@services/workspace-context.service';
import { CoreModule } from '@shared/core.module';
import { LibraryPicker } from '@shared/dialogs/library-picker.component';

const APP_TITLE = 'Dreamy Studio';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-main-page',
  imports: [
    CoreModule,
    LibraryPicker,
    LayoutModule,
    SettingsDialog,
    WorkspaceSwitchDialog,
    NovelCreateDialog,
    NovelImportDialog,
    ProjectCreateDialog,
    LookbookImportDialog,
    LookbookLibraryDialog,
    LookbookDescribeDialog,
    LookbookVisualDialog,
    LookbookPreviewDialog,
    ScriptingDefaultDialog,
    ScriptingWriteDialog,
    AudiobookGenerateDialog,
    StorybookBeatsDialog,
    StorybookImagesDialog,
    LibraryCollectionDialog,
    LibraryImagePreviewDialog,
    CanvasPreviewDialog,
    ExportDialog,
    ExporterAssembleDialog,
    ExporterEpisodesDialog,
    ExporterSpectrumDialog,
    LibrarySoundPreviewDialog,
    LibraryVideoPreviewDialog,
    LibraryPromptPreviewDialog,
    LibraryUploadDialog,
  ],
  templateUrl: './main.page.html',
})
export class MainPage {
  private readonly title = inject(Title);
  private readonly workspaceSwitch = inject(WorkspaceDialogsService);
  private readonly settingsDialog = inject(SettingsDialogsService);

  readonly layout = inject(LayoutService);
  readonly workspace = inject(WorkspaceContextService).current;
  readonly switchNotice = this.workspaceSwitch.switchNotice;

  constructor() {
    effect(this.syncTitle.bind(this));
  }

  dismissSwitchNotice(): void {
    this.workspaceSwitch.switchNotice.set(null);
  }

  @HostListener('window:keydown.control.,', ['$event'])
  openSettings(event: Event): void {
    event.preventDefault();
    this.settingsDialog.openDialog();
  }

  @HostListener('window:pointermove', ['$event'])
  resizePanels(event: PointerEvent): void {
    this.layout.resizeTo(event);
  }

  @HostListener('window:pointerup')
  finishPanelResize(): void {
    this.layout.endResize();
  }

  @HostListener('window:pointercancel')
  cancelPanelResize(): void {
    this.layout.endResize();
  }

  private syncTitle(): void {
    this.title.setTitle(this.titleFor(this.workspace()));
  }

  private titleFor(current: CurrentWorkspace | null): string {
    return current ? `${current.name} — ${APP_TITLE}` : APP_TITLE;
  }
}
