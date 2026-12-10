import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthGate } from "@/core/ui/AuthGate";
import { TeamToday } from "@/modules/team/TeamToday";

export const metadata: Metadata = { title: "Team today" };

export default function Page() {
  return (
    <AuthGate>
      <Suspense>
        <TeamToday />
      </Suspense>
    </AuthGate>
  );
}
