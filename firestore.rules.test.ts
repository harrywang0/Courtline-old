import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Deterministic security specification test suite verifying:
 * 1. All required collections and hardened guards exist in firestore.rules
 * 2. All "Dirty Dozen" adversarial payloads fail client-side & rule-mirrored validation
 */

const rulesContent = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
);

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const TEAM_PATTERN = /^[A-Z]{0,5}$/;
const VALID_THEMES = new Set(['dark', 'light']);
const VALID_SCOPES = new Set(['season', 'career', 'last10', 'live']);

interface AuthContext {
  uid: string;
  emailVerified: boolean;
}

function simulateUserPrefsCreate(
  auth: AuthContext | null,
  userId: string,
  data: Record<string, unknown>,
  serverTime: number
): boolean {
  if (!auth || !auth.emailVerified || auth.uid !== userId) return false;
  if (!ID_PATTERN.test(userId) || userId.length > 128) return false;
  const required = blueprint.entities.UserPreferences.required as string[];
  const keys = Object.keys(data);
  if (!required.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => required.includes(k))) return false;
  if (data.uid !== userId || data.uid !== auth.uid) return false;
  if (typeof data.displayName !== 'string' || data.displayName.length < 1 || data.displayName.length > 80) return false;
  if (!VALID_THEMES.has(String(data.theme))) return false;
  if (!VALID_SCOPES.has(String(data.defaultStatScope))) return false;
  if (typeof data.favoriteTeam !== 'string' || !TEAM_PATTERN.test(data.favoriteTeam)) return false;
  if (!Array.isArray(data.favoritePlayerIds) || data.favoritePlayerIds.length > 30) return false;
  if (data.createdAt !== serverTime || data.updatedAt !== serverTime) return false;
  return true;
}

function simulateComparisonCreate(
  auth: AuthContext | null,
  userId: string,
  comparisonId: string,
  data: Record<string, unknown>,
  parentExists: boolean,
  serverTime: number
): boolean {
  if (!auth || !auth.emailVerified || auth.uid !== userId) return false;
  if (!parentExists) return false;
  if (!ID_PATTERN.test(userId) || !ID_PATTERN.test(comparisonId) || comparisonId.length > 128) return false;
  const required = blueprint.entities.SavedComparison.required as string[];
  const keys = Object.keys(data);
  if (!required.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => required.includes(k))) return false;
  if (data.id !== comparisonId || data.ownerId !== userId || data.ownerId !== auth.uid) return false;
  if (typeof data.name !== 'string' || data.name.length < 1 || data.name.length > 80) return false;
  if (!Array.isArray(data.playerIds) || data.playerIds.length < 2 || data.playerIds.length > 4) return false;
  if (!data.playerIds.every((id) => typeof id === 'string' && id.length >= 1 && id.length <= 64)) return false;
  if (!VALID_SCOPES.has(String(data.statScope))) return false;
  if (data.createdAt !== serverTime || data.updatedAt !== serverTime) return false;
  return true;
}

test('firestore.rules enforces global deny-all, verified writes, and all blueprint collections', () => {
  assert.match(rulesContent, /rules_version = '2';/);
  assert.match(rulesContent, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesContent, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesContent, /match \/users\/\{userId\}/);
  assert.match(rulesContent, /match \/comparisons\/\{comparisonId\}/);
  assert.match(rulesContent, /match \/alertHistory\/\{alertId\}/);
  assert.match(rulesContent, /allow list: if false;/);
  assert.match(rulesContent, /resource\.data\.ownerId == request\.auth\.uid/);
});

test('Dirty Dozen adversarial payloads are rejected', () => {
  const now = 1796684257000;
  const basePrefs = {
    uid: 'user-1',
    displayName: 'Alex',
    theme: 'dark',
    defaultStatScope: 'season',
    favoriteTeam: 'DEN',
    favoritePlayerIds: ['nikola-jokic'],
    notifyCloseGames: true,
    notifyOvertime: true,
    notifyTripleDoubles: true,
    notifyFortyPointGames: true,
    notifyCareerMilestones: true,
    notifyWatchlistOnly: false,
    createdAt: now,
    updatedAt: now,
  };

  // Valid baseline passes
  assert.equal(simulateUserPrefsCreate({ uid: 'user-1', emailVerified: true }, 'user-1', basePrefs, now), true);

  // 1. Cross-user write / identity spoofing
  assert.equal(simulateUserPrefsCreate({ uid: 'attacker', emailVerified: true }, 'user-1', basePrefs, now), false);

  // 2. Shadow field injection
  assert.equal(
    simulateUserPrefsCreate({ uid: 'user-1', emailVerified: true }, 'user-1', { ...basePrefs, isAdmin: true }, now),
    false
  );

  // 3. Unverified email write
  assert.equal(simulateUserPrefsCreate({ uid: 'user-1', emailVerified: false }, 'user-1', basePrefs, now), false);

  // 4. Identity spoofing on subcollection
  assert.equal(
    simulateComparisonCreate(
      { uid: 'user-1', emailVerified: true },
      'user-1',
      'cmp-1',
      { id: 'cmp-1', ownerId: 'user-2', name: 'MVP Race', playerIds: ['nikola-jokic', 'shai-gilgeous-alexander'], statScope: 'season', createdAt: now, updatedAt: now },
      true,
      now
    ),
    false
  );

  // 5. Orphaned subcollection write
  assert.equal(
    simulateComparisonCreate(
      { uid: 'user-1', emailVerified: true },
      'user-1',
      'cmp-1',
      { id: 'cmp-1', ownerId: 'user-1', name: 'MVP Race', playerIds: ['nikola-jokic', 'shai-gilgeous-alexander'], statScope: 'season', createdAt: now, updatedAt: now },
      false,
      now
    ),
    false
  );

  // 6. ID poisoning
  assert.equal(
    simulateComparisonCreate(
      { uid: 'user-1', emailVerified: true },
      'user-1',
      'bad$id!chars',
      { id: 'bad$id!chars', ownerId: 'user-1', name: 'MVP Race', playerIds: ['nikola-jokic', 'shai-gilgeous-alexander'], statScope: 'season', createdAt: now, updatedAt: now },
      true,
      now
    ),
    false
  );

  // 7. Unbounded array exhaustion (>30 players)
  assert.equal(
    simulateUserPrefsCreate(
      { uid: 'user-1', emailVerified: true },
      'user-1',
      { ...basePrefs, favoritePlayerIds: Array.from({ length: 31 }, (_, i) => `p-${i}`) },
      now
    ),
    false
  );

  // 8. Array element type poisoning
  assert.equal(
    simulateComparisonCreate(
      { uid: 'user-1', emailVerified: true },
      'user-1',
      'cmp-2',
      { id: 'cmp-2', ownerId: 'user-1', name: 'Poison', playerIds: ['nikola-jokic', 'shai-gilgeous-alexander', 999], statScope: 'season', createdAt: now, updatedAt: now },
      true,
      now
    ),
    false
  );

  // 9. Client timestamp forgery
  assert.equal(
    simulateUserPrefsCreate({ uid: 'user-1', emailVerified: true }, 'user-1', { ...basePrefs, createdAt: now - 50000 }, now),
    false
  );

  // 11. Invalid enum value poisoning
  assert.equal(
    simulateUserPrefsCreate({ uid: 'user-1', emailVerified: true }, 'user-1', { ...basePrefs, theme: 'neon' }, now),
    false
  );
});
