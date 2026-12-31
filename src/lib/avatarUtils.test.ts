import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildImageKitUploadTarget,
  buildOptimizedImageKitAvatarUrl,
  computeSquareCropRect,
  extractImageKitFileId,
  formatImageKitFileIdentifier,
  formatImageKitUploadError,
  getAvatarTone,
  getInitials,
  IMAGEKIT_FOLDER_PREFIX,
  isImageKitUrl,
  isSafeAvatarUrl,
  MAX_AVATAR_FILE_BYTES,
  validateAvatarFile,
} from './avatarUtils';

describe('avatarUtils (ImageKit profile image hosting)', () => {
  it('accepts valid JPG, JPEG, PNG, and WebP files under 5 MB', () => {
    assert.equal(
      validateAvatarFile({ name: 'photo.jpg', type: 'image/jpeg', size: 250_000 }).valid,
      true
    );
    assert.equal(
      validateAvatarFile({ name: 'photo.jpeg', type: 'image/jpeg', size: 1_000_000 }).valid,
      true
    );
    assert.equal(
      validateAvatarFile({ name: 'avatar.png', type: 'image/png', size: 500_000 }).valid,
      true
    );
    assert.equal(
      validateAvatarFile({ name: 'avatar.webp', type: 'image/webp', size: MAX_AVATAR_FILE_BYTES }).valid,
      true
    );
  });

  it('rejects unsupported MIME types, empty files, and oversized images', () => {
    assert.equal(
      validateAvatarFile({ name: 'empty.jpg', type: 'image/jpeg', size: 0 }).valid,
      false
    );
    assert.equal(
      validateAvatarFile({ name: 'huge.png', type: 'image/png', size: MAX_AVATAR_FILE_BYTES + 1 }).valid,
      false
    );
    assert.equal(
      validateAvatarFile({ name: 'vector.svg', type: 'image/svg+xml', size: 2048 }).valid,
      false
    );
    assert.equal(
      validateAvatarFile({ name: 'anim.gif', type: 'image/gif', size: 2048 }).valid,
      false
    );
    assert.equal(
      validateAvatarFile({ name: 'doc.pdf', type: 'application/pdf', size: 2048 }).valid,
      false
    );
  });

  it('extracts 1–2 uppercase initials and deterministic GraceLove tones', () => {
    assert.equal(getInitials('Kwame Mensah'), 'KM');
    assert.equal(getInitials('Ama'), 'AM');
    assert.equal(getInitials('  John K.  Owusu '), 'JO');
    assert.equal(getInitials(''), 'GC');
    assert.deepEqual(getAvatarTone('member-1'), getAvatarTone('member-1'));
  });

  it('builds sanitized ImageKit upload targets and ik:<fileId> identifiers safely', () => {
    const userTarget = buildImageKitUploadTarget('user', 'uid-123', 999, 'webp');
    assert.equal(userTarget.folder, `${IMAGEKIT_FOLDER_PREFIX}/users`);
    assert.equal(userTarget.fileName, 'user-uid-123-999.webp');

    const memberTarget = buildImageKitUploadTarget('member', 'mem_456', 888, 'jpg');
    assert.equal(memberTarget.folder, `${IMAGEKIT_FOLDER_PREFIX}/members`);
    assert.equal(memberTarget.fileName, 'member-mem_456-888.jpg');

    assert.throws(() => buildImageKitUploadTarget('user', '../!!', 1, 'webp'));

    const storedId = formatImageKitFileIdentifier('67b1f0f8e3c720002d123abc');
    assert.equal(storedId, 'ik:67b1f0f8e3c720002d123abc');
    assert.equal(extractImageKitFileId(storedId), '67b1f0f8e3c720002d123abc');

    // Legacy Firebase Storage paths or invalid values return null so cleanup ignores them safely
    assert.equal(extractImageKitFileId('profilePictures/u1/profile-image-1.webp'), null);
    assert.equal(extractImageKitFileId('ik:../bad'), null);
    assert.equal(extractImageKitFileId(''), null);
  });

  it('validates ImageKit CDN URLs and applies responsive optimization transforms safely', () => {
    const ikUrl = 'https://ik.imagekit.io/gracelove/gracelove-chapel/members/member-1-100.webp';
    assert.equal(isSafeAvatarUrl(ikUrl), true);
    assert.equal(isImageKitUrl(ikUrl), true);

    const optimized = buildOptimizedImageKitAvatarUrl(ikUrl, 96);
    assert.ok(optimized);
    assert.match(optimized, /tr=w-96%2Ch-96%2Cc-at_max%2Cfo-face%2Cf-auto%2Cq-85/);

    // Preserves existing query params and avoids overwriting explicit tr
    const customTr = `${ikUrl}?tr=w-200,h-200`;
    assert.equal(buildOptimizedImageKitAvatarUrl(customTr, 96), customTr);

    // Non-ImageKit HTTPS URLs (e.g. Google OAuth photos) are returned unmodified
    const googlePhoto = 'https://lh3.googleusercontent.com/a/ACg8ocK=s96-c';
    assert.equal(isImageKitUrl(googlePhoto), false);
    assert.equal(buildOptimizedImageKitAvatarUrl(googlePhoto, 96), googlePhoto);

    // Unsafe URIs remain blocked
    assert.equal(isSafeAvatarUrl('data:image/png;base64,iVBORw0KGgo='), false);
    assert.equal(isSafeAvatarUrl('javascript:alert(1)'), false);
    assert.equal(buildOptimizedImageKitAvatarUrl('javascript:alert(1)', 96), null);
  });

  it('computes centered and clamped square crop rectangles', () => {
    const rect = computeSquareCropRect({
      naturalWidth: 1200,
      naturalHeight: 800,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    });
    assert.equal(rect.sSize, 800);
    assert.equal(rect.sx, 200);
    assert.equal(rect.sy, 0);

    const zoomed = computeSquareCropRect({
      naturalWidth: 1000,
      naturalHeight: 1000,
      zoom: 2,
      offsetX: 5,
      offsetY: -5,
    });
    assert.equal(zoomed.sSize, 500);
    assert.equal(zoomed.sx, 500);
    assert.equal(zoomed.sy, 0);
  });

  it('formats ImageKit configuration, auth, permission, size, and rate-limit errors cleanly', () => {
    const notConfigured = formatImageKitUploadError(
      { code: 'IMAGEKIT_NOT_CONFIGURED', error: 'Missing IMAGEKIT_PRIVATE_KEY' },
      503
    );
    assert.equal(notConfigured.code, 'IMAGEKIT_NOT_CONFIGURED');
    assert.equal(notConfigured.httpStatus, 503);
    assert.match(notConfigured.userMessage, /IMAGEKIT_PUBLIC_KEY/);
    assert.match(notConfigured.userMessage, /IMAGEKIT_PRIVATE_KEY/);

    const unauth = formatImageKitUploadError({ error: 'Token expired' }, 401);
    assert.equal(unauth.httpStatus, 401);
    assert.match(unauth.userMessage, /HTTP 401/);

    const denied = formatImageKitUploadError({ error: 'Branch mismatch' }, 403);
    assert.equal(denied.httpStatus, 403);
    assert.match(denied.userMessage, /HTTP 403/);

    const tooLarge = formatImageKitUploadError({ error: 'Max 5 MB exceeded' }, 413);
    assert.equal(tooLarge.httpStatus, 413);
    assert.match(tooLarge.userMessage, /rejected/i);

    const rateLimited = formatImageKitUploadError({ error: 'Rate limit exceeded' }, 429);
    assert.equal(rateLimited.httpStatus, 429);
    assert.match(rateLimited.userMessage, /free-tier quota/i);
  });

  it('removes Firebase Storage imports and keeps ImageKit private key out of client bundles', () => {
    const firebaseClient = fs.readFileSync('src/lib/firebase.ts', 'utf8');
    const photoService = fs.readFileSync('src/services/profilePhotoService.ts', 'utf8');
    const viteCfg = fs.readFileSync('vite.config.ts', 'utf8');
    const serverTs = fs.readFileSync('server.ts', 'utf8');

    assert.ok(!firebaseClient.includes('firebase/storage'), 'src/lib/firebase.ts must not import firebase/storage');
    assert.ok(!firebaseClient.includes('getFirebaseStorage'), 'src/lib/firebase.ts must not export getFirebaseStorage');
    assert.ok(!photoService.includes('firebase/storage'), 'profilePhotoService.ts must not import firebase/storage');
    assert.ok(!viteCfg.includes('firebase/storage'), 'vite.config.ts must not include firebase/storage');
    assert.ok(!viteCfg.includes('IMAGEKIT_PRIVATE_KEY'), 'vite.config.ts must never expose IMAGEKIT_PRIVATE_KEY');
    assert.ok(!photoService.includes('IMAGEKIT_PRIVATE_KEY'), 'Client photo service must never reference IMAGEKIT_PRIVATE_KEY');
    assert.ok(serverTs.includes('IMAGEKIT_PRIVATE_KEY'), 'server.ts must configure IMAGEKIT_PRIVATE_KEY server-side');
  });

  it('separates gallery Upload Photo from live Take Photo camera modal without capture-input fallback', () => {
    const uploader = fs.readFileSync('src/components/ui/ProfilePhotoUploader.tsx', 'utf8');
    const cameraModal = fs.readFileSync('src/components/ui/CameraCaptureModal.tsx', 'utf8');

    assert.ok(!uploader.includes('capture='), 'ProfilePhotoUploader must not use <input capture=...>');
    assert.ok(!uploader.includes('cameraInputRef'), 'ProfilePhotoUploader must not route Take Photo through a file input ref');
    assert.ok(uploader.includes('CameraCaptureModal'), 'ProfilePhotoUploader must render CameraCaptureModal for Take Photo');
    assert.ok(cameraModal.includes('navigator.mediaDevices.getUserMedia'), 'CameraCaptureModal must use navigator.mediaDevices.getUserMedia');
    assert.ok(cameraModal.includes('playsInline'), 'CameraCaptureModal video element must include playsInline for iOS Safari');
  });

  it('surfaces specific missing ImageKit env variables without exposing secrets', () => {
    const err = formatImageKitUploadError(
      {
        code: 'IMAGEKIT_NOT_CONFIGURED',
        missingVars: ['IMAGEKIT_PUBLIC_KEY', 'IMAGEKIT_PRIVATE_KEY'],
        invalidVars: ['IMAGEKIT_URL_ENDPOINT'],
      },
      503
    );
    assert.match(err.userMessage, /Missing: IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY/);
    assert.match(err.userMessage, /Invalid format: IMAGEKIT_URL_ENDPOINT/);
  });
});
