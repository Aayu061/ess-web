import Link from 'next/link';
import { notFound } from 'next/navigation';
import { IndianRupee, Smartphone } from 'lucide-react';
import { Nothing } from '@/components/dash/cards';
import { StatusBadge } from '@/components/ui/status-badge';
import { BackLink, Panel, PortalFallback, controlLink } from '@/components/account/portal-ui';
import { PrintButton } from '@/components/account/print-button';
import { isPortalRef, portalGet, portalPath } from '@/lib/account';
import { billStatusBadge, formatDate, formatRupees, paymentMethodLabel } from '@/lib/portal-format';
import { accountHref } from '@/lib/portal-links';
import { billTaxRows, type PortalBill, type PortalBilling } from '@/lib/portal-types';
import { upiQrPath } from '@/lib/upi-qr';

const th = 'py-2 pr-4 text-left text-sm font-semibold text-muted';
const thNum = 'py-2 text-right text-sm font-semibold text-muted';

/** /account/billing: what is due, what was paid this year, and every bill. */
export async function BillingScreen() {
  const r = await portalGet<PortalBilling>('/portal/billing');
  if (r.kind !== 'ok') return <PortalFallback result={r} />;
  const { totals, bills } = r.data;
  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="bill-totals">
        <h2 id="bill-totals" className="sr-only">
          Totals
        </h2>
        <dl className="p-grid">
          <div className="p-card p-panel" data-span="6">
            <dt className="p-muted">Total due</dt>
            <dd className="tabular text-2xl font-extrabold">{formatRupees(totals.due)}</dd>
          </div>
          <div className="p-card p-panel" data-span="6">
            <dt className="p-muted">Paid this year (from 1 April)</dt>
            <dd className="tabular text-2xl font-extrabold">{formatRupees(totals.paidThisYear)}</dd>
          </div>
        </dl>
      </section>
      {bills.length === 0 ? (
        <div className="p-grid">
          <Panel>
            <Nothing icon={<IndianRupee size={20} />} title="No bills yet" text="Bills for your services and AMC show here, with a copy you can print." />
          </Panel>
        </div>
      ) : (
        <ul className="p-grid">
          {bills.map((b) => (
            <li key={b.number} className="p-card col-span-full flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <h2 className="text-lg">
                  <Link href={accountHref.bill(b.number)} className={controlLink}>
                    <span>
                      Invoice <span className="tabular">{b.number}</span>
                    </span>
                  </Link>
                </h2>
                <p className="p-muted">
                  {formatDate(b.date)} · {b.forLabel}
                </p>
                <p className="tabular mt-1 text-sm">
                  Total {formatRupees(b.total)} · Paid {formatRupees(b.paid)} · <span className="font-semibold">Balance {formatRupees(b.balance)}</span>
                </p>
              </div>
              <StatusBadge status={billStatusBadge(b.status)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The company's UPI ID: the one in PYS's pay link (buildUpiPayLink). */
export const UPI_ID = '7977805245-1@okbizaxis';

/** The same "upi://pay?…" link as the invoice email; nothing else is ever used as a payment link. */
export function safeUpiLink(link: string | null | undefined): string | null {
  return link && /^upi:\/\/pay\?[^\s"'<>]+$/i.test(link) ? link : null;
}

/** /account/billing/[number]: the "Tax Invoice & Payment Receipt", printable, with Pay by UPI while a balance is due. */
export async function BillScreen({ number }: { number: string }) {
  if (!isPortalRef(number)) notFound();
  const r = await portalGet<PortalBill>(portalPath('/portal/billing', number), { detail: true });
  if (r.kind === 'not-found') notFound();
  if (r.kind !== 'ok') return <PortalFallback result={r} />;
  const { bill: b, business } = r.data;
  const upi = b.balance > 0 ? safeUpiLink(b.upiLink) : null;
  const qr = upi ? upiQrPath(upi) : null;

  return (
    <>
      <BackLink href={accountHref.billing()}>All bills</BackLink>
      <article aria-labelledby="inv-title" className="print-sheet print-bill p-card flex flex-col gap-6 p-4 sm:p-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xl font-extrabold">{business.legalName}</p>
            {business.gstin && <p className="tabular text-sm">GSTIN: {business.gstin}</p>}
            {business.address && <p className="text-sm text-muted">{business.address}</p>}
            <p className="text-sm text-muted">{[business.phone, business.email].filter(Boolean).join(' · ')}</p>
          </div>
          <PrintButton />
        </header>

        <div className="flex flex-wrap items-start justify-between gap-4 border-t border-line pt-5">
          <div>
            <h2 id="inv-title" className="text-2xl">
              Tax Invoice &amp; Payment Receipt
            </h2>
            <p className="mt-1">
              Invoice <span className="tabular font-semibold">{b.number}</span> · {formatDate(b.date)}
            </p>
            <p className="text-sm text-muted">
              For: {b.forLabel}
              {b.requestNumber && (
                <>
                  {' · '}
                  <Link href={accountHref.request(b.requestNumber)} className={controlLink}>
                    Request {b.requestNumber}
                  </Link>
                </>
              )}
            </p>
          </div>
          <StatusBadge status={billStatusBadge(b.status)} />
        </div>

        <section aria-labelledby="inv-to">
          <h3 id="inv-to" className="text-sm font-semibold text-muted">
            Bill to
          </h3>
          <p className="font-semibold">{b.customer.companyName || b.customer.name}</p>
          {b.customer.companyName && <p className="text-sm">Attn: {b.customer.name}</p>}
          {b.customer.gstNumber && <p className="tabular text-sm">GSTIN: {b.customer.gstNumber}</p>}
          {b.customer.code && <p className="tabular text-sm">Customer code: {b.customer.code}</p>}
          {b.customer.phone && <p className="tabular text-sm">{b.customer.phone}</p>}
          {b.customer.address && <p className="text-sm text-muted">{b.customer.address}</p>}
        </section>

        <table className="w-full">
          <caption className="sr-only">Invoice amounts</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className={th}>
                Description
              </th>
              <th scope="col" className={thNum}>
                Amount
              </th>
            </tr>
          </thead>
          <tbody className="tabular">
            {b.tax.treatment === 'NONE' ? (
              <tr className="border-b border-line">
                <th scope="row" className="py-2 pr-4 text-left font-normal">
                  {b.forLabel}
                </th>
                <td className="py-2 text-right">{formatRupees(b.total)}</td>
              </tr>
            ) : (
              <>
                <tr className="border-b border-line">
                  <th scope="row" className="py-2 pr-4 text-left font-normal">
                    {b.forLabel} (taxable value)
                  </th>
                  <td className="py-2 text-right">{formatRupees(b.tax.taxable)}</td>
                </tr>
                {billTaxRows(b.tax).map((r) => (
                  <tr key={r.label} className="border-b border-line">
                    <th scope="row" className="py-2 pr-4 text-left font-normal">
                      {r.label}
                    </th>
                    <td className="py-2 text-right">{formatRupees(r.amount)}</td>
                  </tr>
                ))}
              </>
            )}
            <tr className="border-b border-line">
              <th scope="row" className="py-2 pr-4 text-left font-extrabold">
                {b.tax.treatment === 'NONE' ? 'Total (no GST)' : 'Total (incl. GST)'}
              </th>
              <td className="py-2 text-right font-extrabold">{formatRupees(b.total)}</td>
            </tr>
            <tr className="border-b border-line">
              <th scope="row" className="py-2 pr-4 text-left font-normal">
                Paid
              </th>
              <td className="py-2 text-right">{formatRupees(b.paid)}</td>
            </tr>
            <tr>
              <th scope="row" className="py-2 pr-4 text-left font-extrabold">
                Balance due
              </th>
              <td className="py-2 text-right font-extrabold">{formatRupees(b.balance)}</td>
            </tr>
          </tbody>
        </table>

        <section aria-labelledby="inv-payments">
          <h3 id="inv-payments" className="text-lg">
            Payments received
          </h3>
          {b.payments.length === 0 ? (
            <p className="mt-2 text-muted">No payments received yet.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm sm:text-base">
                <caption className="sr-only">Payments received for this invoice</caption>
                <thead>
                  <tr className="border-b border-line">
                    <th scope="col" className={th}>
                      Date
                    </th>
                    <th scope="col" className={th}>
                      Method
                    </th>
                    <th scope="col" className={th}>
                      Reference
                    </th>
                    <th scope="col" className={thNum}>
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody className="tabular">
                  {b.payments.map((p, i) => (
                    <tr key={i} className="border-b border-line last:border-0">
                      <td className="py-2 pr-2 sm:pr-4">{formatDate(p.date)}</td>
                      <td className="py-2 pr-2 sm:pr-4">
                        {paymentMethodLabel(p.method)}
                        {p.kind === 'REVERSAL' ? ' (reversed)' : ''}
                      </td>
                      <td className="py-2 pr-2 sm:pr-4">{p.referenceLast4 ? `••••${p.referenceLast4}` : '—'}</td>
                      <td className="py-2 text-right whitespace-nowrap">{formatRupees(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {upi && (
          <section aria-labelledby="inv-pay" className="rounded-2xl border border-line p-5">
            <h3 id="inv-pay" className="text-lg">
              Pay by UPI
            </h3>
            <p className="mt-1 text-muted">Pay the balance of {formatRupees(b.balance)} with any UPI app on your phone.</p>
            <a href={upi} className="no-print p-btn mt-4">
              <Smartphone aria-hidden="true" size={20} />
              Pay {formatRupees(b.balance)} by UPI
            </a>
            {/* Drawn from the same pay link as the button, so it carries the amount and the bill number. It is printed
                too: 180 px is 4.8 cm on paper. */}
            <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center">
              {qr && (
                <svg
                  role="img"
                  aria-label={`UPI QR code to pay ${formatRupees(b.balance)} to Extreme Sales & Services, UPI ID ${UPI_ID}`}
                  viewBox={`0 0 ${qr.side} ${qr.side}`}
                  width={180}
                  height={180}
                  shapeRendering="crispEdges"
                  className="shrink-0 rounded-lg border border-line"
                >
                  <rect width={qr.side} height={qr.side} fill="#ffffff" />
                  <path fill="#000000" d={qr.d} />
                </svg>
              )}
              <div className="text-sm">
                {qr && <p className="font-semibold text-ink">On a computer or on paper? Scan this with any UPI app on your phone.</p>}
                <p className="mt-2 text-muted">Before you pay, check in your app:</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
                  <li>
                    Amount: <span className="tabular font-semibold text-ink">{formatRupees(b.balance)}</span>
                  </li>
                  <li>
                    Note: <span className="tabular font-semibold text-ink">{b.number}</span>, so we can match your payment
                  </li>
                  <li>
                    UPI ID: <span className="tabular font-semibold text-ink">{UPI_ID}</span>
                  </li>
                </ul>
              </div>
            </div>
            <p className="mt-3 text-sm">Our staff confirm each payment when it reaches us, so this bill may take a little while to show as paid.</p>
          </section>
        )}
      </article>
    </>
  );
}
