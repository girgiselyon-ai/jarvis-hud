/**
 * Every string that could appear outside this owner's own screen.
 *
 * JARVIS is built for more than one person, so the words that carry the
 * owner's name have to live in one place that a public edition can swap.
 * The personal edition keeps his tagline; the public edition drops the name
 * and says only what is true for anyone.
 *
 * Rules this file keeps:
 *  - no email address, phone number or account id ever lives here;
 *  - the public strings say nothing about a person, an account or a provider
 *    being connected;
 *  - the version number is the same in both editions.
 */

export type Edition = 'personal' | 'public';

/**
 * A public build is made with VITE_EDITION=public. Anything else, including a
 * plain local run and the test runner, stays the personal edition.
 */
const fromEnv = (): Edition => {
  try {
    const v = (import.meta as { env?: Record<string, string> }).env?.VITE_EDITION;
    return v === 'public' ? 'public' : 'personal';
  } catch {
    return 'personal';
  }
};

export const EDITION: Edition = fromEnv();

export interface Copy {
  version: string;
  title: string;
  editionLabel: string;
  tagline: string;
  footer: string;
  brand: string;
  brandTagline: string;
  brandCycle: string;
}

const VERSION = 'Jarvis OS V 3.6.9';
/** The official branding text (Elyon, 2026-12-03 - approved for the app face, report covers and the vision doc). */
const BRAND_TAGLINE = 'Personal AI Operating System - One Brain. Multiple Intelligences. Unified Memory. Controlled Execution.';
const BRAND_CYCLE = 'THINK \u2022 PLAN \u2022 EXECUTE \u2022 VERIFY \u2022 EVOLVE';

const PERSONAL: Copy = {
  version: VERSION,
  title: `JARVIS Elyon Edition // ${VERSION}`,
  editionLabel: 'JARVIS Elyon Edition',
  tagline: 'Elyon 936 & Instinct to serve humanity',
  footer: `JARVIS Elyon Edition . ${VERSION} . Elyon 936 & Instinct to serve humanity`,
  brand: 'J.A.R.V.I.S 9.3.6 / Elyon Edition',
  brandTagline: BRAND_TAGLINE,
  brandCycle: BRAND_CYCLE,
};

const PUBLIC: Copy = {
  version: VERSION,
  title: `JARVIS Edition // ${VERSION}`,
  editionLabel: 'JARVIS Edition',
  tagline: 'Instinct to serve humanity',
  footer: `JARVIS Edition . ${VERSION} . Instinct to serve humanity`,
  brand: 'J.A.R.V.I.S 9.3.6',
  brandTagline: BRAND_TAGLINE,
  brandCycle: BRAND_CYCLE,
};

export const COPY: Copy = EDITION === 'public' ? PUBLIC : PERSONAL;
export const copyFor = (edition: 'personal' | 'public'): Copy => (edition === 'public' ? PUBLIC : PERSONAL);
