export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function labelledField(
  labelText: string,
  control: HTMLElement,
  hint?: string,
): HTMLLabelElement {
  const label = element("label", "v2-field");
  label.append(element("span", "v2-field__label", labelText), control);
  if (hint) label.append(element("span", "v2-field__hint", hint));
  return label;
}

export function nullableNumber(input: HTMLInputElement): number | null {
  if (!input.value.trim()) return null;
  const parsed = Number(input.value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function downloadLocalBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function jsonBlob(value: unknown): Blob {
  return new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" });
}
