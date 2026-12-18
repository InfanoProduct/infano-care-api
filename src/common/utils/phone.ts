/**
 * Normalizes phone numbers to +91XXXXXXXXXX format for Indian numbers.
 * Supports 10-digit numbers and already formatted +91 numbers.
 */
export function normalizePhone(phone: string): string {
  if (!phone) return phone;
  
  // Strip all non-digits except +
  let cleaned = phone.replace(/[^\d+]/g, '').trim();
  
  // Strip leading 0 if followed by exactly 10 digits
  if (/^0\d{10}$/.test(cleaned)) {
    cleaned = cleaned.substring(1);
  }
  
  // If it's exactly 10 digits, prepend +91
  if (/^\d{10}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  
  // If it already starts with +91 and has 10 digits after it
  if (/^\+91\d{10}$/.test(cleaned)) {
    return cleaned;
  }

  // If it's 91 followed by 10 digits (no +)
  if (/^91\d{10}$/.test(cleaned)) {
    return `+${cleaned}`;
  }

  return cleaned;
}

const COUNTRY_DIAL_CODES: Record<string, string> = {
  IN: "+91",
  US: "+1",
  CA: "+1",
  GB: "+44",
  UK: "+44",
  AU: "+61",
  SG: "+65",
  AE: "+971",
};

/**
 * Normalizes a phone number to E.164 format with country awareness.
 * If the number already has a leading '+', it is preserved after stripping formatting.
 * Otherwise falls back to the provided country code (defaulting to IN/+91).
 */
export function normalizePhoneE164(phone: string, country?: string | null): string {
  if (!phone) return phone;

  const cleaned = phone.replace(/[^\d+]/g, "").trim();
  if (!cleaned) return "";

  if (cleaned.startsWith("+")) {
    return cleaned;
  }

  const countryKey = country?.trim().toUpperCase();
  const dialCode = (countryKey && COUNTRY_DIAL_CODES[countryKey]) || "+91";

  if (dialCode === "+91") {
    return normalizePhone(cleaned);
  }

  // Strip leading 0 if present for non-IN local numbers
  const local = cleaned.startsWith("0") ? cleaned.slice(1) : cleaned;
  const dialDigits = dialCode.slice(1);
  if (local.startsWith(dialDigits) && local.length > dialDigits.length + 6) {
    return `+${local}`;
  }

  return `${dialCode}${local}`;
}

export function phonesMatch(first?: string | null, second?: string | null): boolean {
  if (!first || !second) return false;

  const normalizedFirst = normalizePhone(first);
  const normalizedSecond = normalizePhone(second);
  if (!normalizedFirst || !normalizedSecond) return false;

  return normalizedFirst === normalizedSecond
    || normalizedFirst.replace(/^\+91/, '') === normalizedSecond.replace(/^\+91/, '')
    || normalizedFirst === `+91${normalizedSecond.replace(/^\+91/, '')}`
    || normalizedSecond === `+91${normalizedFirst.replace(/^\+91/, '')}`;
}
