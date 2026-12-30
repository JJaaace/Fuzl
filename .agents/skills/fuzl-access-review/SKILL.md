---
name: fuzl-access-review
description: Review Fuzl changes to authentication, membership, saved-data ownership or guest-link access.
---

# Fuzl access review

Use [Accounts](../../../docs/ACCOUNTS.md) for the affected access and database flows. Trace the request from the UI through server identity verification to each affected read, write and ownership filter.

Cover relevant denial and lifecycle cases such as expired sessions, cross-account IDs, sign-out/account switches, stale writes and late responses. For guest links, check scope, expiry, revocation and private-field exposure. Verify saved summaries and excerpts preserve intended fields, review state, unknowns and source provenance.

Use synthetic users and offline fixtures or the owned disposable database. Hosted checks use only authorized accounts and data. Keep private excerpts and credentials out of evidence. Report which boundaries were verified with mocks, disposable PostgreSQL or actual hosted observations, and identify remaining access gaps.
