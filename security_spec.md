# Courtline Firestore Security Specification

## 1. Data Invariants

1. **Strict Owner Isolation**: Every document under `/users/{userId}` and `/users/{userId}/comparisons/{comparisonId}` is readable and writable exclusively by the verified authenticated user whose `request.auth.uid == userId`.
2. **Master Gate Parent Check**: Subcollection records (`comparisons`) cannot be created or accessed unless the parent `/users/{userId}` document exists and belongs to `request.auth.uid`.
3. **No PII Stored in Firestore**: Email, phone, and address are never written to Firestore documents; authentication profile identity remains strictly in Firebase Auth.
4. **Verified Identity**: All write operations require `request.auth.token.email_verified == true`.
5. **Strict Schema & Bounds**: Every string field has explicit min/max length bounds and regex guards on IDs (`^[a-zA-Z0-9_\-]+$`). Bounded arrays enforce `.size() <= 30` with **every** element validated as a 1-64 char string (`favoritePlayerIds`, unrolled because rules have no loops) and `2 <= .size() <= 4` (`playerIds`).
6. **Temporal & Immutability Integrity**: `createdAt` must equal `request.time` on creation and never change on update. `updatedAt` must equal `request.time` on creation and update. `uid`, `id`, and `ownerId` are immutable.
7. **Restricted Partial Updates**: Every `allow update` validates the full incoming entity via `isValid[Entity](incoming())` and restricts changed keys with a single `incoming().diff(existing()).affectedKeys().hasOnly([...editable fields])`. Checks are kept cheap because rules stop at 1,000 evaluated expressions (a full 30-player watchlist used to exceed it).
8. **Verified by the emulator**: `npm run test:rules` runs every payload below against the real rules in the Firestore emulator (needs Java 25+).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Cross-User Read (`GET /users/victim-uid`)**: Authenticated as `attacker-uid`, attempts to read another user's preferences.
2. **Shadow Field Injection on Create (`POST /users/user-1`)**: Includes valid fields plus `"isAdmin": true` ghost field.
3. **Unverified Email Write (`POST /users/user-1`)**: `request.auth.token.email_verified == false` attempts to create preferences.
4. **Identity Spoofing on Subcollection (`POST /users/user-1/comparisons/cmp-1`)**: Authenticated as `user-1`, sets `ownerId: "user-2"`.
5. **Orphaned Subcollection Write (`POST /users/user-no-profile/comparisons/cmp-1`)**: Parent `/users/user-no-profile` document does not exist.
6. **ID Poisoning (`POST /users/user-1/comparisons/bad$id!with*invalid#chars`)**: Document ID violates `^[a-zA-Z0-9_\-]+$` or exceeds 128 chars.
7. **Unbounded Array Exhaustion (`PATCH /users/user-1`)**: Sends `favoritePlayerIds` array with 31 entries (exceeds max 30).
8. **Array Element Type Poisoning (`POST /users/user-1/comparisons/cmp-2`)**: Sends `playerIds: [12345, true]` instead of strings.
9. **Client Timestamp Forgery (`POST /users/user-1`)**: Sets `createdAt` to a backdated client timestamp instead of `request.time`.
10. **Immutable Field Mutation (`PATCH /users/user-1/comparisons/cmp-1`)**: Attempts to alter `ownerId` or `createdAt` during an update.
11. **Invalid Enum Value Poisoning (`PATCH /users/user-1`)**: Sets `theme: "neon-cyberpunk"` outside `["dark", "light"]`.
12. **Blanket List Query Scraping (`LIST /users/victim-uid/comparisons`)**: Authenticated as `attacker-uid`, attempts to list another user's comparisons.
13. **Per-User Cap (Slot IDs)**: New comparison docs may only be created with ids `c0`..`c19`, so a user can never hold more than 20. Updates and deletes accept any valid id so older docs stay manageable.
