import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  deriveWorkspaceId,
  formatRecoveryKey,
  formatWorkspaceName,
  generateWorkspaceId,
  isValidWorkspaceId,
  maskRecoveryKey,
  mergeLocalWorkspaces,
  normalizeAvatarStyle,
  normalizeWorkspaceName,
  parseRecoveryKey,
  sha256Hex,
  validateWorkspaceName,
  WORKSPACE_ID_REGEX,
  type LocalWorkspaceEntry,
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

test('generateWorkspaceId creates unique, valid 256-bit workspace IDs', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 32; i += 1) {
    const id = generateWorkspaceId();
    assert.equal(id.length, 67);
    assert.match(id, WORKSPACE_ID_REGEX);
    assert.equal(isValidWorkspaceId(id), true);
    assert.equal(seen.has(id), false, 'Expected cryptographically unique workspace IDs');
    seen.add(id);
  }
  assert.equal(isValidWorkspaceId('ws_short'), false);
  assert.equal(isValidWorkspaceId('ws_' + 'g'.repeat(64)), false);
  assert.equal(isValidWorkspaceId('divine'), false);
});

test('formatRecoveryKey, parseRecoveryKey, and maskRecoveryKey round-trip and reject invalid keys', () => {
  const wsId = 'ws_' + '0123456789abcdef'.repeat(4);
  const formatted = formatRecoveryKey(wsId);
  assert.ok(formatted.startsWith('KK-'));
  assert.equal(formatted, 'KK-0123-4567-89AB-CDEF-0123-4567-89AB-CDEF-0123-4567-89AB-CDEF-0123-4567-89AB-CDEF');

  assert.equal(parseRecoveryKey(formatted), wsId);
  assert.equal(parseRecoveryKey(`  ${formatted.toLowerCase()}  `), wsId);
  assert.equal(parseRecoveryKey(formatted.replaceAll('-', ' ')), wsId);
  assert.equal(parseRecoveryKey(wsId), wsId);
  assert.equal(parseRecoveryKey(`WS_${wsId.slice(3).toUpperCase()}`), wsId);
  assert.equal(parseRecoveryKey(wsId.slice(3)), wsId);

  assert.equal(parseRecoveryKey(''), null);
  assert.equal(parseRecoveryKey('KK-1234'), null);
  assert.equal(parseRecoveryKey('KK-' + 'Z'.repeat(64)), null);
  assert.equal(parseRecoveryKey('../admin'), null);

  const masked = maskRecoveryKey(wsId);
  assert.equal(masked.endsWith('CDEF'), true);
  assert.equal(masked.includes('0123'), false);
  assert.equal(maskRecoveryKey('invalid'), 'KK-••••-••••');
});

test('mergeLocalWorkspaces deduplicates by workspaceId, keeps newest timestamp, and sanitizes invalid rows', () => {
  const idA = 'ws_' + 'a'.repeat(64);
  const idB = 'ws_' + 'b'.repeat(64);
  const primary: LocalWorkspaceEntry[] = [
    { workspaceId: idA, displayName: 'Nic', avatarStyle: 'cobalt', lastOpenedAt: '2026-12-17T10:00:00.000Z' },
  ];
  const secondary: LocalWorkspaceEntry[] = [
    { workspaceId: idA, displayName: 'Nicole Old', avatarStyle: 'obsidian', lastOpenedAt: '2026-12-16T10:00:00.000Z' },
    { workspaceId: idB, displayName: '  Marco  ', avatarStyle: 'emerald', lastOpenedAt: '2026-12-17T12:00:00.000Z' },
    { workspaceId: 'bad-id', displayName: 'Ignored', avatarStyle: 'rose', lastOpenedAt: '2026-12-17T15:00:00.000Z' },
  ];

  const merged = mergeLocalWorkspaces(primary, secondary);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].workspaceId, idB);
  assert.equal(merged[0].displayName, 'Marco');
  assert.equal(merged[1].workspaceId, idA);
  assert.equal(merged[1].displayName, 'Nic');
  assert.equal(merged[1].avatarStyle, 'cobalt');
});

test('normalizeAvatarStyle falls back cleanly for unknown or non-string inputs', () => {
  assert.equal(normalizeAvatarStyle('cobalt'), 'cobalt');
  assert.equal(normalizeAvatarStyle('rose'), 'rose');
  assert.equal(normalizeAvatarStyle('neon-rainbow'), 'obsidian');
  assert.equal(normalizeAvatarStyle(null), 'obsidian');
  assert.equal(normalizeAvatarStyle(123), 'obsidian');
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
