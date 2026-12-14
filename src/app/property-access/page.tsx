import type { Metadata } from "next";
import { AuthGate } from "@/core/ui/AuthGate";
import { PropertyAccess } from "@/modules/team-access/PropertyAccess";

export const metadata: Metadata = { title: "Property access" };

export default function Page() {
  return (
    <AuthGate>
      <PropertyAccess />
    </AuthGate>
  );
}
