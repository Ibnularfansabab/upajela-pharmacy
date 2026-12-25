export const BD_PHONE_REGEX = /^01\d{9}$/;

export function sanitizeBdPhoneInput(value) {
  return String(value || '').replace(/\D/g, '').slice(0, 11);
}

export function isValidOptionalBdPhone(value) {
  const clean = String(value || '').trim();
  return clean === '' || BD_PHONE_REGEX.test(clean);
}
