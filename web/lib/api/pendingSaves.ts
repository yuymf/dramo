// A project change remounts the workspace. Wait for the previous instance's
// write before reading that same resource, without blocking other documents.
const pending = new Map<string, Promise<unknown>>();

export function pendingSave(path: string) {
  return pending.get(path);
}

export function trackSave<T>(path: string, write: Promise<T>): Promise<T> {
  const tracked = write.finally(() => {
    if (pending.get(path) === tracked) pending.delete(path);
  });
  pending.set(path, tracked);
  return tracked;
}
