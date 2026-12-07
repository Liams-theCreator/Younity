# Student avatars, friends, and presence

Run `./run.sh` from the repository root, or rebuild both application images with Docker Compose. The API startup applies the student avatar and friendship migration. Use two active, email-verified student accounts that have completed discovery onboarding.

## Two-session demo

1. Open Younity in two independent browser profiles and sign in to a different student account in each. Open **Edit profile** from the account menu.
2. Choose a PNG or JPEG under 2 MB. Check the avatar preview and save confirmation. Try uploading a renamed text file. The saved avatar stays in place. Remove the avatar to restore the default.
3. Open **Friends** from the account menu, then search for the other student by name, then send a request. The recipient sees it under **Incoming requests**. Accept it. Both users should appear as friends in the other session.
4. Open a second tab for one student. Close the first. The friend stays **Online**. Close the last tab and wait about eight seconds. The friend becomes **Offline**. Reopen the profile or sign in again to see **Online** return.
5. Use **Sign out** to disconnect that tab. Other authenticated connections for the same student can still keep them online.

## Data and access rules

- Avatars are private to their owner and accepted friends. The server validates the MIME type, size, and file signature. Avatar data lives in a single database row keyed by student ID. Replacement writes the reference version and bytes atomically, and removal deletes that row.
- Search returns at most 20 active, verified students with profiles. It shows names and omits email and avatar data. Pending requests are visible to the two participants. Only the recipient can accept. Crossed requests have one winner; the other request gets HTTP 409 and the original recipient can accept the existing request.
- The authenticated SSE endpoint emits snapshots every two seconds and rechecks student eligibility. It sends presence only for accepted, eligible friends. An active connection counts per tab, and the last disconnect has a six-second grace period. The browser shows **Status unavailable** while the stream is down or its last update is stale.
- Presence is held in one API process. #43’s gateway was unavailable on the integration base. A future gateway can reuse the connection-counting service and the same friendship eligibility query. Multi-instance deployment needs shared presence state.
