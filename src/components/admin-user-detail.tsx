"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { WorkbenchDivider } from "@/components/workbench-divider";

import { WorkbenchSections } from "@/components/workbench-sections";
import { AdminPrincipalSettings } from "@/components/admin-principal-settings";
import { PrincipalPermissions } from "@/components/principal-permissions";
import { UserAnonymization } from "@/components/user-anonymization";
import { PrincipalGroupMemberships } from "@/components/principal-group-memberships";
import { PrincipalTokenManager } from "@/components/principal-token-manager";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	deleteApiV1IamUsersByUserId,
	patchApiV1IamUsersByUserId,
} from "@/lib/api/generated/client";
import type { UpdateUser } from "@/lib/api/generated/models";
import { fetchUserListEntry } from "@/lib/api/principal-details";
import { useConfirm } from "@/lib/confirm-context";
import {
	type ConsoleUser,
	formatScopedIdentityName,
	isProviderManagedUser,
	normalizeIdentityScope,
} from "@/lib/identity-scopes";
import { getPasswordConfirmationError } from "@/lib/password-confirmation";
import { trackRecentItem } from "@/lib/recent-items";

type AdminUserDetailProps = {
	userId: number;
};

async function fetchUser(userId: number): Promise<ConsoleUser> {
	return fetchUserListEntry(userId);
}

export function AdminUserDetail({ userId }: AdminUserDetailProps) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const confirm = useConfirm();

	const [properName, setProperName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [passwordConfirmation, setPasswordConfirmation] = useState("");
	const [initialized, setInitialized] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);
	const [formSuccess, setFormSuccess] = useState<string | null>(null);

	const userQuery = useQuery({
		queryKey: ["admin-user", userId],
		queryFn: async () => fetchUser(userId),
	});

	useEffect(() => {
		if (initialized || !userQuery.data) {
			return;
		}

		setProperName(userQuery.data.proper_name ?? "");
		setEmail(userQuery.data.email ?? "");
		setInitialized(true);
	}, [initialized, userQuery.data]);

	useEffect(() => {
		const user = userQuery.data;
		if (!user) {
			return;
		}

		trackRecentItem({
			type: "admin-user",
			id: user.id,
			name: formatScopedIdentityName(user.identity_scope, user.name),
		});
	}, [userQuery.data]);

	const updateMutation = useMutation({
		mutationFn: async (payload: UpdateUser) => {
			const response = await patchApiV1IamUsersByUserId(userId, payload, {
				credentials: "include",
			});

			if (response.status !== 200) {
				throw new Error(
					getApiErrorMessage(response.data, "Failed to update user."),
				);
			}

			return response.data;
		},
		onSuccess: async (updatedUser) => {
			await queryClient.invalidateQueries({ queryKey: ["admin-user", userId] });
			await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
			await queryClient.invalidateQueries({
				queryKey: ["admin-users", "group-detail"],
			});
			setProperName(updatedUser.proper_name ?? "");
			setEmail(updatedUser.email ?? "");
			setPassword("");
			setPasswordConfirmation("");
			setFormError(null);
			setFormSuccess("User updated.");
		},
		onError: (error) => {
			setFormSuccess(null);
			setFormError(
				error instanceof Error ? error.message : "Failed to update user.",
			);
		},
	});

	const deleteMutation = useMutation({
		mutationFn: async () => {
			const response = await deleteApiV1IamUsersByUserId(userId, {
				credentials: "include",
			});

			if (response.status !== 204) {
				throw new Error(
					getApiErrorMessage(response.data, "Failed to delete user."),
				);
			}
		},
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
			await queryClient.invalidateQueries({
				queryKey: ["admin-users", "group-detail"],
			});
			await queryClient.invalidateQueries({ queryKey: ["principal-groups"] });
			router.push("/admin/users");
			router.refresh();
		},
		onError: (error) => {
			setFormSuccess(null);
			setFormError(
				error instanceof Error ? error.message : "Failed to delete user.",
			);
		},
	});

	function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setFormError(null);
		setFormSuccess(null);

		const originalUser = userQuery.data;
		if (!originalUser) {
			setFormError("User data is unavailable.");
			return;
		}
		if (isProviderManagedUser(originalUser)) {
			setFormError("Provider-managed users are read-only in Hubuum.");
			return;
		}
		const passwordError = getPasswordConfirmationError(
			password,
			passwordConfirmation,
		);
		if (passwordError) {
			setFormError(passwordError);
			return;
		}

		const trimmedProperName = properName.trim();
		const trimmedEmail = email.trim();
		const payload: UpdateUser = {};

		const originalProperName = originalUser.proper_name ?? "";
		if (trimmedProperName !== originalProperName) {
			payload.proper_name = trimmedProperName || null;
		}

		const originalEmail = originalUser.email ?? "";
		if (trimmedEmail !== originalEmail) {
			payload.email = trimmedEmail || null;
		}

		if (password) {
			payload.password = password;
		}

		if (!Object.keys(payload).length) {
			setFormSuccess("No changes to save.");
			return;
		}

		updateMutation.mutate(payload);
	}

	async function onDelete() {
		setFormError(null);
		setFormSuccess(null);
		if (userQuery.data && isProviderManagedUser(userQuery.data)) return;
		const confirmed = await confirm({
			title: `Delete user #${userId}?`,
			description: "This removes the user and cannot be undone.",
			confirmLabel: "Delete",
			tone: "danger",
		});
		if (!confirmed) {
			return;
		}

		deleteMutation.mutate();
	}

	if (userQuery.isLoading) {
		return <div className="card">Loading user...</div>;
	}

	if (userQuery.isError) {
		return (
			<div className="card error-banner">
				Failed to load user.{" "}
				{userQuery.error instanceof Error
					? userQuery.error.message
					: "Unknown error"}
			</div>
		);
	}

	const user = userQuery.data;
	if (!user) {
		return <div className="card error-banner">User data is unavailable.</div>;
	}
	const providerManaged = isProviderManagedUser(user);
	return (
		<section className="stack identity-workbench">
			<header className="detail-identity">
				<div className="scope-heading">
					<h2>
						{formatScopedIdentityName(user.identity_scope, user.name)}{" "}
						<span className="muted">#{user.id}</span>
					</h2>
					<Link className="link-chip" href="/admin/users">
						Back to users
					</Link>
				</div>
				<p className="detail-title-meta">Admin user</p>
			</header>

			{providerManaged ? (
				<div className="info-banner">
					This user is managed by the {user.provider_kind ?? "external"}
					provider. Profile changes and deletion must be performed in the source
					system.
				</div>
			) : null}

			<form className="card stack" onSubmit={onSubmit}>
				<h3>User profile</h3>

				<div className="form-grid">
					<label className="control-field">
						<span>Username</span>
						<input value={user.name} readOnly disabled />
					</label>

					<label className="control-field">
						<span>Identity scope</span>
						<input
							value={normalizeIdentityScope(user.identity_scope)}
							readOnly
							disabled
						/>
					</label>

					<label className="control-field">
						<span>Display name</span>
						<input
							value={properName}
							onChange={(event) => setProperName(event.target.value)}
							placeholder="e.g. Alice Doe"
							disabled={providerManaged}
						/>
					</label>

					<label className="control-field">
						<span>Email</span>
						<input
							type="email"
							value={email}
							onChange={(event) => setEmail(event.target.value)}
							placeholder="name@example.com"
							disabled={providerManaged}
						/>
					</label>

					<label className="control-field">
						<span>Password</span>
						<input
							type="password"
							value={password}
							onChange={(event) => setPassword(event.target.value)}
							placeholder="Leave blank to keep the current password"
							autoComplete="new-password"
							disabled={providerManaged}
						/>
					</label>

					<label className="control-field">
						<span>Confirm password</span>
						<input
							type="password"
							value={passwordConfirmation}
							onChange={(event) => setPasswordConfirmation(event.target.value)}
							placeholder="Re-enter the new password"
							autoComplete="new-password"
							disabled={providerManaged}
						/>
					</label>
				</div>

				<div className="muted">
					Created {new Date(user.created_at).toLocaleString()} • Last updated{" "}
					{new Date(user.updated_at).toLocaleString()}
				</div>

				{formError ? <div className="error-banner">{formError}</div> : null}
				{formSuccess ? <div className="muted">{formSuccess}</div> : null}

				<div className="form-actions form-actions--spread">
					<button
						type="submit"
						disabled={
							providerManaged ||
							updateMutation.isPending ||
							deleteMutation.isPending
						}
					>
						{updateMutation.isPending ? "Saving..." : "Save changes"}
					</button>
					<button
						type="button"
						className="danger"
						onClick={onDelete}
						disabled={
							providerManaged ||
							updateMutation.isPending ||
							deleteMutation.isPending
						}
					>
						{deleteMutation.isPending ? "Deleting..." : "Delete user"}
					</button>
				</div>
			</form>

			<WorkbenchSections
				name="Account tools"
				sections={[
					{
						label: "Memberships",
						content: (
							<PrincipalGroupMemberships
								emptyMessage="This user is not a member of any groups."
								exportId={`admin.user.${user.id}.groups`}
								fileName={`${user.name}-group-memberships-view`}
								principalId={user.id}
							/>
						),
					},
					{
						label: "Permissions",
						content: <PrincipalPermissions principalId={user.id} />,
					},
					{
						label: "Settings",
						content: <AdminPrincipalSettings principalId={user.id} />,
					},
					{
						label: "Anonymization",
						content: (
							<UserAnonymization
								userId={user.id}
								onAnonymized={() => {
									setProperName("");
									setEmail("");
									setPassword("");
									setPasswordConfirmation("");
									setInitialized(false);
								}}
							/>
						),
					},
					{
						label: "Tokens",
						content: (
							<PrincipalTokenManager
								authority="admin"
								principalId={user.id}
								targetKind="human"
							/>
						),
					},
				]}
			/>
			<WorkbenchDivider label="Resize profile and tools" leftRem={22} />
		</section>
	);
}
