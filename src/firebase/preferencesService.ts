import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  SavedComparisonPreset,
  StatScope,
  UserPreferencesState,
} from '../types/nba';
import {
  sanitizeComparisonName,
  sanitizeDisplayName,
  sanitizeFavoritePlayerIds,
  sanitizeId,
} from '../utils/nbaAnalytics';

const LOCAL_PREFS_KEY = 'courtline_prefs_v1';
const LOCAL_COMPARISONS_KEY = 'courtline_comparisons_v1';

export const DEFAULT_PREFERENCES: UserPreferencesState = {
  theme: 'dark',
  defaultStatScope: 'season',
  favoriteTeam: 'DEN',
  favoritePlayerIds: ['nikola-jokic', 'shai-gilgeous-alexander', 'victor-wembanyama'],
  notifyCloseGames: true,
  notifyOvertime: true,
  notifyTripleDoubles: true,
  notifyFortyPointGames: true,
  notifyCareerMilestones: true,
  notifyWatchlistOnly: false,
};

export const DEFAULT_SAVED_COMPARISONS: SavedComparisonPreset[] = [
  {
    id: 'mvp-frontrunners',
    name: 'MVP Frontrunners',
    playerIds: ['nikola-jokic', 'shai-gilgeous-alexander', 'giannis-antetokounmpo'],
    statScope: 'season',
    updatedAt: 'Today',
  },
  {
    id: 'elite-floor-generals',
    name: 'Elite Floor Generals',
    playerIds: ['luka-doncic', 'jalen-brunson', 'tyrese-haliburton'],
    statScope: 'season',
    updatedAt: 'Yesterday',
  },
];

// Firestore rules only allow new comparison docs in slots c0..c19, which caps each user at 20.
export const MAX_CLOUD_COMPARISONS = 20;
const SLOT_ID = /^c([0-9]|1[0-9])$/;
const DEFAULT_COMPARISON_IDS = new Set(DEFAULT_SAVED_COMPARISONS.map((c) => c.id));

export function isSlotId(id: string): boolean {
  return SLOT_ID.test(id);
}

export function isDefaultComparisonId(id: string): boolean {
  return DEFAULT_COMPARISON_IDS.has(id);
}

/** First unused slot id (c0..c19), or null when all 20 are taken. */
export function pickFreeSlotId(usedIds: Iterable<string>): string | null {
  const used = new Set(usedIds);
  for (let i = 0; i < MAX_CLOUD_COMPARISONS; i += 1) {
    const id = `c${i}`;
    if (!used.has(id)) return id;
  }
  return null;
}

// Per-account sync bookkeeping so failed writes are retried instead of silently lost.
const comparisonsDirtyKey = (uid: string) => `courtline_comparisons_dirty_${uid}`;
const comparisonsSyncedKey = (uid: string) => `courtline_comparisons_synced_${uid}`;

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // Ignore storage errors in private browsing
  }
}

/** Call when a cloud write for comparisons failed; the next sign-in will push local state up. */
export function markComparisonsDirty(uid: string): void {
  writeFlag(comparisonsDirtyKey(uid), true);
}

export function isComparisonsDirty(uid: string): boolean {
  return readFlag(comparisonsDirtyKey(uid));
}

/** Forget a failed write. Used on sign-out once local data is wiped, so an empty local list can never
 * "win" on the next sign-in and delete the account's cloud comparisons. */
export function clearComparisonsDirty(uid: string): void {
  writeFlag(comparisonsDirtyKey(uid), false);
}

// The account the local copy of preferences and comparisons belongs to. Local data is shared by everyone
// using this browser, so without this the next person to sign in would get (and upload) the last one's data.
const LOCAL_OWNER_KEY = 'courtline_local_owner_v1';

export function getLocalDataOwner(): string | null {
  try {
    return localStorage.getItem(LOCAL_OWNER_KEY);
  } catch {
    return null;
  }
}

export function setLocalDataOwner(uid: string | null): void {
  try {
    if (uid) localStorage.setItem(LOCAL_OWNER_KEY, uid);
    else localStorage.removeItem(LOCAL_OWNER_KEY);
  } catch {
    // Ignore storage errors in private browsing
  }
}

/** Remove this browser's local preferences and comparisons (on sign-out). */
export function clearLocalUserData(): void {
  try {
    localStorage.removeItem(LOCAL_PREFS_KEY);
    localStorage.removeItem(LOCAL_COMPARISONS_KEY);
    // Left behind by versions that had an Alerts tab
    localStorage.removeItem('courtline_alerts_v1');
  } catch {
    // Ignore storage errors in private browsing
  }
}

export function loadLocalPreferences(): UserPreferencesState {
  try {
    const raw = localStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferencesState>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      favoritePlayerIds: sanitizeFavoritePlayerIds(parsed.favoritePlayerIds ?? DEFAULT_PREFERENCES.favoritePlayerIds),
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function saveLocalPreferences(prefs: UserPreferencesState): void {
  try {
    localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function loadLocalComparisons(): SavedComparisonPreset[] {
  try {
    const raw = localStorage.getItem(LOCAL_COMPARISONS_KEY);
    if (!raw) return DEFAULT_SAVED_COMPARISONS;
    const parsed = JSON.parse(raw) as SavedComparisonPreset[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_SAVED_COMPARISONS;
  } catch {
    return DEFAULT_SAVED_COMPARISONS;
  }
}

export function saveLocalComparisons(list: SavedComparisonPreset[]): void {
  try {
    localStorage.setItem(LOCAL_COMPARISONS_KEY, JSON.stringify(list.slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeTeamCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
}

function sanitizeScope(scope: StatScope): StatScope {
  if (scope === 'career' || scope === 'last20' || scope === 'last10' || scope === 'live') return scope;
  return 'season';
}

export async function loadCloudUserPreferences(user: User): Promise<UserPreferencesState | null> {
  const path = `users/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      theme: data.theme === 'light' ? 'light' : 'dark',
      defaultStatScope: sanitizeScope(data.defaultStatScope as StatScope),
      favoriteTeam: sanitizeTeamCode(String(data.favoriteTeam ?? '')),
      favoritePlayerIds: sanitizeFavoritePlayerIds(
        Array.isArray(data.favoritePlayerIds) ? (data.favoritePlayerIds as string[]) : []
      ),
      notifyCloseGames: Boolean(data.notifyCloseGames),
      notifyOvertime: Boolean(data.notifyOvertime),
      notifyTripleDoubles: Boolean(data.notifyTripleDoubles),
      notifyFortyPointGames: Boolean(data.notifyFortyPointGames),
      notifyCareerMilestones: Boolean(data.notifyCareerMilestones),
      notifyWatchlistOnly: Boolean(data.notifyWatchlistOnly),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncCloudUserPreferences(
  user: User,
  prefs: UserPreferencesState
): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const sanitized = {
    displayName: sanitizeDisplayName(user.displayName ?? 'Basketball Fan'),
    theme: prefs.theme === 'light' ? 'light' : 'dark',
    defaultStatScope: sanitizeScope(prefs.defaultStatScope),
    favoriteTeam: sanitizeTeamCode(prefs.favoriteTeam),
    favoritePlayerIds: sanitizeFavoritePlayerIds(prefs.favoritePlayerIds),
    notifyCloseGames: Boolean(prefs.notifyCloseGames),
    notifyOvertime: Boolean(prefs.notifyOvertime),
    notifyTripleDoubles: Boolean(prefs.notifyTripleDoubles),
    notifyFortyPointGames: Boolean(prefs.notifyFortyPointGames),
    notifyCareerMilestones: Boolean(prefs.notifyCareerMilestones),
    notifyWatchlistOnly: Boolean(prefs.notifyWatchlistOnly),
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        ...sanitized,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, sanitized);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudComparisons(user: User): Promise<SavedComparisonPreset[]> {
  const path = `users/${user.uid}/comparisons`;
  try {
    // The path already scopes this to the user (see firestore.rules), and a single-field
    // orderBy needs no composite index.
    const q = query(
      collection(db, 'users', user.uid, 'comparisons'),
      orderBy('updatedAt', 'desc'),
      limit(MAX_CLOUD_COMPARISONS)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name ?? 'Saved Comparison'),
        playerIds: Array.isArray(data.playerIds) ? (data.playerIds as string[]).slice(0, 4) : [],
        statScope: sanitizeScope(data.statScope as StatScope),
        updatedAt: 'Synced',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudComparison(
  user: User,
  preset: SavedComparisonPreset
): Promise<void> {
  const safeId = sanitizeId(preset.id);
  const path = `users/${user.uid}/comparisons/${safeId}`;
  const safePlayers = preset.playerIds.filter((id) => typeof id === 'string' && id.length > 0).slice(0, 4);
  if (safePlayers.length < 2) return;

  try {
    const ref = doc(db, 'users', user.uid, 'comparisons', safeId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: safeId,
        ownerId: user.uid,
        name: sanitizeComparisonName(preset.name),
        playerIds: safePlayers,
        statScope: sanitizeScope(preset.statScope),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: sanitizeComparisonName(preset.name),
        playerIds: safePlayers,
        statScope: sanitizeScope(preset.statScope),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudComparison(user: User, comparisonId: string): Promise<void> {
  const safeId = sanitizeId(comparisonId);
  const path = `users/${user.uid}/comparisons/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'comparisons', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sameComparison(a: SavedComparisonPreset, b: SavedComparisonPreset): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.statScope === b.statScope &&
    a.playerIds.length === b.playerIds.length &&
    a.playerIds.every((id, i) => id === b.playerIds[i])
  );
}

/**
 * Bring local and cloud comparisons into agreement on sign-in and return the list to display.
 *
 * - Normal case: the cloud is the source of truth, including when it is empty (so items deleted on
 *   another device do not come back).
 * - Local wins when an earlier cloud write failed (dirty flag): local state is pushed up and any
 *   cloud docs missing locally are removed.
 * - First sign-in on this device: cloud and local presets are merged, nothing is dropped.
 * Local presets with legacy ids are moved into free slots, since rules only allow c0..c19.
 * Throws on any cloud error, leaving the flags untouched so the next sign-in retries.
 */
export async function reconcileCloudComparisons(
  user: User,
  local: SavedComparisonPreset[]
): Promise<SavedComparisonPreset[]> {
  const cloud = await loadCloudComparisons(user);
  const dirty = readFlag(comparisonsDirtyKey(user.uid));
  const firstSync = !readFlag(comparisonsSyncedKey(user.uid));

  if (!dirty && !firstSync) return cloud;

  const localPresets = local.filter((c) => !isDefaultComparisonId(c.id) && c.playerIds.length >= 2);
  const base = dirty ? [] : cloud;
  const candidates = dirty
    ? localPresets
    : localPresets.filter((l) => !cloud.some((c) => sameComparison(c, l)));

  const reserved = new Set(base.map((c) => c.id));
  const toUpload: SavedComparisonPreset[] = [];
  for (const preset of candidates) {
    if (base.length + toUpload.length >= MAX_CLOUD_COMPARISONS) break;
    // Keep an existing slot id when it is free; otherwise take the next free slot.
    const id = isSlotId(preset.id) && !reserved.has(preset.id) ? preset.id : pickFreeSlotId(reserved);
    if (!id) break;
    reserved.add(id);
    toUpload.push({ ...preset, id });
  }

  for (const preset of toUpload) {
    await saveCloudComparison(user, preset);
  }
  if (dirty) {
    const keep = new Set(toUpload.map((p) => p.id));
    for (const stale of cloud) {
      if (!keep.has(stale.id)) await deleteCloudComparison(user, stale.id);
    }
  }

  writeFlag(comparisonsDirtyKey(user.uid), false);
  writeFlag(comparisonsSyncedKey(user.uid), true);
  return loadCloudComparisons(user);
}
