'use client';

import Link from 'next/link';
import type { ConsentSeller } from '@/lib/handover';

export interface ConsentValue {
  privacy: boolean;
  marketing: boolean;
  hp: string;
}

/**
 * Privacy consent (required, unticked by default, DPDP Act), optional marketing consent, and a
 * hidden field only bots fill in.
 */
export function ConsentFields({
  value,
  onChange,
  error,
  sellers = [],
  shareEmail = true,
  sellersUnknown = false,
}: {
  value: ConsentValue;
  onChange: (v: ConsentValue) => void;
  error?: string;
  /** The sellers of the ACs in this enquiry (S14 R1). Outside sellers change the wording; none keeps it as it was. */
  sellers?: ConsentSeller[];
  /** Whether the customer's email goes to the sellers (PYS decides; unknown means yes, so it is named). */
  shareEmail?: boolean;
  /** The AC list could not be read, so the sellers are not known: name them in general (never too little). */
  sellersUnknown?: boolean;
}) {
  const outside = sellers.filter((s) => !s.isFirstParty);
  const general = sellersUnknown && outside.length === 0;
  const shared = (
    <>
      my name, mobile number, area, city, PIN code{shareEmail ? ', email' : ''}, my message, and the ACs from this enquiry that the seller sells (product and quantity, and any note on each AC, such as installation needed).
    </>
  );
  const named = ['Extreme Sales & Services', ...(general ? ['the seller of each AC I ask about'] : outside.map((s) => s.name))];
  return (
    <div className="space-y-3">
      <div>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={value.privacy}
            onChange={(e) => onChange({ ...value, privacy: e.target.checked })}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'consent-error' : undefined}
            className="mt-0.5 size-5 shrink-0 accent-[var(--cool)]"
          />
          <span>
            {outside.length === 0 && !general ? (
              <>I agree that Extreme Sales &amp; Services may use these details to handle my request, as described in the </>
            ) : (
              <>
                I agree that {named.join(' and ')} may use these details to handle my request, as described in the{' '}
              </>
            )}
            <Link href="/legal/privacy" className="font-semibold text-cool underline underline-offset-2">
              Privacy notice
            </Link>
            .
            {(outside.length > 0 || general) && (
              <>
                {' '}
                After Extreme Sales &amp; Services checks my enquiry, it shares these details with {general ? 'each of those sellers' : 'each seller listed below'}: {shared}{' '}
                My message goes to {general ? 'each of those sellers' : 'every seller listed below'}.
              </>
            )}
          </span>
        </label>
        {outside.length > 0 && (
          <ul aria-label="Sellers in this enquiry" className="mt-2 list-disc pl-12 text-sm font-semibold">
            {sellers.map((s) => (
              <li key={s.code}>{s.name}</li>
            ))}
          </ul>
        )}
        {error && (
          <p id="consent-error" className="mt-1 pl-8 text-sm font-semibold text-heat-text">
            {error}
          </p>
        )}
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={value.marketing}
          onChange={(e) => onChange({ ...value, marketing: e.target.checked })}
          className="mt-0.5 size-5 shrink-0 accent-[var(--cool)]"
        />
        <span>Send me service reminders and offers on WhatsApp or email.</span>
      </label>
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Company website
          <input type="text" name="company_website" tabIndex={-1} autoComplete="off" value={value.hp} onChange={(e) => onChange({ ...value, hp: e.target.value })} />
        </label>
      </div>
    </div>
  );
}
