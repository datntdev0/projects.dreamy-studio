import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { AssistantChatInspectorPanel } from '@features/assistant/chat/inspector.panel';
import { AudiobookInspector } from '@features/audiobook/components/inspector.component';
import { CanvasInspector } from '@features/canvas/components/inspector.component';
import { CharacterInspector } from '@features/character/components/inspector.component';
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
import { ProjectLibraryPanel } from '@features/project/components/library.panel';
import { ProjectPanel } from '@features/project/components/project.panel';
import { ProjectService } from '@features/project/project.service';
import { ScriptingInspector } from '@features/scripting/components/inspector.component';
import { StoryboardInspector } from '@features/storyboard/components/inspector.component';
import { NovelContextService } from '@services/novel-context.service';
import { CoreModule } from '@shared/core.module';

import { LayoutService } from '../layout.service';
import { TabsService } from '../tabs.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-inspector',
  host: { 'data-testid': 'inspector' },
  imports: [
    Button,
    Icon,
    CoreModule,
    AssistantChatInspectorPanel,
    NovelKnowledgeInspector,
    NovelManagementInspector,
    NovelInspectorPanel,
    NovelSearchPanel,
    ProjectLibraryPanel,
    ProjectPanel,
    CharacterInspector,
    ScriptingInspector,
    StoryboardInspector,
    AudiobookInspector,
    CanvasInspector,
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
  readonly projects = inject(ProjectService);
  readonly library = inject(LibraryService);
  readonly collectionAssets = inject(LibraryCollectionService);
  readonly images = inject(LibraryImageService);
  readonly sounds = inject(LibrarySoundService);
  readonly videos = inject(LibraryVideoService);
  readonly prompts = inject(LibraryPromptService);
  readonly voices = inject(LibraryVoiceService);
  readonly reader = inject(NovelChaptersService);
}
