import { fieldError, normalizeName } from "./validators";

/**
 * Customer form logic shared by the Add / Edit customer dialog and its unit tests. Mirrors customerSchema (src/lib/schemas.ts): name is a
 * person name (letters / space / . ' -, 2-120), source required on the Customers screen, address at most 500 characters, contact / identity
 * fields optional but valid when given.
 */
export const CUSTOMER_ADDRESS_MAX = 500;

export type CustomerFormState = {
  name: string;
  phone: string;
  email: string;
  address: string;
  gst: string;
  aadhaar: string;
  pan: string;
  sourceId: string;
};

export function customerFormValid(v: CustomerFormState, sourceRequired: boolean): boolean {
  return (
    fieldError("name", v.name, true) === null &&
    (!sourceRequired || !!v.sourceId) &&
    v.address.trim().length <= CUSTOMER_ADDRESS_MAX &&
    fieldError("mobile", v.phone) === null &&
    fieldError("email", v.email) === null &&
    fieldError("gstin", v.gst) === null &&
    fieldError("aadhaar", v.aadhaar) === null &&
    fieldError("pan", v.pan) === null
  );
}

/** Request body: name normalised (trimmed, single spaces), empty optional fields sent as null. */
export function customerPayload(v: CustomerFormState) {
  const n = (s: string) => s.trim() || null;
  return {
    name: normalizeName(v.name),
    phone: n(v.phone),
    email: n(v.email),
    address: n(v.address),
    gst: n(v.gst),
    aadhaar: n(v.aadhaar),
    pan: n(v.pan),
    sourceId: v.sourceId || null,
  };
}
