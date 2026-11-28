"use client";

import { useRouter } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { AssociateDetail } from "@/components/features/associates/associate-detail";
import type { BookingProjectOption } from "@/lib/onboarding";
import { AssignBookingDialog } from "./assign-booking-dialog";

/**
 * Associate profile for a PENDING join request when the viewer may assign bookings: approving opens the "Assign a booking" pop-up
 * (project → plot → customer → price) for the newly approved associate. Everything else is the unchanged AssociateDetail.
 */
export function AssociateDetailWithBooking({
  booking,
  ...props
}: ComponentProps<typeof AssociateDetail> & { booking: { projects: BookingProjectOption[] } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <AssociateDetail {...props} onApproved={() => setOpen(true)} />
      <AssignBookingDialog
        open={open}
        associate={{ id: props.associate.id, fullName: props.associate.fullName }}
        projects={booking.projects}
        onClose={() => {
          setOpen(false);
          router.refresh();
        }}
      />
    </>
  );
}
