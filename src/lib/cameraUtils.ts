/**
 * Pure utilities for live browser camera capture (getUserMedia),
 * explicit camera permission/hardware error mapping, stream lifecycle helpers,
 * and readable profile photo error formatting.
 */

export type CameraFacingMode = 'user' | 'environment';

export type CameraErrorCode =
  | 'UNSUPPORTED_BROWSER'
  | 'INSECURE_CONTEXT'
  | 'PERMISSION_DENIED'
  | 'CAMERA_NOT_FOUND'
  | 'CAMERA_IN_USE'
  | 'OVERCONSTRAINED'
  | 'SECURITY_BLOCKED'
  | 'CAPTURE_FAILED'
  | 'UNKNOWN_CAMERA_ERROR';

export interface CameraErrorDetails {
  code: CameraErrorCode;
  title: string;
  message: string;
  canRetry: boolean;
}

export interface CameraSupportCheck {
  supported: boolean;
  reason?: CameraErrorDetails;
}

/**
 * Checks whether the current browser context supports live camera access via getUserMedia
 * in a secure (HTTPS / localhost) context.
 */
export function checkCameraSupport(
  nav: Pick<Navigator, 'mediaDevices'> | undefined = typeof navigator !== 'undefined'
    ? navigator
    : undefined,
  win: Pick<Window, 'isSecureContext' | 'location'> | undefined = typeof window !== 'undefined'
    ? window
    : undefined
): CameraSupportCheck {
  const hostname = win?.location?.hostname?.toLowerCase() || '';
  const isLocalhost =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  const secure = win ? win.isSecureContext !== false || isLocalhost : true;

  if (!secure) {
    return {
      supported: false,
      reason: {
        code: 'INSECURE_CONTEXT',
        title: 'Secure HTTPS Connection Required',
        message:
          'Camera access requires a secure HTTPS connection. Open GraceLove Chapel over HTTPS or use Upload Photo from your gallery instead.',
        canRetry: false,
      },
    };
  }

  if (!nav || !nav.mediaDevices || typeof nav.mediaDevices.getUserMedia !== 'function') {
    return {
      supported: false,
      reason: {
        code: 'UNSUPPORTED_BROWSER',
        title: 'Live Camera Unavailable in This Browser',
        message:
          'This browser or embedded view does not support live camera capture. Please open the app in Chrome, Safari, Firefox, or Edge, or use Upload Photo instead.',
        canRetry: false,
      },
    };
  }

  return { supported: true };
}

/**
 * Builds progressive getUserMedia constraint attempts for mobile and desktop browsers.
 * Starts with preferred facingMode + ideal 1280x720 HD portrait/landscape capture, then falls back cleanly.
 */
export function buildCameraConstraintAttempts(
  facingMode: CameraFacingMode
): MediaStreamConstraints[] {
  return [
    {
      audio: false,
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    },
    {
      audio: false,
      video: {
        facingMode,
      },
    },
    {
      audio: false,
      video: true,
    },
  ];
}

/**
 * Maps browser MediaDevices / DOMException errors to clear, actionable messages
 * without silently hiding failures or silently falling back to a file picker.
 */
export function mapCameraError(err: unknown): CameraErrorDetails {
  const errObj = (err && typeof err === 'object' ? err : {}) as {
    name?: unknown;
    message?: unknown;
  };
  const name = typeof errObj.name === 'string' ? errObj.name.trim() : '';
  const rawMessage =
    typeof errObj.message === 'string'
      ? errObj.message.trim()
      : err instanceof Error
      ? err.message
      : String(err || '');

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission denied|not allowed|denied by user/i.test(rawMessage)
  ) {
    return {
      code: 'PERMISSION_DENIED',
      title: 'Camera Permission Blocked',
      message:
        'Camera access was denied. Please enable camera permission in your browser site settings and tap Try Again, or use Upload Photo instead.',
      canRetry: true,
    };
  }

  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    /requested device not found|no camera|device not found/i.test(rawMessage)
  ) {
    return {
      code: 'CAMERA_NOT_FOUND',
      title: 'No Camera Found',
      message:
        'No camera was found on this device. Connect a camera or use Upload Photo to choose an image from your gallery.',
      canRetry: true,
    };
  }

  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    name === 'AbortError' ||
    /could not start video source|in use|not readable|hardware error/i.test(rawMessage)
  ) {
    return {
      code: 'CAMERA_IN_USE',
      title: 'Camera Unavailable or Busy',
      message:
        'Your camera could not be started or is currently being used by another application. Close other camera apps and tap Try Again, or use Upload Photo instead.',
      canRetry: true,
    };
  }

  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      code: 'OVERCONSTRAINED',
      title: 'Selected Camera Lens Unavailable',
      message:
        'The requested camera resolution or lens is not supported on this device. Tap Try Again to retry default settings, or use Upload Photo instead.',
      canRetry: true,
    };
  }

  if (name === 'SecurityError' || /insecure|permissions-policy|feature policy/i.test(rawMessage)) {
    return {
      code: 'SECURITY_BLOCKED',
      title: 'Camera Blocked by Security Policy',
      message:
        'Camera access is restricted by browser security or frame permissions in this context. Open in a direct HTTPS tab or use Upload Photo instead.',
      canRetry: false,
    };
  }

  return {
    code: 'UNKNOWN_CAMERA_ERROR',
    title: 'Could Not Open Camera',
    message: rawMessage
      ? `Unable to access the camera (${rawMessage}). Tap Try Again or use Upload Photo instead.`
      : 'Unable to access the camera on this device. Tap Try Again or use Upload Photo instead.',
    canRetry: true,
  };
}

/**
 * Stops all video/audio tracks on a MediaStream safely so camera hardware LEDs turn off immediately.
 */
export function stopMediaStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    const tracks = typeof stream.getTracks === 'function' ? stream.getTracks() : [];
    for (const track of tracks) {
      try {
        track.onended = null;
        track.stop();
      } catch {
        // Ignore individual track stop errors during cleanup
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Computes scaled output dimensions that preserve aspect ratio up to maxDimension
 * so mobile high-res portrait/landscape frames never distort or exceed canvas memory.
 */
export function computeCapturedFrameSize(
  videoWidth: number,
  videoHeight: number,
  maxDimension: number = 1280
): { width: number; height: number } {
  const vw = Math.max(1, Math.round(videoWidth || 640));
  const vh = Math.max(1, Math.round(videoHeight || 480));
  const cap = Math.max(200, Math.round(maxDimension));
  const longest = Math.max(vw, vh);
  if (longest <= cap) {
    return { width: vw, height: vh };
  }
  const scale = cap / longest;
  return {
    width: Math.max(1, Math.round(vw * scale)),
    height: Math.max(1, Math.round(vh * scale)),
  };
}

/**
 * Formats Firestore JSON errors (from handleFirestoreError) or generic Errors
 * into clear, human-readable UI messages without exposing raw JSON payloads.
 */
export function formatProfilePhotoError(
  err: unknown,
  fallback: string = 'Profile photo operation failed. Existing photo was preserved.'
): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed && typeof parsed.error === 'string') {
        const msg = parsed.error.trim();
        if (/permission|insufficient/i.test(msg)) {
          return `Permission denied while saving profile photo record (${parsed.path || 'Firestore'}). Verify your account is approved and email-verified. Existing photo was preserved.`;
        }
        return `${msg}${parsed.path ? ` (${parsed.path})` : ''}. Existing photo was preserved.`;
      }
    } catch {
      // Fall through to normal text formatting
    }
  }

  return trimmed;
}
