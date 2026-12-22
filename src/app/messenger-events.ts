export function dispatchMessengerEvent<T>(
  target: HTMLElement,
  type: string,
  detail: T,
): boolean {
  const view = target.ownerDocument.defaultView;
  if (!view) {
    throw new Error("Messenger events require a browsing context.");
  }
  return target.dispatchEvent(
    new view.CustomEvent(type, { detail, bubbles: true, composed: true }),
  );
}
