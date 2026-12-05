import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthGate } from "@/core/ui/AuthGate";
import { SalarySheet } from "@/modules/salaries/SalarySheet";

export const metadata: Metadata = { title: "Salaries & pay" };

export default function Page() {
  return (
    <AuthGate>
      <Suspense>
        <SalarySheet />
      </Suspense>
    </AuthGate>
  );
}
