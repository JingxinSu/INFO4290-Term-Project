// backend/src/lib/validate.js
// Input checks. Each one throws a 400 error for bad values.
import { badRequest } from './errors.js';

// Trimmed string within a length range.
export function requireString(value, field, { min = 1, max = 200 } = {}) {
  if (typeof value !== 'string') throw badRequest('invalid_field', `${field} is required`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw badRequest('invalid_field', `${field} must be ${min}-${max} characters`);
  }
  return trimmed;
}

// Like requireString, but empty values return undefined.
export function optionalString(value, field, opts) {
  if (value === undefined || value === null || value === '') return undefined;
  return requireString(value, field, { min: 0, ...opts });
}

// Whole number between min and max.
export function requireInt(value, field, { min, max }) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw badRequest('invalid_field', `${field} must be an integer ${min}-${max}`);
  return n;
}

// Value must be one of the allowed values.
export function requireEnum(value, field, allowed) {
  if (!allowed.includes(value)) throw badRequest('invalid_field', `${field} must be one of: ${allowed.join(', ')}`);
  return value;
}

// List of short strings, trimmed, without duplicates.
export function stringArray(value, field, { maxItems = 20, maxLen = 40 } = {}) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > maxItems || value.some((v) => typeof v !== 'string' || v.length > maxLen)) {
    throw badRequest('invalid_field', `${field} must be a list of up to ${maxItems} short strings`);
  }
  return [...new Set(value.map((v) => v.trim()).filter(Boolean))];
}
