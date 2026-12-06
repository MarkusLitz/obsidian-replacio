export interface AppStorageLike {
	appId?: string;
	vault?: {
		getName?: () => string;
	};
	loadLocalStorage?: (key: string) => unknown;
	saveLocalStorage?: (key: string, value: unknown) => void;
}

export interface WebStorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

export const DEVICE_ENABLED_APP_KEY = "replacio:device-enabled";

export function getFallbackStorageKey(app?: AppStorageLike): string {
	let scope = "";
	try {
		if (typeof app?.appId === "string" && app.appId.trim()) {
			scope = app.appId.trim();
		} else {
			const vaultName = app?.vault?.getName?.();
			if (typeof vaultName === "string" && vaultName.trim()) {
				scope = vaultName.trim();
			}
		}
	} catch {
		scope = "";
	}
	return `replacio:${scope || "default"}:device-enabled`;
}

export function parseStoredDeviceEnabled(raw: unknown): boolean {
	if (raw === false) {
		return false;
	}
	if (raw === true || raw === null || raw === undefined) {
		return true;
	}
	if (typeof raw === "string") {
		const trimmed = raw.trim().toLowerCase();
		if (trimmed === "false" || trimmed === "0") {
			return false;
		}
		if (trimmed === "true" || trimmed === "1") {
			return true;
		}
	}
	return true;
}

function safeWindowLocalStorage(): WebStorageLike | null {
	try {
		if (typeof window !== "undefined" && window.localStorage) {
			return window.localStorage;
		}
	} catch {
		// Ignore restricted storage environments
	}
	return null;
}

export function loadDeviceEnabled(
	app?: AppStorageLike,
	fallbackStorage?: WebStorageLike | null
): boolean {
	if (typeof app?.loadLocalStorage === "function") {
		try {
			const raw = app.loadLocalStorage(DEVICE_ENABLED_APP_KEY);
			return parseStoredDeviceEnabled(raw);
		} catch {
			// Fall through to localStorage fallback
		}
	}

	const storage =
		fallbackStorage !== undefined ? fallbackStorage : safeWindowLocalStorage();
	if (!storage) {
		return true;
	}

	try {
		const raw = storage.getItem(getFallbackStorageKey(app));
		return parseStoredDeviceEnabled(raw);
	} catch {
		return true;
	}
}

export function saveDeviceEnabled(
	enabled: boolean,
	app?: AppStorageLike,
	fallbackStorage?: WebStorageLike | null
): void {
	if (typeof app?.saveLocalStorage === "function") {
		try {
			app.saveLocalStorage(DEVICE_ENABLED_APP_KEY, enabled);
			return;
		} catch {
			// Fall through to localStorage fallback
		}
	}

	const storage =
		fallbackStorage !== undefined ? fallbackStorage : safeWindowLocalStorage();
	if (!storage) {
		return;
	}

	try {
		storage.setItem(
			getFallbackStorageKey(app),
			enabled ? "true" : "false"
		);
	} catch {
		// Ignore storage quota or security errors
	}
}

export function isReplacioEffectivelyEnabled(
	globalEnabled: boolean,
	deviceEnabled: boolean
): boolean {
	return globalEnabled && deviceEnabled;
}
