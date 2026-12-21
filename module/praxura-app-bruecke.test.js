import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istPraxuraApp, istAndroid, PLAY_STORE_URL, PRAXEN_LISTE_URL } from './praxura-app-bruecke.js';

const APP_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A; wv) AppleWebKit/537.36 Chrome/142.0 Mobile Safari/537.36 PraxuraApp/1.2';

test('istPraxuraApp: nur mit Marke der App', () => {
  assert.equal(istPraxuraApp(APP_UA), true);
  assert.equal(istPraxuraApp('Mozilla/5.0 (Linux; Android 15) Chrome/142.0 Mobile Safari/537.36'), false);
  assert.equal(istPraxuraApp('Mozilla/5.0 NichtPraxuraApp/1.0'), false);
  assert.equal(istPraxuraApp(''), false);
});

test('istAndroid', () => {
  assert.equal(istAndroid(APP_UA), true);
  assert.equal(istAndroid('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), false);
});

test('feste Adressen = Vertrag mit der App', () => {
  assert.equal(PLAY_STORE_URL, 'https://play.google.com/store/apps/details?id=de.praxura.app');
  assert.equal(PRAXEN_LISTE_URL, 'praxura://liste');
});
