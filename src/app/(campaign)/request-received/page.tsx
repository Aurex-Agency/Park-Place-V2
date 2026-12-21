import type { Metadata } from "next";
import { Suspense } from "react";
import { canonical } from "@/lib/site";
import { practice } from "@/lib/content";
import { Confirmation } from "@/components/campaign/Confirmation";

export const metadata: Metadata = {
  title: "Request Received",
  description: "Thank you. We received your request and will follow up during office hours.",
  // A confirmation page carries no value in search and would compete with the
  // landing page itself.
  robots: { index: false, follow: false },
  alternates: { canonical: canonical("/request-received") },
};

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="section">
          <div className="shell-narrow text-center">
            <h1 className="t-h1">Thank you, we have your request</h1>
            <p className="mt-5 text-taupe">
              We follow up during office hours. You can also call {practice.phone}.
            </p>
          </div>
        </div>
      }
    >
      <Confirmation />
    </Suspense>
  );
}
