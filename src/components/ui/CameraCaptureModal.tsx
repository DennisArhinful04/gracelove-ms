import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  Check,
  Crop,
  Loader2,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  Upload,
  X,
} from 'lucide-react';
import {
  computeSquareCropRect,
  OPTIMIZED_AVATAR_DIMENSION,
  OPTIMIZED_AVATAR_QUALITY,
} from '../../lib/avatarUtils';
import {
  buildCameraConstraintAttempts,
  checkCameraSupport,
  computeCapturedFrameSize,
  mapCameraError,
  stopMediaStreamTracks,
  type CameraErrorDetails,
  type CameraFacingMode,
} from '../../lib/cameraUtils';
import { Button } from './Button';
import { GLC_EASE, GLC_TIMING } from './MotionPrimitives';

export interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  /** Called only when user explicitly taps "Use Photo" on the captured review screen */
  onConfirmPhoto: (captured: { blob: Blob; fileName: string }) => Promise<void> | void;
  /** Optional: passes captured image into the interactive pan/zoom cropper before upload */
  onAdjustCrop?: (file: File) => void;
  /** Only invoked if user explicitly taps "Upload Photo Instead" from an error state */
  onFallbackToUpload: () => void;
}

type CameraStage = 'initializing' | 'live' | 'review' | 'paused' | 'error';

export function CameraCaptureModal({
  open,
  onClose,
  onConfirmPhoto,
  onAdjustCrop,
  onFallbackToUpload,
}: CameraCaptureModalProps) {
  const prefersReduced = useReducedMotion();
  const titleId = useId();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestSeqRef = useRef(0);
  const stageRef = useRef<CameraStage>('initializing');
  const mountedRef = useRef(true);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  const [stage, setStage] = useState<CameraStage>('initializing');
  const [facingMode, setFacingMode] = useState<CameraFacingMode>('user');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [cameraError, setCameraError] = useState<CameraErrorDetails | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [capturedRawBlob, setCapturedRawBlob] = useState<Blob | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const revokeCapturedPreview = useCallback((urlToRevoke?: string | null) => {
    if (urlToRevoke) {
      URL.revokeObjectURL(urlToRevoke);
    }
  }, []);

  const stopActiveStream = useCallback(() => {
    if (streamRef.current) {
      stopMediaStreamTracks(streamRef.current);
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (targetFacing: CameraFacingMode) => {
      const mySeq = ++requestSeqRef.current;
      stopActiveStream();
      setCameraError(null);
      setStage('initializing');

      const support = checkCameraSupport();
      if (!support.supported && support.reason) {
        setCameraError(support.reason);
        setStage('error');
        return;
      }

      const attempts = buildCameraConstraintAttempts(targetFacing);
      let acquiredStream: MediaStream | null = null;
      let lastError: unknown = null;

      for (let i = 0; i < attempts.length; i += 1) {
        try {
          acquiredStream = await navigator.mediaDevices.getUserMedia(attempts[i]);
          break;
        } catch (err) {
          lastError = err;
          const mapped = mapCameraError(err);
          // Permission, security, hardware-busy, or missing-device errors should not retry other constraints
          if (
            mapped.code === 'PERMISSION_DENIED' ||
            mapped.code === 'SECURITY_BLOCKED' ||
            mapped.code === 'CAMERA_NOT_FOUND' ||
            mapped.code === 'CAMERA_IN_USE'
          ) {
            break;
          }
        }
      }

      // Discard stream immediately if modal closed, unmounted, or superseded by a newer request
      if (!mountedRef.current || requestSeqRef.current !== mySeq) {
        stopMediaStreamTracks(acquiredStream);
        return;
      }

      if (!acquiredStream) {
        setCameraError(mapCameraError(lastError));
        setStage('error');
        return;
      }

      // Monitor hardware interruptions (e.g. another app preempting the camera on iOS/Android)
      const videoTracks = acquiredStream.getVideoTracks();
      for (const track of videoTracks) {
        track.onended = () => {
          if (!mountedRef.current || requestSeqRef.current !== mySeq) return;
          if (stageRef.current === 'live') {
            stopActiveStream();
            setCameraError({
              code: 'CAMERA_IN_USE',
              title: 'Camera Connection Interrupted',
              message:
                'The camera stream ended unexpectedly (another app or system action may have paused the camera). Tap Try Again or use Upload Photo instead.',
              canRetry: true,
            });
            setStage('error');
          }
        };
      }

      streamRef.current = acquiredStream;

      // Detect whether device exposes multiple video inputs (front/rear camera switching)
      try {
        if (navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (!mountedRef.current || requestSeqRef.current !== mySeq) return;
          const videoInputs = devices.filter((d) => d.kind === 'videoinput');
          setCanSwitchCamera(videoInputs.length !== 1);
        } else {
          setCanSwitchCamera(true);
        }
      } catch {
        setCanSwitchCamera(true);
      }

      setStage('live');

      // Attach stream to inline video element (playsInline + muted required on iOS Safari)
      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.srcObject = acquiredStream;
        videoEl.playsInline = true;
        videoEl.muted = true;
        try {
          await videoEl.play();
        } catch {
          // Autoplay promise may abort cleanly during immediate retake/close; stream stays attached
        }
      }
    },
    [stopActiveStream]
  );

  // Lifecycle when modal opens/closes, plus focus restoration, Escape key & background cleanup
  useEffect(() => {
    if (!open) {
      requestSeqRef.current += 1;
      stopActiveStream();
      setCapturedUrl((prev) => {
        revokeCapturedPreview(prev);
        return null;
      });
      setCapturedRawBlob(null);
      setCameraError(null);
      setConfirming(false);
      return;
    }

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    setFacingMode('user');
    void startCamera('user');

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirming) {
        requestSeqRef.current += 1;
        stopActiveStream();
        onCloseRef.current();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && stageRef.current === 'live') {
        requestSeqRef.current += 1;
        stopActiveStream();
        setStage('paused');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      requestSeqRef.current += 1;
      stopActiveStream();
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        prev.focus();
      }
    };
  }, [open, startCamera, stopActiveStream, revokeCapturedPreview]);

  // Attach active stream whenever returning from review/paused back into live view
  useEffect(() => {
    if (stage === 'live' && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        videoRef.current.playsInline = true;
        videoRef.current.muted = true;
        void videoRef.current.play().catch(() => undefined);
      }
    }
  }, [stage]);

  const handleCloseClick = () => {
    if (confirming) return;
    requestSeqRef.current += 1;
    stopActiveStream();
    onClose();
  };

  const handleSwitchCamera = () => {
    if (confirming || stage === 'initializing') return;
    const nextFacing: CameraFacingMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextFacing);
    void startCamera(nextFacing);
  };

  const handleCaptureFrame = async () => {
    const videoEl = videoRef.current;
    if (!videoEl || videoEl.readyState < 2 || videoEl.videoWidth <= 0 || videoEl.videoHeight <= 0) {
      setCameraError({
        code: 'CAPTURE_FAILED',
        title: 'Camera Frame Not Ready',
        message: 'Wait a brief moment for the live camera image to appear, then tap Capture again.',
        canRetry: true,
      });
      return;
    }

    const { width, height } = computeCapturedFrameSize(videoEl.videoWidth, videoEl.videoHeight, 1280);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCameraError({
        code: 'CAPTURE_FAILED',
        title: 'Capture Failed',
        message: 'Unable to initialize image canvas on this browser.',
        canRetry: true,
      });
      return;
    }

    ctx.drawImage(videoEl, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (b) => {
          if (b && b.size > 0) {
            resolve(b);
            return;
          }
          canvas.toBlob((fallbackBlob) => resolve(fallbackBlob), 'image/jpeg', 0.92);
        },
        'image/jpeg',
        0.92
      );
    });

    if (!blob || blob.size === 0) {
      setCameraError({
        code: 'CAPTURE_FAILED',
        title: 'Capture Failed',
        message: 'Could not capture photograph from camera stream. Please tap Try Again.',
        canRetry: true,
      });
      return;
    }

    const objectUrl = URL.createObjectURL(blob);
    setCapturedUrl((prev) => {
      revokeCapturedPreview(prev);
      return objectUrl;
    });
    setCapturedRawBlob(blob);
    setCameraError(null);
    setStage('review');
  };

  const handleRetake = () => {
    setCapturedRawBlob(null);
    setCapturedUrl((prev) => {
      revokeCapturedPreview(prev);
      return null;
    });
    setCameraError(null);
    if (streamRef.current && streamRef.current.getVideoTracks().some((t) => t.readyState === 'live')) {
      setStage('live');
    } else {
      void startCamera(facingMode);
    }
  };

  const buildCenteredAvatarBlob = async (sourceBlob: Blob): Promise<{ blob: Blob; ext: string }> => {
    const imgUrl = URL.createObjectURL(sourceBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not process captured image.'));
        el.src = imgUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = OPTIMIZED_AVATAR_DIMENSION;
      canvas.height = OPTIMIZED_AVATAR_DIMENSION;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not initialize image output canvas.');

      const { sx, sy, sSize } = computeSquareCropRect({
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
      });
      ctx.drawImage(
        img,
        sx,
        sy,
        sSize,
        sSize,
        0,
        0,
        OPTIMIZED_AVATAR_DIMENSION,
        OPTIMIZED_AVATAR_DIMENSION
      );

      const webpBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', OPTIMIZED_AVATAR_QUALITY)
      );
      if (webpBlob && webpBlob.size > 0 && webpBlob.type === 'image/webp') {
        return { blob: webpBlob, ext: 'webp' };
      }
      const jpegBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88)
      );
      if (jpegBlob && jpegBlob.size > 0) {
        return { blob: jpegBlob, ext: 'jpg' };
      }
      throw new Error('Could not encode captured photograph.');
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  };

  const handleUsePhoto = async () => {
    if (!capturedRawBlob || confirming) return;
    setConfirming(true);
    try {
      const optimized = await buildCenteredAvatarBlob(capturedRawBlob);
      requestSeqRef.current += 1;
      stopActiveStream();
      await onConfirmPhoto({
        blob: optimized.blob,
        fileName: `camera-photo-${Date.now()}.${optimized.ext}`,
      });
      onClose();
    } catch (err) {
      setCameraError({
        code: 'CAPTURE_FAILED',
        title: 'Upload Could Not Complete',
        message: err instanceof Error ? err.message : 'Could not use captured photograph.',
        canRetry: true,
      });
      setStage('error');
    } finally {
      if (mountedRef.current) setConfirming(false);
    }
  };

  const handleAdjustCropClick = () => {
    if (!capturedRawBlob || !onAdjustCrop || confirming) return;
    const ext = capturedRawBlob.type === 'image/png' ? 'png' : 'jpg';
    const capturedFile = new File([capturedRawBlob], `camera-photo-${Date.now()}.${ext}`, {
      type: capturedRawBlob.type || 'image/jpeg',
    });
    requestSeqRef.current += 1;
    stopActiveStream();
    onClose();
    onAdjustCrop(capturedFile);
  };

  const handleFallbackUploadClick = () => {
    requestSeqRef.current += 1;
    stopActiveStream();
    onClose();
    onFallbackToUpload();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="glc-camera-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReduced ? 0 : GLC_TIMING.fast, ease: GLC_EASE }}
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center sm:p-6 bg-[#0E1E11]/85 backdrop-blur-sm no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseClick();
          }}
        >
          <motion.div
            key="glc-camera-surface"
            initial={prefersReduced ? false : { opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: prefersReduced ? 0 : GLC_TIMING.page, ease: GLC_EASE }}
            className="w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] sm:max-w-lg bg-[#0E1E11] sm:rounded-2xl border-0 sm:border sm:border-white/15 text-white flex flex-col overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 border-b border-white/10 shrink-0 bg-[#122616]">
              <div className="min-w-0">
                <h2 id={titleId} className="text-base font-semibold tracking-tight text-white">
                  Take Profile Photograph
                </h2>
                <p className="text-[11px] text-white/70">
                  {stage === 'review'
                    ? 'Review your photograph before uploading'
                    : facingMode === 'user'
                    ? 'Front camera active · Center face inside ring'
                    : 'Rear camera active · Center subject inside ring'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseClick}
                disabled={confirming}
                aria-label="Close camera"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Viewport */}
            <div className="relative flex-1 min-h-[300px] sm:min-h-[360px] bg-black flex items-center justify-center overflow-hidden">
              {/* Keep video mounted during initializing & live so srcObject binds reliably on iOS/Android */}
              {(stage === 'initializing' || stage === 'live') && (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`h-full w-full object-cover ${
                      facingMode === 'user' ? 'scale-x-[-1]' : ''
                    }`}
                  />
                  {/* Circular framing guide matching final avatar crop */}
                  {stage === 'live' && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 flex items-center justify-center"
                    >
                      <div className="h-56 w-56 sm:h-64 sm:w-64 rounded-full border-2 border-[#FEBF29]/85 shadow-[0_0_0_9999px_rgba(8,18,10,0.42)]" />
                    </div>
                  )}
                </>
              )}

              {stage === 'initializing' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0E1E11]/90 px-6 text-center">
                  <div className="h-12 w-12 rounded-full bg-[#06602B]/40 border border-[#FEBF29]/40 flex items-center justify-center text-[#FEBF29]">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                  <p className="text-sm font-semibold text-white">Starting Camera…</p>
                  <p className="text-xs text-white/70 max-w-xs">
                    Allow camera access when prompted by your browser to preview and capture a profile photograph.
                  </p>
                </div>
              )}

              {stage === 'review' && capturedUrl && (
                <div className="relative h-full w-full flex flex-col items-center justify-center p-5 bg-[#0E1E11]">
                  <div className="relative h-60 w-60 sm:h-64 sm:w-64 rounded-full overflow-hidden border-4 border-[#FEBF29] shadow-xl bg-black">
                    <img
                      src={capturedUrl}
                      alt="Captured profile preview"
                      className="h-full w-full object-cover object-center"
                    />
                  </div>
                  <p className="mt-4 text-xs text-white/75 text-center">
                    Looks good? Tap <strong>Use Photo</strong> to upload and save, or <strong>Retake</strong>.
                  </p>
                </div>
              )}

              {stage === 'paused' && (
                <div className="px-6 py-8 text-center space-y-4 max-w-sm">
                  <div className="mx-auto h-12 w-12 rounded-full bg-white/10 text-[#FEBF29] flex items-center justify-center">
                    <Camera className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-white">Camera Paused</h3>
                    <p className="text-xs text-white/75 leading-relaxed">
                      Camera hardware was released while the page moved to the background.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="gold"
                    size="lg"
                    onClick={() => void startCamera(facingMode)}
                    className="min-h-[44px] w-full"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Resume Camera
                  </Button>
                </div>
              )}

              {stage === 'error' && cameraError && (
                <div className="px-6 py-8 text-center space-y-4 max-w-sm" role="alert">
                  <div className="mx-auto h-12 w-12 rounded-full bg-[#FEF2F2]/15 border border-[#FECACA]/40 text-[#FEBF29] flex items-center justify-center">
                    <AlertTriangle className="h-6 w-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-base font-semibold text-white">{cameraError.title}</h3>
                    <p className="text-xs text-white/80 leading-relaxed">{cameraError.message}</p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    {cameraError.canRetry && (
                      <Button
                        type="button"
                        variant="gold"
                        size="md"
                        onClick={() => void startCamera(facingMode)}
                        className="min-h-[44px] flex-1"
                      >
                        <RefreshCw className="h-4 w-4" />
                        Try Again
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="md"
                      onClick={handleFallbackUploadClick}
                      className="min-h-[44px] flex-1"
                    >
                      <Upload className="h-4 w-4" />
                      Upload Photo Instead
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Transient capture hint if video frame wasn't ready */}
            {stage === 'live' && cameraError && (
              <div className="px-4 py-2 bg-[#8A6100] text-white text-xs text-center font-medium">
                {cameraError.message}
              </div>
            )}

            {/* Bottom Thumb-Zone Controls */}
            <div className="px-4 py-4 sm:px-5 bg-[#122616] border-t border-white/10 shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {stage === 'live' && (
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleCloseClick}
                    className="min-h-[44px] px-3.5 rounded-xl border border-white/20 text-xs font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCaptureFrame()}
                    aria-label="Capture photo"
                    className="h-16 w-16 rounded-full bg-white p-1 shadow-lg ring-4 ring-[#FEBF29]/70 active:scale-95 transition-transform cursor-pointer flex items-center justify-center"
                  >
                    <span className="h-full w-full rounded-full bg-[#06602B] flex items-center justify-center text-[#FEBF29]">
                      <Camera className="h-6 w-6" />
                    </span>
                  </button>

                  {canSwitchCamera ? (
                    <button
                      type="button"
                      onClick={handleSwitchCamera}
                      aria-label="Switch front or rear camera"
                      title="Switch camera"
                      className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-white/20 text-xs font-semibold text-white hover:bg-white/10 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <SwitchCamera className="h-4 w-4 text-[#FEBF29]" />
                      <span className="hidden sm:inline">Flip</span>
                    </button>
                  ) : (
                    <span className="min-w-[68px]" aria-hidden="true" />
                  )}
                </div>
              )}

              {stage === 'review' && (
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    disabled={confirming}
                    onClick={handleRetake}
                    className="min-h-[44px] flex-1 sm:flex-initial"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Retake
                  </Button>
                  {onAdjustCrop && (
                    <Button
                      type="button"
                      variant="outline"
                      size="md"
                      disabled={confirming}
                      onClick={handleAdjustCropClick}
                      className="min-h-[44px]"
                    >
                      <Crop className="h-4 w-4" />
                      Adjust Crop
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="gold"
                    size="md"
                    loading={confirming}
                    onClick={() => void handleUsePhoto()}
                    className="min-h-[44px] flex-1 sm:flex-initial"
                  >
                    <Check className="h-4 w-4" />
                    Use Photo
                  </Button>
                </div>
              )}

              {(stage === 'initializing' || stage === 'paused' || stage === 'error') && (
                <div className="flex items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    onClick={handleCloseClick}
                    className="min-h-[44px]"
                  >
                    Close
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    onClick={handleFallbackUploadClick}
                    className="min-h-[44px]"
                  >
                    <Upload className="h-4 w-4" />
                    Upload Photo
                  </Button>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
