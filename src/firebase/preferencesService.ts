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
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  MilestoneAlert,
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
const LOCAL_ALERTS_KEY = 'courtline_alerts_v1';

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

export function loadLocalAlerts(fallback: MilestoneAlert[]): MilestoneAlert[] {
  try {
    const raw = localStorage.getItem(LOCAL_ALERTS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as MilestoneAlert[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function saveLocalAlerts(alerts: MilestoneAlert[]): void {
  try {
    localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(alerts.slice(0, 40)));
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
    displayName: sanitizeDisplayName(user.displayName ?? 'NBA Fan'),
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
    const q = query(
      collection(db, 'users', user.uid, 'comparisons'),
      where('ownerId', '==', user.uid),
      orderBy('updatedAt', 'desc'),
      limit(20)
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
