export type AuthFormMode = 'signin' | 'signup' | 'reset';

export interface EmailAuthValidationInput {
  mode: AuthFormMode;
  email: string;
  password: string;
  confirmPassword?: string;
  displayName?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateEmailAuthInput(input: EmailAuthValidationInput): string | null {
  const email = normalizeAuthEmail(input.email);
  if (!email) {
    return 'Please enter your email address.';
  }
  if (!EMAIL_PATTERN.test(email)) {
    return 'Please enter a valid email address.';
  }
  if (input.mode === 'reset') {
    return null;
  }
  if (!input.password) {
    return 'Please enter your password.';
  }
  if (input.mode === 'signup') {
    const trimmedName = (input.displayName ?? '').trim();
    if (trimmedName.length < 2) {
      return 'Please enter your full name (at least 2 characters).';
    }
    if (input.password.length < 8) {
      return 'Password must be at least 8 characters long.';
    }
    if (input.confirmPassword !== undefined && input.password !== input.confirmPassword) {
      return 'Passwords do not match.';
    }
  }
  return null;
}

export function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your details and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in or using Google instead.';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 8 characters).';
    case 'auth/operation-not-allowed':
      return 'Email & password sign-in is not enabled yet. Please ask the administrator to enable Email/Password in Firebase Console, or sign in with Google.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact your branch administrator.';
    case 'auth/network-request-failed':
      return 'Network error while connecting. Please check your internet connection and try again.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Allow popups or sign in with email and password.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return '';
    default:
      return 'Sign-in could not be completed. Please try again.';
  }
}
