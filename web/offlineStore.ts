export const stash = "leaflow.saved.";
export type Snapshot = { id: string; title: string; body: string };
export function snapshots(): Snapshot[] {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(stash))
    .map((k) => JSON.parse(localStorage.getItem(k)!));
}
export function clearSaved() {
  for (const k of Object.keys(localStorage))
    if (k.startsWith(stash)) localStorage.removeItem(k);
}
export function removeSaved(id: string) {
  localStorage.removeItem(stash + id);
}
