"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { captureAttribution } from "@/lib/adAttribution";

/**
 * Notes which advertisement brought a visitor, on the page they arrive at.
 *
 * The form is rarely on the page the ad points to, and the identifiers are
 * only in the address on arrival, so they have to be read here rather than at
 * the moment the form is sent. Renders nothing.
 */
export function AdAttribution() {
  const pathname = usePathname();
  useEffect(() => {
    captureAttribution();
  }, [pathname]);
  return null;
}
