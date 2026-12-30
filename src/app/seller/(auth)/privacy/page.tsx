import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SellerCard } from '@/components/seller/seller-forms';
import { FALLBACK_HERO, FALLBACK_IDENTITY, getSiteBasics } from '@/lib/data';
import { formatDate } from '@/lib/format';
import { SELLER_PRIVACY_PUBLISHED } from '@/lib/seller/privacy-published';

export const metadata: Metadata = { title: 'Seller privacy notice' };

/** The "Last updated" date shown. Change it whenever the wording below changes. */
const UPDATED_ON = '2026-12-25';

/**
 * The privacy notice for seller users (S14 R2.5), open without signing in; contact details come from the business
 * details, as on the public notice. It states what the code does: check it again when what is kept, or for how long,
 * changes (sign-in counters: PYS signInLimits.service and record_portal_visitor_hit; backups: PYS backup retention).
 */
function sections(seller: { legalName: string; address: string; officer: string; email: string; phone: string }) {
  return [
    {
      heading: 'Who this is for',
      text: [`This notice is for people who use the seller area. ${seller.legalName}, ${seller.address}, is responsible for the details described here.`],
    },
    {
      heading: 'What we keep',
      list: [
        'Your account: your name, your email address, your company, whether you are its owner or a member, when your access was given, changed or removed, and when you last signed in.',
        'Your password: our sign-in service stores it only as a one-way hash. ESS staff cannot read it.',
        "Your company's details, and what you send us: listings, photos, prices, stock, change requests, reasons and notes, and the messages shown to you in the seller area.",
        "Activity: a record of who did what on your company's account, and when. This covers your actions and ESS's.",
        'Sign-in tries: we count them under one-way codes made with a secret key from the email address and from the internet address. The counters hold neither address. A counter is removed after about 2 days with no new try.',
        'Sign-in cookies, so you stay signed in. Scripts on the page cannot read them, they are not used for tracking, and signing out removes them.',
      ],
    },
    {
      heading: 'Why we keep it',
      text: [
        "To sign you in and keep the account safe, to run your listings, stock, enquiries and messages, to check and approve changes, to know who did what, to answer complaints and to meet the law. We do not sell your details.",
      ],
    },
    {
      heading: 'Who can see it',
      text: [
        "ESS staff. Other people with access to your company's account see your name next to what you did.",
        'These companies handle data for us: Supabase stores our database, files and sign-in in Mumbai, India. Render runs our business system in Singapore. Vercel runs this website. Google sends our emails and stores our encrypted backups.',
      ],
    },
    {
      heading: 'What the public and customers see',
      text: [
        "When one of your ACs is shown on the website, anyone can see the listing: its details (including the consumer care phone or email), photo and price. Next to it they see your business's name, legal name, address, GSTIN, phone, email, grievance contact (name, email and phone) and return policy.",
        'A photo you upload is stored at a public web address as soon as you upload it, before ESS approves it. Do not upload a photo that others must not see.',
        "When a price is sent for an enquiry, the price and the note with it are emailed to the customer with your business's name, if they gave an email address. The price and your business's name also show on their tracking page.",
      ],
    },
    {
      heading: 'How long we keep it',
      text: [
        "Your account, your company's details, the messages and the activity record have no fixed period and no automatic deletion. We keep them while your company sells through ESS, and after that for as long as we need them for records, complaints and the law. Removing a person's access stops their sign-in, but the record stays.",
        'We make an encrypted backup of the database every night. Older copies are normally removed after 30 days, so something removed can stay in a backup until then.',
      ],
    },
    {
      heading: "Your duty with customers' details",
      text: ['When ESS passes you an enquiry, you see details of a customer. You must:'],
      list: [
        "Use a customer's details only to answer that enquiry and, if the customer buys, for that sale, delivery, installation and support.",
        'Keep them safe. Share them only with your own staff and service partners who need them for this and follow the same rules.',
        'Not use them for marketing or any other contact.',
        'Delete them when you no longer need them, or when ESS asks, unless the law requires you to keep them.',
        'Tell ESS within 24 hours if you think they were lost, seen or taken by someone who should not have them.',
      ],
    },
    {
      heading: 'Questions, corrections and complaints',
      text: [
        'You can ask what we hold about you, ask us to correct it, or ask us to delete it, unless we have to keep it for the law or our records.',
        `Contact ${seller.officer} at ${seller.email} or ${seller.phone}. We reply to a request about your data within 30 days. We acknowledge a complaint within 24 hours and resolve it within 7 days.`,
      ],
    },
  ];
}

export default async function SellerPrivacyPage() {
  if (!SELLER_PRIVACY_PUBLISHED) notFound();
  const { identity } = await getSiteBasics().catch(() => ({ identity: FALLBACK_IDENTITY, hero: FALLBACK_HERO }));
  const { name, email, phone } = identity.grievanceOfficer;
  return (
    <SellerCard title="Seller privacy notice">
      <div className="flex flex-col gap-6 wrap-anywhere">
        <p className="text-sm text-muted">Last updated {formatDate(UPDATED_ON)}</p>
        {sections({ legalName: identity.legalName, address: identity.address, officer: name ?? 'our grievance officer', email: email ?? identity.email, phone: phone ?? identity.phone }).map((s) => (
          <section key={s.heading} className="flex flex-col gap-2">
            <h2 className="text-lg font-bold">{s.heading}</h2>
            {s.text?.map((p) => (
              <p key={p} className="text-muted">
                {p}
              </p>
            ))}
            {s.list && (
              <ul className="list-disc pl-5 text-muted">
                {s.list.map((item) => (
                  <li key={item} className="mt-1">
                    {item}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
        {/* /seller sends each person on: sign in, the first password, or home. A full page load, as every way in. */}
        <a href="/seller" className="inline-flex min-h-11 items-center text-cool underline-offset-4 hover:underline">
          Back
        </a>
      </div>
    </SellerCard>
  );
}
