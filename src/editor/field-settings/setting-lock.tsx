// src/editor/field-settings/setting-lock.tsx
import { Flex, Text } from "@chakra-ui/react";
import { Lock } from "lucide-react";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { findLockedSetting } from "../../schema/locked-settings";
import type { LockedSetting } from "../../schema/types";

/**
 * How a settings control learns that the Consumer froze the setting it edits
 * (ADR-0011).
 *
 * A **context**, not a prop on `SettingsProps`, and read by the *control*
 * rather than by the settings editor that arranges the controls. That is what
 * makes honouring the lock the default: a control already knows which settings
 * key it writes, so declaring that key is all it takes, and every settings
 * editor built out of fieldkit's controls — a Consumer's included — gets the
 * lock without a line of its own.
 *
 * The gap ADR-0011 names is a settings component that renders its own raw
 * controls and never reaches this hook. That component still renders an
 * editable control over a frozen setting; what it can no longer do is write it
 * — `SettingsSection` puts every frozen key back through
 * `restoreLockedSettings` on the way out.
 */
const NOTHING_FROZEN: LockedSetting[] = [];

const SettingLockContext = createContext<LockedSetting[]>(NOTHING_FROZEN);

/** The padlock's accessible name when no reason stands beside it: English
 * unless the host says otherwise, so a control mounted outside the config
 * panel still names its padlock. `EditorLabels.settingLocked` overrides it. */
export const DEFAULT_SETTING_LOCKED_LABEL = "Locked";

/** A context of its own beside the frozen list, so `useSettingLock`'s answer —
 * and every control memoised on it — does not change with the host's labels. */
const SettingLockedLabelContext = createContext<string>(
	DEFAULT_SETTING_LOCKED_LABEL,
);

/** What `useSettingLock` tells a control about the setting it edits. */
export interface SettingLock {
	/** The settings key asked about — carried back so a control can render the
	 * lock without repeating the key. */
	key: string;
	locked: boolean;
	/** The Consumer's own prose. `undefined` when the setting is not frozen, or
	 * when the Consumer froze it without saying why. */
	reason: string | undefined;
}

export interface SettingLockProviderProps {
	/** Straight from the Field's `config.locked_settings`. Absent means nothing
	 * is frozen, which is the ordinary case. */
	locked: LockedSetting[] | undefined;
	/** The padlock's accessible name where the Consumer froze a setting
	 * without a reason — the host's `EditorLabels.settingLocked`. Absent means
	 * `"Locked"`. */
	lockedLabel?: string;
	children: ReactNode;
}

/**
 * Publishes one Field's frozen settings to the controls below it.
 *
 * Mounted by the config panel's Type settings section, around the plugin's own
 * settings editor — the one place that knows both the Field and the component
 * editing its settings.
 */
export function SettingLockProvider({
	locked,
	lockedLabel = DEFAULT_SETTING_LOCKED_LABEL,
	children,
}: SettingLockProviderProps) {
	const value = Array.isArray(locked) ? locked : NOTHING_FROZEN;
	return (
		<SettingLockContext.Provider value={value}>
			<SettingLockedLabelContext.Provider value={lockedLabel}>
				{children}
			</SettingLockedLabelContext.Provider>
		</SettingLockContext.Provider>
	);
}
SettingLockProvider.displayName = "SettingLockProvider";

/**
 * Whether the Consumer froze `settingsKey`, and why.
 *
 * Outside a provider — a settings editor mounted in a Storybook story, or in a
 * Consumer's own panel — nothing is ever frozen, on the same terms as
 * `SettingsProps.onDrillIn`: a control must still render where the config
 * panel is not.
 */
export function useSettingLock(settingsKey: string): SettingLock {
	const locked = useContext(SettingLockContext);
	return useMemo(() => {
		const entry = findLockedSetting(locked, settingsKey);
		return {
			key: settingsKey,
			locked: entry !== undefined,
			reason: typeof entry?.reason === "string" ? entry.reason : undefined,
		};
	}, [locked, settingsKey]);
}

/**
 * The Consumer's reason, rendered beside the control it explains — and nothing
 * at all when the setting is not frozen, so a control can mount it
 * unconditionally.
 *
 * The reason is displayed **as given**. It is deliberately not routed through
 * the editor's `labels` tables: only the Consumer can say "12 contents use this
 * blueprint", and fieldkit never sees that string among its own translations
 * (ADR-0011). The padlock's own name, which is fieldkit's string, is: it comes
 * from `EditorLabels.settingLocked` through `SettingLockProvider`.
 *
 * `reason` is required on `LockedSetting`, so the no-reason branch below is
 * only reachable from a hand-authored Spec that omitted it. The lock still
 * holds — a typo in the prose must not unfreeze a setting — and the Author gets
 * the padlock without an empty sentence beside it. Whether they are told why is
 * the Consumer's to get right.
 */
export function SettingLockReason({ lock }: { lock: SettingLock }) {
	const lockedLabel = useContext(SettingLockedLabelContext);
	if (!lock.locked) return null;
	return (
		<Flex
			align="center"
			gap="1"
			mt="1"
			data-testid={`setting-locked-${lock.key}`}
		>
			{/* Decorative where a reason follows it: the disabled control is what
			    says "you cannot change this", and the sentence beside it says why.
			    With no reason to read, the padlock is the whole message and needs a
			    name of its own. */}
			<Lock
				size={12}
				aria-hidden={lock.reason ? "true" : undefined}
				aria-label={lock.reason ? undefined : lockedLabel}
			/>
			{lock.reason && (
				<Text fontSize="xs" color="fg.muted">
					{lock.reason}
				</Text>
			)}
		</Flex>
	);
}
SettingLockReason.displayName = "SettingLockReason";
