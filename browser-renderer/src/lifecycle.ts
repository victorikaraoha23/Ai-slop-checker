export interface ClosableBrowser {
  close(): Promise<unknown>;
}

/** Never publish a browser launched after its owning request was cancelled. */
export async function launchBrowserWithCancellation<T extends ClosableBrowser>(
  launch: () => Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) throw new Error('Renderer request was cancelled.');
  const browser = await launch();
  if (signal.aborted) {
    await browser.close().catch(() => undefined);
    throw new Error('Renderer request was cancelled.');
  }
  return browser;
}
