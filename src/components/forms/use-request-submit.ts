'use client';

import { createElement, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import { fieldErrors, requestSchema, type SiteRequestInput } from '@/lib/request-schema';

export interface SentRequest {
  trackingCode: string;
  intakeNumber: string;
}

const newRef = () =>
  `web-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

/** A random UUID (the fallback only matters where crypto.randomUUID is missing; PYS accepts any UUID shape). */
const newClientId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

/** Longer than PYS needs to wake up; after this the form stops waiting and offers to try again. */
const SEND_TIMEOUT_MS = 100_000;

/** After this an unanswered send is forgotten, so a real later booking is never answered with an old tracking code. */
const IDS_LAST_MS = 60 * 60_000;

/**
 * The ids of a send that got no answer, kept for this tab (no personal details in them), so that leaving the page or
 * reloading it and sending again cannot store a second request.
 */
function keptIds(key: string | undefined): { ref?: string; id?: string } {
  if (!key) return {};
  try {
    const kept = JSON.parse(sessionStorage.getItem(`ess-send-${key}`) ?? '{}') as { ref?: string; id?: string; at?: number };
    return Date.now() - (kept.at ?? 0) < IDS_LAST_MS ? kept : {};
  } catch {
    return {};
  }
}
function keepIds(key: string | undefined, ids: { ref: string; id: string } | null) {
  if (!key) return;
  try {
    if (ids) sessionStorage.setItem(`ess-send-${key}`, JSON.stringify({ ...ids, at: Date.now() }));
    else sessionStorage.removeItem(`ess-send-${key}`);
  } catch {
    // Storage blocked (private mode): the ids still last as long as the form is on screen.
  }
}

/**
 * Next keeps a left page alive but hidden, so a form's "sent" screen would still be there on return (N-1). This
 * draws the form anew, everything blank, when its `startOver` is called: pass that on to `useRequestSubmit`.
 */
export function startsOverAfterSend<P extends object>(Form: ComponentType<P & { startOver: () => void }>) {
  return function FreshAfterSend(props: P) {
    const [round, setRound] = useState(0);
    const startOver = useCallback(() => setRound((r) => r + 1), []);
    return createElement(Form, { ...props, key: round, startOver });
  };
}

/**
 * Sends a form to /api/request. The details are checked here first (friendly messages, no
 * network call), a tap while sending is ignored, and a retry after an error reuses the same
 * reference and request id so PYS never stores the request twice. Both start over after a send and after a
 * "this form was already sent" answer (S14 R1). With `keepAs`, the ids of an unanswered send also survive leaving the
 * page (B7). `startOver` is called when the page is left after the "sent" screen has been shown.
 */
export function useRequestSubmit(keepAs?: string, startOver?: () => void) {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [result, setResult] = useState<SentRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  // PYS already has this request, with other details than the ones just sent.
  const [alreadySent, setAlreadySent] = useState(false);
  const ref = useRef<string | null>(null);
  const clientRequestId = useRef<string | null>(null);
  const busy = useRef(false);
  const triedAt = useRef(0);
  // Started once the form is on screen (reading the clock while the page is pre-built is not allowed).
  const startedAt = useRef<number | null>(null);
  useEffect(() => {
    startedAt.current = Date.now();
  }, []);

  // The kept ids are forgotten only once the answer is on screen. An effect does not run for a form that was left
  // (removed, or hidden by Next), so an answer nobody saw keeps them: sending again then gets PYS's first answer.
  useEffect(() => {
    if (state === 'done' || alreadySent) keepIds(keepAs, null);
  }, [state, alreadySent, keepAs]);

  // The cleanup of a layout effect runs when Next hides the page. It is only set up once "sent" has been on screen,
  // so an answer that arrived while the customer was away is still shown when they come back.
  useLayoutEffect(() => {
    if (state !== 'done') return;
    return startOver;
  }, [state, startOver]);

  const elapsedMs = useCallback(() => (startedAt.current === null ? 0 : Date.now() - startedAt.current), []);

  /** Resolves with the field errors (empty when sent or ignored) so a form can jump to them. */
  const send = useCallback(async (build: (ref: string) => SiteRequestInput): Promise<Record<string, string>> => {
    if (busy.current) return {};
    if (Date.now() - triedAt.current >= IDS_LAST_MS) {
      ref.current = null;
      clientRequestId.current = null;
    }
    triedAt.current = Date.now();
    const kept = keptIds(keepAs);
    ref.current ??= kept.ref ?? newRef();
    clientRequestId.current ??= kept.id ?? newClientId();
    const body = build(ref.current);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      const f = fieldErrors(parsed.error.issues);
      setFields(f);
      setError('Please check the highlighted details.');
      setState('error');
      return f;
    }
    busy.current = true;
    setState('sending');
    setError(null);
    setFields({});
    setAlreadySent(false);
    keepIds(keepAs, { ref: ref.current, id: clientRequestId.current });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    try {
      const res = await fetch('/api/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, clientRequestId: clientRequestId.current }), signal: controller.signal });
      const json = (await res.json().catch(() => ({}))) as Partial<SentRequest> & { error?: string; fields?: Record<string, string> };
      if (res.ok && json.trackingCode) {
        setResult({ trackingCode: json.trackingCode, intakeNumber: json.intakeNumber ?? '' });
        setState('done');
        ref.current = null;
        clientRequestId.current = null;
        return {};
      }
      if (res.status === 409) {
        ref.current = null;
        clientRequestId.current = null;
        setAlreadySent(true);
      }
      setError(json.error ?? 'We could not send your request right now. Please try again in a minute, or call us.');
      setFields(json.fields ?? {});
      setState('error');
      return json.fields ?? {};
    } catch {
      setError('We could not reach our server. Check your internet and try again, or call us.');
      setState('error');
      return {};
    } finally {
      clearTimeout(timer);
      busy.current = false;
    }
  }, [keepAs]);

  return { state, result, error, fields, alreadySent, send, elapsedMs };
}
