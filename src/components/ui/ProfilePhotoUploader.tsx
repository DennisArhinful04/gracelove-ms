import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Camera,
  Check,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeSquareCropRect,
  OPTIMIZED_AVATAR_DIMENSION,
  OPTIMIZED_AVATAR_QUALITY,
  validateAvatarFile,
} from '../../lib/avatarUtils';
import { formatProfilePhotoError } from '../../lib/cameraUtils';
import {
  safeDeleteOldProfilePhoto,
  uploadProfilePhotoToImageKit,
} from '../../services/profilePhotoService';
import { Button } from './Button';
import { CameraCaptureModal } from './CameraCaptureModal';
import { Modal } from './Modal';
import { UserAvatar, type UserAvatarSize } from './UserAvatar';

export interface ProfilePhotoUploaderProps {
  name: string;
  currentPhotoURL?: string | null;
  currentStoragePath?: string | null;
  size?: UserAvatarSize;
  /** Immediate upload target when owner ID already exists */
  ownerType?: 'user' | 'member';
  ownerId?: string;
  branchId?: string;
  /** Called immediately after successful upload to ImageKit */
  onUploaded?: (result: { photoURL: string; photoStoragePath: string }) => Promise<void> | void;
  /** Called when user removes the photo */
  onRemoved?: () => Promise<void> | void;
  /** Deferred mode for new records before an ID exists: supplies cropped Blob + object preview URL */
  onPendingBlobChange?: (blob: Blob | null, previewUrl: string | null) => void;
  /** Pending preview URL (controlled optional) */
  pendingPreviewUrl?: string | null;
  canEdit?: boolean;
  canRemove?: boolean;
  disabled?: boolean;
  compact?: boolean;
  hint?: string;
}

export function ProfilePhotoUploader({
  name,
  currentPhotoURL,
  size = 'xl',
  ownerType,
  ownerId,
  branchId,
  onUploaded,
  onRemoved,
  onPendingBlobChange,
  pendingPreviewUrl,
  canEdit = true,
  canRemove = true,
  disabled = false,
  compact = false,
  hint = 'JPG, JPEG, PNG or WebP · Max 5 MB',
}: ProfilePhotoUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originOffsetX: number;
    originOffsetY: number;
  }>({ active: false, startX: 0, startY: 0, originOffsetX: 0, originOffsetY: 0 });

  const [error, setError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [rawImageUrl, setRawImageUrl] = useState<string | null>(null);
  const [rawFileName, setRawFileName] = useState<string>('profile-image.webp');
  const [imageReady, setImageReady] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [removing, setRemoving] = useState(false);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);

  const isDeferredMode = Boolean(onPendingBlobChange && !ownerId);
  const displaySrc = pendingPreviewUrl ?? localPreviewUrl ?? currentPhotoURL ?? null;

  useEffect(() => {
    return () => {
      if (rawImageUrl) URL.revokeObjectURL(rawImageUrl);
    };
  }, [rawImageUrl]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    };
  }, [localPreviewUrl]);

  // Draw live square crop preview whenever zoom/offset/image updates
  useEffect(() => {
    if (!cropOpen || !imageReady) return;
    const img = loadedImageRef.current;
    const canvas = previewCanvasRef.current;
    if (!img || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dim = 280;
    canvas.width = dim;
    canvas.height = dim;
    ctx.clearRect(0, 0, dim, dim);

    const { sx, sy, sSize } = computeSquareCropRect({
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      zoom,
      offsetX,
      offsetY,
    });

    ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, dim, dim);
  }, [cropOpen, imageReady, zoom, offsetX, offsetY]);

  const resetCropState = () => {
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
  };

  const closeCropModal = () => {
    setCropOpen(false);
    setImageReady(false);
    loadedImageRef.current = null;
    if (rawImageUrl) {
      URL.revokeObjectURL(rawImageUrl);
      setRawImageUrl(null);
    }
    resetCropState();
  };

  const openCropWithFile = (file: File) => {
    setError(null);
    const validation = validateAvatarFile({
      name: file.name,
      type: file.type,
      size: file.size,
    });
    if (!validation.valid) {
      setError(validation.error || 'Please select a valid image file.');
      return;
    }

    if (rawImageUrl) URL.revokeObjectURL(rawImageUrl);
    const objectUrl = URL.createObjectURL(file);
    setRawFileName(file.name || 'profile-image.webp');
    setRawImageUrl(objectUrl);
    setImageReady(false);
    resetCropState();

    const img = new Image();
    img.onload = () => {
      loadedImageRef.current = img;
      setImageReady(true);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setRawImageUrl(null);
      setError('Could not read the selected image. Please try a different JPG, PNG, or WebP file.');
    };
    img.src = objectUrl;
    setCropOpen(true);
  };

  const handleFileSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset value so re-selecting the exact same file fires onChange
    event.target.value = '';
    if (!file) return;
    openCropWithFile(file);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originOffsetX: offsetX,
      originOffsetY: offsetY,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!dragStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    const sensitivity = 1 / (120 * Math.max(0.75, zoom * 0.65));
    const nextX = Math.max(-1, Math.min(1, dragStateRef.current.originOffsetX - dx * sensitivity));
    const nextY = Math.max(-1, Math.min(1, dragStateRef.current.originOffsetY - dy * sensitivity));
    setOffsetX(nextX);
    setOffsetY(nextY);
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  const renderCroppedBlob = async (): Promise<{ blob: Blob; ext: string }> => {
    const img = loadedImageRef.current;
    if (!img) throw new Error('Image not ready.');

    const outputCanvas = document.createElement('canvas');
    outputCanvas.width = OPTIMIZED_AVATAR_DIMENSION;
    outputCanvas.height = OPTIMIZED_AVATAR_DIMENSION;
    const ctx = outputCanvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize image canvas.');

    const { sx, sy, sSize } = computeSquareCropRect({
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      zoom,
      offsetX,
      offsetY,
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
      outputCanvas.toBlob((b) => resolve(b), 'image/webp', OPTIMIZED_AVATAR_QUALITY)
    );
    if (webpBlob && webpBlob.size > 0 && webpBlob.type === 'image/webp') {
      return { blob: webpBlob, ext: 'webp' };
    }

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      outputCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88)
    );
    if (jpegBlob && jpegBlob.size > 0) {
      return { blob: jpegBlob, ext: 'jpg' };
    }
    throw new Error('Could not export cropped photograph.');
  };

  /**
   * Shared confirmed-photo uploader for both Gallery Upload ("Save Photo")
   * and Live Camera ("Use Photo"). Never runs prior to explicit user confirmation.
   */
  const commitConfirmedBlob = async (blob: Blob, fileName: string): Promise<void> => {
    setError(null);

    if (isDeferredMode && onPendingBlobChange) {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
      const preview = URL.createObjectURL(blob);
      setLocalPreviewUrl(preview);
      onPendingBlobChange(blob, preview);
      return;
    }

    if (!ownerType || !ownerId || !onUploaded) {
      return;
    }

    setUploading(true);
    setProgress(5);
    let uploadedResult: { photoURL: string; photoStoragePath: string } | null = null;
    try {
      uploadedResult = await uploadProfilePhotoToImageKit({
        ownerType,
        ownerId,
        branchId,
        file: blob,
        fileName,
        onProgress: setProgress,
      });

      await onUploaded(uploadedResult);
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
        setLocalPreviewUrl(null);
      }
      setProgress(100);
    } catch (err) {
      // Clean up orphaned ImageKit file if Firestore persistence rejected after upload
      if (uploadedResult?.photoStoragePath) {
        void safeDeleteOldProfilePhoto({
          oldStoragePath: uploadedResult.photoStoragePath,
          ownerType,
          ownerId,
          branchId,
        });
      }
      setError(formatProfilePhotoError(err, 'Photo upload failed. Existing photo was preserved.'));
    } finally {
      setUploading(false);
      setTimeout(() => setProgress(0), 600);
    }
  };

  const handleApplyCrop = async () => {
    setError(null);
    try {
      const { blob, ext } = await renderCroppedBlob();
      const baseName = rawFileName.replace(/\.[a-z0-9]+$/i, '') || 'profile-image';
      const fileName = `${baseName}.${ext}`;
      closeCropModal();
      await commitConfirmedBlob(blob, fileName);
    } catch (err) {
      setError(formatProfilePhotoError(err, 'Photo upload failed. Please try again.'));
    }
  };

  const handleRemove = async () => {
    setError(null);
    if (isDeferredMode && onPendingBlobChange) {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
      setLocalPreviewUrl(null);
      onPendingBlobChange(null, null);
      return;
    }
    if (!onRemoved) return;
    setRemoving(true);
    try {
      await onRemoved();
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
        setLocalPreviewUrl(null);
      }
    } catch (err) {
      setError(formatProfilePhotoError(err, 'Could not remove profile photo.'));
    } finally {
      setRemoving(false);
    }
  };

  const openGalleryPicker = () => {
    setError(null);
    fileInputRef.current?.click();
  };

  const openLiveCamera = () => {
    setError(null);
    setCameraOpen(true);
  };

  const hasPhoto = Boolean(displaySrc);
  const busy = uploading || removing || disabled;

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {/* Gallery / File Picker ONLY — never uses capture attribute */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFileSelected}
      />

      <div className={compact ? 'flex items-center gap-3' : 'flex flex-col sm:flex-row sm:items-center gap-4'}>
        {/* Circular Avatar with quick camera badge */}
        <div className="relative inline-flex shrink-0">
          <UserAvatar src={displaySrc} name={name} size={size} ring="green" />
          {canEdit && (
            <button
              type="button"
              disabled={busy}
              onClick={openLiveCamera}
              aria-label="Take profile photograph with camera"
              title="Take photo with camera"
              className="absolute -bottom-0.5 -right-0.5 h-8 w-8 rounded-full bg-[#06602B] text-[#FEBF29] border-2 border-white shadow-sm hover:bg-[#054d22] flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>

        {/* Distinct Photo Actions: Upload Photo (Gallery) vs Take Photo (Live Camera) */}
        <div className="min-w-0 flex-1 space-y-2">
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={openGalleryPicker}
                className="min-h-[40px] sm:min-h-[34px]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{hasPhoto ? 'Replace Photo' : 'Upload Photo'}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={openLiveCamera}
                className="min-h-[40px] sm:min-h-[34px]"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>Take Photo</span>
              </Button>
              {hasPhoto && canRemove && (
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  loading={removing}
                  disabled={busy}
                  onClick={() => void handleRemove()}
                  className="min-h-[40px] sm:min-h-[34px]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </Button>
              )}
            </div>
          )}

          {uploading && (
            <div className="space-y-1 max-w-xs">
              <div className="flex items-center justify-between text-[11px] font-medium text-[#06602B] dark:text-[#5EE094]">
                <span>Uploading photo…</span>
                <span className="tabular-nums">{progress}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#ECF4EF] dark:bg-[#183022] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#06602B] dark:bg-[#22C55E] transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}

          {!uploading && hint && (
            <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
              {isDeferredMode && hasPhoto
                ? 'Photo ready — it will upload automatically when you save this member.'
                : hint}
            </p>
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="text-xs font-medium leading-relaxed break-words text-[#B91C1C] dark:text-[#FCA5A5] bg-[#FEF2F2] dark:bg-[#7F1D1D]/25 border border-[#FECACA] dark:border-[#F87171]/40 rounded-xl px-3 py-2"
        >
          {error}
        </p>
      )}

      {/* Live Browser Camera Modal (getUserMedia) */}
      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onConfirmPhoto={({ blob, fileName }) => commitConfirmedBlob(blob, fileName)}
        onAdjustCrop={(capturedFile) => openCropWithFile(capturedFile)}
        onFallbackToUpload={openGalleryPicker}
      />

      {/* Interactive Crop & Reposition Modal (uses existing focus-safe Modal.tsx) */}
      <Modal
        open={cropOpen}
        onClose={closeCropModal}
        title="Crop & Reposition Photograph"
        description="Drag the photo to center the face inside the circle and adjust zoom before saving."
        size="md"
        footer={
          <>
            <Button type="button" variant="outline" size="sm" onClick={closeCropModal}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!imageReady}
              onClick={() => void handleApplyCrop()}
            >
              <Check className="h-3.5 w-3.5" />
              <span>{isDeferredMode ? 'Use Photo' : 'Save Photo'}</span>
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <div className="flex flex-col items-center justify-center gap-3">
            <div className="relative h-[280px] w-[280px] rounded-full overflow-hidden border-4 border-[#06602B]/20 dark:border-[#FEBF29]/35 bg-[#F5F7F5] dark:bg-[#15241B] shadow-inner select-none touch-none">
              {!imageReady ? (
                <div className="h-full w-full flex items-center justify-center text-[#64748B] dark:text-[#9BB0A3]">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              ) : (
                <canvas
                  ref={previewCanvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="h-[280px] w-[280px] cursor-grab active:cursor-grabbing block"
                  aria-label="Drag to reposition profile photo"
                />
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-inset ring-white/60 dark:ring-white/25"
              />
            </div>

            <p className="text-[11px] text-[#64748B] dark:text-[#9BB0A3]">
              Drag inside the circle to reposition · Output optimized to 400×400 px
            </p>
          </div>

          <div className="flex items-center gap-3 px-1">
            <ZoomOut className="h-4 w-4 text-[#64748B] dark:text-[#9BB0A3] shrink-0" />
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              aria-label="Zoom level"
              className="flex-1 accent-[#06602B] dark:accent-[#FEBF29] cursor-pointer"
            />
            <ZoomIn className="h-4 w-4 text-[#64748B] dark:text-[#9BB0A3] shrink-0" />
            <span className="text-xs font-semibold text-[#172B18] dark:text-[#EFF6F1] tabular-nums w-10 text-right">
              {zoom.toFixed(1)}×
            </span>
            <button
              type="button"
              onClick={resetCropState}
              title="Reset crop"
              aria-label="Reset crop"
              className="h-8 w-8 rounded-full border border-[#E2E8E2] dark:border-[#20372A] text-[#64748B] dark:text-[#9BB0A3] hover:text-[#06602B] dark:hover:text-[#FEBF29] hover:bg-[#F5F7F5] dark:hover:bg-[#182B20] flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
