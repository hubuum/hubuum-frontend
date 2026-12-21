# Compatibility

Hubuum Frontend and Hubuum Server are versioned independently. Deployments
should pin both components to explicit versions.

| Frontend | Supported Hubuum Server | CI contract target |
| --- | --- | --- |
| `main` (unreleased) | `v0.0.25` | `ghcr.io/hubuum/hubuum-server:v0.0.25` |
| `v0.0.27` | `v0.0.25` | `ghcr.io/hubuum/hubuum-server:v0.0.25` |
| `v0.0.26` | `v0.0.25` | `ghcr.io/hubuum/hubuum-server:v0.0.25` |
| `v0.0.25` | `v0.0.22` | `ghcr.io/hubuum/hubuum-server:v0.0.22` |
| `v0.0.24` | `v0.0.21` | `ghcr.io/hubuum/hubuum-server:v0.0.21` |
| `v0.0.23` | `v0.0.20` | `ghcr.io/hubuum/hubuum-server:v0.0.20` |
| `v0.0.22` | `v0.0.20` | `ghcr.io/hubuum/hubuum-server:v0.0.20` |
| `v0.0.21` | `v0.0.19` | `ghcr.io/hubuum/hubuum-server:v0.0.19` |
| `v0.0.20` | `v0.0.19` | `ghcr.io/hubuum/hubuum-server:v0.0.19` |
| `v0.0.19` | `v0.0.18` | `ghcr.io/hubuum/hubuum-server:v0.0.18` |
| `v0.0.18` | `v0.0.16` | `ghcr.io/hubuum/hubuum-server:v0.0.16` |
| `v0.0.17` | `v0.0.16` | `ghcr.io/hubuum/hubuum-server:v0.0.16` |
| `v0.0.16` | `v0.0.15` | `ghcr.io/hubuum/hubuum-server:v0.0.15` |
| `v0.0.15` | `v0.0.14` | `ghcr.io/hubuum/hubuum-server:v0.0.14` |
| `v0.0.14` | `v0.0.13` | `ghcr.io/hubuum/hubuum-server:v0.0.13` |
| `v0.0.13` | `v0.0.9` | `ghcr.io/hubuum/hubuum-server:v0.0.9` |
| `v0.0.12` | `v0.0.9` | `ghcr.io/hubuum/hubuum-server:v0.0.9` |
| `v0.0.11` | `v0.0.9` | `ghcr.io/hubuum/hubuum-server:v0.0.9` |
| `v0.0.10` | `v0.0.5` | `ghcr.io/hubuum/hubuum-server:v0.0.5` |
| `v0.0.9` | `v0.0.5` | `ghcr.io/hubuum/hubuum-server:v0.0.5` |
| `v0.0.8` | `v0.0.5` | `ghcr.io/hubuum/hubuum-server:v0.0.5` |
| `v0.0.7` | `v0.0.5` | `ghcr.io/hubuum/hubuum-server:v0.0.5` |
| `v0.0.6` | `v0.0.5` | `ghcr.io/hubuum/hubuum-server:v0.0.5` |
| `v0.0.5` | `v0.0.4` | `ghcr.io/hubuum/hubuum-server:v0.0.4` |
| `v0.0.4` | `v0.0.3` | `ghcr.io/hubuum/hubuum-server:v0.0.3` |
| `v0.0.3` | `v0.0.2` | `ghcr.io/hubuum/hubuum-server:v0.0.2` |
| `v0.0.2` | `v0.0.2` | `ghcr.io/hubuum/hubuum-server:v0.0.2` |
| `v0.0.1` | `v0.0.1` | `ghcr.io/hubuum/hubuum-server:v0.0.1` |

Required checks use the immutable image for the selected compatibility target.
For Frontend v0.0.26, v0.0.27 and `main`, it is
`ghcr.io/hubuum/hubuum-server:v0.0.25@sha256:914bb2feb7b3dbcb29d611b65e42c0f56e5b9a576b1f05ffe63c6d8d185d7888`.

For released Frontend v0.0.25, it is
`ghcr.io/hubuum/hubuum-server:v0.0.22@sha256:71ff4090eac071f23ae59f7265dc07165939d42771a73d1d291defa023b4964b`.

For Frontend v0.0.24, it is
`ghcr.io/hubuum/hubuum-server:v0.0.21@sha256:a5e1ad7a17281eefb4c1ed4da172a80bf815840f78bde6390d1e42bb2d51e0b6`.

For Frontend v0.0.22 and v0.0.23, it is
`ghcr.io/hubuum/hubuum-server:v0.0.20@sha256:eaf59f8a4b4793030a78bc1637a8e2b9fad2f810b8621ff9a874dca534b9a23a`.

For Frontend v0.0.20/v0.0.21 and Server v0.0.19, it is
`ghcr.io/hubuum/hubuum-server@sha256:6fbe91693356b8885e6b1115cea4417dbf80747ba4af3eb0a15b855ffff47225`.
Scheduled tests against server `main` do not change a release's declared target.
Browser connection setup checks this declared target before saving a backend.
Unverified versions and known compatibility problems require explicit
confirmation; patched installations can be selected despite their reported
version. This escape hatch does not expand the supported release matrix.
Update `SUPPORTED_SERVER_VERSION` in `src/lib/backend-setup.ts` when advancing
the supported release; its test checks alignment with the bundled OpenAPI file.
Existing environment-configured deployments retain their current behavior.

## Authentication project transport

The original authentication tests used the server source and immutable
images in [the source ledger](authentication-project-source.json). Its clean
production transport matrix passed 102 checks across local accounts, verified
LDAPS, real Keycloak ID-token/UserInfo and synthetic OAuth. The
[sanitized qualification ledger](assets/authentication-qualification.json)
records the source, compiled server, fixture and report hashes and exact checks.

Frontend v0.0.27 targets Server v0.0.25, whose published contract includes
browser sign-in and approvals, security candidates and recovery, OIDC ML-DSA
signatures, and opt-in delegated Keycloak access. The released Frontend v0.0.25
target remains v0.0.22; this change does not rewrite its compatibility history.

The v0.0.25 backend contract is pinned in CI; its full 110-check regression
passes against the immutable image above. These checks qualify the backend
contract, not the browser UI. Register the exact BFF return target and retain
verified TLS before enabling browser interactions; see
[session security](session-security.md#project-6-browser-authentication).

## Interactive session upgrade

Frontend v0.0.22 requires the versioned login and rotating-refresh
contract from [server #483](https://github.com/hubuum/hubuum/pull/483).
The released Server v0.0.19 image does not provide this contract. Apply the server
migration and role grants with older API and worker replicas stopped, then start
matching binaries and upgrade the frontend. Clear existing BFF session records and sign in again. PATs and service credentials remain valid;
interactive sign-out does not revoke them. See [session security](session-security.md).

The new server also emits backup format 10. Upgrade restore executors with the
server, and retain a pre-upgrade backup and matching binaries for rollback.

## Advanced search capabilities

The builder uses version 1 of `POST /api/v1/search`, available in the supported
Server v0.0.20 contract. Its explicit target/field/operator matrix and limits are
documented in the [server search reference](https://github.com/hubuum/hubuum/blob/main/docs/search_api.md).
Unknown targets, predicates, bookmark versions and server errors never cause
an unfiltered fallback. The regular `GET /api/v1/search` page stays available.

Related-resource inspection requires the optional `POST /api/v1/search/hydrate`
capability included in Server v0.0.20. It is requested lazily through the
BFF, independently of root search. Its version 1 body has `root_class_id`,
`root_object_id`, an exact `class: { id }`, `depth` (1–10), and `limit` (1–50
visible paths). The response has the same bounds and root ID, `target_class_id`,
deduplicated `objects` and `relations`, `paths` containing `object_ids` and
`relation_ids`, and an explicit `truncated` flag. No hydration cursor exists.
The companion server implementation is [hubuum/hubuum#468](https://github.com/hubuum/hubuum/pull/468).

The scope is all visible related endpoints in that class/depth, not objects
satisfying a selected search predicate. Every path vertex and edge is authorized
by the server. Class/collection names are fetched separately through their
authorized endpoints and cached by ID. The frontend checks response identity,
path integrity and bounds, and binds in-memory inspection state to the executed
query, root page and object. It never fetches every result's relations eagerly.

On `404`/`405`, inspection reports that hydration is unavailable on this server;
the root result table remains usable. Other validation, authorization, work-limit
and changed-resource errors remain visible and require explicit retry. There is
no fallback to unbounded legacy relation endpoints. Root sorting, pagination and
totals use the original structured request with no hydration property.

See the [advanced-search guide](advanced-search.md) for grouping and Oslo-site
examples. Hydration is included in the declared Server v0.0.20 baseline.

## Released contract

Frontend v0.0.27 bundles the 291-operation, 485-schema OpenAPI contract
from Server v0.0.25. Administrator runtime forms discover field types, labels,
help, units, limits, and enum explanations from the server. Partial edits carry
the loaded revision, preserve unedited fields, and never retry a conflict
automatically. Unknown scalar fields remain usable; unsupported schemas remain read-only.
Specialized authentication workflows use separate controls. Historical contracts
remain in [compatibility history](compatibility-evidence.md).

## History integration in v0.0.23

Frontend v0.0.23 uses Server v0.0.20's `history/timeline` and scoped
`history/entries/{history_id}` endpoints. Timelines page metadata in both
directions; only selected and comparison snapshots fetch full documents.
Exact IDs distinguish deletion markers from final live versions, and timestamp
precision is preserved for bookmarks, date jumps, and context requests.

Historical relationships, class object populations, and shared computed values
load only when their panels are opened. Population and relationship results
cover authorized retained history, not a claim of historical completeness.
Computed values are historical recomputations, not recorded materializations;
personal historical fields are unsupported. Errors never fall back to live data.
Restore provenance and atomic schema restoration remain separate pending work.
See the [candidate verification evidence](compatibility-evidence.md#frontend-v0023-candidate)
for completed local checks and the remaining publication gates.

## Before upgrading

Upgrade to Server v0.0.25 before Frontend v0.0.26 or v0.0.27. Stop API and worker
replicas, back up the database and private configuration, and keep the
deployment encryption key. Apply the offline migrations and reconcile grants
before restarting matching binaries. Begin new interactions after the upgrade.
For rollback, restore the pre-upgrade snapshot and matching configuration.
See [server upgrade and recovery](https://hubuum.github.io/hubuum/v0.0.25/security_candidates/#upgrade-and-recovery).

Register the exact browser return address, check the public origin and keep
Valkey private. Server v0.0.25 supplies copyable definitions for runtime
providers only. Deployment-owned LDAP definitions cannot be duplicated on
this version.

Upgrades from before Frontend v0.0.22 also require the rotating-session migration,
clearing old BFF sessions, and signing in again. PATs and service credentials
remain independent. Pin both component releases in deployments.

Reverse proxies should use HTTP/1.1 for direct server connections. Collection
managers need `ManageEventSubscription` and `ReadAudit` for delegated webhook
setup; shared sinks also need direct collection grants. Follow the
[browser guide](user-guide.md) for credential prompts and recovery workflows.

## Verification evidence

[Detailed evidence and historical migrations](compatibility-evidence.md) retain tested
image identities, dates, suite results, and earlier compatibility limits.

## Server v0.0.19

See [server v0.0.19](compatibility-evidence.md#server-v0019) for the release contract
and verification evidence.

## Server v0.0.18

See [server v0.0.18](compatibility-evidence.md#server-v0018) in the historical evidence.

## Server v0.0.17

See [server v0.0.17](compatibility-evidence.md#server-v0017) in the historical evidence.

## Server v0.0.16

See [server v0.0.16](compatibility-evidence.md#server-v0016) in the historical evidence.

## Server v0.0.15

See [server v0.0.15](compatibility-evidence.md#server-v0015) in the historical evidence.

## Collection-owned event destinations

See [collection-owned event destinations](compatibility-evidence.md#collection-owned-event-destinations) in the historical evidence.

## Moved reference sections

<!-- markdownlint-disable MD033 -->

| Topic | Reference |
| --- | --- |
| <span id="upgrade-requirements"></span>Upgrade requirements | [Details](compatibility-evidence.md#upgrade-requirements) |
| <span id="credential-approvals"></span>Credential approvals | [Details](compatibility-evidence.md#credential-approvals) |
| <span id="upgrade-requirements_1"></span>Upgrade requirements | [Details](compatibility-evidence.md#upgrade-requirements_1) |
| <span id="task-cancellation-and-deadlines"></span>Task cancellation and deadlines | [Details](compatibility-evidence.md#task-cancellation-and-deadlines) |
| <span id="schemas-and-repair-reports"></span>Schemas and repair reports | [Details](compatibility-evidence.md#schemas-and-repair-reports) |

<!-- markdownlint-enable MD033 -->

## Workload lifecycle preview

The pinned v0.0.25 contract and generated client remain unchanged. The Tasks
page checks the signed-in user's lifecycle capabilities through the BFF.
A missing discovery endpoint leaves the existing task filters usable. Extended
filters require an explicit available response. Unsupported, disabled and
unauthorized responses disable those searches, including bookmarked ones.
Missing or unfamiliar capability values leave that feature unavailable.
Partial administrative limits do not disable an available task search. The
server still authorizes each task and artifact request. The frontend accepts
the shared `acknowledged` field without marking a task reviewed.

A saved UUID opens the matching visible task through the exact discovery
filter. For tasks with a UUID, cancellation, history, import results and
artifact reads require `task_identity_precondition` to be `available` from
the authenticated lifecycle endpoint. The BFF sends the UUID as
`X-Hubuum-Expected-Task-Identity`. Unsupported servers receive no guarded
operation. Numeric tasks without identities retain the pinned behavior.
Legacy task timestamps without an offset are interpreted as UTC.

The BFF requests identity encoding on export and backup output routes and
checks the advertised length and SHA-256 over the original bytes. Backups
require a digest. The pinned export endpoint can omit a digest, in which case
only transport and advertised length checks apply. Partial responses and
conflicting metadata fail. The BFF holds the last chunk until validation
finishes and propagates interruption. A browser save can still fail locally.

The lifecycle fixtures cover the [candidate task contract](https://github.com/hubuum/hubuum/blob/3118331db1c63eaa8853d5b2592f68875673dc6e/docs/task_api.md).
The download checks include format 12 bytes and matching digest headers.
Repeat discovery, admission, receipt and backup checks against the released
server before promotion.
