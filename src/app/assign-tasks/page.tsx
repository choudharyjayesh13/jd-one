import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthGate } from "@/core/ui/AuthGate";
import { StaffDuties } from "@/modules/home/Duties";

// Assign tasks now lives in HR → Staff duties → Extra tasks; old links land there.
export const metadata: Metadata = { title: "Staff duties" };

export default function Page() {
  return (
    <AuthGate>
      <Suspense>
        <StaffDuties initialTab="tasks" />
      </Suspense>
    </AuthGate>
  );
}
