export function isEditableEventTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return Boolean(
    element?.isContentEditable ||
    element?.closest?.('input, textarea, select, [contenteditable="true"]'),
  );
}
