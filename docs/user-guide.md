# Use the web frontend

Sign in to your organization’s frontend with an account authorized for the
resources you need. Start with [Atlas](example-dataset.md) for a shared example.

Use [advanced search](advanced-search.md) for boolean groups, typed resource
filters, related-object conditions, bookmarkable queries and optional related
resource inspection.

## Credential operations

Servers enforcing fresh authentication for credential management trigger a
current-password confirmation after returning `403` with
`reason: reauthentication_required`. This covers token creation and renewal,
local user creation, password updates, credential-bearing imports (including dry
runs), and restore confirmation. The submitted operation is frozen while the
confirmation is open. The BFF obtains and immediately consumes a single-use
approval with the same session bearer, preserving the exact request and the
server-resolved token expiry. Passwords are discarded after submission; approval
secrets never reach browser JavaScript or browser storage.

Older servers continue accepting the original requests without an approval
endpoint or an extra password prompt. Ordinary permission failures do not
trigger confirmation. An incorrect confirmation password preserves a valid
session, and failed or ambiguous mutations are never retried automatically.
After a lost response, inspect the affected credentials, task, or restore before
trying again. Imports retain their idempotency key through both BFF paths.

## Security administration

Administrators can open **Admin → Security** to inspect login rate-limit scopes,
filter tracked or locked entries, release one scope, or clear all tracked limits.
Clearing all applies beyond the current filter. The effective configuration is
read-only.

In **Principal settings**, search for a user or service account by name.
Use `scope/name` to distinguish identical names, or type `scope/` to browse
that identity scope. Select a match and choose **Inspect settings**.
In **Effective permissions**, select a collection by name, then choose a
principal or group the same way. You can also enter an ID directly in any
of these fields. The results show the source collection, group and inheritance
depth. Settings support replacement, JSON Merge Patch, JSON Patch, and reset.
Edits use the loaded revision. A conflict retains the draft
so the administrator can reload and reconcile it.

User details also expose settings, direct permissions, **Revoke all tokens**, and
**Anonymize user**. Anonymization permanently removes personal information and
disables login while retaining historical references. Both actions require
confirmation. **Account → Tokens → Sign out of all sessions** ends your interactive
sessions, including the current session, while preserving personal access tokens. Failed revocation keeps
the current browser session available for retry.

## Scoped identities

The login form accepts an optional identity scope. Blank values and `local`
select local Hubuum users; any other value is forwarded as `identity_scope` for
the matching configured authentication provider. After login, the BFF verifies
the issued token against `/api/v1/iam/me`. This prevents an older backend that
ignores the new field from accidentally authenticating a same-named local user.
When the public provider-discovery endpoint is available, the form presents its
scopes as a select menu when multiple options exist; a sole provider is
selected implicitly. The password field has a visibility toggle, and optional
background choices live under Appearance. A missing, failed, or malformed discovery
response keeps the manual identity-scope field available for older servers.

Principal and group labels include their non-local scope where names can be
ambiguous. Provider-managed user profiles, groups, and synchronized group
memberships are read-only in the console. Users can still be assigned to local
groups, including users that originated from a provider.
Import permission selectors include `GroupKey.identity_scope`, and the import
workspace defaults omitted scopes to `local` to match the backend contract.

Service-account credentials expose the backend's two independent token-scope
dimensions. Permission scopes select allowed operations, while resource scopes
select collections, classes, and objects through unified name search. The
effective authority remains the intersection of the principal's live group
grants, the permission scope, and the resource scope. The admin creation flow
creates the account and its first scoped token together; later tokens use the
same guided scope controls on the account detail page. The owner group controls
who can manage a service account but does not grant runtime access, so the
account still needs live group membership before its token has effective
authority. Server `v0.0.4` represents both boundaries under one nullable
`scope` object, and token lists show the exact permission and resource
dimensions returned by the server. Selecting a listed token opens its complete
lifecycle metadata and every permission, collection, class, and object boundary.
Resource names are resolved beside their exact IDs without exposing the bearer
token or stored hash. A listed token can be cloned from its detail view: the
creation flow copies its exact permission and resource boundaries while using a
fresh expiry, including for expired tokens once the server returns them. Server
`v0.0.5` publishes its effective default token
lifetime and returns the authoritative expiry for each newly issued token. The
console shows that default beside optional expiry fields while leaving the
server responsible for materializing omitted expiries. Server `v0.0.9` also
publishes the maximum token lifetime and adds revisioned token metadata and
renewal endpoints. Human users with an
unscoped session token can mint tokens for themselves from their Account page.
Human admins can mint for any principal, and human members of a service
account's owner group can manage its tokens from their Account page.
Service-account actors never receive token-minting controls, and disabled
service accounts cannot receive new tokens. Local group membership editors can
add either human users or service accounts by name, and each service-account
detail page lists its current runtime group memberships separately from its
owner group.

The token overview defaults to **Active**, sorted by newest issuance, with
25 tokens per page and the server's exact total when available. Switch to
**Expired**, **Revoked**, or **All retained**, or order by recent use. Expired
and revoked subsets can overlap. Missing explicit expiry means the server's
default lifetime applies; it does not mean the token lasts forever.

**Current web session** identifies this browser's access token separately from
the paginated list, and badges its row when present. It remains available when
another page or lifecycle filter is selected. The lookup refreshes every
30 seconds while this page is visible, on window focus, and with **Refresh
overview**. The token ID and expiry change as the session rotates; the shared
session history remains available from **Inspect current token**. Only public
metadata reaches the browser.

Enable **Show activity overview** to see each visible token's session/standalone
classification, creation method and issuer, creation address and resolution,
retained source count, retention window, and disabled/overflow coverage flags.
This makes one bounded activity request per token on the current page. Use
**Refresh overview** to update those summaries. Unavailable activity does not
hide the token, and zero recorded sources does not establish that it was unused.

Token details also load **Credential activity** when opened. Creation provenance
shows the issuing principal (which may differ from the owner), issuance method,
timestamp, and observed address. **Recent sources** provides paginated addresses,
their resolution method, and first/last seen times. Rotating session credentials
share the original creation evidence and source history; the session family ID
identifies that shared history. Refresh activity to request current evidence.

Collection coverage shows whether collection is enabled, its retention window,
source cap, and any recorded overflow. Activity is best-effort and can be
incomplete: an empty list does not prove a credential was unused. Unknown
provenance, unavailable addresses, and disabled collection remain explicit.
Sources record successful credential validation even when the operation later
fails or is denied. A connection peer may identify the frontend or another
proxy; the view does not infer the browser's original address. Activity errors
can be retried without closing the token's scope and lifecycle details.

## Workspace navigation and resource selection

Open **Search anything…** with **Ctrl/Cmd+K**, or press **/** outside a text
field. The palette lists destinations, saved views, investigation trails, pins
and the current page's create action. After a short typing pause, it streams up
to five matches per resource type with IDs and class or collection context.

Choose a result with the arrow keys and press **Enter**. Typing alone never
navigates. Incoming results preserve focus. Enter in the input opens a matching
action or destination first. If the resource search is still running, Enter
waits for completion. A single resource match opens directly. Multiple matches,
additional pages or no matches open the full search.

**Show all results** opens Search and preserves any active search catalogs and
data or schema options. Changing the query or pressing **Escape** cancels a
pending lookup. Interrupted searches retain received results and offer a retry.

Up to three pinned destinations also appear as direct links below the toolbar.
Data-menu destination links and shortcut
expansion buttons are separate controls. Mobile navigation traps keyboard focus
while open and returns it to its trigger when closed.

In Classes and Collections, select **+** beside the count to create a new entry.
When a total is available the count shows loaded rows over total rows. Otherwise
it shows only the number loaded.

In Objects, select the class name to switch classes. The numbers show rows
visible on this page and the total server count. Select the count to change
the page size. **MAX** uses the server's per-page limit, shown in parentheses.
Changing the size returns to the first page and keeps your filters. Select
**+** to add an object in the selected class.

The class picker searches all accessible classes, loads more options
with cursor pagination, and resolves selected IDs independently of the first
option page. Options include IDs and collection context to distinguish duplicate
names. Collection lookups fetch matching resources on demand and retain exact
ID entry. Supporting class and collection lists follow every cursor instead of
stopping at 250 entries. Lookup popovers stay within the viewport when opened or
resized.

In a **Name or ID** field, type part of a name and choose a result with
the mouse or the arrow keys and Enter. The field shows your selection and
the form uses its numeric ID. You can also enter the ID directly. For users,
service accounts and groups, use `scope/name` to narrow the search. Editing
a selection clears its ID until you choose another match or enter an ID.

**Find** searches the current page and keeps your place. Use the workspace
search for the full catalog. On Objects, **Server filters** queries the
whole class. When Find has no matches and other pages are available, choose
**Clear Find and open server filters**. This starts a Name filter with your
text. Check the field and operator before choosing **Add filter**. Select a
filter above the table to remove it. The toolbar
wraps automatically on smaller screens.
While a table changes page, the previous rows stay visible and actions on
those rows are disabled. Pagination and sort changes preserve scroll position.

### Keep the current workspace open

On Home, search inventory directly or preview a recent or pinned record.
Search lets you change the query while keeping the current scope. Use the
result counts to jump to a group. In Advanced search, choose **Hide builder**
to give results the full width. **Edit query** brings back the current draft.

On a class, object or collection, choose **Focus one section** and follow a
section link. **Overview** returns to the main fields. **Show all sections**
restores the full page. Switching sections keeps your current filter text.
On a neighborhood graph, **Expand diagram** makes room by folding the settings.

Open the eye beside a task, import or export run to inspect progress and recent
events. On Audit, open an event row. On a desktop the details stay beside the
list. Use the previous and next buttons or arrow keys inside the inspector.
**Expand** gives it the full width, **Dock** restores the list, and **Escape**
closes the inspector. On narrow screens, details open in a dialog.

- In Tasks, the activity counts describe the current page. Choose a status to
  apply that filter across pages. Choose it again to remove the filter.
- In Imports, drop one JSON file or choose it from disk. You can monitor other
  imports while preparing it. Submission still requires the review step.
- In Users and Groups, **Find on this page** filters the loaded rows. The
  download and bulk selection follow the visible rows. Filtering a selected
  row out clears its selection.
- In Security, Events and account administration, choose one tool or **All
  sections**. Switching tools keeps unfinished forms on the page. Leaving the
  page can discard them.

### Resize Workbench panes

Drag the divider between two panes. Release to save the new split, or press
**Escape** while dragging to cancel. Double-click a divider to reset just that
split. With the divider focused, use **Left** or **Right** to resize, hold
**Shift** for larger steps, or use **Home** and **End** to reach the limits.
**Enter** restores the default split.

Each view remembers your choices across devices. For example, you can give
the queue more room in Imports and keep a narrow inspector in Tasks. The
split is a proportion of the available space. If a window gets too narrow,
panes stack or switch to a sheet. Widening the window restores your split.

The same view uses your layout across pages, filters and individual records.
It remembers whether you docked or expanded the inspector, hid filters or
the search builder, chose a full-width import form, or focused a section.
Opening a new search always shows the builder until you run the query.
**Account → Appearance → Reset all view layouts** clears these choices and
per-view pane sizes. Your account defaults and theme stay in place.

### Choose an inventory layout

Objects, Classes and Collections share three layouts. Switch beside the result
count, or use the **Inventory layout** menu on smaller screens. Switching keeps
the current page, filters, column choices and open investigation.

- **Workbench** is the default. Preview a row beside the table, then choose
  **Expand** for more room or **Dock** to bring the table back. Phones use a
  draggable sheet. Classes and Collections also offer cards on phones.
- **Ledger** uses a denser grid with column rules. The preview opens directly
  below the selected row so you can compare it with neighboring records.
- **Trail** starts from the current preview or the first result. Follow a direct
  connection to center it on the map. Use the arrows to move through results
  or **Next connections** to see more neighbors. The map shows up to four at a
  time. A historical preview shows retained relationships instead of a live map.

**Account → Appearance → Inventory layout** sets your default. Objects,
Classes and Collections each remember the last layout you chose. A layout in
a link or saved Objects view takes precedence without changing that choice.
On phones, Classes and Collections also remember **Cards** or **Full table**.
Grouped object results keep their own tree and table controls.

### Explore without leaving a table

Use the eye button or focus a row with the arrow keys and press **Space**.
While the preview is open, the arrow keys step through the loaded rows.
Select the class or collection name beside the object revision to preview it.
Follow a connection, choose a previous step to branch, or use **Back**.
**Escape** closes the preview and returns Trail to Workbench. On a phone,
drag the Workbench sheet up to expand it or down to dismiss it.
**Save trail** and **Copy link** keep the last 32
steps as resource IDs and the selected instant, if any.

Choose **Browse at a point in time** and enter a local date and time, or use
**Browse at this time** on a class or object history snapshot. The
preview stays read-only as you follow retained relationships, class members
and parent resources. **Compare with today** fetches the live resource for
comparison. **Return to live** switches back. An unavailable snapshot or
relationship can mean missing history or insufficient access. Historical
collection membership is unavailable. Closing the preview returns to the
live workspace.

### Investigate values and compare objects

Select an object property to filter or exclude a value, group by a field,
copy the value, or add a column. **Filter to value** and **Exclude value**
match version strings exactly, so `8.10` stays distinct from `8.1`. Both
actions skip objects where the version is missing or null. **View change
history** shows values from up to 25 visible object versions. Available
actions depend on the field and the server's query syntax.

Select the funnel beside a data column’s sort arrows to see a distribution
of visible rows. Choose a category or numeric range to filter the whole
class. A filled funnel indicates an active server filter on that column.
Decimal JSON values appear as individual choices because the server accepts
only integer bounds for numeric JSON ranges. A preview opened from that
table uses the same visible rows for distributions. Without a source
table, distributions sample up to 100 accessible objects from the class.

In Peek, the object name and **What’s unusual?** switch stay visible as
you scroll. Turn on the switch to compare properties against a sample of
up to 100 accessible objects in the same class. The list keeps unique
values and marks fields missing only on this object. It skips values
that repeat the name or description, including the short hostname and
the address in a `hostname (address)` summary. Select a value
to use its field actions, or turn the switch off to restore all properties.

Select two to twelve objects on the current page and choose **Compare**.
Set a reference object, toggle **Differences only**, or include volatile
fields and direct connections. The comparison distinguishes missing values
from null. It inspects up to 200 properties and eight levels per object,
and up to 50 neighbors. Download the comparison with its current controls.
The selection toolbar also lets you download just the checked rows.

### Save and resume work

In Objects, choose **View** then **Save view**. A view includes the class,
columns, filters, sorting, grouping, measures and page size. It reopens on
the first page. Personal fields require corresponding definitions in the
viewer's account. **Copy link** includes filter values and column choices.
Review them before sharing. Each recipient loads results with their own
permissions.

On Home, use **Customize home** to show or hide recent work, saved views
and trails, and activity since your previous visit on this device.
To review failed tasks, choose **Task activity** and then **Open tasks**.
Pin a saved item for quick access. The resume links remember
the most recent table and preview during the current workspace session.

### Find a path

Open a class or object graph, expand **Pathfinder** and choose two nodes.
It highlights shortest paths in the loaded neighborhood, following direct
edges in either direction. Focus on the matches, preview a node or save a
route as a trail. If no path appears, check the graph limits and filters.
A path outside the loaded neighborhood may still exist.

### Other workspace controls

JSON editor code loads when needed. Validation and document summaries wait for a
short typing pause; formatting runs only when requested. Error notifications and
notifications containing actions persist until dismissed. Ordinary notifications
pause while hovered or focused.

On **Tasks**, choose the scope and sort order, then open **More filters** for
criteria such as status, time range and affected resources. Activity counts
describe the current page.

View URLs also preserve applied Audit filters and its page cursor, Exports tabs
and template-library filters, and Relations view/filter/depth controls. Browser
Back and Forward restore these controls from the URL. Shared client-side query
updates use Next.js's native History integration, preserving unrelated parameters
and anchors without requesting a new server-rendered page for each control edit.

### Search catalogs and streaming

Advanced search includes collections, classes, objects, audit events, users,
groups, and service accounts, with the fields and sorting supported by each
catalog. Backend permissions still determine which catalogs and records are
visible. Audit results open the existing event inspector; principal results link
to their administration pages. Open **Result settings** to change sort order,
page size or related-resource inspection.

Enable **Stream results** in ordinary or advanced search to display discovery
batches or individual structured results as they arrive. The page remains marked
incomplete until the server sends completion. **Cancel search** stops the request;
received results remain visible and pagination waits for successful completion.
A failed or interrupted stream requires an explicit retry and never silently
falls back to a broader search. Reduce the page size if a response exceeds the
browser's bounded stream limits.

## Object data columns

The objects workspace can promote fields from each object's JSON `data` blob
into table columns. Candidate fields are discovered from the selected class
schema when available, then augmented from the currently loaded object rows.
Discovery is page-local and shallowly bounded, so it does not trigger an
expensive full-dataset scan.

Columns fit their headings and values by default. Drag the right edge of a
heading to set a width on this device.

Object creation stays scoped to the selected class. The default Data editor
combines schema fields with fields observed in sampled class objects, preloads
required schema fields, and offers raw JSON as an alternate synchronized tab.
Closed schemas hide arbitrary-field creation; permissive schemas expose it.

Column preferences are stored per user and per class id. The `Data columns`
menu lets users reset to suggested fields or clear all promoted columns. The
same menu can show or hide the raw data preview column, also remembered per
class id. Portable preferences such as light/dark mode, relative text size,
workspace atmosphere, pins, and selected data columns are saved in the user
settings store, with `localStorage` used as an owner-scoped browser cache. The
Appearance page offers Cobalt, Ember, Canopy, Sunset, Golden Hour, Clouds and
Forest. Each palette shows the same sample Workbench in light and dark mode
using its default colors. Select either preview to change the palette while
keeping your light, dark or system setting. New workspaces start with Cobalt
and Compact spacing. Choose **Dense** to fit more rows on screen.

Under **Personal touches**, change action and navigation colors, heading
typeface, corner radius, Workbench preview width or alternate row shading.
Custom colors adjust for contrast. The preview width sets the default for
views where you haven't resized the inspector. Changes apply immediately and
follow your account across themes. **Reset personal touches** restores the
theme defaults while keeping your layout, atmosphere, text size and density.
Viewport and activity state such as table widths, sidebar state, recent items,
and task last-seen timestamps stay device-local.

The `Custom data fields` menu lets users create personal fallback columns with a
label and a `|`-separated list of data paths. The table shows the first
non-empty value, so a field like
`os.fedora.version|os.redhat.version|os.macos.version` can display one
normalized `OS version` column across differently shaped object data. Personal
display definitions are stored as per-user, per-class console preferences and
affect presentation only.

Hubuum Server computed fields are separate domain resources. A class page can
create and manage shared definitions for all class readers and personal
definitions stored for the current user. Definitions support typed aggregation
and presence operations over JSON Pointer paths, can be previewed against an
existing object or sample data, and shared values can be explicitly rebuilt.
Object reads opt in with `include=computed`; enabled shared and personal values
then appear as individually selectable, per-user object-table columns, in table
exports and loaded-page search, and on object detail pages. Evaluation errors
and stale shared materializations remain visible. With Hubuum Server `v0.0.3`,
computed columns can sort the complete server result and the Server filters menu
offers result-type-aware computed predicates, including null, numeric range,
JSON containment, and negated matching.

The objects workspace can group by up to three ordered object, nested data,
shared-computed, or personal-computed fields through the server's permission-aware
aggregate resource. Use **Aggregate → Add group by** to add dimensions; move
them up or down to change their order. Multiple dimensions default to an expandable
tree with complete parent subtotals and numeric measures supplied by the server.
Use **Aggregate → View** to switch between **Tree** and **Table**.
Top-level groups load in pages when sorting by count. A–Z and Z–A use natural
numeric ordering (8, 9, 10), including numeric text and version labels. These
sorts load all aggregate pages before sorting and paging locally, in both tree
and table views, so values stay correctly ordered across page boundaries.
Expanding a level follows all of its aggregate
pages and caches the results across parents; children are matched by their exact
dimension values and states, then shown in batches. This needs no server changes,
but high-cardinality levels can take multiple requests to load. Loading progress
and retry controls appear inside the expanded branch. Table view retains one
column per dimension and one count per combination, including flat table exports.
Ordered grouping fields (`groupBy`), measures (`aggregate`), group sort
(`groupSort`), tree/table layout (`aggregateView`), and aggregate table cursor
(`aggregateCursor`) are stored in the URL. Refresh and copied links restore the
configuration; control edits replace the current history entry and pagination
adds an entry. Copied aggregate cursor links keep a **First** action even when
the previous cursor is unknown. Class changes clear the old class's aggregation
settings.
Click a count to open matching objects in a dialog without collapsing the tree.
The dialog's **Open in object table** link preserves the full group path and source
filters as editable Server filters (`objectFilters`) in the URL, opens an ungrouped
object table, supports new tabs and reloads, and lets Back return to the tree.
Matching uses server filters and cursor pagination, fetching only the requested
object page. Numeric values and their text equivalents match together; JSON null
and missing share the server null filter, as do null and unavailable computed
values. The dialog header shows the filtered total and a table-icon link. Groups
containing whole JSON objects or arrays cannot be converted to a server filter
and have a disabled count with an inline explanation. The same applies when
combining source filters and group conditions would exceed two computed filters
or eight total filters. Closing the dialog cancels its pending request.
Server filters run before aggregation, counts cover the complete matching class
rather than the loaded object page, and aggregate rows
have their own cursor pagination and exact total. Null, missing, and unavailable
computed values remain distinct. Personal custom fallback fields still use a
single loaded-page grouping because their first-non-empty path expression is a console
display preference rather than a server field. With Server `v0.0.4`, the same
workspace can add up to four ordered `sum`, `average`, `min`, or `max` measures
over numeric JSON and computed fields, either per group or as one global
aggregate. Measure cells and exports retain contributing and skipped source
counts. The report template editor also includes runnable MiniJinja `groupby`
examples for report-specific grouping and grouped CSV output. Object tables,
ad-hoc exports, and object-scoped export templates share the same server-filter
field discovery, typed operators, validation, and backend query grammar for
object, nested JSON data, and computed fields.

## Neighborhood graphs

Open **Neighborhood graph** from a class or object detail page to explore its
visible connections. Object graphs exclude other objects in the root's class
by default. Enable **Include objects of the same class** and select **Load graph**
to include them. Exclusion happens on the server before the result bound is
applied, and the root always remains visible. Solid lines show direct relations.
When a shortest path crosses hidden nodes, a dotted line connects the last
visible node to the next visible node. Select the destination to see the hidden
IDs in its path. Pathfinder and the direct relation count use only solid lines.

Set a maximum depth (1–10) and related-node bound, then select **Load graph**.
The default is up to 250 related nodes. Available limits follow the server's
advertised maximum, up to the browser's 2,000-node bound. The root is included separately.
If the neighborhood exceeds the bound, reduce the depth; this endpoint does not
paginate or silently truncate the graph.

Groups show the shortest distance from the root; crowded groups wrap into
columns of twelve nodes. Use **Fit width**, **Zoom in/out**, and **Actual size**
to navigate larger diagrams. Select a node with the mouse
or keyboard to inspect its description and path, highlight its direct relations,
and open its detail page. Expand **Nodes** and **Direct relations** for accessible
tables, including the stored relation direction. Both tables show 50 rows per
page. **Search loaded nodes** narrows the node table; **Focus** selects a match,
restores actual size, and centers it in the diagram. The diagram scrolls within the
page on small screens. Dense neighborhoods above 5,000 direct relations require
a smaller depth or node bound in the browser.

## Bookmarkable reports

Saved executable export templates have stable, authenticated report URLs under
`/reports/{template_id}`. The frontend remembers the latest task for the
current session, template revision, and normalized set of run overrides. It
reuses that task while its backend output remains available; otherwise it
starts a new template export, waits for the task to finish, and remembers the
replacement. Concurrent requests for the same report join one generation
through a short Valkey lock instead of submitting duplicate tasks.

HTML report responses disable automatic refresh redirects and add a trusted
table sorter with its styles and content policy. Reports remain
isolated from the console's origin, and template scripts cannot execute.
Add `data-sortable` to opt a table into clickable, keyboard-accessible sorting.
See [sortable report tables](sortable-report-tables.md) for a complete template,
date and numeric values, grouping, and output behavior. Other content types and
direct server-output downloads retain their original bytes.

Report responses include `Server-Timing` metrics for session access, template
revision lookup, report-cache access, task validation or submission, output
time to first byte, and total server time to response headers. Body transfer
and browser rendering happen after those measurements and are not included.

Bookmark URLs can supply the supported template-run overrides through `query`,
`object_id`, `missing_data_policy`, `max_items`, and `max_output_bytes` query
parameters. Related-object templates require `object_id`. Existing stored task
outputs use `/reports/runs/{task_id}` and are served through the same report
response boundary. `HEAD` requests never generate reports, and frontend links
disable Next.js prefetching so merely rendering or hovering a link cannot start
a task. An optional `max_age` parameter limits how old a completed task may be:
whole numbers are seconds, and `s`, `m`, `h`, or `d` suffixes are accepted
(`max_age=15m`). `max_age=0` explicitly forces a new run. Updating the saved
template also causes the next request to generate a new report.

The default Reports tab is a catalog of executable saved reports, while less
common one-off JSON exports have their own top-level tab. `View` opens the
stable raw URL, `Refresh now` performs one forced generation, waits for the task
to finish without opening its output stream, and redirects to the clean
bookmark URL. `Run with changes` opens the authenticated configuration
interface at `/exports/reports/{template_id}`. That interface uses the same
visual query builder as template authoring and keeps freshness, missing-data,
and output-limit overrides available without putting controls inside the
generated result. Each catalog card distinguishes the template's update time
from the current saved-default export's generation time and stored-output
expiry without generating a report during inspection. Saved-query hints
translate filters and sorting into readable field, operator, and value
descriptions, and class-scoped reports identify their class. These changes
affect only the configured URL. The saved default query can be edited directly
from each catalog card's More menu. Permanent layout, scope, include, and other
template changes remain in
`/exports/templates/{template_id}`, while new definitions start under
`/exports/templates/new`. Adding `?from={template_id}` to the new-template URL
copies an existing definition into a separately named, unsaved template.

New template authoring starts with its name, purpose, and output format before
target, query, hydration, rules, and document design. HTML templates can use a
standard-page mode where authors edit only the body. The frontend stores that
body inside a deterministic full HTML template with title and viewport
metadata, print styling, responsive typography, and readable alternating table
rows. Advanced authors can instead own the complete HTML document. In both
modes the report route applies the shared HTML sorting helper and redirect
protection; it does not add console navigation or a surrounding app layout.

Server `v0.0.4` audit events, resource history, and task lifecycle events carry
durable provenance. The console shows the immediate actor, root initiator, and
originating task where available, and audit/subscription filters can match the
root initiator independently of the worker or system actor.

## Chat webhooks

Collection managers with `ManageEventSubscription` and `ReadAudit` can create
collection-owned webhook destinations and subscriptions on the collection page
when connected to a server with collection sink support (`v0.0.18` or newer).
Saved destination URLs are write-only in this view.

Administrators can choose Slack, Mattermost, Discord, or Custom webhook when
creating an event sink. The chat presets supply message templates, acknowledgement
rules, retries, and delivery spacing while saving ordinary server webhooks.
Webhook URLs stay in the server's secret source; the console accepts the secret
name. Collection subscriptions use that configured destination automatically.
Existing sinks retain custom configuration and pacing when edited. See the
[chat webhook guide](webhooks.md) for setup and provider details.

## Relation activity and login subjects

Select a class or object by ID in Audit, or open its activity panel, and enable
**Include direct relation activity** to include relation changes at either
endpoint, including deleted relations. Recorded-name searches retain their
name-based scope. The selection is preserved in the page URL.

Authentication event details show the affected principal's identity scope,
authentication provider, and administrator status at the time of login. The
recorded subject remains unchanged when the account is later renamed or its
permissions change. System notification setup is described in the
[webhook guide](webhooks.md#system-events-and-delivery-checks).

## Historical snapshots and object restoration

Audit filters and resource audit panels offer **Entity ID** and **Recorded name**
matching. ID mode follows one entity through renames. Name mode matches the exact
name stored on each event, across IDs, including deleted and recreated entities.
A rename is recorded under the new name, so it will not appear under the old name.
Open **Actor, time and relations** in Audit to filter by actor, initiator or
date, or include direct relation activity for an object or class ID.
The global audit view preserves actor, action, date, and collection filters when
switching modes; resource name searches span all visible collections. The mode
and name are shareable in the URL. Select a name or ID in the global audit table
to drill into that scope. All results remain subject to ReadAudit permissions.

For objects, **Browse history → Recorded name** opens **Object history by name**.
The class page also links directly to this search, at
`/classes/{classId}/objects/history?name=...`; no live object is required.
It queries retained snapshots by historical class ID and exact, case-sensitive
name across object IDs, including authorized deletion records and replacements.
Versions recorded after a rename away are excluded; renaming back adds matching
versions again. Spaces, numeric names, Unicode, and an explicitly submitted empty
name are literal values. Identical names in different classes remain separate.

Name history uses the same scrollable timeline and snapshot fan as history by
ID. Scroll, select a date marker, or use Up/Down and Home/End to inspect snapshots.
Older entries load near the end; **Load more history** is also available.
Markers and snapshot cards identify the object ID, including deleted objects
and replacements. **Version details and provenance** shows the full returned
state, including deletion records.
**Browse identity history** opens that object's full history across all its
names for comparisons and restoration. It never restores into a different object
that happens to have the same name. The name search and selected version are
preserved in the URL and browser history. Reopening a selected version loads older
pages as needed. Changing names starts a separate result set and clears the
selection.

This requires the server's exact-name object history endpoint
([server #471](https://github.com/hubuum/hubuum/issues/471), implemented in
[#472](https://github.com/hubuum/hubuum/pull/472)). Older servers show an explicit
unavailable message; permission failures remain errors. Results use history read
permissions and retention, independently of audit access. Deleted identities are
visible only to unscoped administrators under the server's current rules.

Class **Browse history** and existing object audit-discovery bookmarks still
offer recorded-name discovery through audit events. Matching audit events are
grouped by entity ID; **Load more matching events** discovers older matches and
adds to those groups. Discovery is limited by audit visibility and retention, and
does not promise every object that ever used a name. If an object's class ID is
missing from the loaded events, it remains listed without a history link.
Selecting a group opens that ID's full visible snapshot history, including other
historical names, while retaining the name search. Snapshot selection, pinned
comparisons, and captured live comparisons reset when changing IDs. Comparisons,
date jumps, and restores always belong to the selected ID; a deleted object's
values are never automatically restored into a replacement with the same name.

Object and class detail pages expose **Browse history**, with direct links from
history rows and audit event details. The dedicated routes are
`/objects/{classId}/{objectId}/history` and `/classes/{classId}/history`.
A deep snapshot fan follows a scrollable timeline on the left that matches the
height of the card stack: newer versions above, older below. Counts above and
below the timeline show how many loaded versions are newer and older than the
selected snapshot. Separate fans frame the snapshot in the same direction.
The nearest four previews on each side show centered titles, with an operation
label on the closest preview; the selected snapshot scrolls within its own
reading area so both directions remain visible.
Mouse/trackpad scrolling, touch scrolling, date markers, and
Up/Down keys select a snapshot; Home/End move within the loaded range. The
selected marker stays aligned with the timeline cursor. Older entries load as
you approach the end, with a manual loading fallback. Scrolling snapshot or JSON
content keeps its normal behavior.

The heading shows the resource name followed by its effective date range.
**Jump to date** resolves the active version using the server's as-of endpoint.
Links preserve the original timestamp precision and stored version ID; the
effective interval excludes its end. Deleted, inaccessible, and unavailable
history is shown explicitly. Historical views are read-only and do not substitute
current relationships, computed values, class definitions, or collection labels.
The class snapshot covers its definition; the separate historical population
panel lists its objects at the selected instant.

Expand **Historical class and collection context** to load the collection name
at the selected time and, for objects, the historical class name, schema, and
validation setting. Lookups use the IDs stored in the snapshot and the exact
selected timestamp, including dates within a snapshot's effective interval.
Missing, deleted, inaccessible, or out-of-interval context is labeled unavailable
without replacing it with live values or blocking browsing and restoration.

Inline highlights and expanded comparisons share **Previous visible**, **Live**,
and **Pinned version** baselines. Comparison controls and the compact pin action
sit in a shared ribbon to the left of **Jump to date**, above the snapshot stack.
The selected card leads with its timestamp and stored version, with a fine accent
line and restrained depth around the neighboring snapshots.
Pinning and selection survive URL navigation and reload. Live comparisons keep
the captured revision until **Refresh
comparison** is chosen when an update is detected.

**Restore to live** on objects restores selected keys, exact
subtrees, or the entire data document. Arrays are restored as whole values.
Restoring a subtree also removes keys absent in the historical source. A fresh
live fetch precedes a required review of the proposed changes. The server checks
object update permission when applying the restore; collection grant provenance
is not required, including on Treetop deployments. The atomic data PATCH guards
the complete reviewed data with a JSON Patch test and, when provided, a strong
ETag via `If-Match`.
Conflicts require a fresh review; writes are never retried automatically.
The server applies its current schema validation and creates a new audited
update. Existing audit/history records are unchanged. The current API cannot
record the source snapshot as restore provenance. This flow does not restore
deleted objects, object metadata, relationships, or computed definitions.

On classes, **Restore to live** supports selected names, descriptions, and
collection assignments. A fresh live read and explicit review show the current
values and proposed result. Collection moves check for a missing historical
collection, but do not require permission to read its metadata. If that read is
denied, review can continue; the server checks current update and destination
permissions when applying all selected fields together, using a required strong
ETag. Missing validators or collections block review; conflicts, permission errors,
and other failures require a fresh review and never retry automatically. Matching
values perform no write. The source snapshot remains selected after success.

Schema and validation restoration remain disabled: populated classes require
staged analysis and activation, which cannot be combined atomically with metadata
restoration through the existing endpoints. Class restoration never restores its
historical object population. Atomic schema restoration and restore-source audit
provenance remain tracked in
[follow-up #149](https://github.com/hubuum/hubuum-frontend/issues/149).

### Historical navigation and context

Class and object timelines load lightweight markers. Selecting a version or
comparison baseline fetches that exact snapshot. Old bookmarks load nearby
markers directly; **Load newer history** and **Load more history** page in either
direction. Deletion-marker bookmarks can be reopened directly. Date jumps retain
the exact selected instant and never substitute a live snapshot after an error.

Open **Historical relationships** for direct connections and endpoint names at
the selected instant. Links open the endpoint's historical version. Missing
endpoint context is shown explicitly.

On classes, **Historical object population** lists the retained object versions
that belonged to the class at that time. Open a stored data document or follow
an object's historical link, and use **Load more historical objects** to continue.
Empty results do not establish that the class was empty: retained history may be
incomplete, and current permissions still apply.

On objects, **Historical computed values** recomputes shared fields from the
stored object and historical definitions. The panel identifies the object and
definition versions, evaluator, and field semantics, with errors, disabled fields,
and unavailable definitions shown separately. These are not recorded cached
values. Personal historical fields are unsupported. Opening these panels does
not change the current resource or trigger restoration.

## Class query usage

Open a class and choose **Query usage** to inspect expected JSON query patterns.
Class readers can see declarations, schema compatibility, revision numbers,
creation and modification attribution, and links to their audit history. Class
editors can create declarations, replace their path/type/operations, and withdraw
them with confirmation. Updates and withdrawals use the revision you reviewed;
after a conflict, reload declarations and reopen the editor to review current
state. A class supports up to 32 declarations. These declarations are advisory
and do not change object validation, query results, or guarantee an index.

Unscoped administrators with class read access also receive **Administrative
analysis**. This shows sampled successful queries, whole-query timing, sampling
and retention settings, capacity drops, coverage limitations, and suggestions.
Use **Analyze hypothetical patterns** to review up to 32 patterns without saving
them. **Review and adopt** opens a prefilled declaration editor; saving uses the
ordinary audited declaration API. A complete review with no suggestions,
insufficient evidence, and unavailable analysis are distinct outcomes. Memory
storage can preserve declarations while analysis is unavailable.

Native resource coverage shows preparation support, adapter progress and
diagnostics, ownership, shared declaration counts, sizes, native scan counts,
and cleanup eligibility. Preparation support does not establish that the
executor is running or that PostgreSQL will choose the index. Missing
observations and zero scans do not establish that a declaration is unused.
Observations cover only the responding API process and reset on restart;
whole-query timing cannot establish the cost of a particular predicate.

Physical preparation and cleanup remain operator actions through the privileged
`hubuum-admin --reconcile-query-usage` command. Withdrawing the last owner leaves
cleanup for a later reconciliation pass; independently managed indexes remain
under operator control. See the
[server operator guide](https://hubuum.github.io/hubuum/v0.0.20/query_usage/).

**Admin → Configuration → Query observations** displays effective collection,
sampling, capacity, predicate, and retention settings when the backend provides
them. These settings are read-only; change server configuration and restart the
API process to enable collection, which is disabled by default. Older servers
without these endpoints show an unavailable message.

## Following a task and saving its output

Open **Tasks** to inspect accepted work. Enter a numeric ID or task UUID in
**Open task**. Save the task link before leaving. When the server returns a
UUID, the link uses it to find the same task after a restore changes its
numeric ID. Older numeric links cannot provide that guarantee.
Reloading the link resumes observation. Only explicit cancellation asks the
server to stop work. A waiting task can be queued for a worker or awaiting
archived data. An unknown total still shows the number of processed items.
Check the result expiry separately from the execution deadline. Use **Find
task by UUID** when the server supports stable task discovery. Select
**Clear task filters** if a saved search requires unavailable capabilities.
Task history and import results show the newest entries first. Use **Next
page** to load older entries. Table exports include only the visible page.
The first page refreshes while work is active. Status checks slow down when
nothing changes and stop after completion. Older pages stay put while you read.
When you cancel a waiting task, the server checks that it is still waiting.
If it has resumed, review the refreshed task before deciding whether to stop it.

When a submission is refused, follow the delay or recovery guidance. Include
the displayed reference when contacting an administrator. Keep the same form
values for a protected retry. Check the original task first after a lost
response or a browser restart. If the server recognizes an older request but
cannot verify it, review the original task before submitting again. A reserved
key or recognized expired receipt does not create another task.

In this browser tab, the frontend keeps unresolved keys for the current server
and account. Choose **Retry with the same key** to resend the same request.
The server can start new work if its receipt has already expired. **Start new
work** replaces the key and could duplicate the original operation. Cancel
and inspect Tasks if you are unsure. Closing the tab, clearing browser storage
or using another device can lose the key. If a request exceeds the task work budget,
reduce its scope or ask an administrator to review the policy.

Choose **Download full result** on a completed one-off export, **Download**
in export history or **Download JSON** on an available backup to save the
original output without opening a preview. **Preview** reads up to 1 MiB of
output into memory and displays up to 64 KiB of formatted text. The browser download manager reports local completion.
If the transfer fails, discard partial files, check availability and start a
fresh download before expiry. There is no resume or range support. For a
backup, compare the saved file's SHA-256 with the value in the backup card.

## Administrator backup and restore

The admin-only Backup & restore workspace creates server background tasks and
downloads their portable JSON output before the configured retention deadline.
Backups can include resource and audit history, and the UI exposes the server's
size, SHA-256, and expiry metadata.

Restore is a deliberately staged operation. Selecting a backup first uploads
and validates it without changing live data. The one-time restore capability is
kept only in component memory, never browser storage. Confirmation requires the
exact phrase `REPLACE ALL HUBUUM DATA` and a second danger dialog. A confirmed
restore replaces the complete Hubuum database, including identities and
permissions, and invalidates existing sessions and tokens.
Confirmation queues the restore and keeps polling its capability-protected
status until success or failure. Keep this page open until it finishes, then
sign in again with credentials from the restored backup.

The BFF uses `/api/v1/iam/me/settings` when the backend exposes the principal
settings API. Console preferences live under a versioned `hubuum_frontend`
namespace in the raw settings document, so recursive merge patches preserve
settings owned by other clients. While connected to an older backend, the BFF
uses Valkey without the session TTL. Existing fallback preferences are migrated
automatically when the backend endpoint becomes available.

Nested data fields use dotted display paths, while literal dots and backslashes
inside object keys are escaped:

```text
metadata.owner     -> nested { "metadata": { "owner": ... } }
metadata\.owner    -> literal key { "metadata.owner": ... }
path\\.segment     -> literal key { "path\\segment": ... }
```

On an object page, the links at the top jump to data fields, connections,
computed values, remote invocations, and history. Fields are grouped by parent
path. Search matches full paths and values, including items in collapsed arrays.
Select a value for field actions, or use its pencil to open the type-aware
editor. Enter saves that field immediately. Escape closes the editor without
changing its value. Text, numbers, booleans, nulls,
empty objects, and empty arrays retain their JSON types unless the user
explicitly changes the type. Focused and data-only saves use guarded RFC 6902
JSON Patch operations, so unrelated concurrent data edits compose and a stale
value fails safely instead of being overwritten. `Edit data` also exposes `Add
field`, which accepts the same dotted/bracket path syntax and can create missing
object branches or append the next array item. `Edit as JSON` opens the raw
object data document directly, shows a structural change review, and turns
data-only saves into granular guarded patch operations. Read-only users get a
plain raw JSON view. Arrays are replaced atomically at their own path, and
unusually large edits fall back to a guarded whole-document replacement.

Select a name, description, collection selector, schema validation setting,
or JSON schema directly to edit it on an object, class, or collection page.
Opening one focuses its editor immediately, and Escape restores the draft.
Permission-gated hierarchy moves remain a separate collection operation.

## Discover fields and suggest schemas

The links at the top of a class jump to **Discover fields**, **Computed fields**,
**Remote invocations**, and **Audit and history**. The field list scrolls within
its panel so you can reach later sections even in classes with many fields.

Use **Discover fields** to search object data, shared computed
values, and personal computed values. Choose a sample limit of 1–250 and a depth
of 0–32, then refresh. Object counts and value occurrences describe the authorized
sample; repeated array items can contribute several occurrences. Truncation and
computed evaluation errors remain visible. Example values are bounded previews.
Expand **Structured path** to distinguish a literal property such as `a.b` from
nested properties, or a property named `[#]` from array traversal.

The computed-field editor and export-template editor combine declared schema
fields with this server inventory. Refreshing fields does not download entire
object documents. Computed-field inputs require an explicit index for array
items; template inserts start with `[0]`, which you can replace with the index
you need. Computed-field previews load sample objects only when you open Preview.

Choose **Suggest a schema** from the class or open **Edit schema → Schema**.
Select a preset and sample limit, then **Generate suggestion**:

| Preset | Result |
| --- | --- |
| Balanced | Preserve observed types, require consistently present fields, allow extra fields. |
| Strict | Reject mixed unrelated types, require consistently present fields, deny extra fields. |
| Expansive | Preserve observed types and make fields optional; allow extra fields. |

Inference uses authorized object data, excluding computed values. Null and
missing properties remain distinct. Review the schema, findings, and sample
limits before choosing **Use suggestion in proposal**. This only fills an
unsaved draft; it does not stage or activate a policy. Unsaved edits require
confirmation before replacement. Continue through Validation and Review & test,
run whole-class impact analysis, and activate explicitly when compatible.

A successful sample does not prove that every object is compatible. Blocked or
insufficient reports cannot be used as proposals. Reports expire after 24 hours;
expired or inaccessible reports require a new suggestion or restored access.
The page URL retains the profiling task so you can reload or return later.
**Tasks → Schema suggestion → Review schema suggestion** opens the same report.
Running profiling tasks support cancellation through the standard task controls.
Class read access permits discovery and profiling; staging and administrative
impact analysis retain their existing permission requirements.

## Edit and activate schemas

On server builds with versioned schemas, the class page shows the current schema,
write enforcement, and existing-object validation state. **Edit schema** opens
**Schema → Validation → Review & test → Activate** directly in the editor.
**Check existing objects** in Validation saves the proposal and runs a real server
analysis without changing the active policy, object data, or live compliance.
Review & test shows the differences and findings; activation is always explicit.
Activation returns to the class page with links to background validation and any
computed-field rebuild. A compatible analysis can become outdated when objects
or the active schema change; refresh the analysis after a conflict.

When enforcement is off, checking a stored schema also saves an enforced snapshot
and analyzes it to find mismatches. This test never enables enforcement on the
proposal. Activation uses the separate impact result for the exact selected
policy; a schema test cannot authorize activation of a different revision.

Impact reports, aggregate counts, and revalidation require unrestricted
administrator access. Class editors can save a proposal and share its revision
link for an administrator to review. Administrator activation with pending
validation is a separate, confirmed action. Activation leaves object JSON
unchanged, queues revalidation and any dependent computed rebuild, and makes
subsequent writes use the new policy. Compliance pages list accessible objects
as valid, invalid, pending, or not required, including after migration.

Saved revision and task links can be reopened after navigation or reload. Drafts
remain unsaved until **Save revision** or **Check existing objects**. History allows an older document to be
used as the starting point for a new revision; active or retired documents are
never edited in place. Servers without the schema endpoints retain the inline
schema editor. See [compatibility](compatibility.md) for the released server target.

Escape is the console-wide safe exit for transient work. It closes the most
recently opened menu, create form, or edit mode without saving its draft; nested
modes unwind one at a time. Escape is ignored while an inline save or delete is
in progress, so leaving the interface never implies that an active request was
canceled.

## Remote-target and template history

Use **History** on a remote target in Admin, or the **History** tab in the
export-template editor, to inspect saved versions. **Load older versions** follows
the server cursor beyond the first 50 rows. Each entry shows its validity interval,
revision, actor, initiator, and saved fields; templates also expose saved content.

Enter an RFC3339 timestamp with a timezone to inspect state at an exact instant,
or select **Inspect state at history #…**. Sub-millisecond precision is preserved.
A missing snapshot is distinguished from a failed request. Remote-target history
has a separate URL that can also inspect a known deleted target's retained history.

## Collection hierarchy

Collections are hierarchical. The frontend shows parent/path information in
collection lists, lets users create collections under a parent, and supports
moving non-root collections to another visible parent. The root collection
cannot be moved or deleted, and collections with direct children must have those
children moved or deleted before the collection can be deleted.

On the collection page, expand **Move collection** to choose a new parent.
**Effective permissions** shows your direct and inherited grants. Under
**Direct permissions**, expand **Edit permissions** for a group to change its
grants if you have access. Save or cancel changes for each group separately.

Collection names are unique among siblings, not globally. UI selectors prefer
path-aware labels where the API uses collection IDs. Import overrides still use
the backend's name-based `CollectionKey`, so the frontend blocks existing
collection overrides when multiple visible collections share the selected name.

## Shared runtime settings

The administrator configuration page discovers editable groups from servers
implementing runtime settings discovery version 1. It renders boolean, numeric,
string, and enum fields with the advertised descriptions, units, and bounds.
The contract is introduced by [server PR #584](https://github.com/hubuum/hubuum/pull/584).
Field explanations appear below their controls and are associated with them for
screen readers. Enum choices include the server's explanations of what each
value means. Labels and help come from the server; older catalogues without
choice descriptions still display the available values.
New scalar fields appear without a frontend release. Unsupported schemas and
specialized authentication workflows remain read-only, with the server's reason.

Each discovered group has its own tab. Switching tabs keeps unsaved edits, and
tabs with pending edits show **Unsaved**. **Save changes** and **Discard** apply
to the current group; saving is disabled until a value changes. Labels and help
sit beside controls on larger screens and above them on smaller screens.
The **Effective configuration** tab comes first, opens by default, and contains
the read-only server snapshot.
The default page size shows the deployment maximum advertised by the server.
Values above that maximum are rejected before saving.

The form shows requested shared values when they differ from effective values
because of a deployment ceiling. Source, revision, application status, and timing
remain visible. Save sends only edited fields and the revision you loaded. If
another administrator edited the group, the editor fetches the latest revision
and retains your edits. For each field changed by both administrators, choose
**Keep my edit** or **Use saved value**, then save the reviewed changes. Fields
limited by deployment show their saved request and effective value inline. A successful commit does not promise every replica has applied it.
Expand **Effective values** to inspect the group's applied values or reload its
settings. Reload replaces that group's draft with the latest server values.

Discovery is part of the pinned Server v0.0.25 contract. Older servers without
discovery retain read-only effective configuration; upgrade the server before
using runtime editing.

## Project #6 provider administration

Open **Admin → Runtime configuration → Authentication** with a local, unscoped
human administrator. The provider list shows applied availability, definition
source, credential configuration and the responding replica's revision/status.
Local accounts remain always on for recovery. Unknown provider kinds, stale
replicas and deployment locks prevent editing rather than dropping definitions.

Add LDAP, OIDC or OAuth providers, or edit/enable/disable existing providers.
Names identify identity scopes and cannot be renamed after creation. Configure
connection, admission/provisioning and membership policy in the non-secret JSON
settings. LDAP scope must match the provider name. Browser membership settings
select the claim source/pointer, group key mode and refresh/staleness intervals;
LDAP uses its directory group attributes/rules. The server validates the complete
definition. Deployment references remain deployment-owned; selecting runtime for
one explicitly adopts its definition, subject to deployment locks.

OIDC signing algorithms include RS256, ES256 and ML-DSA-44/65/87. Delegated
Keycloak access is opt-in through the OIDC `delegated_bearer` policy, which must
specify an audience and allowed client IDs; keep delegated access-token
lifetimes at 15 minutes or less.

The **Current sign-in providers** table lists each scope's owner, sign-in state
and availability on the responding server. Servers with status-only discovery
support inspection. On a candidate-capable server, **Duplicate** opens an
independent, disabled runtime provider. Enter a unique login scope and any
required credential. For LDAP, edit the directory URL, search base, filter or
service bind DN directly. Advanced settings include attribute and group mappings.
Server v0.0.25 offers **Duplicate** only for runtime providers. For a
deployment-owned LDAP provider, create a new runtime definition and supply
the credential separately. The review lists which scopes
will be added, enabled or disabled and which will keep their current state.

Credential actions are explicit: **Keep** preserves the configured credential,
**Reference** selects a deployment secret alias, **Replace** writes a new encrypted
credential, and **Clear** removes it. Assigning a secret alias requires the
current local administrator password. Aliases and replacement values use separate
write-only inputs, clear when captured for submission and never appear in review.
Stored secrets and aliases cannot be retrieved. LDAP anonymous bind also requires
removing its service-bind DN when clearing the credential. Encryption root keys, trusted
public origins, egress rules, TLS trust and locks remain deployment settings.

Select **Prepare candidate** to review an inactive definition and its checks.
For LDAP, enter a test identity. For OIDC/OAuth, register the exact callback shown
for the candidate provider, then select **Test provider** and approve the bounded
browser interaction. The server must have its public authentication origin and
the frontend's exact return target registered. Keep the original tab open.
Connectivity alone does not verify a browser identity. Review admission, stable
subject and group preview; testing neither provisions an account nor issues a
login session or writes memberships. Failed or incomplete tests leave live sign-in
unchanged. OIDC may support fresh credential approval; OAuth does not, and never
falls back to a password prompt. Local recovery remains available.

After all required checks pass, **Review activation** names the exact candidate,
group and base revision. Approve it with your local administrator password. A
changed revision, secret, lock, expired candidate or originating credential
invalidates its authority: reload, recreate and test again. Requests never replay
automatically. If activation cannot be confirmed, inspect candidate status and
reload current configuration before deciding what to do next. A committed
revision is distinct from each replica applying it; inspect the responding
replica and repeat on other replicas as needed. Discarding a draft forgets its
private frontend verification state; inactive server candidates expire.

The **Authorization** tab supports Local and Treetop with explicit runtime or
deployment connection ownership. Treetop requires a server built with
`permissions-treetop` support. Runtime Treetop requires an HTTPS URL, an
advertised trust profile and timeouts within deployment ceilings. Preparing its
candidate checks connectivity and administrator access, including recovery.
Unavailable or requested Treetop stays visible; it never silently becomes Local.
**Release this group to deployment configuration** uses the same reviewed
candidate/approval workflow.

Group membership lists show whether the group is local or provider-managed.
Provider-managed groups and synchronized memberships remain read-only. Local
groups still support manual grants to external principals. These labels describe
group management; the current API does not enumerate independent per-membership
source history.

## Project #6 sign-in and approvals

The sign-in page lists the methods offered by your server.
Choose your account's provider. Local and LDAP accounts keep their password form;
for a browser provider, copy the displayed code and open the authentication page
in its new tab. Enter the code, sign in and review the identity and request before
approving. The original tab resumes the intended page. Cancel ends that request;
an expired or rejected request requires a new attempt.

If discovery fails, retry or explicitly choose **Use local recovery account**.
That choice accepts local accounts only. A removed remembered provider requires
an explicit new choice. External account passwords are never requested as a
fallback for unavailable browser authentication.

A protected operation opens an approval dialog showing its exact prepared action.
The server selects fresh password or browser authentication for the current
account. Providers without supported freshness explain that limitation and offer
no password fallback; use a supported account or local recovery administration.
A lost or uncertain operation result requires inspecting the affected account,
task or restore before retrying.

Each tab keeps its own request and public code. Tabs share the browser's ordinary
login cookie; approving one request cannot approve another operation. Keep the
initiating tab open and inspect its result before closing it. Login and approval
passwords clear after submission; session and redemption credentials are never
stored in browser storage. Explicit one-time API-token creation retains its
existing reveal-and-dismiss interface.

See [session security](session-security.md#project-6-browser-authentication) for
registered return targets, verified TLS and deployment requirements. See
[runtime security administration](session-security.md#runtime-security-administration)
for provider verification and activation.

Runtime Treetop activation preserves the configured local accounts. While the
remote policy service is unavailable, privileged access fails closed; new login
can also fail because its audit snapshot uses the selected authorization policy.
Reconnect the policy service or follow the server's documented offline
`hubuum-admin --recover-security` procedure with writes stopped on every replica.
The browser does not automatically switch authorization to Local.
