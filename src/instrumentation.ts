export async function register() {
	if (process.env.NEXT_RUNTIME !== "nodejs") return;
	const { requireSupportedNode } = await import("@/lib/node-runtime");
	requireSupportedNode();

	if (!process.env.VALKEY_URL) return;
	const { initializeSetupKey } = await import("@/lib/backend-target");
	try {
		await initializeSetupKey(true);
	} catch {
		console.error(
			"[hubuum-setup] Setup initialization is unavailable; check the frontend configuration and Valkey connection.",
		);
	}
	if (process.env.NEXT_PHASE !== "phase-production-build") {
		const { startAuthenticationCleanup } = await import(
			"@/lib/auth/interaction-cleanup-worker"
		);
		startAuthenticationCleanup();
	}
}
