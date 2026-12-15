"use client";

import {
	Archive,
	Ban,
	Bookmark,
	Languages,
	Lock,
	LogOut,
	Monitor,
	Moon,
	Settings2,
	Sun,
	UserPlus,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { ForgotPasscodeFlow } from "@/components/ForgotPasscodeFlow";
import {
	GENERIC_LOCK_ERROR,
	PIN_SUCCESS_MS,
	pause,
} from "@/components/LockPinSteps";
import { MaskedPasscodeField } from "@/components/MaskedPasscodeField";
import {
	ACCENT_COLORS,
	ACCENT_PALETTES,
	type AccentColor,
} from "@/lib/chat/accentColors";
import { ApiError, getMe } from "@/lib/chat/api";
import { lockSession, reportTamper, verifyLock } from "@/lib/chat/lock";
import {
	type Box,
	createTamperConfirmer,
	detectTamper,
	type GlassSnapshot,
} from "@/lib/chat/lockGuard";
import { markJustUnlocked } from "@/lib/chat/lockSignal";
import {
	canSubmitPasscode,
	describeInvalidPasscode,
	formatClock,
	isLockNotEnabledError,
	msUntilNextMinute,
	secondsLeft,
} from "@/lib/chat/lockUi";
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
function applyStoredAppearance(): Theme {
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
	return theme;
}

const PASSCODE_FIELD = ".masked-field-input";

function toBox(rect: DOMRect): Box {
	return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

const BACKDROP_SUPPORTED =
	typeof CSS !== "undefined" &&
	(CSS.supports("backdrop-filter", "blur(1px)") ||
		CSS.supports("-webkit-backdrop-filter", "blur(1px)"));

/** Measures the glass for `detectTamper` (pure logic in lib/chat/lockGuard). */
function measureGlass(
	glass: HTMLElement | null,
	region: HTMLElement | null,
): GlassSnapshot | null {
	const empty: Box = { x: 0, y: 0, width: 0, height: 0 };
	const viewport = { width: window.innerWidth, height: window.innerHeight };
	if (
		!glass ||
		!region ||
		!glass.isConnected ||
		!region.isConnected ||
		glass.parentElement !== region
	) {
		return {
			connected: false,
			hidden: false,
			opacity: 1,
			backdropFilter: "",
			glass: empty,
			region: empty,
			viewport,
			covered: false,
		};
	}
	// The glass element's own style only: ancestors get hidden by Next when
	// it preserves this route, which is not tampering.
	const own = getComputedStyle(glass);
	const hidden =
		own.display === "none" ||
		own.visibility === "hidden" ||
		own.contentVisibility === "hidden";
	const opacity = Number.parseFloat(own.opacity || "1");
	const backdropFilter = BACKDROP_SUPPORTED
		? own.backdropFilter ||
			own.getPropertyValue("-webkit-backdrop-filter") ||
			""
		: // Browser without backdrop-filter: nothing to check.
			"unsupported";
	const glassRect = glass.getBoundingClientRect();
	const centre = document.elementFromPoint(
		glassRect.x + glassRect.width / 2,
		glassRect.y + glassRect.height / 2,
	);
	return {
		connected: true,
		hidden,
		opacity,
		backdropFilter,
		glass: toBox(glassRect),
		region: toBox(region.getBoundingClientRect()),
		viewport,
		// null = centre is outside the viewport; "moved" covers that case.
		covered: centre !== null && !glass.contains(centre),
	};
}

/**
 * App Lock v2: the lock lives on its own route, so the chat page and all
 * of its in-memory data are gone while this shows. The device session is
 * locked server-side too — only `/me` and `/security/lock/*` answer until
 * the passcode (or the account password, via "Forgot passcode?") unlocks it.
 *
 * Laid out like the app: the real header (decorative icons only) stays
 * crisp, and frosted glass covers the chat region over a placeholder
 * shell — no real chat data is ever on this page.
 */
export default function LockPage() {
	const router = useRouter();
	const [session, setSession] = useState<Session | null>(null);
	const pageRef = useRef<HTMLElement>(null);
	const regionRef = useRef<HTMLDivElement>(null);
	const glassRef = useRef<HTMLElement>(null);
	// Set before any navigation away, so the guard never mistakes the route
	// being hidden for tampering.
	const leavingRef = useRef(false);
	const [theme, setTheme] = useState<Theme>("system");
	const [now, setNow] = useState<number | null>(null);
	const [passcode, setPasscode] = useState("");
	const [reveal, setReveal] = useState(false);
	const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(
		null,
	);
	const [lockedUntil, setLockedUntil] = useState<number | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [errorKey, setErrorKey] = useState(0);
	const [busy, setBusy] = useState(false);
	const [success, setSuccess] = useState(false);
	const [forgotOpen, setForgotOpen] = useState(false);

	const go = useCallback(
		(path: string) => {
			leavingRef.current = true;
			router.replace(path);
		},
		[router],
	);
	// Unlocked (passcode or password reset): "/" must not lock again on arrival.
	const unlocked = useCallback(() => {
		markJustUnlocked();
		go("/");
	}, [go]);
	const signOut = useCallback(
		(notice?: string) => {
			clearSession();
			if (notice) setSignInNotice(notice);
			go("/");
		},
		[go],
	);
	// Too many wrong tries, or a token the server no longer accepts (e.g.
	// one issued before App Lock v2) — the login screen says why.
	const forcedOut = useCallback(
		() => signOut("Please sign in again."),
		[signOut],
	);

	// Before paint, so a client-side arrival never flashes the wrong theme
	// (a hard load is covered by the inline script in app/layout.tsx).
	useLayoutEffect(() => {
		setTheme(applyStoredAppearance());
	}, []);

	// Typing anywhere on the page goes into the passcode field, even when
	// it lost focus (clicked elsewhere, window re-focused).
	useEffect(() => {
		function focusField() {
			pageRef.current?.querySelector<HTMLInputElement>(PASSCODE_FIELD)?.focus();
		}
		function onKeyDown(event: KeyboardEvent) {
			if (event.ctrlKey || event.metaKey || event.altKey) return;
			const active = document.activeElement as HTMLElement | null;
			if (active?.closest("input, textarea, select")) return;
			if (event.key.length !== 1 && event.key !== "Backspace") return;
			focusField();
		}
		window.addEventListener("keydown", onKeyDown, true);
		window.addEventListener("focus", focusField);
		return () => {
			window.removeEventListener("keydown", onKeyDown, true);
			window.removeEventListener("focus", focusField);
		};
	}, []);

	// Session. Runs again each time Next shows this (preserved) route, so
	// every visit starts clean and re-locks the session.
	useEffect(() => {
		leavingRef.current = false;
		setPasscode("");
		setReveal(false);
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
			go("/");
			return;
		}
		let cancelled = false;
		getMe(stored.token)
			.then((me) => {
				if (cancelled) return;
				if (!me.lockEnabled) {
					go("/");
					return;
				}
				// Arriving here always means "locked" — make sure the server
				// agrees even if the lock request on the way here was lost.
				if (!me.sessionLocked) void lockSession(stored.token).catch(() => {});
			})
			.catch((err: unknown) => {
				if (cancelled) return;
				if (err instanceof ApiError && err.status === 401) forcedOut();
				// Offline: the lock stays up; the passcode check will retry.
			});
		return () => {
			cancelled = true;
		};
	}, [go, forcedOut]);

	// Tamper guard: the glass must stay connected, visible, blurred, in
	// place over the chat region and on top. Checked on every DOM/style
	// change and once a second. Layout effect, so its cleanup runs in the
	// same commit that hides this route — never a stale check afterwards.
	useLayoutEffect(() => {
		let stopped = false;
		let armed = false;
		// 3 bad checks in a row (~2–3 s) before anything happens, so a
		// one-off reading never signs a real user out.
		const confirm = createTamperConfirmer(3);
		function check() {
			if (stopped || !armed || leavingRef.current) return;
			// A background tab isn't laid out reliably; check when visible.
			if (document.visibilityState !== "visible") return;
			const snapshot = measureGlass(glassRef.current, regionRef.current);
			const kind = confirm(snapshot ? detectTamper(snapshot) : null);
			if (!kind) return;
			console.warn("[lock] tamper detected:", kind, snapshot);
			stopped = true;
			leavingRef.current = true;
			const stored = loadSession();
			if (stored) reportTamper(stored.token, kind);
			clearSession();
			// Full page load, not a client-side route change: Next keeps this
			// route mounted in the background, and React never re-creates a
			// node DevTools deleted — the next visit to /lock would show the
			// same broken DOM and trip the guard again on a clean login.
			window.location.replace("/blocked");
		}
		const observer = new MutationObserver(check);
		observer.observe(document.documentElement, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["style", "class", "hidden", "id"],
		});
		const interval = setInterval(check, 1000);
		// Arm once styles are in and the first frame is laid out.
		let frame = 0;
		function arm() {
			frame = requestAnimationFrame(() => {
				armed = true;
				check();
			});
		}
		if (document.readyState === "complete") arm();
		else window.addEventListener("load", arm, { once: true });
		return () => {
			stopped = true;
			observer.disconnect();
			clearInterval(interval);
			cancelAnimationFrame(frame);
			window.removeEventListener("load", arm);
		};
	}, []);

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

	const lockedOut = counting;
	const disabled = busy || success || lockedOut || !session;

	async function submit() {
		if (!session || disabled) return;
		if (!canSubmitPasscode(passcode)) {
			setErrorKey((key) => key + 1);
			return;
		}
		setBusy(true);
		setError(null);
		try {
			const outcome = await verifyLock(session.token, passcode);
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
			setPasscode("");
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
				go("/");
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

	const date = now === null ? null : new Date(now);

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
				// back in the passcode field.
				const target = event.target as HTMLElement;
				if (target.closest("button, a, input, textarea, select, label")) return;
				const field =
					pageRef.current?.querySelector<HTMLInputElement>(PASSCODE_FIELD);
				if (!field) return;
				event.preventDefault();
				field.focus();
			}}
		>
			<div className="app-frame lock-frame">
				<LockHeader theme={theme} />
				<div className="lock-region" ref={regionRef}>
					<div className="lock-region-bg" aria-hidden="true">
						<LockShellBody />
						<span className="lock-blob lock-blob-a" />
						<span className="lock-blob lock-blob-b" />
					</div>
					<section
						className="lock-glass"
						ref={glassRef}
						aria-label="Unlock Connect"
					>
						<div className="lock-glass-content">
							<div className="lock-clock" aria-live="off">
								<time
									className="lock-clock-time"
									dateTime={date ? date.toISOString() : undefined}
								>
									{date ? formatClock(date) : " "}
								</time>
								<p className="lock-clock-date">
									{date
										? date.toLocaleDateString(undefined, {
												weekday: "long",
												month: "long",
												day: "numeric",
											})
										: " "}
								</p>
							</div>

							{forgotOpen && session ? (
								<div className="lock-card">
									<ForgotPasscodeFlow
										token={session.token}
										cancelLabel="Cancel"
										onCancel={() => setForgotOpen(false)}
										onDone={unlocked}
										onForceLogout={forcedOut}
									/>
								</div>
							) : (
								<form
									className="lock-card lock-step"
									onSubmit={(event) => {
										event.preventDefault();
										void submit();
									}}
								>
									<h1 className="lock-title">
										<Lock
											size={16}
											className="lock-title-icon"
											aria-hidden="true"
										/>
										Locked
									</h1>
									<MaskedPasscodeField
										label="Passcode"
										value={passcode}
										onChange={(value) => {
											setPasscode(value);
											if (error) setError(null);
										}}
										onEnter={() => void submit()}
										reveal={reveal}
										onToggleReveal={() => setReveal((value) => !value)}
										message={status}
										errorKey={errorKey}
										disabled={disabled}
										autoFocus
									/>
									<button
										type="submit"
										className="pin-dialog-confirm lock-unlock-button"
										disabled={disabled || !canSubmitPasscode(passcode)}
									>
										{success ? "Unlocked" : busy ? "Checking…" : "Unlock"}
									</button>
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
								</form>
							)}
						</div>
					</section>
				</div>
			</div>
		</main>
	);
}

// Same left-hand icons, in the same order, as the real header.
const HEADER_ICONS = [
	["settings", Settings2],
	["saved", Bookmark],
	["archive", Archive],
	["blocked", Ban],
	["groups", UserPlus],
] as const;

/**
 * The app header, drawn crisp like the real one, with the same icons —
 * decorative only: nothing here opens anything while locked.
 */
function LockHeader({ theme }: { theme: Theme }) {
	return (
		<div className="app-header lock-header" aria-hidden="true">
			{HEADER_ICONS.map(([name, Icon]) => (
				<span key={name} className="icon-button">
					<Icon size={19} />
				</span>
			))}
			<div className="header-actions-right">
				<span className="icon-button">
					<Languages size={19} />
				</span>
				<span className="icon-button settings-trigger-active">
					<Lock size={19} />
				</span>
				<span className="icon-button">
					{theme === "light" ? (
						<Sun size={19} />
					) : theme === "dark" ? (
						<Moon size={19} />
					) : (
						<Monitor size={19} />
					)}
				</span>
			</div>
		</div>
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
 * The chat region (list + open conversation) as placeholder shapes under
 * the glass, so the lock reads as "frosted glass over my chats" without
 * any real chat, name or message ever being on this page.
 */
function LockShellBody() {
	return (
		<div className="lock-shell">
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
	);
}
