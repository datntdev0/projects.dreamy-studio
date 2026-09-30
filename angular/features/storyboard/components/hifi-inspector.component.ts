import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Icon } from '@components/icon';
import { CoreModule } from '@shared/core.module';
import { LanguageKey } from '@shared/language/language.models';

import { HifiApprovePolicy, HifiCompareMode, HifiContext } from '../storyboard.hifi.models';
import { HifiDisplayStatus, HifiRefPolicy, HifiRefSlot } from '../storyboard.hifi.models';
import { HifiRender, HifiSelection } from '../storyboard.hifi.models';
import { HIFI_ROLE_KEYS, HIFI_STATUS, HifiStatusMeta } from '../storyboard.hifi.rules';
import { isHifiActive } from '../storyboard.hifi.rules';
import { StoryboardHifiService } from '../storyboard.hifi.service';
import { StoryboardEngine } from '../storyboard.models';
import { STORYBOARD_ENGINES } from '../storyboard.rules';
import { StoryboardService } from '../storyboard.service';

interface Choice<T> {
  value: T;
  labelKey: LanguageKey;
}

const COMPARE_MODES: Choice<HifiCompareMode>[] = [
  { value: 'sketch', labelKey: 'storyboard.hifi.compare.sketch' },
  { value: 'hifi', labelKey: 'storyboard.hifi.compare.hifi' },
  { value: 'split', labelKey: 'storyboard.hifi.compare.split' },
];

const REF_POLICIES: Choice<HifiRefPolicy>[] = [
  { value: 'gate', labelKey: 'storyboard.hifi.policy.gate' },
  { value: 'guess', labelKey: 'storyboard.hifi.policy.guess' },
];

const APPROVE_POLICIES: Choice<HifiApprovePolicy>[] = [
  { value: 'auto', labelKey: 'storyboard.hifi.policy.auto' },
  { value: 'manual', labelKey: 'storyboard.hifi.policy.manual' },
];

const PRIORITY_KEYS: LanguageKey[] = [
  'storyboard.hifi.priority.layout',
  'storyboard.hifi.priority.lead',
  'storyboard.hifi.priority.location',
  'storyboard.hifi.priority.support',
  'storyboard.hifi.priority.continuity',
  'storyboard.hifi.priority.extra',
];

function selectValue(event: Event): string {
  const target = event.target;
  return target instanceof HTMLSelectElement ? target.value : '';
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-storyboard-hifi-inspector',
  host: { 'data-testid': 'storyboard-hifi-inspector' },
  imports: [Icon, CoreModule],
  templateUrl: './hifi-inspector.component.html',
})
export class StoryboardHifiInspector {
  private readonly hifi = inject(StoryboardHifiService);
  private readonly storyboards = inject(StoryboardService);

  readonly projectId = input.required<number>();
  readonly ctx = computed(this.buildContext.bind(this));
  readonly engine = computed(this.buildEngine.bind(this));
  readonly compare = signal<HifiCompareMode>('split');
  readonly compareModes = COMPARE_MODES;
  readonly refPolicies = REF_POLICIES;
  readonly approvePolicies = APPROVE_POLICIES;
  readonly priorityKeys = PRIORITY_KEYS;
  readonly engines = STORYBOARD_ENGINES;
  readonly roleKeys = HIFI_ROLE_KEYS;

  meta(status: HifiDisplayStatus): HifiStatusMeta {
    return HIFI_STATUS[status];
  }

  busy(selection: HifiSelection): boolean {
    return isHifiActive(selection.row.state.status);
  }

  frameUrl(selection: HifiSelection): string {
    return this.hifi.imageUrl(selection.row.frame.path);
  }

  renderUrl(render: HifiRender): string {
    return this.hifi.imageUrl(render.path);
  }

  refUrl(slot: HifiRefSlot): string {
    return this.hifi.refUrl(slot);
  }

  deselect(): void {
    this.hifi.selectFrame(this.projectId(), null);
  }

  approve(selection: HifiSelection): void {
    this.hifi.approve(this.projectId(), selection.row.key);
  }

  regenerate(selection: HifiSelection): void {
    void this.hifi.regenerate(this.projectId(), selection.row.key);
  }

  useRender(selection: HifiSelection, no: number): void {
    this.hifi.useRender(this.projectId(), selection.row.key, no);
  }

  toggleCast(selection: HifiSelection, kbId: string): void {
    this.hifi.toggleCast(this.projectId(), selection.row.key, kbId, selection.row.cast);
  }

  resetCast(selection: HifiSelection): void {
    this.hifi.resetCast(this.projectId(), selection.row.key);
  }

  toggleRef(selection: HifiSelection, slot: HifiRefSlot): void {
    this.hifi.toggleRef(this.projectId(), selection.row.key, slot.key);
  }

  addRef(selection: HifiSelection, event: Event): void {
    const value = selectValue(event);
    if (value) {
      this.hifi.addExtra(this.projectId(), selection.row.key, value);
    }
    if (event.target instanceof HTMLSelectElement) {
      event.target.value = '';
    }
  }

  setEngine(event: Event): void {
    this.storyboards.setEngine(this.projectId(), selectValue(event) as StoryboardEngine);
  }

  setRefPolicy(refPolicy: HifiRefPolicy): void {
    this.hifi.updateSettings(this.projectId(), { refPolicy });
  }

  setApprovePolicy(approvePolicy: HifiApprovePolicy): void {
    this.hifi.updateSettings(this.projectId(), { approvePolicy });
  }

  toggleContinuity(ctx: HifiContext): void {
    this.hifi.updateSettings(this.projectId(), { continuity: !ctx.settings.continuity });
  }

  approveAll(): void {
    this.hifi.approveAll(this.projectId());
  }

  private buildContext(): HifiContext | null {
    return this.hifi.contextOf(this.projectId());
  }

  private buildEngine(): StoryboardEngine {
    return this.storyboards.boardOf(this.projectId())?.engine ?? 'flow';
  }
}
