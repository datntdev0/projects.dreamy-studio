import { Directive, effect, ElementRef, inject, input, output } from '@angular/core';

@Directive({
  selector: '[appScriptingEditorText]',
  host: {
    contenteditable: 'plaintext-only',
    '(input)': 'emitText()',
  },
})
export class ScriptingEditorText {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly value = input.required<string>({ alias: 'appScriptingEditorText' });
  readonly edited = output<string>();

  constructor() {
    effect(this.syncText.bind(this));
  }

  emitText(): void {
    this.edited.emit(this.element.textContent);
  }

  private syncText(): void {
    const text = this.value();
    if (this.element.textContent !== text) {
      this.element.textContent = text;
    }
  }
}
