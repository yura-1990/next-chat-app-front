"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	ForgotPinFlow,
	GENERIC_LOCK_ERROR,
	PIN_SUCCESS_MS,
	pause,
} from "@/components/LockPinSteps";
import { PinInput } from "@/components/PinInput";
import {
	ACCENT_COLORS,
	ACCENT_PALETTES,
	type AccentColor,
} from "@/lib/chat/accentColors";
import { ApiError, getMe } from "@/lib/chat/api";
import { lockSession, verifyLock } from "@/lib/chat/lock";
import { markJustUnlocked } from "@/lib/chat/lockSignal";
import {
	describeInvalidPasscode,
	formatClock,
	initialsFor,
	isLockNotEnabledError,
	msUntilNextMinute,
	secondsLeft,
} from "@/lib/chat/lockUi";
import { colorForUsername } from "@/lib/chat/presentation";
import {
	clearSession,
	loadSession,
	type Session,
	setSignInNotice,
} from "@/lib/chat/session";

type Theme = "system" | "light" | "dark";

/**
 * Same theme + accent the chat page applies (`chat-theme`, `chat-accent`
 * in localStorage) — a hard load straight onto /lock gets it too.
 */
function applyStoredAppearance() {
	const root = document.documentElement;
	const storedTheme = localStorage.getItem("chat-theme") as Theme | null;
	const theme: Theme =
		storedTheme && ["system", "light", "dark"].includes(storedTheme)
			? storedTheme
			: "system";
	root.dataset.theme = theme;
	const storedAccent = localStorage.getItem(
		"chat-accent",
	) as AccentColor | null;
	if (storedAccent && ACCENT_COLORS.includes(storedAccent)) {
		const isDark =
			theme === "dark" ||
			(theme === "system" &&
				window.matchMedia("(prefers-color-scheme: dark)").matches);
		const palette = ACCENT_PALETTES[storedAccent][isDark ? "dark" : "light"];
		root.style.setProperty("--accent", palette.accent);
		root.style.setProperty("--accent-dark", palette.accentDark);
		root.style.setProperty("--accent-wash", palette.accentWash);
	}
}

type Profile = { name: string; avatarUrl: string | null };

/**
 * App Lock v2: the lock lives on its own route, so the chat page and all
 * of its in-memory data are gone while this shows. The device session is
 * locked server-side too — only `/me` and `/security/lock/*` answer until
 * the passcode (or the account password, via "Forgot passcode?") unlocks it.
 */
export default function LockPage() {
	const router = useRouter();
	const [session, setSession] = useState<Session | null>(null);
	const pageRef = useRef<HTMLElement>(null);

	// Typing anywhere on the page goes into the passcode boxes, even when
	// the field lost focus (clicked elsewhere, window re-focused).
	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.ctrlKey || event.metaKey || event.altKey) return;
			const active = document.activeElement as HTMLElement | null;
			if (active?.closest("input, textarea, select")) return;
			if (event.key.length !== 1 && event.key !== "Backspace") return;
			pageRef.current
				?.querySelector<HTMLInputElement>(".pin-input-field:not(:disabled)")
				?.focus();
		}
		function onWindowFocus() {
			pageRef.current
				?.querySelector<HTMLInputElement>(".pin-input-field:not(:disabled)")
				?.focus();
		}
		window.addEventListener("keydown", onKeyDown, true);
		window.addEventListener("focus", onWindowFocus);
		return () => {
			window.removeEventListener("keydown", onKeyDown, true);
			window.removeEventListener("focus", onWindowFocus);
		};
	}, []);
	const [profile, setProfile] = useState<Profile | null>(null);
	const [now, setNow] = useState<number | null>(null);
	const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(
		null,
	);
	const [lockedUntil, setLockedUntil] = useState<number | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [errorKey, setErrorKey] = useState(0);
	const [busy, setBusy] = useState(false);
	const [success, setSuccess] = useState(false);
	const [forgotOpen, setForgotOpen] = useState(false);
	// Remounts the passcode boxes each time this route is shown again.
	const [visit, setVisit] = useState(0);

	// Unlocked (passcode or password reset): "/" must not lock again on arrival.
	const unlocked = useCallback(() => {
		markJustUnlocked();
		router.replace("/");
	}, [router]);
	const leave = useCallback(() => router.replace("/"), [router]);

	// Before paint, so a client-side arrival never flashes the wrong theme
	// (a hard load is covered by the inline script in app/layout.tsx).
	useLayoutEffect(() => {
		applyStoredAppearance();
	}, []);
	const signOut = useCallback(
		(notice?: string) => {
			clearSession();
			if (notice) setSignInNotice(notice);
			router.replace("/");
		},
		[router],
	);
	// Too many wrong tries, or a token the server no longer accepts (e.g.
	// one issued before App Lock v2) — the login screen says why.
	const forcedOut = useCallback(
		() => signOut("Please sign in again."),
		[signOut],
	);

	// Session + profile. Runs again each time Next shows this (preserved)
	// route, so every visit starts clean and re-locks the session.
	useEffect(() => {
		setVisit((value) => value + 1);
		setAttemptsRemaining(null);
		setLockedUntil(null);
		setError(null);
		setErrorKey(0);
		setBusy(false);
		setSuccess(false);
		setForgotOpen(false);

		const stored = loadSession();
		setSession(stored);
		if (!stored) {
			router.replace("/");
			return;
		}
		let cancelled = false;
		getMe(stored.token)
			.then((me) => {
				if (cancelled) return;
				if (!me.lockEnabled) {
					router.replace("/");
					return;
				}
				setProfile({ name: me.username, avatarUrl: me.avatarUrl });
				// Arriving here always means "locked" — make sure the server
				// agrees even if the lock request on the way here was lost.
				if (!me.sessionLocked) void lockSession(stored.token).catch(() => {});
			})
			.catch((err: unknown) => {
				if (cancelled) return;
				if (err instanceof ApiError && err.status === 401) {
					forcedOut();
					return;
				}
				// Offline: still show the lock with the stored name.
				setProfile({ name: stored.username, avatarUrl: null });
			});
		return () => {
			cancelled = true;
		};
	}, [router, forcedOut]);

	// Clock: tick on each minute boundary, or every second while a lockout
	// countdown is running.
	const counting = lockedUntil !== null && now !== null && lockedUntil > now;
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const tick = () => {
			const current = Date.now();
			setNow(current);
			timer = setTimeout(
				tick,
				counting ? 1000 - (current % 1000) : msUntilNextMinute(current),
			);
		};
		tick();
		return () => clearTimeout(timer);
	}, [counting]);

	async function onPin(pin: string) {
		if (!session || busy) return;
		setBusy(true);
		setError(null);
		try {
			const outcome = await verifyLock(session.token, pin);
			if (outcome.ok) {
				setSuccess(true);
				await pause(PIN_SUCCESS_MS);
				unlocked();
				return;
			}
			if (outcome.reason === "force_logout") {
				signOut("Too many attempts — please sign in again.");
				return;
			}
			if (outcome.reason === "wrong_passcode") {
				setAttemptsRemaining(outcome.attemptsRemaining);
				setError("Wrong passcode");
			} else {
				setLockedUntil(Date.now() + outcome.retryAfterMs);
			}
			setErrorKey((key) => key + 1);
		} catch (err) {
			if (
				err instanceof ApiError &&
				err.status === 400 &&
				isLockNotEnabledError(err.message)
			) {
				// App Lock was turned off elsewhere — nothing to unlock.
				leave();
				return;
			}
			if (err instanceof ApiError && err.status === 400) {
				// Passcode shape refused (not counted as an attempt).
				setError(describeInvalidPasscode());
				setErrorKey((key) => key + 1);
				return;
			}
			if (err instanceof ApiError && err.status === 401) {
				forcedOut();
				return;
			}
			setError(GENERIC_LOCK_ERROR);
			setErrorKey((key) => key + 1);
		} finally {
			setBusy(false);
		}
	}

	const lockedOut = counting;
	const date = now === null ? null : new Date(now);
	const name = profile?.name ?? session?.username ?? "";

	function focusPasscodeField() {
		pageRef.current
			?.querySelector<HTMLInputElement>(".pin-input-field:not(:disabled)")
			?.focus();
	}

	let status: string | null = null;
	if (lockedOut && lockedUntil !== null && now !== null) {
		status = `Too many attempts — try again in ${secondsLeft(lockedUntil, now)}s`;
	} else if (error) {
		status =
			attemptsRemaining !== null
				? `${error} — ${attemptsRemaining} ${attemptsRemaining === 1 ? "attempt" : "attempts"} left`
				: error;
	}

	return (
		<main
			className="lock-page"
			ref={pageRef}
			onPointerDown={(event) => {
				// Clicking anywhere (but a button, link or field) puts the caret
				// back in the passcode boxes.
				const target = event.target as HTMLElement;
				if (target.closest("button, a, input, textarea, select")) return;
				event.preventDefault();
				focusPasscodeField();
			}}
		>
			<div className="lock-page-bg" aria-hidden="true">
				<LockShellBackdrop />
				<span className="lock-blob lock-blob-a" />
				<span className="lock-blob lock-blob-b" />
				<span className="lock-blob lock-blob-c" />
			</div>

			<header className="lock-clock" aria-live="off">
				<time
					className="lock-clock-time"
					dateTime={date ? date.toISOString() : undefined}
				>
					{date ? formatClock(date) : " "}
				</time>
				<p className="lock-clock-date">
					{date
						? date.toLocaleDateString(undefined, {
								weekday: "long",
								month: "long",
								day: "numeric",
							})
						: " "}
				</p>
			</header>

			<section className="lock-glass" aria-label="Unlock Connect">
				{forgotOpen && session ? (
					<ForgotPinFlow
						token={session.token}
						cancelLabel="Cancel"
						onCancel={() => setForgotOpen(false)}
						onDone={unlocked}
						onForceLogout={forcedOut}
					/>
				) : (
					<div className="lock-step" key={`pin-${visit}`}>
						<div className="lock-avatar-wrap">
							{profile?.avatarUrl ? (
								// biome-ignore lint/performance/noImgElement: signed gateway URL, not a static asset next/image can optimize
								<img className="lock-avatar" src={profile.avatarUrl} alt="" />
							) : (
								<span
									className={`lock-avatar avatar-${colorForUsername(name)}`}
									aria-hidden="true"
								>
									{initialsFor(name)}
								</span>
							)}
						</div>
						<h1 className="lock-name">{name || " "}</h1>
						<p className="lock-hint">Enter your passcode</p>
						<PinInput
							key={`pin-${visit}`}
							label="Passcode"
							error={errorKey}
							success={success}
							disabled={busy || success || lockedOut || !session}
							submitLabel="Unlock"
							message={status ?? ""}
							onSubmit={(pin) => void onPin(pin)}
						/>
						<div className="lock-links">
							<button
								type="button"
								className="lock-link"
								onClick={() => setForgotOpen(true)}
							>
								Forgot passcode?
							</button>
							<button
								type="button"
								className="lock-link lock-link-muted"
								onClick={() => signOut()}
							>
								<LogOut size={14} aria-hidden="true" />
								Log out
							</button>
						</div>
					</div>
				)}
			</section>
		</main>
	);
}

// Widths (%) of the placeholder rows and bubbles — fixed, so the backdrop
// looks the same on every visit and never reflects real data.
const SHELL_ROWS = [72, 54, 80, 46, 66, 58, 76, 50, 62];
const SHELL_BUBBLES: { side: "in" | "out"; width: number }[] = [
	{ side: "in", width: 46 },
	{ side: "out", width: 34 },
	{ side: "in", width: 58 },
	{ side: "in", width: 28 },
	{ side: "out", width: 52 },
	{ side: "in", width: 40 },
	{ side: "out", width: 30 },
	{ side: "out", width: 44 },
];

/**
 * The chat app's layout drawn as blurred placeholder shapes behind the
 * glass — header, chat list, open conversation — so the lock reads as
 * "frosted glass over my chats" without any real chat, name or message
 * ever being on this page.
 */
function LockShellBackdrop() {
	return (
		<div className="lock-shell">
			<div className="lock-shell-header">
				{[0, 1, 2, 3, 4].map((i) => (
					<span key={i} className="lock-shell-icon" />
				))}
			</div>
			<div className="lock-shell-body">
				<div className="lock-shell-list">
					<span className="lock-shell-search" />
					{SHELL_ROWS.map((width, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: static decorative list
						<div key={i} className="lock-shell-row">
							<span className="lock-shell-avatar" />
							<span className="lock-shell-lines">
								<span
									className="lock-shell-line"
									style={{ width: `${width}%` }}
								/>
								<span
									className="lock-shell-line is-faint"
									style={{ width: `${Math.max(30, width - 18)}%` }}
								/>
							</span>
						</div>
					))}
				</div>
				<div className="lock-shell-chat">
					<div className="lock-shell-chat-head">
						<span className="lock-shell-avatar" />
						<span className="lock-shell-line" style={{ width: "22%" }} />
					</div>
					<div className="lock-shell-bubbles">
						{SHELL_BUBBLES.map((bubble, i) => (
							<span
								// biome-ignore lint/suspicious/noArrayIndexKey: static decorative list
								key={i}
								className={`lock-shell-bubble is-${bubble.side}`}
								style={{ width: `${bubble.width}%` }}
							/>
						))}
					</div>
					<span className="lock-shell-composer" />
				</div>
			</div>
		</div>
	);
}
