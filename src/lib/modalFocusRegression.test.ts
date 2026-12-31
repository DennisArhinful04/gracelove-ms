import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

function walkTsxFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsxFiles(full, acc);
    } else if (entry.name.endsWith('.tsx')) {
      acc.push(full);
    }
  }
  return acc;
}

test('Modal open/focus effect depends strictly on [open] and keeps onClose in a ref', () => {
  const modalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ui/Modal.tsx'),
    'utf8'
  );
  assert.match(modalSrc, /onCloseRef\.current\s*=\s*onClose;/);
  assert.doesNotMatch(modalSrc, /\},\s*\[\s*open\s*,\s*onClose\s*\]\s*\);/);
  assert.match(modalSrc, /previousFocusRef\.current\s*=\s*document\.activeElement[\s\S]*?\},\s*\[\s*open\s*\]\s*\);/);
  assert.match(modalSrc, /prev\.isConnected/);
  assert.doesNotMatch(modalSrc, /setTimeout\s*\([^)]*\.focus\s*\(/);
});

test('GlobalSearchModal open/focus effect depends strictly on [open] and keeps onClose in a ref', () => {
  const searchSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ui/GlobalSearchModal.tsx'),
    'utf8'
  );
  assert.match(searchSrc, /onCloseRef\.current\s*=\s*onClose;/);
  assert.doesNotMatch(searchSrc, /\},\s*\[\s*open\s*,\s*onClose\s*\]\s*\);/);
  assert.match(searchSrc, /inputRef\.current\?\.focus\(\)[\s\S]*?\},\s*\[\s*open\s*\]\s*\);/);
});

test('No TSX component uses Math.random() or Date.now() inside React key props', () => {
  const files = walkTsxFiles(path.resolve(process.cwd(), 'src/components'));
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(
      content,
      /key=\{[^}]*(?:Math\.random|Date\.now)/,
      `Found unstable React key in ${path.relative(process.cwd(), file)}`
    );
  }
});
