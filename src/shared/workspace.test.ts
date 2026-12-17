import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  deriveWorkspaceId,
  formatWorkspaceName,
  normalizeWorkspaceName,
  sha256Hex,
  validateWorkspaceName,
  WORKSPACE_ID_REGEX,
} from './workspace';

test('sha256Hex matches Node crypto across empty, ASCII, multi-block, and Unicode inputs', () => {
  const samples = [
    '',
    'abc',
    'kwartako-workspace-v1:divine nicole',
    'a'.repeat(55),
    'a'.repeat(56),
    'a'.repeat(64),
    'a'.repeat(130),
    'Niña José-De Veyra 🇵🇭',
    'Ｄｉｖｉｎｅ',
  ];
  for (const sample of samples) {
    const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
    assert.equal(sha256Hex(sample), expected, `SHA-256 mismatch for "${sample}"`);
  }
});

test('deriveWorkspaceId ignores leading/trailing spaces, repeated spaces, and casing', () => {
  const base = deriveWorkspaceId('Divine Nicole');
  assert.match(base, WORKSPACE_ID_REGEX);
  assert.equal(base.length, 67);

  assert.equal(deriveWorkspaceId('  divine   nicole  '), base);
  assert.equal(deriveWorkspaceId('DIVINE NICOLE'), base);
  assert.equal(deriveWorkspaceId('Divine\tNicole'), base);
  assert.equal(deriveWorkspaceId('Ｄｉｖｉｎｅ Nicole'), base);

  assert.notEqual(deriveWorkspaceId('Divine'), base);
  assert.notEqual(deriveWorkspaceId('DivineNicole'), base);
});

test('formatWorkspaceName and normalizeWorkspaceName sanitize whitespace cleanly', () => {
  assert.equal(formatWorkspaceName('  Nicole   De Veyra '), 'Nicole De Veyra');
  assert.equal(normalizeWorkspaceName('  Nicole   De Veyra '), 'nicole de veyra');
});

test('validateWorkspaceName rejects empty, single-character, and overly long inputs', () => {
  assert.equal(validateWorkspaceName('').ok, false);
  assert.equal(validateWorkspaceName('   ').ok, false);
  assert.equal(validateWorkspaceName('A').ok, false);
  assert.equal(validateWorkspaceName('x'.repeat(81)).ok, false);

  const valid = validateWorkspaceName('  Nicole  ');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.workspaceName, 'Nicole');
    assert.equal(valid.normalizedName, 'nicole');
    assert.match(valid.workspaceId, WORKSPACE_ID_REGEX);
  }

  // Path traversal text is safely hashed rather than used as a raw Firestore path segment.
  const tricky = validateWorkspaceName('../admin/secret');
  assert.equal(tricky.ok, true);
  if (tricky.ok) {
    assert.match(tricky.workspaceId, WORKSPACE_ID_REGEX);
    assert.equal(tricky.workspaceId.includes('/'), false);
    assert.equal(tricky.workspaceId.includes('..'), false);
  }
});
