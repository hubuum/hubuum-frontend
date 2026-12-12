import { verifyFieldDiscoveryAndSuggestions } from "./live-discovery-suite.mjs";
import { sessionTokenProvider } from "./session-token.mjs";
import { verifyHistoryRestores } from "./live-history-suite.mjs";
import { verifyAdvancedSearch } from "./live-advanced-search-suite.mjs";
import { credentialRequest } from "./live-credential-request.mjs";
import { verifySchemaEvolution } from "./live-schema-suite.mjs";
import { verifyTaskCancellation, verifyTaskDiscovery } from "./live-task-suite.mjs";
import { webhookPresetConfig } from "../src/lib/webhook-presets.ts";

const baseUrl = process.env.HUBUUM_LIVE_BACKEND_URL ?? "http://127.0.0.1:9999";
const adminName = process.env.HUBUUM_LIVE_ADMIN_USER ?? "admin";
const adminPassword = process.env.HUBUUM_LIVE_ADMIN_PASSWORD;
const expectedServerVersion = process.env.HUBUUM_LIVE_EXPECT_SERVER_VERSION ??
  (process.env.HUBUUM_LIVE_FORWARD_COMPATIBILITY === "1" ? null : "0.0.25");

if (!adminPassword) {
  throw new Error("HUBUUM_LIVE_ADMIN_PASSWORD is required.");
}

const suffix = `${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
const sessionTokens = new Map();
const state = {
  passed: 0,
};

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function pass(message) {
  state.passed += 1;
  console.log(`ok ${state.passed} - ${message}`);
}

function pathWithQuery(path, query) {
  if (!query) {
    return path;
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) {
      params.set(key, String(value));
    }
  }

  const queryString = params.toString();
  return queryString ? `${path}?${queryString}` : path;
}

async function request(method, path, options = {}) {
  const {
    body,
    expected = [200],
    headers,
    query,
    token,
  } = options;
  const bearer = sessionTokens.has(token) ? await sessionTokens.get(token)() : token;
  const response = await fetch(`${baseUrl}${pathWithQuery(path, query)}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  const data = text && contentType.includes("application/json") ? JSON.parse(text) : text;
  const allowed = Array.isArray(expected) ? expected : [expected];

  if (!allowed.includes(response.status)) {
    throw new Error(
      `${method} ${path} returned ${response.status}, expected ${allowed.join(", ")}.${path.startsWith("/api/v1/auth/") ? "" : `\n${text}`}`,
    );
  }

  return { data, headers: response.headers, status: response.status };
}

function expectArray(value, label) {
  assert(Array.isArray(value), `${label} should return an array.`);
}

function expectId(value, label) {
  assert(value && Number.isInteger(value.id), `${label} should include an integer id.`);
}

function expectBearerToken(value, label) {
  assert(
    typeof value?.token === "string" && value.token.length > 0,
    `${label} should include a bearer token.`,
  );
  return value.token;
}

function expectAuthoritativeExpiry(value, label) {
  const expiry = value?.expires_at;
  const normalized =
    typeof expiry === "string" && /(?:Z|[+-]\d{2}:\d{2})$/i.test(expiry)
      ? expiry
      : `${expiry}Z`;
  const timestamp = Date.parse(normalized);
  assert(
    typeof expiry === "string" && Number.isFinite(timestamp),
    `${label} should include an authoritative expires_at timestamp.`,
  );
  assert(timestamp > Date.now(), `${label} expires_at should be in the future.`);
  return timestamp;
}

function includesPermission(permissionRows, groupId, flag) {
  const rows = Array.isArray(permissionRows)
    ? permissionRows
    : Array.isArray(permissionRows?.permissions)
      ? permissionRows.permissions
      : [permissionRows];
  return rows.some((row) => row?.group_id === groupId && row?.[flag] === true);
}

function hasHeader(headers, name) {
  return headers.get(name) !== null;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(description, probe, { attempts = 30, intervalMs = 250 } = {}) {
  let lastError;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const result = await probe();
      if (result) {
        return result;
      }
    } catch (error) {
      lastError = error;
    }
    await delay(intervalMs);
  }

  if (lastError) {
    throw lastError;
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

async function loginAs(name, password) {
  const login = await request("POST", "/api/v1/auth/login", {
    body: { name, password, client_id: "hubuum-frontend-live-tests" },
  });
  expectAuthoritativeExpiry({ expires_at: login.data.access_expires_at }, `Login for ${name}`);
  const token = expectBearerToken({ token: login.data.access_token }, `Login for ${name}`);
  sessionTokens.set(token, sessionTokenProvider(login.data, async (refresh_token) => {
    const response = await request("POST", "/api/v1/auth/refresh", {
      body: { client_id: "hubuum-frontend-live-tests", refresh_token },
    });
    return response.data;
  }));
  return token;
}

async function listDeliveries(token, query = { limit: 50, sort: "-updated_at" }) {
  const response = await request("GET", "/api/v1/event-deliveries", { token, query });
  expectArray(response.data, "Event deliveries");
  return response;
}

async function waitForDelivery(token, subscriptionId) {
  return waitFor(`delivery for subscription ${subscriptionId}`, async () => {
    const deliveries = await listDeliveries(token);
    return deliveries.data.find((delivery) => delivery.subscription_id === subscriptionId);
  });
}

async function main() {
  await request("GET", "/healthz");
  pass("health endpoint is reachable");

  await request("GET", "/readyz");
  pass("readiness endpoint is reachable");

  const clientConfig = await request("GET", "/api/v1/config");
  assert(
    Number.isInteger(clientConfig.data.pagination?.default_page_limit) &&
      clientConfig.data.pagination.default_page_limit > 0,
    "Client config is missing the effective default page limit.",
  );
  assert(
    Number.isInteger(clientConfig.data.pagination?.max_page_limit) &&
      clientConfig.data.pagination.max_page_limit >= clientConfig.data.pagination.default_page_limit,
    "Client config is missing the effective maximum page limit.",
  );
  const defaultTokenLifetimeHours =
    clientConfig.data.authentication?.default_token_lifetime_hours;
  assert(
    Number.isInteger(defaultTokenLifetimeHours) && defaultTokenLifetimeHours > 0,
    "Client config is missing the effective default token lifetime.",
  );
  assert(
    Number.isInteger(clientConfig.data.authentication?.max_token_lifetime_hours) &&
      clientConfig.data.authentication.max_token_lifetime_hours >= defaultTokenLifetimeHours,
    "Client config is missing the effective maximum token lifetime.",
  );
  pass("discovered public pagination and authentication configuration");

  const openapi = await request("GET", "/api-doc/openapi.json");
  assert(typeof openapi.data.info?.version === "string", "Server OpenAPI omitted its version.");
  if (expectedServerVersion !== null) {
    assert(openapi.data.info.version === expectedServerVersion,
      `Server OpenAPI is not version ${expectedServerVersion}.`);
  }
  assert(openapi.data.paths?.["/api/v1/events"], "OpenAPI is missing /api/v1/events.");
  assert(
    openapi.data.paths?.["/api/v1/collections/{collection_id}/event-subscriptions"],
    "OpenAPI is missing collection event subscriptions.",
  );
  assert(openapi.data.paths?.["/api/v1/backups"], "OpenAPI is missing backups.");
  assert(openapi.data.paths?.["/api/v1/restores"], "OpenAPI is missing restores.");
  assert(
    openapi.data.paths?.["/api/v1/search"]?.post &&
      openapi.data.paths?.["/api/v1/search/stream"]?.post &&
      openapi.data.components?.schemas?.StructuredSearchRequest,
    "OpenAPI is missing the structured search contract.",
  );
  assert(
    openapi.data.paths?.["/api/v1/classes/{class_id}/computed-fields"],
    "OpenAPI is missing shared computed fields.",
  );
  assert(
    openapi.data.paths?.["/api/v1/iam/me/computed-fields"],
    "OpenAPI is missing personal computed fields.",
  );
  const v004Paths = [
    "/api/v1/config",
    "/api/v1/classes/{class_id}/object-aggregates",
    "/api/v1/classes/{class_id}/{object_id}/data",
    "/api/v1/classes/by-name/{class_name}",
    "/api/v1/classes/by-name/{class_name}/object-aggregates",
    "/api/v1/classes/by-name/{class_name}/objects",
    "/api/v1/classes/by-name/{class_name}/objects/by-name/{object_name}",
    "/api/v1/classes/by-name/{class_name}/objects/by-name/{object_name}/data",
    "/api/v1/classes/by-name/{class_name}/permissions",
    "/api/v1/classes/by-name/{class_name}/related/classes",
    "/api/v1/classes/by-name/{class_name}/related/relations",
    "/api/v1/classes/by-name/{class_name}/related/graph",
    "/api/v1/classes/by-name/{class_name}/objects/by-name/{object_name}/related/objects",
    "/api/v1/classes/by-name/{class_name}/objects/by-name/{object_name}/related/relations",
    "/api/v1/classes/by-name/{class_name}/objects/by-name/{object_name}/related/graph",
  ];
  for (const path of v004Paths) {
    assert(openapi.data.paths?.[path], `OpenAPI is missing ${path}.`);
  }
  assert(
    openapi.data.components?.schemas?.TokenScopeDetails,
    "OpenAPI is missing v0.0.4 token scope details.",
  );
  assert(
    openapi.data.components?.schemas?.Provenance,
    "OpenAPI is missing v0.0.4 provenance.",
  );
  assert(
    openapi.data.components?.schemas?.ObjectAggregateMeasureValue,
    "OpenAPI is missing v0.0.4 aggregate measures.",
  );
  assert(
    openapi.data.components?.schemas?.ClientAuthenticationConfig,
    "OpenAPI is missing client authentication configuration.",
  );
  assert(
    openapi.data.components?.schemas?.LoginResponse?.required?.includes(
      "expires_at",
    ),
    "OpenAPI does not require authoritative token expiry responses.",
  );
  assert(
    openapi.data.paths?.["/api/v1/iam/principals/{principal_id}/tokens/{token_id}"],
    "OpenAPI is missing token point lookups.",
  );
  assert(
    openapi.data.paths?.["/api/v1/iam/principals/{principal_id}/tokens/{token_id}/renew"],
    "OpenAPI is missing token renewal.",
  );
  assert(
    openapi.data.components?.schemas?.ResourceRevision,
    "OpenAPI is missing resource revisions.",
  );
  assert(
    openapi.data.components?.schemas?.CollectionPermissionSet,
    "OpenAPI is missing revisioned collection permission sets.",
  );
  assert(
    openapi.data.components?.schemas?.PrincipalSettingsResponse,
    "OpenAPI is missing revisioned principal settings responses.",
  );
  pass(`server ${openapi.data.info.version} exposes the required frontend contract`);
  assert(openapi.data.paths?.["/api/v1/tasks/{task_id}/cancel"]?.post,
    "OpenAPI is missing task cancellation.");
  for (const field of ["cancel_requested_at", "cancel_requested_by", "cancel_reason", "execution_deadline_at", "terminal_reason", "unattempted_items", "remote_side_effect_state"]) {
    assert(openapi.data.components?.schemas?.TaskResponse?.properties?.[field],
      `TaskResponse is missing ${field}.`);
  }
  const hasSchemaEvolution = Boolean(openapi.data.paths?.["/api/v1/classes/{class_id}/schema/revisions"]);
  const hasSchemaRepairReports = Boolean(openapi.data.paths?.["/api/v1/classes/{class_id}/schema/tasks/{task_id}/report"]);
  if (process.env.HUBUUM_LIVE_REQUIRE_SCHEMA !== "0") {
    assert(hasSchemaEvolution, "This run requires the released schema evolution contract.");
  }
  if (process.env.HUBUUM_LIVE_REQUIRE_SCHEMA_REPORTS !== "0") {
    assert(hasSchemaRepairReports, "This run requires saved schema diagnostics and HTML repair reports.");
  }
  const hasSystemSubscriptions = Boolean(openapi.data.paths?.["/api/v1/system-event-subscriptions"]);
  if (["0.0.18", "0.0.19", "0.0.20", "0.0.21", "0.0.22", "0.0.25"].includes(expectedServerVersion)) {
    assert(hasSystemSubscriptions, "This run requires the released system subscription contract.");
  }
  const hasCollectionSinks = Boolean(openapi.data.paths?.["/api/v1/collections/{collection_id}/event-sinks"]);
  if (["0.0.18", "0.0.19", "0.0.20", "0.0.21", "0.0.22", "0.0.25"].includes(expectedServerVersion)) {
    assert(hasCollectionSinks, "This run requires the released collection sink contract.");
  }
  const hasQueryUsage = Boolean(openapi.data.paths?.["/api/v1/classes/{class_id}/query-usage"]);
  if (["0.0.19", "0.0.20", "0.0.21", "0.0.22", "0.0.25"].includes(expectedServerVersion)) {
    assert(hasQueryUsage, "This run requires the released query usage contract.");
    for (const field of ["subject_principal_ids", "subject_identity_scopes", "subject_is_admin"]) {
      assert(openapi.data.components?.schemas?.EventSubscriptionFilter?.properties?.[field],
        `EventSubscriptionFilter is missing ${field}.`);
    }
  }
  const backupVersion = openapi.data.paths?.["/api/v1/classes/{class_id}/{object_id}/history/computed/as-of"]
    ? 10
    : hasQueryUsage ? 9 : hasCollectionSinks ? 8 : hasSystemSubscriptions ? 7 : hasSchemaEvolution ? 6 : 5;


  const token = await loginAs(adminName, adminPassword);
  pass("admin login returns a bearer token");

  const auth = { token };
  const adminUserId = 1;

  const runningConfig = await request("GET", "/api/v1/admin/config", auth);
  for (const kind of ["import", "export", "backup", "reindex", "remote_call", "schema_validation", "schema_profiling"]) {
    const timeout = runningConfig.data.tasks?.[`${kind}_execution_timeout_seconds`];
    assert(Number.isInteger(timeout) && timeout > 0, `Missing ${kind} execution limit.`);
  }
  assert(runningConfig.data.backups, "Admin config is missing backup settings.");
  assert(runningConfig.data.restores, "Admin config is missing restore settings.");
  assert(runningConfig.data.permissions, "Admin config is missing permission settings.");
  if (
    process.env.HUBUUM_LIVE_REQUIRE_SCHEMA === "1" ||
    openapi.data.components?.schemas?.BackupConfig?.properties?.max_capture_rows
  ) {
    assert(
      Number.isInteger(runningConfig.data.backups.max_capture_rows) &&
        runningConfig.data.backups.max_capture_rows > 0,
      "Admin config is missing the backup capture-row budget.",
    );
    pass("read the effective backup capture-row budget");
  }
  assert(
    runningConfig.data.authentication?.token_lifetime_hours ===
      defaultTokenLifetimeHours,
    "Public and admin token lifetime configuration should agree.",
  );
  assert(
    typeof runningConfig.data.authentication?.token_retention_purge_enabled ===
      "boolean" &&
      Number.isInteger(
        runningConfig.data.authentication?.token_retention_days,
      ) &&
      Number.isInteger(
        runningConfig.data.authentication?.token_retention_purge_interval_seconds,
      ) &&
      Number.isInteger(
        runningConfig.data.authentication?.token_retention_purge_batch_size,
      ),
    "Admin config is missing token-retention settings.",
  );
  assert(
    typeof runningConfig.data.database?.backend === "string" &&
      runningConfig.data.database.backend.length > 0,
    "Admin config is missing the storage backend.",
  );
  assert(
    Number.isInteger(runningConfig.data.exports?.storage_query_budget_ms) &&
      runningConfig.data.exports.storage_query_budget_ms ===
        runningConfig.data.exports.database_statement_timeout_ms,
    "Admin config is missing the storage query budget or its compatibility alias.",
  );
  pass("read redacted admin runtime configuration");

  const group = await request("POST", "/api/v1/iam/groups", {
    ...auth,
    body: {
      description: "Created by frontend live backend contract tests",
      groupname: `live_group_${suffix}`,
    },
    expected: 201,
  });
  expectId(group.data, "Created group");
  pass("created IAM group");

  const serviceAccount = await request("POST", "/api/v1/iam/service-accounts", {
    ...auth,
    body: {
      description: "Created by frontend live backend contract tests",
      name: `live_service_account_${suffix}`,
      owner_group_id: group.data.id,
    },
    expected: 201,
  });
  expectId(serviceAccount.data, "Created service account");
  pass("created service account");

  await request(
    "POST",
    `/api/v1/iam/groups/${group.data.id}/members/${serviceAccount.data.id}`,
    {
      ...auth,
      expected: 201,
    },
  );
  const groupMembers = await request(
    "GET",
    `/api/v1/iam/groups/${group.data.id}/members`,
    {
      ...auth,
      query: { include_total: false },
    },
  );
  assert(
    groupMembers.data.some(
      (member) =>
        member.principal_id === serviceAccount.data.id &&
        member.principal?.kind === "service_account",
    ),
    "Group members should include the service-account principal.",
  );
  pass("added service-account principal to IAM group");

  const serviceAccountGroups = await request(
    "GET",
    `/api/v1/iam/principals/${serviceAccount.data.id}/groups`,
    {
      ...auth,
      query: { include_total: false },
    },
  );
  assert(
    serviceAccountGroups.data.some(
      (membership) => membership.id === group.data.id,
    ),
    "Principal groups should include the service-account membership.",
  );
  pass("read service-account membership from principal groups");

  const collection = await request("POST", "/api/v1/collections", {
    ...auth,
    body: {
      description: "Created by frontend live backend contract tests",
      group_id: group.data.id,
      name: `live_collection_${suffix}`,
    },
    expected: 201,
  });
  expectId(collection.data, "Created collection");
  pass("created collection with group permissions");

  const peerCollection = await request("POST", "/api/v1/collections", {
    ...auth,
    body: {
      description: "Peer collection for token resource-scope checks",
      group_id: group.data.id,
      name: `live_peer_collection_${suffix}`,
    },
    expected: 201,
  });
  expectId(peerCollection.data, "Created peer collection");
  pass("created peer collection for token scope boundaries");

  const hubuumClass = await request("POST", "/api/v1/classes", {
    ...auth,
    body: {
      description: "Created by frontend live backend contract tests",
      json_schema: {},
      name: `live_class_${suffix}`,
      collection_id: collection.data.id,
      validate_schema: false,
    },
    expected: 201,
  });
  expectId(hubuumClass.data, "Created class");
  pass("created class");

  const hubuumObject = await request("POST", `/api/v1/classes/${hubuumClass.data.id}/`, {
    ...auth,
    body: {
      data: { live_backend_test: true, suffix },
      description: "Created by frontend live backend contract tests",
      hubuum_class_id: hubuumClass.data.id,
      name: `live_object_${suffix}`,
      collection_id: collection.data.id,
    },
    expected: 201,
  });
  expectId(hubuumObject.data, "Created object");
  pass("created object");

  const unscopedTokenBody = {
    description: "Unscoped live-backend lifecycle token",
    name: `live_unscoped_token_${suffix}`,
  };
  const unscopedTokenResponse = await credentialRequest(request, adminPassword,
    "POST",
    `/api/v1/iam/principals/${serviceAccount.data.id}/tokens`,
    {
      ...auth,
      body: unscopedTokenBody,
      expected: 201,
    },
    { kind: "create_token", principal_id: serviceAccount.data.id, token: unscopedTokenBody },
  );
  const unscopedToken = expectBearerToken(
    unscopedTokenResponse.data,
    "Minted unscoped token",
  );
  const unscopedExpiry = expectAuthoritativeExpiry(
    unscopedTokenResponse.data,
    "Minted unscoped token",
  );
  const expectedDefaultLifetimeMs = defaultTokenLifetimeHours * 60 * 60 * 1000;
  assert(
    Math.abs(unscopedExpiry - Date.now() - expectedDefaultLifetimeMs) <
      5 * 60 * 1000,
    "Token minted without expires_at should use the public default lifetime.",
  );
  const unscopedMe = await request("GET", "/api/v1/iam/me", {
    token: unscopedToken,
  });
  assert(
    unscopedMe.data.principal?.principal_id === serviceAccount.data.id,
    "Unscoped token resolved the wrong principal.",
  );
  assert(
    unscopedMe.data.token?.scope === null,
    "Unscoped token metadata should expose scope as null.",
  );
  const unscopedTokenId = unscopedMe.data.token?.id;
  assert(
    Number.isInteger(unscopedTokenId) && unscopedTokenId > 0,
    "Unscoped token metadata should include a positive token id.",
  );
  await request("GET", `/api/v1/collections/${collection.data.id}`, {
    token: unscopedToken,
  });
  await request("GET", `/api/v1/collections/${peerCollection.data.id}`, {
    token: unscopedToken,
  });
  await request("GET", `/api/v1/classes/${hubuumClass.data.id}`, {
    token: unscopedToken,
  });
  const tokensWithUnscoped = await request(
    "GET",
    `/api/v1/iam/principals/${serviceAccount.data.id}/tokens`,
    { ...auth, query: { include_total: false } },
  );
  expectArray(tokensWithUnscoped.data, "Service-account tokens");
  const unscopedMetadata = tokensWithUnscoped.data.find(
    (tokenMetadata) => tokenMetadata.id === unscopedTokenId,
  );
  assert(unscopedMetadata, "Unscoped token list metadata is missing.");
  assert(
    unscopedMetadata.scope === null,
    "Listed unscoped token metadata should expose scope as null.",
  );
  assert(
    !Object.hasOwn(unscopedMetadata, "token"),
    "Token list metadata must not expose the raw bearer token.",
  );
  pass("minted, inspected, and used an unscoped service-account token");
  await verifyTaskCancellation({ request, waitFor, auth, readerToken: unscopedToken });
  pass("verified task cancellation acknowledgement, idempotence, authorization, and UTF-8 reason limits");
  await verifyFieldDiscoveryAndSuggestions({ request, waitFor, auth, readerToken: unscopedToken, collectionId: collection.data.id, suffix });
  pass("verified structured field discovery and reviewed schema suggestions through activation");
  if (hasSchemaEvolution) {
    await verifySchemaEvolution({ request, waitFor, auth, readerToken: unscopedToken, collectionId: collection.data.id, suffix, hasRepairReports: hasSchemaRepairReports });
    pass("verified staged schemas, impact comparison, report authorization, pending and strict activation, stale proofs, and object evidence");
  }


  await request(
    "POST",
    `/api/v1/iam/principals/${serviceAccount.data.id}/tokens/${unscopedTokenId}/revoke`,
    { ...auth, expected: 204 },
  );
  await request("GET", "/api/v1/iam/me", {
    expected: 401,
    token: unscopedToken,
  });
  pass("revoked the unscoped token and rejected further use");

  const scopedTokenBody = {
    description: "Scoped live-backend lifecycle token",
    name: `live_scoped_token_${suffix}`,
    scope: {
      permissions: ["ReadCollection"],
      resources: [{ id: collection.data.id, kind: "collection" }],
    },
  };
  const scopedTokenResponse = await credentialRequest(request, adminPassword,
    "POST",
    `/api/v1/iam/principals/${serviceAccount.data.id}/tokens`,
    {
      ...auth,
      body: scopedTokenBody,
      expected: 201,
    },
    { kind: "create_token", principal_id: serviceAccount.data.id, token: scopedTokenBody },
  );
  const scopedToken = expectBearerToken(
    scopedTokenResponse.data,
    "Minted scoped token",
  );
  const scopedMe = await request("GET", "/api/v1/iam/me", {
    token: scopedToken,
  });
  assert(
    scopedMe.data.principal?.principal_id === serviceAccount.data.id,
    "Scoped token resolved the wrong principal.",
  );
  assert(
    scopedMe.data.token?.scope?.permissions?.length === 1 &&
      scopedMe.data.token.scope.permissions[0] === "ReadCollection",
    "Scoped token metadata should preserve its permission boundary.",
  );
  const scopedMeResources = scopedMe.data.token?.scope?.resources;
  assert(
    scopedMeResources?.length === 1 &&
      scopedMeResources[0]?.id === collection.data.id &&
      scopedMeResources[0]?.kind === "collection",
    "Scoped token metadata should preserve its resource boundary.",
  );
  const scopedTokenId = scopedMe.data.token?.id;
  assert(
    Number.isInteger(scopedTokenId) && scopedTokenId > 0,
    "Scoped token metadata should include a positive token id.",
  );
  await request("GET", `/api/v1/collections/${collection.data.id}`, {
    token: scopedToken,
  });
  await request("GET", `/api/v1/collections/${peerCollection.data.id}`, {
    expected: [403, 404],
    token: scopedToken,
  });
  await request("GET", `/api/v1/classes/${hubuumClass.data.id}`, {
    expected: [403, 404],
    token: scopedToken,
  });
  const tokensWithScoped = await request(
    "GET",
    `/api/v1/iam/principals/${serviceAccount.data.id}/tokens`,
    { ...auth, query: { include_total: false } },
  );
  expectArray(tokensWithScoped.data, "Service-account tokens");
  const scopedMetadata = tokensWithScoped.data.find(
    (tokenMetadata) => tokenMetadata.id === scopedTokenId,
  );
  assert(scopedMetadata, "Scoped token list metadata is missing.");
  const listedScopedPermissions = scopedMetadata.scope?.permissions;
  const listedScopedResources = scopedMetadata.scope?.resources;
  assert(
    listedScopedPermissions?.length === 1 &&
      listedScopedPermissions[0] === "ReadCollection" &&
      listedScopedResources?.length === 1 &&
      listedScopedResources[0]?.id === collection.data.id &&
      listedScopedResources[0]?.kind === "collection",
    "Listed scoped token metadata should preserve both boundaries.",
  );
  assert(
    !Object.hasOwn(scopedMetadata, "token"),
    "Scoped token list metadata must not expose the raw bearer token.",
  );
  pass("minted and enforced permission and resource boundaries on a scoped token");

  await request(
    "POST",
    `/api/v1/iam/principals/${serviceAccount.data.id}/tokens/${scopedTokenId}/revoke`,
    { ...auth, expected: 204 },
  );
  await request("GET", "/api/v1/iam/me", {
    expected: 401,
    token: scopedToken,
  });
  pass("revoked the scoped token and rejected further use");

  const sharedComputed = await request(
    "POST",
    `/api/v1/classes/${hubuumClass.data.id}/computed-fields`,
    {
      ...auth,
      body: {
        description: "Shared live-backend contract field",
        enabled: true,
        key: "live_flag",
        label: "Live flag",
        operation: { type: "first_non_null", paths: ["/live_backend_test"] },
        result_type: "boolean",
      },
      expected: 201,
    },
  );
  expectId(sharedComputed.data.definition, "Created shared computed field");
  assert(sharedComputed.data.state?.class_id === hubuumClass.data.id, "Shared field response is missing class state.");
  pass("created shared computed field");

  const personalComputed = await request("POST", "/api/v1/iam/me/computed-fields", {
    ...auth,
    body: {
      class_id: hubuumClass.data.id,
      description: "Personal live-backend contract field",
      enabled: true,
      key: "live_suffix",
      label: "Live suffix",
      operation: { type: "first_non_null", paths: ["/suffix"] },
      result_type: "string",
    },
    expected: 201,
  });
  expectId(personalComputed.data, "Created personal computed field");
  pass("created personal computed field");

  const computedPreview = await request(
    "POST",
    `/api/v1/classes/${hubuumClass.data.id}/computed-fields/preview`,
    {
      ...auth,
      body: {
        data: { live_backend_test: true },
        definition: {
          description: "Preview",
          enabled: true,
          key: "preview_flag",
          label: "Preview flag",
          operation: { type: "first_non_null", paths: ["/live_backend_test"] },
          result_type: "boolean",
        },
      },
    },
  );
  assert(computedPreview.data.value === true, "Computed preview should return true.");
  pass("previewed a computed field against sample data");

  const computedObject = await request(
    "GET",
    `/api/v1/classes/${hubuumClass.data.id}/${hubuumObject.data.id}`,
    { ...auth, query: { include: "computed" } },
  );
  assert(computedObject.data.computed?.shared?.values?.live_flag === true, "Shared computed value is missing.");
  assert(computedObject.data.computed?.personal?.values?.live_suffix === suffix, "Personal computed value is missing.");
  pass("read shared and personal computed values on an object");

  const sharedDefinitions = await request(
    "GET",
    `/api/v1/classes/${hubuumClass.data.id}/computed-fields`,
    auth,
  );
  expectArray(sharedDefinitions.data.definitions, "Shared computed definitions");
  const personalDefinitions = await request("GET", "/api/v1/iam/me/computed-fields", {
    ...auth,
    query: { class_id: hubuumClass.data.id },
  });
  expectArray(personalDefinitions.data, "Personal computed definitions");
  pass("listed shared and personal computed definitions");

  const classNamePath = encodeURIComponent(hubuumClass.data.name);
  const nameAddressedClass = await request(
    "GET",
    `/api/v1/classes/by-name/${classNamePath}`,
    auth,
  );
  assert(nameAddressedClass.data.id === hubuumClass.data.id, "By-name class read resolved the wrong class.");
  await request("PATCH", `/api/v1/classes/by-name/${classNamePath}`, {
    ...auth,
    body: { description: "Updated through the v0.0.3 by-name route" },
  });
  pass("read and updated a class through numeric-safe name addressing");

  const secondObjectName = `live_object_second_${suffix}`;
  const secondObject = await request(
    "POST",
    `/api/v1/classes/by-name/${classNamePath}/objects`,
    {
      ...auth,
      body: {
        data: { live_backend_test: true, suffix: `${suffix}_second` },
        description: "Created without class or collection IDs",
        name: secondObjectName,
      },
      expected: 201,
    },
  );
  expectId(secondObject.data, "Name-addressed object creation");
  const secondObjectNamePath = encodeURIComponent(secondObjectName);
  const nameAddressedObject = await request(
    "GET",
    `/api/v1/classes/by-name/${classNamePath}/objects/by-name/${secondObjectNamePath}`,
    auth,
  );
  assert(nameAddressedObject.data.id === secondObject.data.id, "By-name object read resolved the wrong object.");
  await request(
    "PATCH",
    `/api/v1/classes/by-name/${classNamePath}/objects/by-name/${secondObjectNamePath}`,
    { ...auth, body: { description: "Updated through the v0.0.3 by-name route" } },
  );
  const nameAddressedObjects = await request(
    "GET",
    `/api/v1/classes/by-name/${classNamePath}/objects`,
    { ...auth, query: { limit: 25 } },
  );
  expectArray(nameAddressedObjects.data, "Name-addressed class objects");
  assert(
    nameAddressedObjects.data.some((item) => item.id === secondObject.data.id),
    "Name-addressed object list omitted the created object.",
  );
  pass("created, listed, read, and updated objects through name-addressed routes");

  const jsonPatchHeaders = { "Content-Type": "application/json-patch+json" };
  const idPatchedObject = await request(
    "PATCH",
    `/api/v1/classes/${hubuumClass.data.id}/${hubuumObject.data.id}/data`,
    {
      ...auth,
      body: [
        { op: "test", path: "/live_backend_test", value: true },
        { op: "add", path: "/patched_by_id", value: true },
      ],
      headers: jsonPatchHeaders,
    },
  );
  assert(idPatchedObject.data.data?.patched_by_id === true, "ID-addressed JSON Patch did not persist.");
  const namePatchedObject = await request(
    "PATCH",
    `/api/v1/classes/by-name/${classNamePath}/objects/by-name/${secondObjectNamePath}/data`,
    {
      ...auth,
      body: [
        { op: "test", path: "/live_backend_test", value: true },
        { op: "add", path: "/patched_by_name", value: true },
      ],
      headers: jsonPatchHeaders,
    },
  );
  assert(
    namePatchedObject.data.data?.patched_by_name === true,
    "Name-addressed JSON Patch did not persist.",
  );
  pass("applied guarded RFC 6902 object-data patches by ID and name");

  await verifyHistoryRestores({ request, auth, classId: hubuumClass.data.id, objectId: hubuumObject.data.id });
  pass("verified exact history lookup, guarded restoration, atomic conflicts, and normal audit/history production");

  const computedQuery = await request(
    "GET",
    `/api/v1/classes/${hubuumClass.data.id}/`,
    {
      ...auth,
      query: {
        "computed.shared.live_flag__equals": true,
        include: "computed",
        limit: 25,
        sort: "computed.personal.live_suffix.desc",
      },
    },
  );
  expectArray(computedQuery.data, "Computed object query");
  assert(computedQuery.data.length === 2, "Computed filtering should match both live objects.");
  assert(
    computedQuery.data[0]?.id === secondObject.data.id,
    "Computed descending sort returned an unexpected first object.",
  );
  assert(hasHeader(computedQuery.headers, "x-page-limit"), "Computed query omitted X-Page-Limit.");
  pass("filtered and cursor-sorted class objects by computed fields");

  const idAggregates = await request(
    "GET",
    `/api/v1/classes/${hubuumClass.data.id}/object-aggregates`,
    {
      ...auth,
      query: {
        "computed.shared.live_flag__equals": true,
        group_by: "computed.shared.live_flag",
        limit: 1,
        sort: "object_count.desc",
      },
    },
  );
  expectArray(idAggregates.data, "ID-addressed object aggregates");
  assert(idAggregates.data[0]?.object_count === 2, "Computed aggregate count should include both objects.");
  assert(hasHeader(idAggregates.headers, "x-total-count"), "Aggregates omitted X-Total-Count.");
  assert(hasHeader(idAggregates.headers, "x-page-limit"), "Aggregates omitted X-Page-Limit.");
  const nameAggregates = await request(
    "GET",
    `/api/v1/classes/by-name/${classNamePath}/object-aggregates`,
    { ...auth, query: { group_by: "name", limit: 25, sort: "dimensions.asc" } },
  );
  expectArray(nameAggregates.data, "Name-addressed object aggregates");
  assert(nameAggregates.data.length === 2, "Name-addressed aggregation should return two name groups.");
  pass("queried permission-aware object aggregates by ID and name");

  await verifyAdvancedSearch({ request, auth, collection: collection.data, peerCollection: peerCollection.data,
    hubuumClass: hubuumClass.data, objects: [hubuumObject.data, secondObject.data],
    hasHydration: Boolean(openapi.data.paths?.["/api/v1/search/hydrate"]?.post) });
  pass("executed structured search targets, grouped collection alternatives, NOT, cursor paging, related filters and hydration capability");

  const classByNameReadPaths = ["permissions", "related/classes", "related/relations", "related/graph"];
  for (const suffixPath of classByNameReadPaths) {
    await request("GET", `/api/v1/classes/by-name/${classNamePath}/${suffixPath}`, auth);
  }
  const objectByNameReadPaths = ["related/objects", "related/relations", "related/graph"];
  for (const suffixPath of objectByNameReadPaths) {
    await request(
      "GET",
      `/api/v1/classes/by-name/${classNamePath}/objects/by-name/${secondObjectNamePath}/${suffixPath}`,
      auth,
    );
  }
  pass("read all class- and object-rooted by-name views");

  const disposableObjectName = `live_disposable_object_${suffix}`;
  await request("POST", `/api/v1/classes/by-name/${classNamePath}/objects`, {
    ...auth,
    body: {
      data: {},
      description: "Disposable object for by-name delete coverage",
      name: disposableObjectName,
    },
    expected: 201,
  });
  await request(
    "DELETE",
    `/api/v1/classes/by-name/${classNamePath}/objects/by-name/${encodeURIComponent(disposableObjectName)}`,
    { ...auth, expected: 204 },
  );
  const disposableClassName = `live_disposable_class_${suffix}`;
  await request("POST", "/api/v1/classes", {
    ...auth,
    body: {
      collection_id: collection.data.id,
      description: "Disposable class for by-name delete coverage",
      json_schema: {},
      name: disposableClassName,
      validate_schema: false,
    },
    expected: 201,
  });
  await request("DELETE", `/api/v1/classes/by-name/${encodeURIComponent(disposableClassName)}`, {
    ...auth,
    expected: 204,
  });
  pass("deleted disposable objects and classes through by-name routes");

  const rebuild = await request(
    "POST",
    `/api/v1/classes/${hubuumClass.data.id}/computed-fields/rebuild`,
    { ...auth, expected: 202 },
  );
  assert(rebuild.data.class_id === hubuumClass.data.id, "Computed rebuild response has the wrong class.");
  pass("queued a shared computed-field rebuild");

  const backup = await request("POST", "/api/v1/backups", {
    ...auth,
    body: { include_history: false },
    expected: 202,
  });
  expectId(backup.data, "Created backup task");
  const completedBackup = await waitFor(
    `backup task ${backup.data.id}`,
    async () => {
      const task = await request("GET", `/api/v1/backups/${backup.data.id}`, auth);
      if (task.data.status === "failed" || task.data.status === "cancelled") {
        throw new Error(`Backup task ended with ${task.data.status}.`);
      }
      return task.data.status === "succeeded" ? task.data : null;
    },
    { attempts: 60, intervalMs: 250 },
  );
  assert(completedBackup.details?.backup?.output_available, "Backup output should be available.");
  assert(completedBackup.execution_deadline_at, "Claimed backup must retain its execution deadline.");
  pass("created and completed a backup task");

  await verifyTaskDiscovery({ request, auth, completedBackup, classId: hubuumClass.data.id });
  pass("verified retained task discovery, false option filters, resource filters, output state, cursor pagination, and invalid combinations");

  const backupOutput = await request("GET", `/api/v1/backups/${backup.data.id}/output`, auth);
  assert(backupOutput.data.backup_version === backupVersion, `Backup document should use format version ${backupVersion}.`);
  assert(hasHeader(backupOutput.headers, "digest"), "Backup output should include Digest.");
  assert(
    hasHeader(backupOutput.headers, "x-hubuum-backup-sha256"),
    "Backup output should include X-Hubuum-Backup-SHA256.",
  );
  if (hasSchemaEvolution) {
    for (const section of ["class_schema_revisions", "class_schema_state", "object_schema_evidence"]) {
      assert(backupOutput.data.state?.sections?.[section], `Backup is missing ${section}.`);
    }
  }
  pass("downloaded backup output with integrity metadata");

  const stagedRestore = await request("POST", "/api/v1/restores", {
    ...auth,
    body: backupOutput.data,
    expected: 201,
  });
  expectId(stagedRestore.data, "Staged restore");
  assert(
    typeof stagedRestore.data.restore_capability === "string" &&
      stagedRestore.data.restore_capability.length > 0,
    "Staged restore should return a one-time capability.",
  );
  assert(stagedRestore.data.validation?.backup_version === backupVersion, `Restore validation should report backup version ${backupVersion}.`);
  const restoreStatus = await request(
    "GET",
    `/api/v1/restores/${stagedRestore.data.id}/status`,
    {
      ...auth,
      headers: { "X-Hubuum-Restore-Capability": stagedRestore.data.restore_capability },
    },
  );
  assert(restoreStatus.data.status === "validated", "Staged restore should remain validated.");
  pass("staged and inspected a restore without replacing live data");

  const limitedGroup = await request("POST", "/api/v1/iam/groups", {
    ...auth,
    body: {
      description: "Limited group for frontend live backend contract tests",
      groupname: `live_limited_group_${suffix}`,
    },
    expected: 201,
  });
  expectId(limitedGroup.data, "Created limited group");
  pass("created limited IAM group");

  const limitedPassword = `LiveBackendTest_${suffix}!`;
  const limitedUserBody = {
    email: `live_${suffix}@example.test`,
    name: `live_user_${suffix}`,
    password: limitedPassword,
    proper_name: "Live Backend Test User",
  };
  const limitedUser = await credentialRequest(request, adminPassword,
    "POST", "/api/v1/iam/users",
    { ...auth, body: limitedUserBody, expected: 201 },
    { kind: "create_user", user: limitedUserBody },
  );
  expectId(limitedUser.data, "Created limited user");
  pass("created limited user");

  await request(
    "POST",
    `/api/v1/iam/groups/${limitedGroup.data.id}/members/${limitedUser.data.id}`,
    { ...auth, expected: 201 },
  );
  pass("added limited user to limited group");

  let limitedToken = await loginAs(limitedUser.data.name, limitedPassword);
  const limitedEventsBeforeReadAudit = await request("GET", `/api/v1/collections/${collection.data.id}/events`, {
    token: limitedToken,
  });
  expectArray(limitedEventsBeforeReadAudit.data, "Limited events before ReadAudit");
  assert(
    limitedEventsBeforeReadAudit.data.length === 0,
    "Limited user without ReadAudit should not see collection events.",
  );
  pass("limited user without ReadAudit receives no collection events");

  await request(
    "PUT",
    `/api/v1/collections/${collection.data.id}/permissions/group/${limitedGroup.data.id}`,
    {
      ...auth,
      body: ["ReadAudit"],
      expected: [200, 204],
    },
  );
  pass("granted limited group ReadAudit only");

  const limitedGroupPermissions = await request(
    "GET",
    `/api/v1/collections/${collection.data.id}/permissions/group/${limitedGroup.data.id}`,
    auth,
  );
  assert(
    includesPermission(limitedGroupPermissions.data, limitedGroup.data.id, "has_read_audit"),
    "Limited group permissions should persist ReadAudit.",
  );
  pass("verified limited group ReadAudit permission");

  limitedToken = await loginAs(limitedUser.data.name, limitedPassword);
  const limitedPermissions = await request("GET", "/api/v1/iam/me/permissions", {
    token: limitedToken,
  });
  expectArray(limitedPermissions.data, "Current user permissions");
  assert(
    JSON.stringify(limitedPermissions.data).includes("ReadAudit"),
    "Limited user effective permissions should include ReadAudit.",
  );
  assert(
    !JSON.stringify(limitedPermissions.data).includes("ManageEventSubscription"),
    "Limited user should not have ManageEventSubscription yet.",
  );
  pass("limited user effective permissions include ReadAudit but not ManageEventSubscription");

  const limitedEventsAfterReadAudit = await request("GET", `/api/v1/collections/${collection.data.id}/events`, {
    token: limitedToken,
  });
  expectArray(limitedEventsAfterReadAudit.data, "Limited events after ReadAudit");
  assert(
    limitedEventsAfterReadAudit.data.length > 0,
    "Limited user with ReadAudit should see collection events.",
  );
  pass("limited user with ReadAudit can read collection events");

  const principalPermissions = await request(
    "GET",
    `/api/v1/collections/${collection.data.id}/permissions/principal/${limitedUser.data.id}`,
    { ...auth, query: { limit: 25 } },
  );
  expectArray(principalPermissions.data, "Principal collection permissions");
  pass("listed limited user's effective collection permissions");

  const readAuditGroups = await request(
    "GET",
    `/api/v1/collections/${collection.data.id}/has_permissions/ReadAudit`,
    { ...auth, query: { limit: 25 } },
  );
  expectArray(readAuditGroups.data, "Groups with ReadAudit");
  pass("listed groups with ReadAudit permission");

  const globalEvents = await request("GET", "/api/v1/events", {
    ...auth,
    query: {
      entity_id: collection.data.id,
      entity_type: "collection",
      limit: 25,
      sort: "-occurred_at",
    },
  });
  expectArray(globalEvents.data, "Global events");
  assert(hasHeader(globalEvents.headers, "x-total-count"), "Global events should include X-Total-Count.");
  pass("read global audit/event feed with filters");

  const eventPageOne = await request("GET", "/api/v1/events", {
    ...auth,
    query: { limit: 1, sort: "-occurred_at" },
  });
  expectArray(eventPageOne.data, "First event page");
  assert(hasHeader(eventPageOne.headers, "x-total-count"), "Event page should include X-Total-Count.");
  const eventCursor = eventPageOne.headers.get("x-next-cursor");
  if (eventCursor) {
    const eventPageTwo = await request("GET", "/api/v1/events", {
      ...auth,
      query: { cursor: eventCursor, limit: 1, sort: "-occurred_at" },
    });
    expectArray(eventPageTwo.data, "Second event page");
  }
  pass("validated event cursor pagination headers");

  const filteredEvents = await request("GET", "/api/v1/events", {
    ...auth,
    query: {
      action: "created",
      actor_kind: "user",
      actor_user_id: adminUserId,
      entity_type: "collection",
      limit: 10,
      collection_id: collection.data.id,
      sort: "-occurred_at",
    },
  });
  expectArray(filteredEvents.data, "Filtered events");
  assert(filteredEvents.data.length > 0, "Filtered events should include collection creation.");
  pass("read event feed with action, actor, entity type, and collection filters");

  const collectionEvents = await request("GET", `/api/v1/collections/${collection.data.id}/events`, {
    ...auth,
    query: { limit: 25, sort: "-occurred_at" },
  });
  expectArray(collectionEvents.data, "Collection events");
  pass("read collection event feed");

  const groupEvents = await request("GET", `/api/v1/iam/groups/${group.data.id}/events`, {
    ...auth,
    query: { limit: 25, sort: "-occurred_at" },
  });
  expectArray(groupEvents.data, "Group events");
  pass("read group event feed");

  const classEvents = await request("GET", `/api/v1/classes/${hubuumClass.data.id}/events`, {
    ...auth,
    query: { limit: 25, sort: "-occurred_at" },
  });
  expectArray(classEvents.data, "Class events");
  pass("read class event feed");

  const objectEvents = await request(
    "GET",
    `/api/v1/classes/${hubuumClass.data.id}/${hubuumObject.data.id}/events`,
    {
      ...auth,
      query: { limit: 25, sort: "-occurred_at" },
    },
  );
  expectArray(objectEvents.data, "Object events");
  pass("read object event feed");

  const collectionHistory = await request("GET", `/api/v1/collections/${collection.data.id}/history`, {
    ...auth,
    query: { limit: 25 },
  });
  expectArray(collectionHistory.data, "Collection history");
  assert(hasHeader(collectionHistory.headers, "x-total-count"), "Collection history should include X-Total-Count.");
  pass("read collection history");

  const classHistory = await request("GET", `/api/v1/classes/${hubuumClass.data.id}/history`, {
    ...auth,
    query: { limit: 25 },
  });
  expectArray(classHistory.data, "Class history");
  pass("read class history");

  const objectHistory = await request(
    "GET",
    `/api/v1/classes/${hubuumClass.data.id}/${hubuumObject.data.id}/history`,
    {
      ...auth,
      query: { limit: 25 },
    },
  );
  expectArray(objectHistory.data, "Object history");
  pass("read object history");

  const asOfBeforeUpdates = new Date().toISOString();
  await delay(25);

  const sink = await request("POST", "/api/v1/event-sinks", {
    ...auth,
    body: {
      config: {},
      enabled: true,
      kind: "webhook",
      name: `live_sink_${suffix}`,
    },
    expected: 201,
  });
  expectId(sink.data, "Created event sink");
  pass("created event sink");

  const loadedSink = await request("GET", `/api/v1/event-sinks/${sink.data.id}`, auth);
  expectId(loadedSink.data, "Loaded event sink");
  pass("loaded event sink");

  const patchedSink = await request("PATCH", `/api/v1/event-sinks/${sink.data.id}`, {
    ...auth,
    body: {
      enabled: false,
      name: `live_sink_disabled_${suffix}`,
      secret_ref: "live-test-secret-ref",
      config: { destination_url: "https://example.test/events" },
    },
  });
  assert(patchedSink.data.enabled === false, "Patched sink should be disabled.");
  assert(patchedSink.data.name === `live_sink_disabled_${suffix}`, "Patched sink should preserve name.");
  pass("patched event sink");

  await request("PATCH", `/api/v1/event-sinks/${sink.data.id}`, {
    ...auth,
    body: { enabled: true, name: `live_sink_${suffix}`, secret_ref: null },
  });
  pass("re-enabled event sink");

  await request("POST", "/api/v1/event-sinks", {
    ...auth,
    body: {
      config: {},
      enabled: true,
      kind: "not-a-real-sink-kind",
      name: `invalid_sink_${suffix}`,
    },
    expected: 400,
  });
  pass("rejected invalid event sink kind");

  const sinks = await request("GET", "/api/v1/event-sinks", auth);
  expectArray(sinks.data, "Event sinks");
  pass("listed event sinks");

  // Shared sink use requires an explicit grant to this collection.
  await request("PUT", `/api/v1/event-sinks/${sink.data.id}/collections/${collection.data.id}`, {
    ...auth, expected: 204,
  });

  const deliverySubscription = await request(
    "POST",
    `/api/v1/collections/${collection.data.id}/event-subscriptions`,
    {
      ...auth,
      body: {
        actions: ["updated"],
        description: "Delivery lifecycle subscription",
        enabled: true,
        entity_types: ["collection"],
        filter: {
          actor_kinds: ["user"],
          actor_user_ids: [adminUserId],
          entity_ids: [collection.data.id],
          collection_ids: [collection.data.id],
        },
        name: `live_delivery_subscription_${suffix}`,
        routing: { url: "https://example.test/events" },
        sink_id: sink.data.id,
      },
      expected: 201,
    },
  );
  expectId(deliverySubscription.data, "Created delivery subscription");
  pass("created active delivery subscription");

  const disabledSink = await request("POST", "/api/v1/event-sinks", {
    ...auth,
    body: {
      config: {},
      enabled: false,
      kind: "webhook",
      name: `live_disabled_sink_${suffix}`,
    },
    expected: 201,
  });
  expectId(disabledSink.data, "Created disabled event sink");
  pass("created disabled event sink");

  await request("PUT", `/api/v1/event-sinks/${disabledSink.data.id}/collections/${collection.data.id}`, {
    ...auth, expected: 204,
  });

  const disabledSubscription = await request(
    "POST",
    `/api/v1/collections/${collection.data.id}/event-subscriptions`,
    {
      ...auth,
      body: {
        actions: ["updated"],
        description: "Disabled sink subscription",
        enabled: true,
        entity_types: ["collection"],
        filter: {
          entity_ids: [collection.data.id],
          collection_ids: [collection.data.id],
        },
        name: `live_disabled_sink_subscription_${suffix}`,
        routing: { url: "https://example.test/events" },
        sink_id: disabledSink.data.id,
      },
      expected: 201,
    },
  );
  expectId(disabledSubscription.data, "Created disabled-sink subscription");
  pass("created subscription for disabled sink");

  await request(
    "POST",
    `/api/v1/collections/${collection.data.id}/event-subscriptions`,
    {
      expected: 403,
      token: limitedToken,
      body: {
        actions: ["created"],
        enabled: true,
        entity_types: ["collection"],
        name: `limited_denied_subscription_${suffix}`,
        routing: { url: "https://example.test/events" },
        sink_id: sink.data.id,
      },
    },
  );
  pass("limited user without ManageEventSubscription cannot create subscription");

  await request(
    "POST",
    `/api/v1/collections/${collection.data.id}/permissions/group/${limitedGroup.data.id}/ManageEventSubscription`,
    { ...auth, expected: [200, 201, 204] },
  );
  pass("granted limited group ManageEventSubscription");

  limitedToken = await loginAs(limitedUser.data.name, limitedPassword);
  const limitedSubscription = await request(
    "POST",
    `/api/v1/collections/${collection.data.id}/event-subscriptions`,
    {
      expected: 201,
      token: limitedToken,
      body: {
        actions: ["created"],
        enabled: true,
        entity_types: ["collection"],
        filter: {
          actor_kinds: ["user"],
          collection_ids: [collection.data.id],
        },
        name: `limited_allowed_subscription_${suffix}`,
        routing: { url: "https://example.test/events" },
        sink_id: sink.data.id,
      },
    },
  );
  expectId(limitedSubscription.data, "Limited user subscription");
  pass("limited user with ManageEventSubscription can create subscription");

  await request(
    "DELETE",
    `/api/v1/collections/${collection.data.id}/event-subscriptions/${limitedSubscription.data.id}`,
    { expected: 204, token: limitedToken },
  );
  pass("limited user with ManageEventSubscription can delete subscription");

  const collectionUpdatedName = `live_collection_updated_${suffix}`;
  const classUpdatedName = `live_class_updated_${suffix}`;
  const objectUpdatedName = `live_object_updated_${suffix}`;

  const patchedCollection = await request("PATCH", `/api/v1/collections/${collection.data.id}`, {
    ...auth,
    body: {
      description: "Updated by frontend live backend contract tests",
      name: collectionUpdatedName,
    },
    expected: [200, 202],
  });
  assert(patchedCollection.data.name === collectionUpdatedName, "Collection patch should update name.");
  pass("patched collection for history and delivery checks");

  const firstDelivery = await waitForDelivery(token, deliverySubscription.data.id);
  expectId(firstDelivery, "Generated event delivery");
  pass("created event delivery from collection update");

  const disabledDeliveries = (await listDeliveries(token)).data.filter(
    (delivery) => delivery.subscription_id === disabledSubscription.data.id,
  );
  assert(disabledDeliveries.length === 0, "Disabled sink subscription should not create deliveries.");
  pass("disabled sink subscription does not fan out deliveries");

  await request("PATCH", `/api/v1/collections/${collection.data.id}`, {
    ...auth,
    body: {
      description: "Updated again by frontend live backend contract tests",
      name: `${collectionUpdatedName}_again`,
    },
    expected: [200, 202],
  });
  await waitFor("at least two deliveries for pagination", async () => {
    const deliveries = await listDeliveries(token);
    return deliveries.data.filter((delivery) => delivery.subscription_id === deliverySubscription.data.id)
      .length >= 2;
  });
  pass("created second event delivery for pagination");

  const deliveryPageOne = await listDeliveries(token, { limit: 1, sort: "-updated_at" });
  assert(hasHeader(deliveryPageOne.headers, "x-total-count"), "Deliveries should include X-Total-Count.");
  const deliveryCursor = deliveryPageOne.headers.get("x-next-cursor");
  if (deliveryCursor) {
    const deliveryPageTwo = await listDeliveries(token, {
      cursor: deliveryCursor,
      limit: 1,
      sort: "-updated_at",
    });
    expectArray(deliveryPageTwo.data, "Second delivery page");
  }
  pass("validated event delivery cursor pagination headers");

  const loadedDelivery = await request("GET", `/api/v1/event-deliveries/${firstDelivery.id}`, auth);
  expectId(loadedDelivery.data, "Loaded event delivery");
  pass("loaded event delivery by id");

  const deadDelivery = await request("POST", `/api/v1/event-deliveries/${firstDelivery.id}/dead`, auth);
  assert(deadDelivery.data.delivery?.status === "dead", "Delivery should be marked dead.");
  pass("marked event delivery dead");

  const retriedDelivery = await request("POST", `/api/v1/event-deliveries/${firstDelivery.id}/retry`, auth);
  assert(retriedDelivery.data.delivery?.status !== "dead", "Retried delivery should leave dead state.");
  pass("released event delivery for retry");

  const patchedClass = await request("PATCH", `/api/v1/classes/${hubuumClass.data.id}`, {
    ...auth,
    body: {
      description: "Updated by frontend live backend contract tests",
      name: classUpdatedName,
      ...(hasSchemaEvolution ? {} : { json_schema: { type: "object" }, validate_schema: false }),
    },
    expected: [200, 202],
  });
  assert(patchedClass.data.name === classUpdatedName, "Class patch should update name.");
  pass("patched class for history checks");

  const patchedObject = await request(
    "PATCH",
    `/api/v1/classes/${hubuumClass.data.id}/${hubuumObject.data.id}`,
    {
      ...auth,
      body: {
        data: { live_backend_test: true, patched: true, suffix },
        description: "Updated by frontend live backend contract tests",
        name: objectUpdatedName,
      },
      expected: [200, 202],
    },
  );
  assert(patchedObject.data.name === objectUpdatedName, "Object patch should update name.");
  pass("patched object for history checks");

  const collectionHistoryAfterPatch = await request(
    "GET",
    `/api/v1/collections/${collection.data.id}/history`,
    { ...auth, query: { limit: 1 } },
  );
  expectArray(collectionHistoryAfterPatch.data, "Collection history after patch");
  assert(
    Number(collectionHistoryAfterPatch.headers.get("x-total-count") ?? "0") >= 2,
    "Collection history should contain multiple versions after patch.",
  );
  pass("verified collection history records multiple versions");

  const historyCursor = collectionHistoryAfterPatch.headers.get("x-next-cursor");
  if (historyCursor) {
    const collectionHistoryPageTwo = await request(
      "GET",
      `/api/v1/collections/${collection.data.id}/history`,
      { ...auth, query: { cursor: historyCursor, limit: 1 } },
    );
    expectArray(collectionHistoryPageTwo.data, "Second collection history page");
  }
  pass("validated collection history cursor pagination headers");

  const collectionAsOf = await request(
    "GET",
    `/api/v1/collections/${collection.data.id}/history/as-of`,
    { ...auth, query: { at: asOfBeforeUpdates } },
  );
  expectId(collectionAsOf.data, "Collection as-of history");
  assert(collectionAsOf.data.name === collection.data.name, "Collection as-of should return original name.");
  pass("read collection as-of history");

  const classAsOf = await request("GET", `/api/v1/classes/${hubuumClass.data.id}/history/as-of`, {
    ...auth,
    query: { at: asOfBeforeUpdates },
  });
  expectId(classAsOf.data, "Class as-of history");
  assert(classAsOf.data.name === hubuumClass.data.name, "Class as-of should return original name.");
  pass("read class as-of history");

  const objectAsOf = await request(
    "GET",
    `/api/v1/classes/${hubuumClass.data.id}/${hubuumObject.data.id}/history/as-of`,
    { ...auth, query: { at: asOfBeforeUpdates } },
  );
  expectId(objectAsOf.data, "Object as-of history");
  assert(objectAsOf.data.name === hubuumObject.data.name, "Object as-of should return original name.");
  pass("read object as-of history");

  const subscriptionPayload = {
    actions: ["created"],
    description: "Created by frontend live backend contract tests",
    enabled: true,
    entity_types: ["collection"],
    filter: {
      actor_kinds: ["user"],
      actor_user_ids: [adminUserId],
      correlation_ids: ["00000000-0000-4000-8000-000000000001"],
      entity_ids: [collection.data.id],
      entity_names: [collection.data.name],
      collection_ids: [collection.data.id],
      related_collection_ids: [collection.data.id],
      request_ids: ["00000000-0000-4000-8000-000000000002"],
    },
    name: `live_subscription_${suffix}`,
    routing: { url: "https://example.test/events" },
    sink_id: sink.data.id,
  };
  const subscription = await request(
    "POST",
    `/api/v1/collections/${collection.data.id}/event-subscriptions`,
    {
      ...auth,
      body: subscriptionPayload,
      expected: 201,
    },
  );
  expectId(subscription.data, "Created event subscription");
  assert(
    subscription.data.filter?.collection_ids?.includes(collection.data.id),
    "Created subscription did not preserve collection filter.",
  );
  assert(
    subscription.data.filter?.actor_user_ids?.includes(adminUserId),
    "Created subscription did not preserve actor user filter.",
  );
  assert(
    subscription.data.filter?.entity_names?.includes(collection.data.name),
    "Created subscription did not preserve entity name filter.",
  );
  pass("created collection event subscription with full filter matrix and routing");

  const subscriptions = await request(
    "GET",
    `/api/v1/collections/${collection.data.id}/event-subscriptions`,
    auth,
  );
  expectArray(subscriptions.data, "Event subscriptions");
  assert(
    subscriptions.data.some((item) => item.id === subscription.data.id),
    "Subscription list did not include created subscription.",
  );
  pass("listed collection event subscriptions");

  const loadedSubscription = await request(
    "GET",
    `/api/v1/collections/${collection.data.id}/event-subscriptions/${subscription.data.id}`,
    auth,
  );
  expectId(loadedSubscription.data, "Loaded event subscription");
  pass("loaded collection event subscription");

  const patchedSubscription = await request(
    "PATCH",
    `/api/v1/collections/${collection.data.id}/event-subscriptions/${subscription.data.id}`,
    {
      ...auth,
      body: {
        enabled: false,
        filter: {
          actor_kinds: ["user"],
          entity_ids: [collection.data.id],
          collection_ids: [collection.data.id],
        },
      },
    },
  );
  assert(patchedSubscription.data.enabled === false, "Patched subscription should be disabled.");
  assert(
    patchedSubscription.data.filter?.entity_ids?.includes(collection.data.id),
    "Patched subscription did not preserve entity id filter.",
  );
  pass("patched collection event subscription filter");

  await request(
    "DELETE",
    `/api/v1/collections/${collection.data.id}/permissions/group/${limitedGroup.data.id}/ManageEventSubscription`,
    { ...auth, expected: [200, 204] },
  );
  limitedToken = await loginAs(limitedUser.data.name, limitedPassword);
  await request(
    "POST",
    `/api/v1/collections/${collection.data.id}/event-subscriptions`,
    {
      expected: 403,
      token: limitedToken,
      body: {
        actions: ["created"],
        enabled: true,
        entity_types: ["collection"],
        name: `limited_denied_again_subscription_${suffix}`,
        routing: { url: "https://example.test/events" },
        sink_id: sink.data.id,
      },
    },
  );
  pass("revoking ManageEventSubscription blocks limited subscription creation again");

  const invalidSubscription = await request(
    "POST",
    `/api/v1/collections/${collection.data.id}/event-subscriptions`,
    {
      ...auth,
      body: {
        ...subscriptionPayload,
        actions: ["updated"],
        entity_types: ["object_relation"],
        name: `invalid_subscription_${suffix}`,
      },
      expected: 400,
    },
  );
  assert(invalidSubscription.status === 400, "Invalid subscription should return 400.");
  pass("rejected invalid event subscription catalog combination");

  await request(
    "POST",
    `/api/v1/collections/${collection.data.id}/event-subscriptions`,
    {
      ...auth,
      body: {
        ...subscriptionPayload,
        filter: { actor_kinds: ["anonymous"] },
        name: `invalid_filter_subscription_${suffix}`,
      },
      expected: 400,
    },
  );
  pass("rejected invalid event subscription filter values");

  let systemSubscription;
  if (hasSystemSubscriptions) {
    const previewEvents = await request("GET", "/api/v1/events", {
      ...auth,
      query: { collection_id: collection.data.id, entity_type: "object", limit: 1, include_total: false },
    });
    const previewEvent = previewEvents.data[0];
    assert(previewEvent?.event_id, "A saved object event is required for webhook previews.");
    for (const target of ["slack", "mattermost", "discord"]) {
      const presetSink = await request("POST", "/api/v1/event-sinks", {
        ...auth,
        expected: 201,
        body: {
          name: `live_${target}_${suffix}`,
          kind: "webhook",
          config: webhookPresetConfig(target, "unresolved_preview_secret"),
          delivery_policy: { min_interval_ms: 1000 },
          enabled: false,
        },
      });
      await request("PUT", `/api/v1/event-sinks/${presetSink.data.id}/collections/${collection.data.id}`, {
        ...auth, expected: 204,
      });
      const presetSubscription = await request("POST", `/api/v1/collections/${collection.data.id}/event-subscriptions`, {
        ...auth,
        expected: 201,
        body: {
          name: `live_${target}_subscription_${suffix}`,
          sink_id: presetSink.data.id,
          entity_types: ["object"],
          actions: ["created", "updated"],
          routing: {},
          enabled: false,
        },
      });
      // Preview renders the real template without resolving secrets or sending messages.
      const preview = await request("POST", `/api/v1/event-sinks/${presetSink.data.id}/preview`, {
        ...auth,
        body: { subscription_id: presetSubscription.data.id, event_id: previewEvent.event_id },
      });
      const message = target === "discord" ? preview.data.payload.content : preview.data.payload.text;
      assert(typeof message === "string" && message.includes("[TEST]") && message.includes("Hubuum:"),
        `${target} did not render a marked JSON message.`);
      if (target === "discord") {
        assert(message.length <= 2000, "Discord message exceeded the content limit.");
        assert(preview.data.payload.allowed_mentions?.parse?.length === 0, "Discord preset must disable automatic mentions.");
      }
      await request("DELETE", `/api/v1/collections/${collection.data.id}/event-subscriptions/${presetSubscription.data.id}`, { ...auth, expected: 204 });
      await request("DELETE", `/api/v1/event-sinks/${presetSink.data.id}`, { ...auth, expected: 204 });
      pass(`validated and previewed the ${target} webhook preset without external delivery`);
    }

    systemSubscription = await request("POST", "/api/v1/system-event-subscriptions", {
      ...auth,
      expected: 201,
      body: {
        name: `live_system_subscription_${suffix}`,
        description: "Verify released notification filters and health",
        sink_id: sink.data.id,
        enabled: true,
        entity_types: ["task"],
        actions: ["failed"],
        filter: { task_kinds: ["backup"] },
        routing: { url: "https://example.test/events" },
      },
    });
    assert(systemSubscription.data.filter?.task_kinds?.includes("backup"),
      "System subscription did not preserve task-kind filters.");
    await request("GET", "/api/v1/system-event-subscriptions", {
      token: limitedToken,
      expected: 403,
    });
    pass("created an administrator-only system subscription with task-kind filters");
  }

  const deliveryHealth = await request("GET", "/api/v1/event-deliveries/health", auth);
  assert(deliveryHealth.data.fanout, "Delivery health is missing fanout details.");
  assert(deliveryHealth.data.delivery, "Delivery health is missing delivery details.");
  if (systemSubscription) {
    const health = deliveryHealth.data.subscriptions?.find(
      (entry) => entry.subscription_id === systemSubscription.data.id,
    );
    assert(health?.collection_id === null,
      "System subscription health must return a null collection ID.");
    await request("DELETE", `/api/v1/system-event-subscriptions/${systemSubscription.data.id}`, {
      ...auth,
      expected: 204,
    });
  }
  pass("read event delivery health");

  const deliveries = await request("GET", "/api/v1/event-deliveries", {
    ...auth,
    query: { limit: 50, sort: "-updated_at" },
  });
  expectArray(deliveries.data, "Event deliveries");
  pass("listed event deliveries");

  await request(
    "DELETE",
    `/api/v1/collections/${collection.data.id}/event-subscriptions/${subscription.data.id}`,
    { ...auth, expected: 204 },
  );
  pass("deleted collection event subscription");

  await request(
    "DELETE",
    `/api/v1/collections/${collection.data.id}/event-subscriptions/${deliverySubscription.data.id}`,
    { ...auth, expected: 204 },
  );
  pass("deleted delivery lifecycle subscription");

  await request(
    "DELETE",
    `/api/v1/collections/${collection.data.id}/event-subscriptions/${disabledSubscription.data.id}`,
    { ...auth, expected: 204 },
  );
  pass("deleted disabled-sink subscription");

  await request("DELETE", `/api/v1/event-sinks/${disabledSink.data.id}`, { ...auth, expected: 204 });
  pass("deleted disabled event sink");

  await request("DELETE", `/api/v1/event-sinks/${sink.data.id}`, { ...auth, expected: 204 });
  pass("deleted event sink");

  if (process.env.HUBUUM_LIVE_DISPOSABLE_RESTORE === "1") {
    // This suite owns the disposable database. Restore only after every other
    // check, because successful replacement invalidates all existing tokens.
    const confirmation = {
      confirmation: "REPLACE ALL HUBUUM DATA",
      restore_capability: stagedRestore.data.restore_capability,
      sha256: stagedRestore.data.sha256,
    };
    const confirmedRestore = await credentialRequest(request, adminPassword,
      "POST", `/api/v1/restores/${stagedRestore.data.id}/confirm`,
      { ...auth, body: confirmation, expected: 202 },
      { kind: "confirm_restore", restore_id: stagedRestore.data.id, confirmation },
    );
    assert(confirmedRestore.data.status === "confirmed", "Restore should be queued.");
    pass("confirmed a restore asynchronously with HTTP 202");

    await waitFor("restore terminal receipt", async () => {
      const status = await request("GET", `/api/v1/restores/${stagedRestore.data.id}/status`, {
        headers: { "X-Hubuum-Restore-Capability": stagedRestore.data.restore_capability },
        expected: [200, 503],
      });
      if (status.status === 503) return null;
      assert(status.data.status !== "failed", `Isolated restore executor failed: ${status.data.error ?? "no public error reported"}`);
      return status.data.status === "succeeded" ? status.data : null;
    }, { attempts: 120, intervalMs: 500 });
    pass("read the completed restore receipt with capability authentication only");
    await request("GET", "/api/v1/iam/me", { ...auth, expected: 401 });
    pass("verified database replacement invalidated the old bearer session");

  }

  console.log(`Live backend contract suite passed against ${baseUrl}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
