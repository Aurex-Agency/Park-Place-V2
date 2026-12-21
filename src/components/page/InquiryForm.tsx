"use client";

import { useSyncExternalStore, type FormEventHandler, type ReactNode } from "react";
import { practice } from "@/lib/content";

const subscribe = () => () => {};
const client = () => true;
const server = () => false;

/** Disable native input until React can submit JSON. POST is a second guard. */
export function InquiryForm({ children, onSubmit, className }: {
  children: ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
  className: string;
}) {
  const ready = useSyncExternalStore(subscribe, client, server);
  return (
    <form method="post" action="/api/submit" onSubmit={onSubmit}>
      {!ready && (
        <p role="status" className="mb-5 text-espresso">
          If the form does not load, call{" "}
          <a className="underline" href={practice.phoneHref}>{practice.phone}</a>
          {" "}during office hours. No request has been sent.
        </p>
      )}
      <fieldset disabled={!ready} className={className}>
        {children}
      </fieldset>
    </form>
  );
}
