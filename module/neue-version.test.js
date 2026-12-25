import test from 'node:test';
import assert from 'node:assert/strict';
import { versionAus, istNeuer } from './neue-version.js';

test('Versionsmarke aus Seite und Skript-Adresse', () => {
  assert.equal(versionAus('<script type="module" src="dashboard.js?v=20261225mo1"></script>'), '20261225mo1');
  assert.equal(versionAus('https://app.example/dashboard.js?v=20270101a'), '20270101a');
  assert.equal(versionAus('<html>Login</html>'), '');
});
test('Hinweis nur bei zwei bekannten, verschiedenen Marken', () => {
  assert.equal(istNeuer('a1', 'a2'), true);
  assert.equal(istNeuer('a1', 'a1'), false);
  assert.equal(istNeuer('a1', ''), false);
  assert.equal(istNeuer('', 'a2'), false);
});
