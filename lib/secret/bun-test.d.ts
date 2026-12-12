// Minimal typings for Bun's built-in test runner, so `tsc --noEmit` can check
// the test files without adding `@types/bun` as a dependency. Covers only the
// matchers used under lib/secret; extend as needed.
declare module "bun:test" {
	interface Matchers {
		toBe(expected: unknown): void;
		toEqual(expected: unknown): void;
		toMatch(expected: RegExp | string): void;
		toThrow(expected?: unknown): void;
		toBeInstanceOf(expected: abstract new (...args: never[]) => unknown): void;
		readonly not: Matchers;
	}
	interface AsyncMatchers {
		toThrow(expected?: unknown): Promise<void>;
		toBeInstanceOf(
			expected: abstract new (...args: never[]) => unknown,
		): Promise<void>;
	}
	interface Expectation extends Matchers {
		readonly rejects: AsyncMatchers;
		readonly resolves: AsyncMatchers;
	}
	export function expect(actual: unknown): Expectation;
	export function test(
		name: string,
		fn: () => void | Promise<void>,
		timeoutMs?: number,
	): void;
	export function describe(name: string, fn: () => void): void;
}
