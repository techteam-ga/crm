import fs from "node:fs";
import path from "node:path";

/** Hand-off between the ordered UAT specs (associate created in 02 is reused by 03-05, the booking from 05 by 07-08). */
const FILE = path.join("test-evidence", "uat", "state.json");
export type UatState = {
  associateId?: string;
  associateName?: string;
  bookingId?: string;
  bookingCustomerName?: string;
  customerId?: string;
};
export function readState(): UatState {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")) as UatState;
  } catch {
    return {};
  }
}
export function saveState(patch: UatState) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ ...readState(), ...patch }, null, 2));
}
