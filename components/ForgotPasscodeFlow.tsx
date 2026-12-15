"use client";

import { useState } from "react";
import {
	ForgotAccountStep,
	type ForgotNotice,
	forgotNoticeFor,
	type LockCredentials,
} from "@/components/LockPinSteps";
import { SetPasscodeForm } from "@/components/SetPasscodeForm";
import { resetLockWithPassword } from "@/lib/chat/lock";

/**
 * Forgot passcode on /lock: username + password are checked first
 * (reset-with-password without a new passcode), then the two-field
 * Passcode / Repeat screen, then the real reset. Credentials live only in
 * this component's state and go away with it.
 */
export function ForgotPasscodeFlow({
	token,
	onDone,
	onForceLogout,
	onCancel,
	cancelLabel = "Back",
}: {
	token: string;
	onDone: () => void;
	onForceLogout: () => void;
	onCancel: () => void;
	cancelLabel?: string;
}) {
	const [credentials, setCredentials] = useState<LockCredentials | null>(null);
	const [notice, setNotice] = useState<ForgotNotice | null>(null);
	const [run, setRun] = useState(0);

	if (!credentials) {
		return (
			<ForgotAccountStep
				key={`account-${run}`}
				token={token}
				notice={notice}
				cancelLabel={cancelLabel}
				onCancel={onCancel}
				onForceLogout={onForceLogout}
				onVerified={(verified) => {
					setNotice(null);
					setCredentials(verified);
				}}
			/>
		);
	}

	return (
		<SetPasscodeForm
			mode="reset"
			onForceLogout={onForceLogout}
			onCancel={() => {
				setCredentials(null);
				setRun((value) => value + 1);
			}}
			onSubmit={async (passcode) => {
				const outcome = await resetLockWithPassword(
					token,
					credentials.username,
					credentials.password,
					passcode,
				);
				if (outcome.ok) {
					onDone();
					return { done: true };
				}
				if (outcome.reason === "force_logout") {
					onForceLogout();
					return { done: true };
				}
				// Credentials no longer accepted / lockout: back to that step.
				setCredentials(null);
				setNotice(forgotNoticeFor(outcome));
				setRun((value) => value + 1);
				return { done: true };
			}}
		/>
	);
}
