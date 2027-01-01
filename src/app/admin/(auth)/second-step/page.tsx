import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { AuthCard } from '@/components/admin/auth-forms';
import { SecondStepForm } from '@/components/admin/second-step-form';
import { SignOutForm } from '@/components/admin/sign-out-form';
import { Button } from '@/components/ui/button';
import { SECOND_STEP_PAGE, safeAdminNext } from '@/lib/admin/gate';
import { hasSecondStep, tokenLevel } from '@/lib/admin/second-step';
import { createSupabaseServer } from '@/lib/admin/supabase-server';

export const metadata: Metadata = { title: 'Second sign-in step' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Step({ searchParams }: { searchParams: SearchParams }) {
  const { next: rawNext } = await searchParams;
  // Supabase reads the clock for the session, which Next refuses while it prepares a page ahead of a visit.
  await connection();
  const supabase = await createSupabaseServer();
  if (!supabase) return <p className="text-muted">Sign-in isn&apos;t set up here.</p>;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!user || !session) redirect(`/admin/login?${new URLSearchParams({ next: SECOND_STEP_PAGE })}`);

  const back = (
    <Link href="/admin" className="mt-4 inline-flex min-h-11 items-center text-cool underline-offset-4 hover:underline">
      Go to the overview
    </Link>
  );
  if (tokenLevel(session.access_token) === 'aal2') {
    return (
      <>
        <p role="status">The second step is on for your account.</p>
        {back}
      </>
    );
  }
  // The way back opens nothing: PYS sends a person who needs the code straight here again.
  return (
    <>
      <SecondStepForm isSetUp={hasSecondStep(user)} next={safeAdminNext(Array.isArray(rawNext) ? rawNext[0] : rawNext)} />
      {back}
    </>
  );
}

/** Signed-in only (the proxy sends others to sign in). PYS sends people here who still need to give the code. */
export default function AdminSecondStepPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthCard title="Second sign-in step">
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Step searchParams={searchParams} />
      </Suspense>
      <SignOutForm className="mt-4">
        <Button type="submit" variant="quiet" className="min-h-11 px-0">
          Sign out
        </Button>
      </SignOutForm>
    </AuthCard>
  );
}
