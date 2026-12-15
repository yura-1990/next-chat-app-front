export type Session = {
	token: string;
	userId: string;
	username: string;
};

const KEY = "chat-session";

export function loadSession(): Session | null {
	try {
		const raw = localStorage.getItem(KEY);
		return raw ? (JSON.parse(raw) as Session) : null;
	} catch {
		return null;
	}
}

export function saveSession(session: Session) {
	try {
		localStorage.setItem(KEY, JSON.stringify(session));
	} catch {
		// localStorage can throw (private browsing, blocked storage) — the
		// session just won't survive a reload, which is an acceptable
		// degradation rather than a crash.
	}
}

export function clearSession() {
	try {
		localStorage.removeItem(KEY);
	} catch {
		// see saveSession
	}
}

const NOTICE_KEY = "chat-auth-notice";

/** A one-time message for the login screen ("Please sign in again"). */
export function setSignInNotice(message: string) {
	try {
		sessionStorage.setItem(NOTICE_KEY, message);
	} catch {
		// see saveSession
	}
}

/** Reads and clears the login-screen message, if any. */
export function takeSignInNotice(): string | null {
	try {
		const message = sessionStorage.getItem(NOTICE_KEY);
		sessionStorage.removeItem(NOTICE_KEY);
		return message;
	} catch {
		return null;
	}
}
