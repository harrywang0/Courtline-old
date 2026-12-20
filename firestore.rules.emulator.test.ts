/**
 * Runs firestore.rules in the Firestore emulator and checks real reads and writes against them, including
 * every "Dirty Dozen" attack in security_spec.md. (firestore.rules.test.ts only checks the rules file's text.)
 *
 * Run with: npm run test:rules   (needs Java; the emulator is downloaded on first run)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';

const PROJECT_ID = 'demo-courtline';
let env: RulesTestEnvironment;

function emulatorHost(): { host: string; port: number } {
  const raw = process.env.FIRESTORE_EMULATOR_HOST;
  assert.ok(raw, 'Start the emulator first: npm run test:rules');
  const [host, port] = raw.split(':');
  return { host, port: Number(port) };
}

/** A signed-in user's Firestore. `verified` sets the email_verified claim the rules require for writes. */
function dbAs(uid: string, verified = true): Firestore {
  return env.authenticatedContext(uid, { email_verified: verified }).firestore() as unknown as Firestore;
}

function prefs(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    uid,
    displayName: 'Test Fan',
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
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function comparison(uid: string, id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    ownerId: uid,
    name: 'MVP Race',
    playerIds: ['nikola-jokic', 'luka-doncic'],
    statScope: 'season',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

/** Creates /users/{uid} the way the app does, so subcollection tests have a parent. */
async function createProfile(uid: string) {
  await assertSucceeds(setDoc(doc(dbAs(uid), 'users', uid), prefs(uid)));
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), ...emulatorHost() },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
});

after(async () => {
  await env?.cleanup();
});

describe('users/{userId}', () => {
  it('lets a verified user create and read their own preferences', async () => {
    await createProfile('alice');
    await assertSucceeds(getDoc(doc(dbAs('alice'), 'users', 'alice')));
  });

  it('1. blocks reading another user’s preferences', async () => {
    await createProfile('victim');
    await assertFails(getDoc(doc(dbAs('attacker'), 'users', 'victim')));
  });

  it('blocks listing the users collection', async () => {
    await createProfile('alice');
    await assertFails(getDocs(collection(dbAs('alice'), 'users')));
  });

  it('2. blocks extra fields on create', async () => {
    await assertFails(setDoc(doc(dbAs('alice'), 'users', 'alice'), prefs('alice', { isAdmin: true })));
  });

  it('3. blocks writes from an unverified email', async () => {
    await assertFails(setDoc(doc(dbAs('alice', false), 'users', 'alice'), prefs('alice')));
  });

  it('blocks writing a profile under someone else’s id', async () => {
    await assertFails(setDoc(doc(dbAs('attacker'), 'users', 'victim'), prefs('victim')));
  });

  it('7. caps the watchlist at 30 players', async () => {
    await createProfile('alice');
    const ref = doc(dbAs('alice'), 'users', 'alice');
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `player-${i}`);
    await assertSucceeds(updateDoc(ref, { favoritePlayerIds: ids(30), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { favoritePlayerIds: ids(31), updatedAt: serverTimestamp() }));
  });

  it('rejects a non-string watchlist entry at any position', async () => {
    await createProfile('alice');
    const ref = doc(dbAs('alice'), 'users', 'alice');
    const list: unknown[] = Array.from({ length: 29 }, (_, i) => `player-${i}`);
    list.push(42);
    await assertFails(updateDoc(ref, { favoritePlayerIds: list, updatedAt: serverTimestamp() }));
  });

  it('9. blocks a backdated createdAt', async () => {
    const backdated = Timestamp.fromDate(new Date('2020-01-01T00:00:00Z'));
    await assertFails(setDoc(doc(dbAs('alice'), 'users', 'alice'), prefs('alice', { createdAt: backdated })));
  });

  it('11. blocks an unknown theme value', async () => {
    await createProfile('alice');
    await assertFails(
      updateDoc(doc(dbAs('alice'), 'users', 'alice'), { theme: 'neon-cyberpunk', updatedAt: serverTimestamp() })
    );
  });

  it('blocks changing createdAt or uid on update', async () => {
    await createProfile('alice');
    const ref = doc(dbAs('alice'), 'users', 'alice');
    await assertFails(updateDoc(ref, { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { uid: 'someone-else', updatedAt: serverTimestamp() }));
  });

  it('allows the app’s full preferences sync', async () => {
    await createProfile('alice');
    await assertSucceeds(
      updateDoc(doc(dbAs('alice'), 'users', 'alice'), {
        displayName: 'Alice',
        theme: 'light',
        defaultStatScope: 'last10',
        favoriteTeam: '',
        favoritePlayerIds: [],
        notifyCloseGames: false,
        notifyOvertime: false,
        notifyTripleDoubles: false,
        notifyFortyPointGames: false,
        notifyCareerMilestones: false,
        notifyWatchlistOnly: true,
        updatedAt: serverTimestamp(),
      })
    );
  });
});

describe('users/{userId}/comparisons/{comparisonId}', () => {
  it('lets the owner save, list and delete a comparison in a slot id', async () => {
    await createProfile('alice');
    const db = dbAs('alice');
    await assertSucceeds(setDoc(doc(db, 'users', 'alice', 'comparisons', 'c0'), comparison('alice', 'c0')));
    const listed = await assertSucceeds(getDocs(collection(db, 'users', 'alice', 'comparisons')));
    assert.equal(listed.size, 1);
    await assertSucceeds(deleteDoc(doc(db, 'users', 'alice', 'comparisons', 'c0')));
  });

  it('4. blocks an ownerId that isn’t the signed-in user', async () => {
    await createProfile('alice');
    await assertFails(
      setDoc(doc(dbAs('alice'), 'users', 'alice', 'comparisons', 'c1'), comparison('alice', 'c1', { ownerId: 'bob' }))
    );
  });

  it('5. blocks a comparison whose parent profile doesn’t exist', async () => {
    await assertFails(
      setDoc(doc(dbAs('nobody'), 'users', 'nobody', 'comparisons', 'c0'), comparison('nobody', 'c0'))
    );
  });

  it('6 and 13. only allows new comparisons in slots c0..c19', async () => {
    await createProfile('alice');
    const db = dbAs('alice');
    await assertSucceeds(setDoc(doc(db, 'users', 'alice', 'comparisons', 'c19'), comparison('alice', 'c19')));
    await assertFails(setDoc(doc(db, 'users', 'alice', 'comparisons', 'c20'), comparison('alice', 'c20')));
    await assertFails(setDoc(doc(db, 'users', 'alice', 'comparisons', 'cmp-1'), comparison('alice', 'cmp-1')));
    await assertFails(
      setDoc(doc(db, 'users', 'alice', 'comparisons', 'bad$id'), comparison('alice', 'bad$id'))
    );
  });

  it('8. blocks non-string player ids', async () => {
    await createProfile('alice');
    await assertFails(
      setDoc(
        doc(dbAs('alice'), 'users', 'alice', 'comparisons', 'c2'),
        comparison('alice', 'c2', { playerIds: [12345, true] })
      )
    );
  });

  it('requires 2 to 4 players', async () => {
    await createProfile('alice');
    const db = dbAs('alice');
    await assertFails(
      setDoc(doc(db, 'users', 'alice', 'comparisons', 'c3'), comparison('alice', 'c3', { playerIds: ['only-one'] }))
    );
    await assertFails(
      setDoc(
        doc(db, 'users', 'alice', 'comparisons', 'c3'),
        comparison('alice', 'c3', { playerIds: ['a', 'b', 'c', 'd', 'e'] })
      )
    );
  });

  it('10. blocks changing ownerId or createdAt on update, but allows a rename', async () => {
    await createProfile('alice');
    const db = dbAs('alice');
    const ref = doc(db, 'users', 'alice', 'comparisons', 'c4');
    await assertSucceeds(setDoc(ref, comparison('alice', 'c4')));
    await assertFails(updateDoc(ref, { ownerId: 'bob', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { name: 'Renamed', updatedAt: serverTimestamp() }));
  });

  it('12. blocks reading or listing another user’s comparisons', async () => {
    await createProfile('victim');
    await assertSucceeds(
      setDoc(doc(dbAs('victim'), 'users', 'victim', 'comparisons', 'c0'), comparison('victim', 'c0'))
    );
    const attacker = dbAs('attacker');
    await assertFails(getDocs(collection(attacker, 'users', 'victim', 'comparisons')));
    await assertFails(getDoc(doc(attacker, 'users', 'victim', 'comparisons', 'c0')));
    await assertFails(deleteDoc(doc(attacker, 'users', 'victim', 'comparisons', 'c0')));
  });
});
