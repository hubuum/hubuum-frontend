"use client";

import {
	createContext,
	type ReactNode,
	type RefObject,
	useCallback,
	useContext,
	useRef,
	useState,
} from "react";

import { useDialogAccessibility } from "@/lib/use-dialog-accessibility";

type ConfirmOptions = {
	title: string;
	description?: string;
	confirmLabel?: string;
	cancelLabel?: string;
	tone?: "default" | "danger";
	restoreFocusFallbackRef?: RefObject<HTMLElement | null>;
};

type Choice = "confirm" | "alternative" | "cancel";
type ChoiceOptions = ConfirmOptions & { alternativeLabel?: string };

type PendingConfirm = ChoiceOptions & {
	resolve: (choice: Choice) => void;
};

type ConfirmContextValue = {
	confirm: (options: ConfirmOptions) => Promise<boolean>;
	choose: (options: ChoiceOptions) => Promise<Choice>;
};

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
	const overlayRef = useRef<HTMLDivElement | null>(null);
	const dialogRef = useRef<HTMLElement | null>(null);
	const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(
		null,
	);

	const choose = useCallback((options: ChoiceOptions) => {
		return new Promise<Choice>((resolve) => {
			setPendingConfirm({
				...options,
				resolve,
			});
		});
	}, []);

	const confirm = useCallback(
		async (options: ConfirmOptions) => (await choose(options)) === "confirm",
		[choose],
	);
	const close = useCallback(
		(choice: Choice) => {
			if (!pendingConfirm) {
				return;
			}
			pendingConfirm.resolve(choice);
			setPendingConfirm(null);
		},
		[pendingConfirm],
	);

	const closeDialog = useCallback(() => close("cancel"), [close]);
	useDialogAccessibility({
		open: pendingConfirm !== null,
		onClose: closeDialog,
		dialogRef,
		overlayRef,
		initialFocusSelector: "[data-dialog-initial-focus]",
		restoreFocusFallbackRef: pendingConfirm?.restoreFocusFallbackRef,
	});

	return (
		<ConfirmContext.Provider value={{ confirm, choose }}>
			{children}
			{pendingConfirm ? (
				<div className="modal-overlay" ref={overlayRef}>
					<button
						type="button"
						className="modal-backdrop"
						onClick={() => close("cancel")}
						aria-label="Cancel confirmation"
					/>
					<section
						ref={dialogRef}
						className="modal-panel card confirm-dialog"
						role="alertdialog"
						aria-modal="true"
						aria-labelledby="confirm-dialog-title"
						aria-describedby={
							pendingConfirm.description
								? "confirm-dialog-description"
								: undefined
						}
						tabIndex={-1}
					>
						<header className="modal-header">
							<h3 id="confirm-dialog-title">{pendingConfirm.title}</h3>
						</header>
						<div className="modal-content stack">
							{pendingConfirm.description ? (
								<p id="confirm-dialog-description" className="muted">
									{pendingConfirm.description}
								</p>
							) : null}
							<div className="form-actions form-actions--end">
								<button
									type="button"
									className="ghost"
									onClick={() => close("cancel")}
									data-dialog-initial-focus
								>
									{pendingConfirm.cancelLabel ?? "Cancel"}
								</button>
								{pendingConfirm.alternativeLabel ? (
									<button
										type="button"
										className="danger"
										onClick={() => close("alternative")}
									>
										{pendingConfirm.alternativeLabel}
									</button>
								) : null}
								<button
									type="button"
									className={pendingConfirm.tone === "danger" ? "danger" : ""}
									onClick={() => close("confirm")}
								>
									{pendingConfirm.confirmLabel ?? "Confirm"}
								</button>
							</div>
						</div>
					</section>
				</div>
			) : null}
		</ConfirmContext.Provider>
	);
}

export function useConfirm() {
	const context = useContext(ConfirmContext);
	if (!context) {
		throw new Error("useConfirm must be used within ConfirmProvider");
	}
	return context.confirm;
}

export function useConfirmChoice() {
	const context = useContext(ConfirmContext);
	if (!context)
		throw new Error("useConfirmChoice must be used within ConfirmProvider");
	return context.choose;
}
