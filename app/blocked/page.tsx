"use client";

import { ShieldAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearSession } from "@/lib/chat/session";

const REDIRECT_SECONDS = 5;

/**
 * Shown after the /lock tamper guard fired. The session is already
 * cleared (and cleared again here, for a direct visit), so neither the
 * countdown nor the back button can reach the chat or the lock with it.
 */
export default function BlockedPage() {
	const router = useRouter();
	const [left, setLeft] = useState(REDIRECT_SECONDS);

	// Runs again each time Next shows this (preserved) route.
	useEffect(() => {
		clearSession();
		setLeft(REDIRECT_SECONDS);
		const started = Date.now();
		const timer = setInterval(() => {
			const remaining =
				REDIRECT_SECONDS - Math.floor((Date.now() - started) / 1000);
			if (remaining <= 0) {
				clearInterval(timer);
				router.replace("/");
				return;
			}
			setLeft(remaining);
		}, 250);
		return () => clearInterval(timer);
	}, [router]);

	return (
		<main className="blocked-page">
			<section
				className="blocked-card"
				role="alert"
				aria-labelledby="blocked-title"
			>
				<span className="blocked-icon" aria-hidden="true">
					<ShieldAlert size={34} />
				</span>
				<h1 id="blocked-title" className="blocked-title">
					Unauthorized action detected
				</h1>
				<p className="blocked-text">
					Tampering with the lock screen was detected and reported to the
					account owner. This device was signed out.
				</p>
				<p className="blocked-countdown" aria-live="polite">
					Redirecting to login in {left}s…
				</p>
				<button
					type="button"
					className="blocked-button"
					onClick={() => router.replace("/")}
				>
					Go to login
				</button>
			</section>
		</main>
	);
}
