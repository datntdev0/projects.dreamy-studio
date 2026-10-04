import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { AssistantChatInspectorPanel } from '@features/assistant/chat/inspector.panel';
import { LibraryImagesInspectorPanel } from '@features/library/images/inspector.panel';
import { LibraryCollectionService } from '@features/library/library.collection.service';
import { LibraryImageService } from '@features/library/library.images.service';
import { LibraryPromptService } from '@features/library/library.prompts.service';
import { LibraryService } from '@features/library/library.service';
import { LibrarySoundService } from '@features/library/library.sounds.service';
import { LibraryVideoService } from '@features/library/library.videos.service';
import { LibraryVoiceService } from '@features/library/library.voices.service';
import { LibraryManagementCollectionPanel } from '@features/library/management/collection.panel';
import { LibraryManagementInspectorPanel } from '@features/library/management/inspector.panel';
import { LibraryManagementTagPanel } from '@features/library/management/tag.panel';
import { LibraryPromptsInspectorPanel } from '@features/library/prompts/inspector.panel';
import { LibraryPromptsOverviewPanel } from '@features/library/prompts/overview.panel';
import { LibrarySoundsInspectorPanel } from '@features/library/sounds/inspector.panel';
import { LibraryVideosInspectorPanel } from '@features/library/videos/inspector.panel';
import { LibraryVoicesInspectorPanel } from '@features/library/voices/inspector.panel';
import { NovelInspectorPanel } from '@features/novel/chapters/inspector.panel';
import { NovelSearchPanel } from '@features/novel/chapters/search.panel';
import { NovelKnowledgeInspector } from '@features/novel/knowledgebase/inspector.panel';
import { NovelManagementInspector } from '@features/novel/management/inspector.panel';
import { NovelChaptersService } from '@features/novel/novel.chapters.service';
import { EncoderEditorInspectorPanel } from '@features/postproduction/videoeditor/editor/inspector.panel';
import { LookbookBoardInspectorPanel } from '@features/preproduction/lookbook/board/inspector.panel';
import { ScriptingEditorInspectorPanel } from '@features/preproduction/scripting/editor/inspector.panel';
import { AudiobookProductionInspectorPanel } from '@features/production/audiobook/production/inspector.panel';
import { AudiobookVoicesInspectorPanel } from '@features/production/audiobook/voices/inspector.panel';
import { CanvasInspector } from '@features/production/canvas/components/inspector.component';
import { StorybookBookInspectorPanel } from '@features/production/storybook/book/inspector.panel';
import { ProjectManagementInspector } from '@features/project/management/inspector.panel';
import { StoryboardInspector } from '@features/storyboard/components/inspector.component';
import { NovelContextService } from '@services/novel-context.service';
import { AudiobookContextService } from '@services/production-audiobook-context.service';
import { ProjectContextService } from '@services/project-context.service';
import { CoreModule } from '@shared/core.module';

import { LayoutService } from '../layout.service';
import { TabsService } from '../tabs.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-inspector',
  host: { 'data-testid': 'inspector', class: 'contents' },
  imports: [
    Button,
    Icon,
    CoreModule,
    AssistantChatInspectorPanel,
    NovelKnowledgeInspector,
    NovelManagementInspector,
    NovelInspectorPanel,
    NovelSearchPanel,
    ProjectManagementInspector,
    LookbookBoardInspectorPanel,
    ScriptingEditorInspectorPanel,
    StoryboardInspector,
    AudiobookProductionInspectorPanel,
    AudiobookVoicesInspectorPanel,
    CanvasInspector,
    StorybookBookInspectorPanel,
    EncoderEditorInspectorPanel,
    LibraryManagementInspectorPanel,
    LibraryManagementCollectionPanel,
    LibraryImagesInspectorPanel,
    LibraryManagementTagPanel,
    LibrarySoundsInspectorPanel,
    LibraryVideosInspectorPanel,
    LibraryPromptsInspectorPanel,
    LibraryPromptsOverviewPanel,
    LibraryVoicesInspectorPanel,
  ],
  templateUrl: './inspector.html',
})
export class Inspector {
  readonly layout = inject(LayoutService);
  readonly editorTabs = inject(TabsService);
  readonly novels = inject(NovelContextService);
  readonly projects = inject(ProjectContextService);
  readonly library = inject(LibraryService);
  readonly collectionAssets = inject(LibraryCollectionService);
  readonly images = inject(LibraryImageService);
  readonly sounds = inject(LibrarySoundService);
  readonly videos = inject(LibraryVideoService);
  readonly prompts = inject(LibraryPromptService);
  readonly voices = inject(LibraryVoiceService);
  readonly reader = inject(NovelChaptersService);
  readonly audiobooks = inject(AudiobookContextService);
}
