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
}

const VERSION = 'Jarvis OS V 3.6.9';

const PERSONAL: Copy = {
  version: VERSION,
  title: `JARVIS Elyon Edition // ${VERSION}`,
  editionLabel: 'JARVIS Elyon Edition',
  tagline: 'Elyon 936 & Instinct to serve humanity',
  footer: `JARVIS Elyon Edition . ${VERSION} . Elyon 936 & Instinct to serve humanity`,
};

const PUBLIC: Copy = {
  version: VERSION,
  title: `JARVIS Edition // ${VERSION}`,
  editionLabel: 'JARVIS Edition',
  tagline: 'Instinct to serve humanity',
  footer: `JARVIS Edition . ${VERSION} . Instinct to serve humanity`,
};

export const COPY: Copy = EDITION === 'public' ? PUBLIC : PERSONAL;
export const copyFor = (edition: 'personal' | 'public'): Copy => (edition === 'public' ? PUBLIC : PERSONAL);
