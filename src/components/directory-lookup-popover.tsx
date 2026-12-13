"use client";

import {
	type InputHTMLAttributes,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { IconSearch } from "@/components/icon-search";
import {
	type DirectoryItem,
	directoryItemDetail,
	directoryItemName,
} from "@/lib/directory-id";
import { useEscapeToCancel } from "@/lib/use-escape-to-cancel";

type DirectoryLookupPopoverProps<T> = {
	disabled?: boolean;
	disabledHint?: string;
	helperText: ReactNode;
	idPrefix: string;
	inputLabel: string;
	showInputLabel?: boolean;
	inputProps?: Pick<
		InputHTMLAttributes<HTMLInputElement>,
		"id" | "pattern" | "required" | "aria-invalid" | "title"
	>;
	inputRef?: RefObject<HTMLInputElement | null>;
	label: string;
	onChange: (value: string) => void;
	onSelect: (item: T) => void;
	options: readonly T[];
	nameOf?: (item: T) => string;
	detailOf?: (item: T) => string | null | undefined;
	placeholder: string;
	value: string;
	variant?: "inline" | "popover";
	triggerLabel?: string;
	triggerAccessibleLabel?: string;
	onOpenChange?: (open: boolean) => void;
	onLoadMore?: () => void;
	loadingMore?: boolean;
	buttonId?: string;
	buttonRef?: RefObject<HTMLButtonElement | null>;
};

export function DirectoryLookupPopover<T extends DirectoryItem>({
	disabled = false,
	disabledHint,
	helperText,
	idPrefix,
	inputLabel,
	showInputLabel = false,
	inputProps,
	inputRef: externalInputRef,
	label,
	onChange,
	onSelect,
	options,
	nameOf = directoryItemName,
	detailOf = directoryItemDetail,
	placeholder,
	value,
	variant = "popover",
	triggerLabel = "Find",
	triggerAccessibleLabel,
	onOpenChange,
	onLoadMore,
	loadingMore = false,
	buttonRef,
	buttonId,
}: DirectoryLookupPopoverProps<T>) {
	const rootRef = useRef<HTMLDivElement | null>(null);
	const triggerRef = useRef<HTMLButtonElement | null>(null);
	const internalInputRef = useRef<HTMLInputElement | null>(null);
	const inputRef = externalInputRef ?? internalInputRef;
	const popoverRef = useRef<HTMLDivElement | null>(null);
	const [open, setOpen] = useState(false);
	const [activeOptionIndex, setActiveOptionIndex] = useState(-1);
	const inline = variant === "inline";
	const activeOption = options[activeOptionIndex];
	const listboxOpen = open && options.length > 0;
	const inputId = inputProps?.id ?? `${idPrefix}-search`;
	const listboxId = `${idPrefix}-options`;
	const helperId = `${idPrefix}-lookup-hint`;
	const popoverId = `${idPrefix}-popover`;
	const visible = inline ? listboxOpen : open;
	useLayoutEffect(() => {
		if (!visible) return;
		const root = rootRef.current;
		const popover = popoverRef.current;
		if (!root || !popover) return;
		const dialog = root.closest<HTMLElement>(".modal-content");
		const position = () => {
			const anchor = root.getBoundingClientRect();
			const bounds = dialog?.getBoundingClientRect();
			if (!inline) {
				const start = (bounds?.left ?? 0) + 8;
				const width = (dialog ?? document.documentElement).clientWidth - 16;
				popover.style.maxWidth = `${width}px`;
				const end = start + width - popover.offsetWidth;
				const preferred = dialog
					? anchor.right - popover.offsetWidth
					: anchor.left;
				const left = Math.max(start, Math.min(preferred, end));
				popover.style.left = `${left - anchor.left}px`;
			}
			if (inline || bounds) {
				const below = (bounds?.bottom ?? window.innerHeight) - anchor.bottom;
				const above = anchor.top - (bounds?.top ?? 0);
				const space = Math.max(above, below) - 8;
				if (bounds) popover.style.maxHeight = `${Math.max(160, space)}px`;
				popover.toggleAttribute(
					"data-above",
					above > below && below < popover.offsetHeight + 8,
				);
			}
		};
		position();
		if (!inline) inputRef.current?.focus();
		const observer = new ResizeObserver(position);
		observer.observe(root);
		observer.observe(popover);
		if (dialog) observer.observe(dialog);
		window.addEventListener("resize", position);
		window.addEventListener("scroll", position, true);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", position);
			window.removeEventListener("scroll", position, true);
		};
	}, [inline, visible, inputRef]);
	useEffect(() => {
		onOpenChange?.(open);
	}, [onOpenChange, open]);

	function optionId(option: T): string {
		return `${idPrefix}-option-${option.id}`;
	}

	function close(restoreFocus = false) {
		setOpen(false);
		setActiveOptionIndex(-1);
		if (restoreFocus) {
			window.setTimeout(() => triggerRef.current?.focus(), 0);
		}
	}

	function select(option: T) {
		onSelect(option);
		close(!inline);
	}

	function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (!options.length) return;

		if (event.key === "ArrowDown") {
			event.preventDefault();
			setOpen(true);
			setActiveOptionIndex((current) =>
				current >= options.length - 1 ? 0 : current + 1,
			);
			return;
		}

		if (event.key === "ArrowUp") {
			event.preventDefault();
			setOpen(true);
			setActiveOptionIndex((current) =>
				current <= 0 ? options.length - 1 : current - 1,
			);
			return;
		}

		if (event.key === "Enter") {
			event.preventDefault();
			if (listboxOpen && activeOption) select(activeOption);
		}
	}

	useEscapeToCancel({
		enabled: visible,
		onCancel: () => close(true),
	});

	useEffect(() => {
		if (!open) return;
		const onPointerDown = (event: PointerEvent) => {
			if (!rootRef.current?.contains(event.target as Node)) {
				setOpen(false);
				setActiveOptionIndex(-1);
			}
		};
		window.addEventListener("pointerdown", onPointerDown);
		return () => window.removeEventListener("pointerdown", onPointerDown);
	}, [open]);

	useEffect(() => {
		if (disabled && open) {
			setOpen(false);
			setActiveOptionIndex(-1);
		}
	}, [disabled, open]);

	useEffect(() => {
		if (!listboxOpen || !activeOption) return;
		document
			.getElementById(`${idPrefix}-option-${activeOption.id}`)
			?.scrollIntoView({ block: "nearest" });
	}, [activeOption, idPrefix, listboxOpen]);

	const combobox = (
		<div className="directory-lookup-combobox">
			<input
				ref={inputRef}
				{...inputProps}
				id={inputId}
				type="search"
				role="combobox"
				value={value}
				disabled={disabled}
				title={disabled ? disabledHint : inputProps?.title}
				onFocus={() => {
					if (inline) setOpen(true);
				}}
				onBlur={(event) => {
					if (inline && !rootRef.current?.contains(event.relatedTarget))
						close();
				}}
				onChange={(event) => {
					setOpen(true);
					setActiveOptionIndex(-1);
					onChange(event.target.value);
				}}
				onKeyDown={onKeyDown}
				placeholder={placeholder}
				autoComplete="off"
				aria-autocomplete="list"
				aria-controls={listboxOpen ? listboxId : undefined}
				aria-describedby={helperId}
				aria-expanded={listboxOpen}
				aria-activedescendant={
					listboxOpen && activeOption ? optionId(activeOption) : undefined
				}
			/>
			{listboxOpen ? (
				<div
					id={listboxId}
					ref={inline ? popoverRef : undefined}
					className="directory-lookup-options"
					role="listbox"
					aria-label={`${label} search results`}
				>
					{options.map((option, index) => {
						const name = nameOf(option);
						const detail = detailOf(option);
						return (
							<button
								key={option.id}
								id={optionId(option)}
								type="button"
								role="option"
								className="directory-lookup-option"
								aria-selected={index === activeOptionIndex}
								tabIndex={-1}
								title={`${name} (#${option.id})`}
								onMouseEnter={() => setActiveOptionIndex(index)}
								onMouseDown={(event) => event.preventDefault()}
								onClick={() => select(option)}
							>
								<span className="directory-lookup-option-name">{name}</span>
								<span className="directory-lookup-option-detail">
									#{option.id}
									{detail ? ` · ${detail}` : ""}
								</span>
							</button>
						);
					})}
				</div>
			) : null}
		</div>
	);

	if (inline) {
		return (
			<div
				className="directory-lookup directory-lookup--inline"
				ref={rootRef}
				data-escape-popover={listboxOpen ? "" : undefined}
			>
				<label
					className={showInputLabel ? undefined : "sr-only"}
					htmlFor={inputId}
				>
					{inputLabel}
				</label>
				{combobox}
				<small id={helperId} className="muted" aria-live="polite">
					{helperText}
				</small>
			</div>
		);
	}

	return (
		<div
			className="directory-lookup"
			ref={rootRef}
			data-escape-popover={open ? "" : undefined}
		>
			<button
				id={buttonId}
				ref={(node) => {
					triggerRef.current = node;
					if (buttonRef) buttonRef.current = node;
				}}
				type="button"
				className="ghost directory-lookup-trigger"
				disabled={disabled}
				aria-label={triggerAccessibleLabel ?? label}
				aria-expanded={open}
				aria-controls={open ? popoverId : undefined}
				title={disabled ? disabledHint : (triggerAccessibleLabel ?? label)}
				onClick={() => {
					if (open) {
						close();
					} else {
						setOpen(true);
					}
				}}
			>
				<IconSearch />
				<span>{triggerLabel}</span>
			</button>
			{open ? (
				<div
					id={popoverId}
					ref={popoverRef}
					className="card directory-lookup-popover"
				>
					<div className="directory-lookup-popover-header">
						<strong>{label}</strong>
						<button type="button" className="ghost" onClick={() => close(true)}>
							Close
						</button>
					</div>
					<label htmlFor={inputId}>{inputLabel}</label>
					{combobox}
					<small id={helperId} className="muted" aria-live="polite">
						{helperText}
					</small>
					{onLoadMore ? (
						<button
							type="button"
							className="ghost"
							onClick={onLoadMore}
							disabled={loadingMore}
						>
							{loadingMore ? "Loading…" : "Load more results"}
						</button>
					) : null}
				</div>
			) : null}
		</div>
	);
}
