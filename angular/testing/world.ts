import { TestBed } from '@angular/core/testing';
import { LanguageService } from '@shared/language/language.service';
import { ToastService } from '@shared/toast/toast.service';

import { FakeIpc, provideFakeIpc } from './fake-ipc';
import { supportPopovers } from './popover';

export interface TestWorld {
  ipc: FakeIpc;
  language: LanguageService;
  toasts: ToastService;
}

export function createTestWorld(ipc: FakeIpc): TestWorld {
  supportPopovers();
  TestBed.configureTestingModule({ providers: [provideFakeIpc(ipc)] });
  const language = TestBed.inject(LanguageService);
  language.setLanguage('en');
  return { ipc, language, toasts: TestBed.inject(ToastService) };
}
