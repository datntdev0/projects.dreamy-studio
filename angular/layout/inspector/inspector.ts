import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Button } from '@components/button';
import { Icon } from '@components/icon';
import { AssistantPanel } from '@features/assistant/components/panel.component';
import { AudiobookInspector } from '@features/audiobook/components/inspector.component';
import { CanvasInspector } from '@features/canvas/components/inspector.component';
import { CharacterInspector } from '@features/character/components/inspector.component';
import { LibraryCollectionPanel } from '@features/library/components/collection.panel';
import { LibraryImagePanel } from '@features/library/components/image.panel';
import { LibraryPromptPanel } from '@features/library/components/prompt.panel';
import { LibraryPromptsPanel } from '@features/library/components/prompts.panel';
import { LibrarySoundPanel } from '@features/library/components/sound.panel';
import { LibraryTagPanel } from '@features/library/components/tag.panel';
import { LibraryTaxonomyPanel } from '@features/library/components/taxonomy.panel';
import { LibraryVideoPanel } from '@features/library/components/video.panel';
import { LibraryVoicePanel } from '@features/library/components/voice.panel';
import { LibraryCollectionAssetsService } from '@features/library/library.collection-assets.service';
import { LibraryImageService } from '@features/library/library.images.service';
import { LibraryPromptService } from '@features/library/library.prompts.service';
import { LibraryService } from '@features/library/library.service';
import { LibrarySoundService } from '@features/library/library.sounds.service';
import { LibraryVideoService } from '@features/library/library.videos.service';
import { LibraryVoiceService } from '@features/library/library.voices.service';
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
    AssistantPanel,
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
    LibraryTaxonomyPanel,
    LibraryCollectionPanel,
    LibraryImagePanel,
    LibraryTagPanel,
    LibrarySoundPanel,
    LibraryVideoPanel,
    LibraryPromptPanel,
    LibraryPromptsPanel,
    LibraryVoicePanel,
  ],
  templateUrl: './inspector.html',
})
export class Inspector {
  readonly layout = inject(LayoutService);
  readonly editorTabs = inject(TabsService);
  readonly novels = inject(NovelContextService);
  readonly projects = inject(ProjectService);
  readonly library = inject(LibraryService);
  readonly collectionAssets = inject(LibraryCollectionAssetsService);
  readonly images = inject(LibraryImageService);
  readonly sounds = inject(LibrarySoundService);
  readonly videos = inject(LibraryVideoService);
  readonly prompts = inject(LibraryPromptService);
  readonly voices = inject(LibraryVoiceService);
  readonly reader = inject(NovelChaptersService);
}
