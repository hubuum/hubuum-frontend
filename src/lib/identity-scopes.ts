import type {
	GroupResponse,
	LoginUser,
	MembershipPrincipalResponse,
	NewGroup,
	NewUser,
	ServiceAccountResponse,
	UserResponse,
} from "@/lib/api/generated/models";

export const LOCAL_IDENTITY_SCOPE = "local";
export const LOGIN_IDENTITY_SCOPE_STORAGE_KEY = "hubuum.login.identity-scope";

export type ScopedLoginCredentials = LoginUser;
export type ScopedNewUser = NewUser;
export type ScopedNewGroup = NewGroup;
export type ConsoleUser = UserResponse;
export type ConsoleGroup = GroupResponse;
export type ConsolePrincipalMember = MembershipPrincipalResponse;
export type ConsoleServiceAccount = ServiceAccountResponse;

export type AuthenticatedPrincipalIdentity = {
	identityScope: string;
	name: string;
};

export function normalizeIdentityScope(value: unknown): string {
	return typeof value === "string" && value.trim()
		? value.trim()
		: LOCAL_IDENTITY_SCOPE;
}

export function identityDirectoryFilters(query: string) {
	const slash = query.indexOf("/");
	const scope = slash > 0 ? query.slice(0, slash).trim() : "";
	const name = (scope ? query.slice(slash + 1) : query).trim();
	if (!scope && /^\d+$/.test(name)) return { id__in: name };
	return {
		...(scope ? { identity_scope__iequals: scope } : {}),
		...(name ? { name__icontains: name } : {}),
	};
}

// A directory may contain the same name in several scopes, including local.
export function formatDirectoryIdentity(
	entry:
		| { identityScope?: string | null; name: string }
		| Pick<ConsoleGroup, "identity_scope" | "groupname">,
): string {
	const [scope, name] =
		"groupname" in entry
			? [entry.identity_scope, entry.groupname]
			: [entry.identityScope, entry.name];
	return `${normalizeIdentityScope(scope)}/${name}`;
}

export function formatScopedIdentityName(
	identityScope: string | null | undefined,
	name: string,
): string {
	const scope = normalizeIdentityScope(identityScope);
	return scope === LOCAL_IDENTITY_SCOPE ? name : `${scope}/${name}`;
}

export function formatScopedGroupName(
	group: Pick<ConsoleGroup, "groupname"> &
		Partial<Pick<ConsoleGroup, "identity_scope">>,
): string {
	return formatScopedIdentityName(group.identity_scope, group.groupname);
}

export function formatScopedServiceAccountName(
	account: Pick<ConsoleServiceAccount, "name"> &
		Partial<Pick<ConsoleServiceAccount, "identity_scope">>,
): string {
	return formatScopedIdentityName(account.identity_scope, account.name);
}

export function isProviderManagedUser(user: {
	provider_managed?: boolean | null;
}): boolean {
	return user.provider_managed === true;
}

export function isProviderManagedGroup(group: {
	managed_by?: string | null;
}): boolean {
	return Boolean(group.managed_by && group.managed_by !== "local");
}

export function readAuthenticatedPrincipalIdentity(
	payload: unknown,
): AuthenticatedPrincipalIdentity | null {
	if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
		return null;
	}
	const principal = (payload as { principal?: unknown }).principal;
	if (!principal || typeof principal !== "object" || Array.isArray(principal)) {
		return null;
	}
	const value = principal as Record<string, unknown>;
	if (typeof value.name !== "string" || !value.name.trim()) return null;
	return {
		identityScope: normalizeIdentityScope(value.identity_scope),
		name: value.name,
	};
}

export function authenticatedIdentityMatchesRequest(
	identity: AuthenticatedPrincipalIdentity | null,
	requestedScope: string | null | undefined,
): boolean {
	const normalizedRequest = normalizeIdentityScope(requestedScope);
	// Older servers can omit identity information for local login. An explicit
	// identity from another scope must never satisfy the requested scope.
	return identity
		? identity.identityScope === normalizedRequest
		: normalizedRequest === LOCAL_IDENTITY_SCOPE;
}
