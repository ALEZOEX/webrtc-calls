'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { chromium } = require('playwright');

test('private room', { timeout: 60000 }, t => verifyCall(t, true));
test('open room', { timeout: 60000 }, t => verifyCall(t, false));

async function verifyCall(t, privateRoom) {
  const server = fork(require.resolve('../server'), ['--demo'], {
    env: { ...process.env, PORT: '0', NODE_ENV: 'test' },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  t.after(() => server.kill());
  const [{ port }] = await once(server, 'message', { signal: AbortSignal.timeout(8000) });
  const origin = 'http://127.0.0.1:' + port;
  assert.equal(await (await fetch(origin + '/healthz')).text(), 'ok');

  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
           '--mute-audio', '--autoplay-policy=no-user-gesture-required']
  });
  t.after(() => browser.close());

  const errors = [];
  const pages = [];
  for (const name of ['Лена', 'Максим']) {
    const page = await browser.newPage({ viewport: { width: 1360, height: 800 } });
    page.setDefaultTimeout(10000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', async d => { errors.push(d.message()); await d.dismiss(); });
    await page.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      errors.push('Unexpected request outside the demo');
      return route.abort();
    });
    await page.goto(origin);
    const create = pages.length === 0;
    const prefix = create ? 'create' : 'join';
    await page.click('#' + prefix + 'Btn');
    await page.fill('#' + prefix + 'UserName', name);
    if (!create) await page.fill('#joinRoomId', new URL(pages[0].url()).pathname.split('/').pop());
    if (privateRoom) {
      await page.check(create ? '#createPrivateRoom' : '#isPrivateRoomJoin');
      await page.fill('#' + prefix + 'RoomPassword', 'demo-only');
    }
    await page.click('#' + prefix + 'Form button[type=submit]');
    await page.waitForURL('**/room/**');
    await page.locator('.local-user').waitFor();
    assert.equal(new URL(page.url()).search, privateRoom ? '?private=true' : '');
    assert.equal(await page.evaluate(() => sessionStorage.length), 0);
    pages.push(page);
  }

  for (const page of pages) {
    await page.waitForFunction(() => peersRef.length === 1 && peersRef[0].peer.connected);
    assert.deepEqual(await page.evaluate(() => peerConfig.iceServers), []);
    await page.click('#stopVideo');
  }
  for (const page of pages) {
    await page.waitForFunction(() => {
      const remote = document.querySelector('[data-peer-id]:not([data-peer-id^="local-"]) video');
      return remote && !remote.classList.contains('camera-off') && remote.videoWidth > 0
        && remote.getVideoPlaybackQuality().totalVideoFrames > 3;
    });
  }
  const [host, guest] = pages;
  for (const page of pages) {
    if (!await page.locator('#chat_message').isVisible()) await page.click('#toggleChat');
  }
  await guest.fill('#chat_message', 'Меня видно?');
  await guest.press('#chat_message', 'Enter');
  await host.getByText('Меня видно?', { exact: false }).waitFor();
  await host.fill('#chat_message', 'Да, теперь видно.');
  await host.click('#send');
  await guest.getByText('Да, теперь видно.', { exact: false }).waitFor();
  await host.click('#muteButton');
  assert.equal(await host.evaluate(() => userStream.getAudioTracks()[0].enabled), false);
  await guest.close();
  await host.waitForFunction(() => document.querySelectorAll('.participant-container').length === 1);
  assert.deepEqual(errors, []);
}
