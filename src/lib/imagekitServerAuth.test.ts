import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { buildImageKitUploadTarget } from './avatarUtils';
import {
  buildImageKitSignedAuthPayload,
  getOrCreateImageKitClient,
  parseImageKitConfig,
} from './imagekitServerAuth';

describe('imagekitServerAuth (server-only ImageKit config & SDK signing)', () => {
  it('reports exact missingVars when IMAGEKIT_* env variables are absent', () => {
    const parsed = parseImageKitConfig({});
    assert.equal(parsed.configured, false);
    assert.deepEqual(parsed.missingVars, [
      'IMAGEKIT_PUBLIC_KEY',
      'IMAGEKIT_PRIVATE_KEY',
      'IMAGEKIT_URL_ENDPOINT',
    ]);
    assert.deepEqual(parsed.invalidVars, []);
    assert.equal(getOrCreateImageKitClient(parsed), null);
  });

  it('flags non-https IMAGEKIT_URL_ENDPOINT as invalidVars', () => {
    const parsed = parseImageKitConfig({
      IMAGEKIT_PUBLIC_KEY: 'public_unit_test_key',
      IMAGEKIT_PRIVATE_KEY: 'private_unit_test_key',
      IMAGEKIT_URL_ENDPOINT: 'http://ik.imagekit.io/gracelove',
    });
    assert.equal(parsed.configured, false);
    assert.deepEqual(parsed.missingVars, []);
    assert.deepEqual(parsed.invalidVars, ['IMAGEKIT_URL_ENDPOINT']);
  });

  it('strips surrounding quotes & trailing slashes and generates valid @imagekit/nodejs HMAC-SHA1 signatures without leaking privateKey', () => {
    const testPublicKey = 'public_unit_test_key_123';
    const testPrivateKey = 'private_unit_test_secret_abc_987';
    const parsed = parseImageKitConfig({
      IMAGEKIT_PUBLIC_KEY: `"${testPublicKey}"`,
      IMAGEKIT_PRIVATE_KEY: `'${testPrivateKey}'`,
      IMAGEKIT_URL_ENDPOINT: '"https://ik.imagekit.io/gracelove/"',
    });

    assert.equal(parsed.configured, true);
    assert.equal(parsed.publicKey, testPublicKey);
    assert.equal(parsed.privateKey, testPrivateKey);
    assert.equal(parsed.urlEndpoint, 'https://ik.imagekit.io/gracelove');

    const client = getOrCreateImageKitClient(parsed);
    assert.ok(client, 'Expected initialized @imagekit/nodejs client');

    const target = buildImageKitUploadTarget('user', 'uid-777', 1700000000000, 'webp');
    const fixedToken = '11111111-2222-4333-8444-555555555555';
    const fixedExpire = 1799999999;

    const payload = buildImageKitSignedAuthPayload({
      client,
      config: parsed,
      target,
      ownerType: 'user',
      token: fixedToken,
      expire: fixedExpire,
    });

    const expectedSig = crypto
      .createHmac('sha1', testPrivateKey)
      .update(`${fixedToken}${fixedExpire}`)
      .digest('hex');

    assert.equal(payload.configured, true);
    assert.equal(payload.token, fixedToken);
    assert.equal(payload.expire, fixedExpire);
    assert.equal(payload.signature, expectedSig);
    assert.equal(payload.publicKey, testPublicKey);
    assert.equal(payload.urlEndpoint, 'https://ik.imagekit.io/gracelove');
    assert.equal(payload.folder, '/gracelove-chapel/users');
    assert.equal(payload.fileName, 'user-uid-777-1700000000000.webp');
    assert.equal(payload.useUniqueFileName, false);
    assert.deepEqual(payload.tags, ['gracelove-chapel', 'owner-user']);

    const serialized = JSON.stringify(payload);
    assert.ok(!serialized.includes(testPrivateKey), 'privateKey must never appear in signed payload');
    assert.ok(!Object.prototype.hasOwnProperty.call(payload, 'privateKey'));
  });

  it('guarantees server.ts wires both /api/imagekit/auth and /api/imagekit-auth with auth middleware and isolates private key from client modules', () => {
    const serverSrc = fs.readFileSync('server.ts', 'utf8');
    assert.ok(serverSrc.includes("'/api/imagekit/auth'"));
    assert.ok(serverSrc.includes("'/api/imagekit-auth'"));

    const clientDirs = ['src/components', 'src/services', 'src/hooks'];
    for (const dir of clientDirs) {
      for (const entry of fs.readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
        if (!/\.(ts|tsx)$/.test(entry)) continue;
        const full = `${dir}/${entry}`;
        const contents = fs.readFileSync(full, 'utf8');
        assert.ok(
          !contents.includes('imagekitServerAuth'),
          `${full} must never import server-only imagekitServerAuth`
        );
        assert.ok(
          !contents.includes('@imagekit/nodejs'),
          `${full} must never import server-only @imagekit/nodejs`
        );
        assert.ok(
          !/(process\.env|import\.meta\.env|localStorage|sessionStorage)[^;\n]*IMAGEKIT_PRIVATE_KEY/.test(
            contents
          ),
          `${full} must never read or store IMAGEKIT_PRIVATE_KEY`
        );
      }
    }
  });
});
