import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthGate } from "@/core/ui/AuthGate";
import { StaffDuties } from "@/modules/home/Duties";

export const metadata: Metadata = { title: "Staff duties" };

export default function Page() {
  return (
    <AuthGate>
      <Suspense>
        <StaffDuties />
      </Suspense>
    </AuthGate>
  );
}
