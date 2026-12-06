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
export const DEFAULT_DEVICE_ENABLED = false;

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
	if (raw === true) {
		return true;
	}
	if (raw === false || raw === null || raw === undefined) {
		return DEFAULT_DEVICE_ENABLED;
	}
	if (typeof raw === "string") {
		const trimmed = raw.trim().toLowerCase();
		if (trimmed === "true" || trimmed === "1") {
			return true;
		}
		if (trimmed === "false" || trimmed === "0") {
			return false;
		}
	}
	return DEFAULT_DEVICE_ENABLED;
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
		return DEFAULT_DEVICE_ENABLED;
	}

	try {
		const raw = storage.getItem(getFallbackStorageKey(app));
		return parseStoredDeviceEnabled(raw);
	} catch {
		return DEFAULT_DEVICE_ENABLED;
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
