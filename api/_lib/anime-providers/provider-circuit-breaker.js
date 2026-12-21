export class ProviderCircuitBreaker {
  constructor({ failureThreshold = 2, recoveryMs = 60_000 } = {}) {
    this.failureThreshold = failureThreshold;
    this.recoveryMs = recoveryMs;
    this.failures = new Map();
  }

  isOpen(provider, now = Date.now()) {
    const state = this.failures.get(provider);
    if (!state) return false;
    if (state.openUntil && state.openUntil <= now) {
      state.openUntil = 0;
      state.failures = 0;
      return false;
    }
    return state.openUntil > now;
  }

  recordSuccess(provider) {
    this.failures.set(provider, { failures: 0, openUntil: 0 });
  }

  recordFailure(provider, now = Date.now()) {
    const state = this.failures.get(provider) || { failures: 0, openUntil: 0 };
    state.failures += 1;
    if (state.failures >= this.failureThreshold) state.openUntil = now + this.recoveryMs;
    this.failures.set(provider, state);
  }

  reset() {
    this.failures.clear();
  }
}
