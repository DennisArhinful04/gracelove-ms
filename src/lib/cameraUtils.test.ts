import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCameraConstraintAttempts,
  checkCameraSupport,
  computeCapturedFrameSize,
  formatProfilePhotoError,
  mapCameraError,
  stopMediaStreamTracks,
} from './cameraUtils';

describe('cameraUtils (live browser camera & error handling)', () => {
  it('verifies camera API support and rejects non-HTTPS insecure contexts', () => {
    const unsupported = checkCameraSupport(
      {} as Navigator,
      { isSecureContext: true, location: { hostname: 'app.gracelove.org' } as Location }
    );
    assert.equal(unsupported.supported, false);
    assert.equal(unsupported.reason?.code, 'UNSUPPORTED_BROWSER');

    const insecure = checkCameraSupport(
      { mediaDevices: { getUserMedia: async () => ({} as MediaStream) } as unknown as MediaDevices },
      { isSecureContext: false, location: { hostname: 'app.gracelove.org' } as Location }
    );
    assert.equal(insecure.supported, false);
    assert.equal(insecure.reason?.code, 'INSECURE_CONTEXT');

    const localhostAllowed = checkCameraSupport(
      { mediaDevices: { getUserMedia: async () => ({} as MediaStream) } as unknown as MediaDevices },
      { isSecureContext: false, location: { hostname: 'localhost' } as Location }
    );
    assert.equal(localhostAllowed.supported, true);

    const httpsSupported = checkCameraSupport(
      { mediaDevices: { getUserMedia: async () => ({} as MediaStream) } as unknown as MediaDevices },
      { isSecureContext: true, location: { hostname: 'gracelove.vercel.app' } as Location }
    );
    assert.equal(httpsSupported.supported, true);
  });

  it('builds progressive facingMode constraint attempts for front and rear cameras', () => {
    const frontAttempts = buildCameraConstraintAttempts('user');
    assert.equal(frontAttempts.length, 3);
    assert.deepEqual((frontAttempts[0].video as MediaTrackConstraints).facingMode, {
      ideal: 'user',
    });
    assert.deepEqual((frontAttempts[1].video as MediaTrackConstraints).facingMode, 'user');
    assert.equal(frontAttempts[2].video, true);

    const rearAttempts = buildCameraConstraintAttempts('environment');
    assert.deepEqual((rearAttempts[0].video as MediaTrackConstraints).facingMode, {
      ideal: 'environment',
    });
  });

  it('maps DOMException camera errors into clear, actionable guidance', () => {
    const denied = mapCameraError({ name: 'NotAllowedError', message: 'Permission dismissed' });
    assert.equal(denied.code, 'PERMISSION_DENIED');
    assert.equal(denied.canRetry, true);
    assert.match(denied.message, /camera permission/i);

    const missing = mapCameraError({ name: 'NotFoundError', message: 'Requested device not found' });
    assert.equal(missing.code, 'CAMERA_NOT_FOUND');
    assert.match(missing.message, /No camera was found/i);

    const busy = mapCameraError({ name: 'NotReadableError', message: 'Could not start video source' });
    assert.equal(busy.code, 'CAMERA_IN_USE');
    assert.match(busy.message, /another application/i);

    const over = mapCameraError({ name: 'OverconstrainedError', message: 'Invalid constraint' });
    assert.equal(over.code, 'OVERCONSTRAINED');

    const sec = mapCameraError({ name: 'SecurityError', message: 'Blocked by Permissions-Policy' });
    assert.equal(sec.code, 'SECURITY_BLOCKED');
    assert.equal(sec.canRetry, false);
  });

  it('stops all active MediaStream tracks reliably on cleanup', () => {
    let stoppedCount = 0;
    const mockStream = {
      getTracks: () => [
        { stop: () => { stoppedCount += 1; }, onended: () => {} },
        { stop: () => { stoppedCount += 1; }, onended: () => {} },
      ],
    } as unknown as MediaStream;

    stopMediaStreamTracks(mockStream);
    assert.equal(stoppedCount, 2);
    assert.doesNotThrow(() => stopMediaStreamTracks(null));
  });

  it('scales captured video frames cleanly without aspect ratio distortion', () => {
    assert.deepEqual(computeCapturedFrameSize(1280, 720, 1280), { width: 1280, height: 720 });
    assert.deepEqual(computeCapturedFrameSize(1920, 1080, 960), { width: 960, height: 540 });
    assert.deepEqual(computeCapturedFrameSize(1080, 1920, 960), { width: 540, height: 960 });
  });

  it('formats structured Firestore JSON errors into readable messages without raw JSON', () => {
    const rawJsonErr = new Error(
      JSON.stringify({
        error: 'Missing or insufficient permissions.',
        operationType: 'update',
        path: 'users/u123',
      })
    );
    const formatted = formatProfilePhotoError(rawJsonErr);
    assert.ok(!formatted.startsWith('{'));
    assert.match(formatted, /Permission denied/i);
    assert.match(formatted, /users\/u123/);
  });
});
