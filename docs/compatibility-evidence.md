# Compatibility evidence and history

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

Required pull-request and release checks use the immutable digest behind the
listed server tag. Frontend `v0.0.20` and `v0.0.21` target
Server `v0.0.19` at
`sha256:6fbe91693356b8885e6b1115cea4417dbf80747ba4af3eb0a15b855ffff47225`.
Frontend `v0.0.26`, `v0.0.27` and `main` target
`ghcr.io/hubuum/hubuum-server:v0.0.25@sha256:914bb2feb7b3dbcb29d611b65e42c0f56e5b9a576b1f05ffe63c6d8d185d7888`;
the 110-check live backend regression passes against this image.
Frontend `v0.0.19` targets
Server `v0.0.18` at
`sha256:5b54248f19171200dfa497174d385a48f90666a415cb31732797043d5e182fc4`.
Frontend `v0.0.17` and `v0.0.18` retain Server `v0.0.16` at
`sha256:37b3299edd845a0c2aa7772d7d68565233ac8c1802bc44be3fb4bbc6dfa8778e`.
Frontend `v0.0.16` retains its Server `v0.0.15` target at
`sha256:36af667dbc9e221a40448496d4a87e168c999d0834df4b69177345ff3d36e821`.
Frontend `v0.0.15` retains its Server `v0.0.14` target at
`sha256:6c1c8d7316a1f60a02e4505611a44e21030ba678b5b451f5b293a12f2bd87594`.
A separate scheduled workflow follows the moving backend `:main` image.

## Frontend v0.0.25

The release targets Server v0.0.22 and its 272-operation, 431-schema contract.
OpenAPI source revision: `242285411044459c3ac73563d9338905f3b4f377`.
OpenAPI SHA-256: `4981b76ff4e4a96392f9a59e41e3c2e86b1d4b3d7049911b7565c224ba7ca2b7`.
Immutable image: `ghcr.io/hubuum/hubuum-server:v0.0.22@sha256:71ff4090eac071f23ae59f7265dc07165939d42771a73d1d291defa023b4964b`.

On 2026-11-09, the canonical published-image checks passed all 216 authenticated
smoke cases without retries, all 43 full-session cases, all three live
credential/restore cases, and all 110 live API checks. Runtime settings coverage
includes server-provided field and enum help, a live pagination edit and ownership
restoration, future fields, stale-revision conflicts, accessible associations,
and narrow-screen layout with long read-only values and expanded effective JSON.

Local verification also passed 1,235 unit tests (six expected skips), 26 release
tooling tests, typechecking, production build, 29 public browser cases, and eight
unchanged visual baselines in the pinned Linux browser image. Lint passed with
153 existing warnings; changed runtime-setting files have none. The production
audit found no vulnerabilities, and the release dependency gate passed for
Node.js, application and development dependencies, Orval, pinned Actions, and
an empty Dependabot queue. Helm lint, rendering, and packaging passed.
The production v0.0.25 frontend image also passed non-root, read-only health
and version checks, Compose quickstart, authenticated BFF login/session/logout,
and three focused configuration/runtime browser checks against the published
server image. The exact merged commit's release-readiness workflow repeats
packaging and deployment checks before publication.

Upgrade the server and all workers first, apply the server migrations and role
grants with older writers stopped, and review template fuel and rendering
changes. Runtime edits require discovery and a loaded revision; unsupported
schemas and specialized authentication workflows remain read-only. See
[current upgrade requirements](compatibility.md#before-upgrading).

## Frontend v0.0.24

The release targets Server v0.0.21 and its 261-operation, 401-schema contract.
OpenAPI source revision: `19db1547936f9a3844544085243e6d64b8e318a0`.
OpenAPI SHA-256: `82d4ed17ab48ed45f7894739bbe3fe3ad2750462b394824b8b68da7ad6198a89`.
Immutable image: `ghcr.io/hubuum/hubuum-server:v0.0.21@sha256:a5e1ad7a17281eefb4c1ed4da172a80bf815840f78bde6390d1e42bb2d51e0b6`.
On 2026-10-26, the canonical published-image checks passed all 110 live API
checks, all 198 authenticated smoke cases without retries, all 41 full-session
cases, and all three live credential/restore cases. These cover bounded field
discovery, all three suggestion presets, review and explicit activation,
short-lived access tokens, and approved restore completion after session expiry.

Local verification also passed 1,213 unit tests, 99 tooling tests, lint,
typechecking, production build, bundle budgets, dependency freshness, production
audit, 29 public browser cases, and eight unchanged visual baselines. Helm
lint, rendering, and packaging passed. The production frontend image passed
non-root, read-only health checks and the discovery/template insertion workflow
against the reviewed server candidate, including restrictive public-asset
permissions. Docker packaging and the exact merged commit's release-readiness
workflow repeat the deployment and authenticated checks before publication.

Class pages expose bounded discovery, source filters, structured paths, and
sample limitations. Schema workspaces support three inference presets, retained
report links, readable findings, explicit proposal staging, whole-class impact,
and activation. Field pickers preserve literal property and array identity.
Desktop and 390-pixel mobile candidate reviews covered labels, wrapping, and
blocked reports; final release verification records the combined dependency set.

## Frontend v0.0.23 candidate

This is local verification of the release candidate on 2026-10-23, not evidence
of a published release. The supported Server v0.0.20 image and bundled OpenAPI
contract remain unchanged from v0.0.22 below.

The initial local results below used Next.js 16.4.2. Final release preparation
updates Next.js to 16.4.3 and the pinned Docker login action to 4.7.0; the release
pull request and exact merged commit must repeat the required checks against
that combined dependency set.

The combined dependency set passed 1,163 unit tests, followed by the four
Valkey integration tests, 86 tooling tests, and all 109 live backend contract
checks. The live checks now exercise lightweight timelines, scoped exact entries
including tombstones, historical relationships, object populations, and computed
values against the released server.

Browser verification covered all 276 cases across the full run, focused reruns,
and opt-in checks. Initial failures identified a shortcut-badge contrast bug and
stale test selectors or navigation expectations; all were corrected and rerun.
All 39 history scenarios and the dashboard checks passed on the final production
container, followed by the live computed-field workflow and full database restore.
The eight visual baselines passed without updates. Five-second access tokens
exercised rotation, and restore polling continued after session invalidation.

Lint, typechecking, production build, bundle budgets, dependency freshness,
production audit, container build, and Helm lint/render/package checks passed.
Lint still reports existing warnings; the production audit found no vulnerabilities.
The dependency gate found no open Dependabot updates or required exceptions.

Quickstart and authenticated release-stack smoke checks passed using temporary
Podman-compatible Compose copies. This host's Podman rejects Docker's tmpfs
`uid`/`gid` options, so only the disposable cache mount used mode `1777` in place
of ownership `1001:1001` and mode `0750`. Repository deployment files retain their
original hardening. Unmodified Docker Compose checks, native ARM64 packaging,
and the exact merged commit's CI and release-readiness gate remain required
before publication.

## Frontend v0.0.22

Frontend v0.0.22 targets the released Server v0.0.20 image:

```text
ghcr.io/hubuum/hubuum-server:v0.0.20@sha256:eaf59f8a4b4793030a78bc1637a8e2b9fad2f810b8621ff9a874dca534b9a23a
```

Both Linux architectures identify server commit
`3bede6e5b815585f3ac5372cc829734b2ae14a68`. The bundled OpenAPI document exactly
matches that release's 257-operation contract, with SHA-256
`7ad82a5d64f7c01966eb34b9b82009955c2d5d246206190d2210c6bdf03e8dbb`.
Search hydration and exact-name object history are included in this baseline.

On 2026-10-22, the published Linux AMD64 image passed all 109 live contract
checks. The production frontend passed all 41 authenticated browser tests,
followed by all three credential-approval and full-restore tests. The browser
fixture used five-second access tokens to exercise automatic rotation across
real access deadlines. Restore completion retained capability polling after
session invalidation.

The combined release dependency set also passed 1,112 unit tests (four skipped),
93 tooling tests, 29 public browser checks, and all eight visual comparisons in
the pinned Playwright container, without baseline changes. Typechecking, lint,
production dependency audit, production build and bundle budgets passed, as did
the production container build and Helm lint/render/package checks. Release CI
requires the hardened container and Compose smoke checks before merge.

**Breaking upgrade:** deploy matching server, frontend, worker, and restore
binaries during the offline server migration. Clear old BFF session records and
sign in again. Refresh credentials remain in Valkey-backed server-side sessions;
PATs are independent of interactive logout. Retain a pre-upgrade PostgreSQL
snapshot and matching binaries for rollback; new backups use format 10. See
[current upgrade requirements](compatibility.md#before-upgrading).

## Frontend v0.0.21

Frontend v0.0.21 retains the released Server v0.0.19 image above while adding
query usage, event and security administration, configuration history, streaming
search, and bounded graph workspaces. The combined feature tree passed 1,094
unit tests and 51 focused browser scenarios, including live workflows, delayed
focus restoration, and revision-conflict handling. GitHub CI checks the released
server contract and both authenticated browser suites.

The release dependency set includes Next.js 16.4.2, React 19.3.1, TanStack Query
5.104.4, Playwright 1.64.1, axe 4.14.0, Vitest 5.0.5, PostCSS 8.5.31, and Orval
8.43.0. Dependency freshness and the production audit pass without exceptions.
The release-readiness workflow repeats verification on the exact merged release
commit before tagging.

The optional search-hydration and exact-name-history capabilities use the
[pinned preview snapshot and source provenance](#optional-preview-snapshot).
The Backend main compatibility workflow must pass against that immutable image
on the final release commit, independently of the released baseline checks.

## Server v0.0.19

Frontend v0.0.20 targets the 240-operation contract from server commit
`59faad2641620e457d5b0d9d7e112ee395b151ff`. The generated client includes query
usage management and successful-login subject filters. Required live contract
checks cover this baseline, including the format-9 backup contract.

The published image's Linux AMD64 and ARM64 labels match that commit, and all
release tags resolve to the pinned digest above. On 2026-10-14, the released image
passed all 107 live contract checks. Runtime checks of both Rustls and OpenSSL
negotiated HTTP/1.1, returned healthy responses, and did not negotiate HTTP/2.
The complete authenticated browser suite passed all 40 tests, followed by three
credential-approval and full restore tests, without retries on Next.js 16.4.0.

Upgrade the server first. Replace blank principal names and upgrade strict event
readers before enabling successful-login events. Apply query usage migrations,
reconcile database role grants, and upgrade all API, worker, and restore processes
together. Formats 6–8 remain readable, but older servers cannot restore format 9
or read the new authentication event entry. Retain a pre-upgrade backup and
matching binaries for recovery, and follow earlier offline migration requirements
when upgrading across those releases.

Direct server connections use HTTP/1.1, including TLS. Native HTTP/2 is disabled
and the affected `h2` dependency is excluded. Reverse proxies can still offer
HTTP/2 to clients while connecting to the server over HTTP/1.1.

See the [server release notes](https://github.com/hubuum/hubuum/releases/tag/v0.0.19)
and [current upgrade requirements](compatibility.md#before-upgrading).

## Server v0.0.18

Frontend v0.0.19 targets the released 235-operation contract, including collection
sink discovery, owned-webhook CRUD, and direct administrator grants. The generated
client and required contract/browser suites use this same release. Delegated
collection setup and subscription editing run in the complete authenticated suite
without a separate feature opt-in.

The image was published from server commit
`35fcf6696d4d564e2d89534db0c5194c14129d9f`; its digest, native Linux AMD64
binary version, and OCI source/version labels were verified before testing.
On 2026-10-06, the released image passed all 107 live contract checks and
40 authenticated browser tests, followed by three credential-approval and full
restore tests. The complete browser run passed without retries on Next.js 16.4.0.

Upgrade the server first. Collection managers need `ManageEventSubscription` and
`ReadAudit`; shared destinations need direct collection grants. Saved destinations
and credentials remain write-only in collection discovery. Credential-bearing
webhooks and static headers require fixed destinations. Integrations belong to the
collection and survive their creator losing access; related-collection deliveries
omit snapshots, and revocation is enforced before dispatch.

Backups use format 8, preserving collection sink ownership and grants. Formats 6
and 7 remain accepted, but older servers cannot restore format 8. Stop all API,
worker, and restore-executor writers, take a PostgreSQL snapshot, apply
`2026-10-05-000001_collection_event_sinks`, reconcile role grants, and start matching
v0.0.18 binaries. Binary-only rollback is unsupported; restore that snapshot with
matching v0.0.17 binaries, losing later writes. Earlier upgrades must also follow
the historical requirements below.

See the [server release notes](https://github.com/hubuum/hubuum/releases/tag/v0.0.18)
and [webhook guide](webhooks.md).

## Server v0.0.17

The OpenAPI snapshot comes directly from the server's `v0.0.17` tag
(commit `4a03d56b27f35af62175a80d09d36d0d41c4a663`). Both Linux AMD64 and ARM64
image labels identify that commit. The regenerated client includes webhook
preview/test endpoints, system event subscriptions, delivery policies and
purpose, task-kind subscription filters, and nullable `collection_id` in
subscription delivery health. The console offers Slack, Mattermost, and Discord
setup presets as ordinary webhooks and reuses their secret-backed destinations in collection subscriptions.
Existing custom sink settings, delivery policies, and task-kind filters survive
edits. System subscriptions and notification preview/test endpoints are available
in the generated client.

Backups now use **format 7**. Server `v0.0.17` still accepts format 6 with legacy
defaults, but older servers cannot restore format 7. The console forwards backup
documents unchanged and leaves validation to the server.

### Upgrade requirements

The upgrade from Server `v0.0.16` requires a maintenance window. Stop all writers,
including APIs, workers, and the restore executor, then take a PostgreSQL
snapshot. Run `hubuum-admin --migrate` separately to apply
`2026-10-01-000001_webhook_notifications` before starting matching `v0.0.17`
server, administrator, template-worker, and restore-executor binaries.
Binary-only rollback is unsupported after this migration: recover the snapshot
with matching `v0.0.16` binaries, losing writes made after the snapshot.

Optional Treetop deployments must upgrade Treetop REST and policy bundles to the
0.1 protocol, migrate label targets, and rebuild and re-sign format 2 bundles
before restarting Hubuum. External storage integrations must upgrade all eight
SDK crates together to storage SDK 0.4 and implement the notification contracts.
See the [Server v0.0.17 release notes](https://github.com/hubuum/hubuum/releases/tag/v0.0.17)
and [notification guide](https://github.com/hubuum/hubuum/blob/v0.0.17/docs/webhook_notifications.md).

## Server v0.0.16

The OpenAPI snapshot is taken directly from the server's `v0.0.16` tag
(commit `8f4194ffe25d172d579b676f109efbdc71d9aab7`). Both Linux AMD64 and ARM64
image labels identify that commit. Its API shapes match the preview tested for
Frontend `v0.0.16`; only the OpenAPI version changed between that preview and
the release. The generated client now includes credential approvals, retained
task details, and resource-aware task search parameters. Existing task controls
keep their current behavior.

Frontend `v0.0.16` previously verified the approval protocol against Server
commit `61f1bfd3455af26254e1dc73e697a80b0536813a`, with image
`ghcr.io/hubuum/hubuum-server@sha256:e40fc33e2cbd6d73ce1bb281d3836468feb28493ff4343c1099211083cf83181`.
Frontend `v0.0.17` replaces that preview check with the final released contract
and image in required CI and release verification.

Frontend `v0.0.18` adds task discovery filters, bookmarkable searches, cursor
pagination, and retained task details using the same released-server contract.

### Credential approvals

Server `v0.0.16` requires fresh password approval for credential management.
The frontend selects this flow per operation from the server's `403` /
`reauthentication_required` response, preserving compatibility with older
servers without version checks or capability probes.

Token creation/renewal, local user creation, password changes, credential imports
(including dry runs), and restore confirmation use a password dialog when
required. The dedicated BFF obtains and consumes an approval in request memory,
using the same bearer for both requests. Token expiry is copied verbatim from
the approval response, including microsecond precision. Revision preconditions,
import idempotency keys, and restore confirmation capabilities are preserved.
The generic proxy blocks direct approval creation to keep approval secrets out
of the browser; safe approval metadata reads remain available for recovery.

Older servers receive the original mutation with no approval discovery or
password prompt. A required approval that fails never falls back to a
bearer-only mutation. Incorrect passwords preserve valid sessions; throttling,
provider failures, permission errors, and expired sessions retain their distinct
failure behavior. A lost mutation response requires checking account/task/restore
state before retrying; the BFF reports the approval record ID when available.

### Upgrade requirements

Deploy an approval-capable frontend and update CLI/SDK credential flows before
upgrading the server. Keep a verified `v0.0.15` backup, quiesce protected mutations,
drain workers, and run `hubuum-admin --migrate` separately. This release requires
`2026-09-18-000001_task_discovery` and
`2026-09-19-000001_credential_approvals`. Upgrade every API replica and worker
before resuming protected mutations; use matching `v0.0.16` server,
administrator, template worker, and separately supervised restore executor.

Backup format remains 6, and older format-6 backups without discovery metadata
remain accepted. External storage adapters and exhaustive task/event decoders
must adopt the new task details and credential-approval contracts. Application
rollback also restores the older credential policy and needs a coordinated
event/data compatibility review. See the
[Server v0.0.16 release notes](https://github.com/hubuum/hubuum/releases/tag/v0.0.16)
and [credential rollout guide](https://github.com/hubuum/hubuum/blob/v0.0.16/docs/credential_approvals.md).

## Server v0.0.15

Frontend `v0.0.16` adopted the OpenAPI snapshot from the server's `v0.0.15` tag
(commit `4bb889c6`). Normal contract checks require versioned schemas,
saved diagnostics, HTML repair reports, and task cancellation. The earlier
separate schema-preview CI job is superseded by the release contract check.

### Task cancellation and deadlines

Task detail pages submit cancellation through the authenticated BFF. Queued
withdrawal sends `expected_status: queued`; a conflict refreshes the task and
requires another explicit request. Active cancellation returns `202` and keeps
polling until the server acknowledges cleanup. A completed task keeps its factual
result. Optional reasons are single-line text limited to 512 UTF-8 bytes.

The page displays cancellation actor, reason and time, execution deadline,
terminal reason, authoritative terminal unattempted counts, aggregate import
receipts, and remote dispatch evidence. Strict imports roll back uncommitted
work; best-effort imports and reindex/schema batches retain committed work.
Cancelled exports and backups publish no partial output. Remote requests may
already have caused effects and are never automatically retried by the console.
Configuration shows all six per-kind execution limits. Queue wait does not
consume those limits; deadlines are pinned at first claim.

The backend enforces cancellation authority independently of task visibility.
Owners, unscoped administrators, and eligible service-account owner-group members
may cancel authorized work. Scoped tokens are limited to their own submissions;
internal reindex and schema work require an unscoped administrator. Treetop
installations must deploy the `CancelTask` action and policies. Request
cancellation before restore maintenance draining begins; the API returns `503`
once that gate closes. Restore confirmation is outside task cancellation.

### Schemas and repair reports

The Schema workspace stages immutable revisions, compares changes, runs impact
analysis, and activates with explicit strict or administrator pending policy.
The review step's **Analyze impact** action starts the check directly. Normal
progression to **Activate** stays disabled until a current compatible analysis
is available (an authoritatively empty class needs no scan). Failed, incomplete,
or outdated results keep the user at analysis with options to revise the proposal
or analyze again. Administrators can separately expand **Override compatibility
checks** and confirm activation with pending validation; this may leave existing
objects invalid and does not repair their data.
Impact reports can be downloaded as JSON, including every field returned by the
server and all retained object IDs, regardless of the displayed page. Downloads
are generated on demand; the screen pages failure groups and IDs to keep large
reports manageable. Unfinished or interrupted work is labeled as a partial report.
Display pagination does not reduce the server response size: polling still reads
all committed findings, so payload size grows with the number of mismatches.

With [server PR #412](https://github.com/hubuum/hubuum/pull/412), `impact.failures`
groups every committed mismatch by its first failure. Each group's `samples`
field contains all of its object IDs; the separate `invalid_samples` summary
remains capped at 20. Passing objects remain aggregate counts, and stale or
uninspectable objects have no proven mismatch diagnosis. Running or interrupted
analyses include only findings committed so far.

The server changes for [#415](https://github.com/hubuum/hubuum/issues/415) add
`impact.findings`, with saved object revisions, inspection times, and up to 32
diagnostic issues per object. **What needs fixing** shows the server's explanations,
JSON Pointer locations, expected constraints, actual types/sizes, and explicit
omissions. Root pointers, omitted locations, and expected JSON null remain distinct.
Alternative-branch explanations are not presented as independently required repairs.
Diagnostics describe inspected data; the frontend does not reconstruct them from
current objects. A null snapshot is explained as a legacy first-failure finding.

**What needs fixing** defaults to **By error**, consolidating identical retained
issue descriptions and listing every affected object with its inspected revision,
time, and truncation notice. An object may appear under multiple errors; repeated
identical occurrences within an object are counted without duplicating its link.
Different locations, constraints, actual type/size details, alternative flags, or
omissions stay separate. **By object** retains the original detailed view. The
JSON download preserves the server response without consolidating its records.
Server `v0.0.15` does not consolidate errors in HTML repair reports. The console's
**By error** view is local presentation of the retained per-object diagnostics;
it does not change the server response or HTML. **Refresh HTML report** renders
saved findings again using the released server renderer and its resource limits.

When the response includes `findings`, **View HTML report** and **Download HTML
report** generate a server report if none is retained, then reuse its saved output.
**Refresh HTML report** explicitly replaces that rendering using the latest saved
findings and selected layout. It never starts a new analysis or activates a schema.
A failed generation preserves the prior report. The frontend supplies absolute
links to its actual `/objects/{class_id}/{object_id}` routes so downloaded links
work. HTML is opened through the authenticated BFF, with scripts and same-origin
access disabled; only these repair reports may open object pages in new tabs that
do not inherit the report sandbox. Access is checked by the backend for generation,
viewing, and downloads, including already retained output.

**Report layout** optionally selects a saved HTML template; the server's default
needs no template. A custom layout must be a body fragment containing
`{{ report_content }}` exactly once, including when using shared includes. In the
template editor, choose HTML output, reusable fragment, and **Full document** mode
to avoid the frontend's standard document wrapper, then supply just the layout
fragment. The server supplies the outer document and complete canonical findings.
Its output limit fails generation explicitly rather than saving truncated HTML.
The server's `HUBUUM_EXPORT_MAX_OUTPUT_BYTES` defaults to 256 KiB and can be raised
up to 16 MiB for HTML repair reports. Finding assembly uses the smaller of this
setting and 4 MiB; the expanded template context has a separate 4 MiB ceiling.
An assembly-budget error during HTML generation does not mean the analysis
failed or enforcement changed. Saved findings and the JSON download remain
available when they fit the JSON report's separate 16 MiB assembly budget.
Increasing the output setting requires a backend restart, but no new analysis.
Rendering also uses `HUBUUM_EXPORT_TEMPLATE_FUEL`, which defaults to 50,000
MiniJinja execution units. An "engine ran out of fuel" error means this separate
execution limit was reached; increasing the byte limit alone does not fix it.
The local sandbox sets 1,000,000 execution units for the corpus's repair reports.

Older reports may retain at most 20 groups and five IDs per group, including
checkpoints resumed after an upgrade. The frontend identifies omissions from
`ungrouped_failures` and groups whose `objects` count exceeds `samples.length`,
and advises a new analysis on an updated server. It preserves those reports as
returned when downloading; it cannot recover missing IDs. A short list alone
does not imply sampling. Older servers without `findings` retain the grouped
failure display and JSON download.

Before upgrading, drain old task and schema workers and run `hubuum-admin --migrate`
as a separate workload. This includes task cancellation migration `20260914000001`,
saved diagnostics migration `20260914000003`, schema evolution/findings, and the
byte-ordered cursor indexes. Schedule a quiet period for constraint validation and
index builds. Start matching `v0.0.15` API, worker, administrator, template worker,
and restore-executor binaries with consistent limits. Rerun older analyses to
obtain richer diagnostics; upgrades cannot recover details that were never saved. Retained HTML belongs to its source
task and is not included in logical schema-work backups or restores.

The workspace also exposes retained revision history, object compliance, and background
revalidation. Ordinary metadata saves omit schema fields. Older servers retain
the inline editor when revision discovery returns 404; authorization or transient
errors do not enable that fallback. Audit filters include `class_schema` and
`object_validation`, tasks recognize `schema_validation`, and administrator
configuration includes the effective schema validation limits.

Administrator Configuration also shows the effective backup capture-row limit
introduced by [server PR #408](https://github.com/hubuum/hubuum/pull/408), or
`n/a` when an older server omits it. Server `v0.0.15` enforces byte and row-work
budgets during backup capture, including offline administrator operations.
`HUBUUM_BACKUP_MAX_CAPTURE_ROWS` defaults to 1,000,000; configure matching limits
for the server, workers, and administrator tools when larger workloads need them.

Imports preserve explicit `schema_activation` and its proof during dry runs and
submission. Such imports must use their original file destinations: overriding
the destination could attach class-local revision numbers to another class.
To change a populated class policy through import, stage the exact policy in
its Schema workspace and include that revision in the file. Legacy policy
overwrites now conflict. Activation requires administrator authority; strict
imports roll back failed work together, while best-effort imports can retain
successful class activation despite separate object failures.

Server `v0.0.15` uses **backup format 6**. Restore format 5 and older artifacts with
their matching server release, then migrate the database and create a new format
6 backup. The frontend does not convert backup documents. Drain old workers,
run migrations before startup, and use matching server, administrator, worker,
and restore-executor binaries. Existing enforced objects begin pending after
migration; administrators can revalidate from the Schema workspace. Review the
[server schema and upgrade guide](https://github.com/hubuum/hubuum/blob/v0.0.15/docs/schema_evolution.md)
before testing an upgrade with real data.

Frontend `v0.0.14` uses Server `v0.0.13` API types, including structured search,
storage backend configuration, and backup format version 5. Existing unified
search and class-selection flows keep their current behavior. Runtime
configuration uses the storage query budget while retaining the older database
timeout field as a fallback. To recover from a version 4 backup, restore it using
the older server before upgrading and creating a version 5 backup; the frontend submits
backup documents to the server for validation without converting them.

Compatibility means that authentication, session handling, and the frontend's
core backend contract suite pass. Frontend `v0.0.2` relies on Server `v0.0.2`
for admin backup/restore, the read-only runtime configuration projection, and
shared and personal computed fields. Frontend `v0.0.4` relies on Server
`v0.0.3` for object aggregates, computed filtering and sorting, public
pagination discovery, atomic JSON Patch, and explicit by-name API routes.
Frontend `v0.0.5` additionally adopts Server `v0.0.4`'s unified token scope
payloads, numeric aggregate measures, durable task provenance, initiator
filters, bounded idempotency keys, and remote-header restrictions. The token
payload change is breaking, so Frontend `v0.0.5` should not be used to mint
tokens against Server `v0.0.3`.
Frontend `v0.0.6` adopts Server `v0.0.5`'s public default-token lifetime,
authoritative token expiry responses, token-retention configuration, and
restored permission-aware import and export submission.
Frontend `v0.0.7` retains the Server `v0.0.5` contract while adding
frontend-managed bookmarkable template reports and raw stored-output routes.
Frontend `v0.0.8` retains the Server `v0.0.5` contract while adding task
elapsed-time display and faster, instrumented bookmarkable-report refreshes.
Frontend `v0.0.9` retains the Server `v0.0.5` contract while introducing the
Stillwater design system, runtime-mounted login backgrounds, and streamlined
navigation and resource workflows.
Frontend `v0.0.10` retains the Server `v0.0.5` contract while adding streaming
BFF transport, retry-safe task submissions, structured operational events,
refined object workflows, and stronger authenticated-browser quality gates.
Frontend `v0.0.11` adopts Server `v0.0.9`'s canonical point responses,
revisioned resources and permission sets, token lifecycle endpoints, nested
group-member principals, and backup format version 4.
Frontend `v0.0.12` retains the Server `v0.0.9` contract while adding richer
audit filtering, permission-aware resource search, stricter BFF origin and
administrator checks, and direct recovery from expired sessions.
Frontend `v0.0.13` retains the Server `v0.0.9` contract while adding scalable
on-demand target-object search to relation creation and refreshing the complete
application, development, generation, container, and CI dependency baseline.

Frontend `v0.0.14` adopts Server `v0.0.13`, including asynchronous web restore
confirmation. Confirmation returns `202 Accepted`; the console retains the
restore capability in memory and polls until a terminal result, including after
old bearer sessions become invalid. Keep the restore page open until it finishes.
The exact restore-status BFF route accepts only capability-authenticated reads;
all other backend proxy routes continue to require a frontend session.

Frontend `v0.0.15` adopts Server `v0.0.14` with no API shape changes. The server
fixes backup validation, external membership provenance, retained history, and
resource revisions after history-free restores. Backup format 5 is unchanged,
and this release adds no database migration. The certified application upgrade
and rollback path is Server `v0.0.13` to `v0.0.14`; application rollback retains
the migrated database. Existing history-free backup artifacts can be restored
directly with the fixed restore executor.

Before deploying Server `v0.0.14`, run `hubuum-admin --migrate` as a separate
one-shot workload and deploy `hubuum-admin --restore-executor` before enabling
web restore confirmations. Both requirements apply to the default single-role
mode. Use matching `v0.0.14` binaries for the server, administrator, template worker,
and separately deployed restore executor to apply the recovery fixes. The
disposable contract suite exercises confirmation,
capability-only completion polling, and token invalidation with background
workers running.
See the [Server v0.0.14 release notes](https://github.com/hubuum/hubuum/releases/tag/v0.0.14)
for these fixes and matching-binary requirements.
See the [Server v0.0.12 upgrade notes](https://github.com/hubuum/hubuum/releases/tag/v0.0.12)
for the certified upgrade path, version 5 backups, resource limits, and optional
split-role deployment. Older frontend releases assume synchronous restoration
and should not confirm web restores against this server release.

## Collection-owned event destinations

The collection webhook editor now uses the collection-scoped destination contract
included in `openapi.json`: `/api/v1/collections/{id}/event-sinks`. It requires the
released server `v0.0.18`, which implements these endpoints. The required
browser suite uses the immutable image digest for this release.
Global administrator sink setup remains available in **Admin → Events**.

Subscription creation and editing require `ReadAudit` as well as
`ManageEventSubscription`. Shared global sinks require a direct collection grant;
the matching server migration backfills grants for existing subscriptions.
New webhook configurations carrying bearer credentials or static headers must bind
their destination in the sink. Collection-created webhooks always use a fixed URL.

The full authenticated browser runner includes delegated collection-manager and
shared-sink subscription coverage. Both workflows are mandatory against the
pinned v0.0.18 fixture, without a separate feature opt-in.

## Previous frontend preview and upgrade notes

### Optional preview snapshot

Release v0.0.21 retains the Server v0.0.19 baseline. Search hydration and
exact-name object history require newer server capabilities and remain optional.
The reproducible preview target is server commit
`00135f71aedcf52ecd8395906a227446121e48e9`, using image
`ghcr.io/hubuum/hubuum-server@sha256:2e866b6fcb4a9c2023324b722ee0c494d98fc02a2d24feb5c19ebd451878fc27`.
A preview server can still report version 0.0.19; use the commit and digest to
identify it. This snapshot is a compatibility test target, not the deployment
default.

The bundled contract starts with the released OpenAPI from server commit
`59faad2641620e457d5b0d9d7e112ee395b151ff`, supplemented by search hydration from
`41b4f68c3bb42180b14e564b8b19d0f0436929aa` and exact-name object history from
`bee167bdf444918406f8ab22ffe9e19695585f60`. The release checks both the released
baseline and the pinned preview; the remaining post-release server endpoints
are outside this frontend release's contract.

Exact-name object history searches retained class-scoped snapshots across
identities. Server v0.0.19 shows an explicit unavailable state for this optional
view; ordinary identity history remains available. See the
[history guide](user-guide.md#historical-snapshots-and-object-restoration).

### Before upgrading

Frontend v0.0.21 retains the server v0.0.19 baseline from v0.0.20. Deploy that
server before upgrading the frontend. Replace blank local account names with nonblank accounts and transfer
group memberships; correct externally managed names in the identity provider.
Upgrade strict event readers to accept successful-login events before enabling
the new server. Older servers cannot read the new event catalog entry.

The server uses HTTP/1.1 for direct connections, including TLS. Configure reverse
proxies to use HTTP/1.1 upstream; they can continue offering HTTP/2 to clients.

Backups now use format 9; formats 6, 7, and 8 remain readable. Apply query usage
migrations and reconcile role grants. Upgrade every API, worker, and restore
executor together, and retain a pre-upgrade backup and matching binaries for
recovery. Older servers cannot restore format 9. See the
[server release notes](https://github.com/hubuum/hubuum/releases/tag/v0.0.19)
and [backup compatibility](https://hubuum.github.io/hubuum/v0.0.19/backup-restore/).

Server v0.0.18 or newer is required for delegated
webhook setup. Collection managers need `ManageEventSubscription` and `ReadAudit`;
shared sinks also need direct collection grants. Follow the
[browser guide](user-guide.md) for credential prompts, schema repair, and restore
workflows; upgrade history is not a substitute for those instructions.

Server v0.0.18 requires an offline upgrade from v0.0.17 and emits backup format 8;
older servers cannot restore that format. Follow the canonical
[server upgrade and recovery instructions](https://hubuum.github.io/hubuum/v0.0.18/events/#upgrade-and-rollback)
and [backup compatibility](https://hubuum.github.io/hubuum/v0.0.18/backup-restore/).
Use the server guide for the actual version transition rather than copying
migration commands from an older client release.
