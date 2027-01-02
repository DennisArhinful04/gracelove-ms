import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';
import { getConfiguredAuthProvider } from './supabase';

export const GOOGLE_FORMS_SCOPES = [
  'https://www.googleapis.com/auth/forms.body.readonly',
  'https://www.googleapis.com/auth/forms.responses.readonly',
] as const;

const formsProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_FORMS_SCOPES) {
  formsProvider.addScope(scope);
}
formsProvider.setCustomParameters({
  prompt: 'consent select_account',
});

// Store Google Workspace access token strictly in memory — never in localStorage or sessionStorage.
let cachedFormsAccessToken: string | null = null;

if (typeof window !== 'undefined' && getConfiguredAuthProvider() === 'firebase') {
  onAuthStateChanged(auth, (user: User | null) => {
    if (!user) {
      cachedFormsAccessToken = null;
    }
  });
}

export function getCachedGoogleFormsAccessToken(): string | null {
  return cachedFormsAccessToken;
}

export function clearCachedGoogleFormsAccessToken(): void {
  cachedFormsAccessToken = null;
}

/**
 * Initiates Google Workspace OAuth via popup on the existing Firebase Auth instance
 * so leaders can authorize reading attached Google Forms and their responses.
 */
export async function connectGoogleFormsPopup(): Promise<string> {
  const result = await signInWithPopup(auth, formsProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Could not obtain Google Forms permission. Please try again and allow pop-ups.');
  }
  cachedFormsAccessToken = credential.accessToken;
  return cachedFormsAccessToken;
}
