'use client';

import Link from 'next/link';

/**
 * An account page that failed outright (screens normally show their own error box; this catches the rest).
 * Kept free of server-only parts so it can always render, and says nothing about the customer's data.
 */
export default function AccountErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="portal">
      <main id="main" className="px-3.5 py-8">
        <div role="alert" className="p-card mx-auto max-w-3xl px-5 py-6 text-ink sm:px-8">
          <h1 className="text-[clamp(30px,5vw,48px)]">We could not load your account</h1>
          <p className="mt-3 max-w-prose text-muted">
            Our system did not answer in time. It may be starting up: please try again in a minute. You can still track a request with
            its code, or call us.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" className="p-btn" onClick={reset}>
              Try again
            </button>
            <Link href="/track" className="p-btn-quiet">
              Track a request
            </Link>
            <Link href="/contact" className="p-btn-quiet">
              Contact us
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
