import { clear } from 'idb-keyval';

type Keys = Pick<Storage, 'length' | 'key' | 'removeItem'>;

/**
 * "Delete everything": every key TrustShell keeps in this browser. Agents, run history, the key vault,
 * founder notes and skill links live in IndexedDB (idb-keyval's one store); the rest is under
 * `trustshell…` names in local and session storage. Nothing on the engine is touched.
 * false = something could not be cleared, and the page must say so.
 */
export async function wipeBrowser(stores: ReadonlyArray<Keys | null | undefined>, clearDb: () => Promise<void> = () => clear()): Promise<boolean> {
  let ok = true;
  for (const s of stores) {
    try {
      if (!s) { ok = false; continue; }
      const mine = Array.from({ length: s.length }, (_, i) => s.key(i)).filter((k): k is string => !!k && k.startsWith('trustshell'));
      for (const k of mine) s.removeItem(k);
    } catch { ok = false; }
  }
  try { await clearDb(); } catch { ok = false; }
  return ok;
}
