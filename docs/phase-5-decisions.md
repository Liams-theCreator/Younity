# Decisions requested before release

These recommendations are pending. They do not authorize production policy or external integrations.

## Security and product · session lifetime

**Current behavior.** A signed session lasts 1,800 seconds by default. The warning appears at 30 seconds remaining. A user may renew ten times. Each successful request starts a fresh interval and invalidates the prior generation. With the same configuration throughout, the upper bound is 11 × 30 minutes, or 5 hours 30 minutes from login. Early renewal discards the unused part of the old interval. This is a per-chain bound. There is no separate absolute clock across sign-ins or configuration changes.

**Decision requested.** Approve the maximum chain lifetime and decide whether reactivation should require a new login. Suspension currently blocks access while suspended. A still-valid session can work after reactivation. An active stolen cookie could be renewed before revocation. Rotation, explicit logout and password reset contain replay but cannot prove that the person pressing Extend is the original user.

**Recommendation.** Retain the 30-minute interval and ten explicit renewals if the cumulative limit is acceptable. Require a fresh login following security-related suspension. That change needs a separate policy and implementation review. If a shorter absolute limit is mandatory, design an accessible alternative before changing the count or shortening the response window. Test against [WCAG timing adjustment](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html).

## Product and privacy · organizer recovery

**Current behavior.** A pending edit belongs to one tab, user and event, or the tab's single new-event form. Expiry moves the snapshot into memory for at most 15 minutes of eligibility. Deadline checks prevent late restoration even if the browser delays timer cleanup. Explicit logout and detected account switches clear it. Same-owner sign-in requires access to the saved event. Interrupted saves and changed versions require review. The snapshot does not include credentials. References are released on cleanup without a guarantee of immediate physical memory erasure.

**Decision requested.** Approve the recovery duration and shared-device behavior. Closing, refreshing, ordinary navigation away, delayed reauthentication, deleting the event or losing authorization can lose edits. Unapplied schedule changes and unfinished file transfers are outside recovery.

**Recommendation.** Keep 15 minutes as a provisional upper bound, disclose the limitations to organizers and require explicit saving. A shorter window reduces shared-device exposure at the cost of more lost edits. If cross-device recovery becomes necessary, evaluate authenticated server-side drafts with deletion and retention controls separately. Do not place draft bodies or credentials in persistent browser storage.

## Product and communications · unavailable footer controls

**Current behavior.** Subscribe prevents submission. Instagram, X and LinkedIn have no approved destinations in the repository.

**Decision requested.** Either authorize hiding those controls pending availability or supply each verified official profile URL and approve a mailing list owner, endpoint, consent notice, confirmation and unsubscribe flows, retention and abuse controls, duplicate handling and accessible outcomes.

**Recommendation.** Hide unavailable actions once authorized. For an approved subscription integration, retain input on temporary failure, announce the error, allow a deliberate retry and show success only after confirmation. If a social destination is unavailable, omit it or present clearly labelled unavailable text. Do not guess URLs, collect addresses without a provider or claim success for an inert control.
