import { StatusBadge } from "@/components/ui";
import { BOOKING_DISPLAY_LABEL, type BookingDisplayStatus } from "@/lib/bookings";

const TONE = {
  reserved: "reserved",
  expired: "overdue",
  booked: "booked",
  released: "blocked",
  cancelled: "cancelled",
  completed: "sold",
} as const;

/** One status chip for every booking screen. Colours follow the plot palette (Reserved blue, Booked gold). */
export const BookingStatusBadge = ({ status }: { status: BookingDisplayStatus }) => (
  <StatusBadge tone={TONE[status]}>{BOOKING_DISPLAY_LABEL[status]}</StatusBadge>
);
