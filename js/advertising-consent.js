export const ADVERTISING_CONSENT_KEY = 'animoro_advertising_consent_v1';

export function getAdvertisingConsent() {
  try {
    return localStorage.getItem(ADVERTISING_CONSENT_KEY);
  } catch {
    return null;
  }
}

export function setAdvertisingConsent(value) {
  if (!['accepted', 'denied', 'not_configured'].includes(value)) {
    throw new TypeError('A valid advertising consent state is required.');
  }
  try {
    localStorage.setItem(ADVERTISING_CONSENT_KEY, value);
  } catch (error) {
    throw new Error('Advertising consent preference could not be stored.', { cause: error });
  }
}
