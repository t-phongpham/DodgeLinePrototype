// Headless desktop-browser smoke check of the actual built Unity player.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { createHash } from 'node:crypto';
const option = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback; };
const url = option('--url', 'http://127.0.0.1:8080/');
const output = path.resolve(option('--output', 'TestResults/WebBrowser'));
const browser = option('--browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe');
const checkMusic = process.argv.includes('--music');
if (!existsSync(browser)) throw new Error('Chrome executable not found; supply --browser.');
mkdirSync(output, { recursive: true });
const temporaryRoot = path.resolve(tmpdir());
const profile = mkdtempSync(path.join(temporaryRoot, 'dl-web-check-'));
const probe = createServer(); await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
const chrome = spawn(browser, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1366,900', 'about:blank'],
  { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const report = { loaded: false, steps: [], exceptions: [], requests: [], overlayBlocksStageClick: false };
let socket, call, sequence = 0;
try {
  let tab;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { tab = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(); if (tab.webSocketDebuggerUrl) break; } catch { }
    await sleep(100);
  }
  if (!tab?.webSocketDebuggerUrl) throw new Error('Could not connect to browser debugging endpoint.');
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  const pending = new Map();
  const createCall = connection => (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Timed out: ' + method)); }, 30000);
    pending.set(id, { connection, resolve: result => { clearTimeout(timer); resolve(result); }, reject: error => { clearTimeout(timer); reject(error); } });
    connection.send(JSON.stringify({ id, method, params }));
  });
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) { const callback = pending.get(message.id); pending.delete(message.id); message.error ? callback.reject(new Error(JSON.stringify(message.error))) : callback.resolve(message.result); }
    if (message.method === 'Runtime.exceptionThrown') report.exceptions.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    if (message.method === 'Network.responseReceived' && /services\.api\.unity\.com/.test(message.params.response.url))
      report.requests.push({ url: message.params.response.url.split('?')[0], status: message.params.response.status });
  });
  socket.addEventListener('close', () => {
    for (const [id, callback] of pending) {
      if (callback.connection === socket) { pending.delete(id); callback.reject(new Error('Browser connection closed.')); }
    }
  });
  call = createCall(socket);
  const evaluate = async expression => (await call('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  const screenshot = async name => { const image = Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'); writeFileSync(path.join(output, name + '.png'), image); return createHash('sha256').update(image).digest('hex'); };
  const energySnapshot = async name => {
    // Move the placement ghost/range away: its world-space ring can overlap HUD
    // pixels even when the numeric energy has not changed.
    await mouseMove(5, 5); await sleep(150);
    const rect = await evaluate('(()=>{const r=document.getElementById("unity-canvas").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()');
    const image = Buffer.from((await call('Page.captureScreenshot', { format: 'png', clip: {
      x: rect.x + 400 / 1280 * rect.w, y: rect.y + 10 / 720 * rect.h,
      width: 450 / 1280 * rect.w, height: 40 / 720 * rect.h, scale: 1
    } })).data, 'base64');
    writeFileSync(path.join(output, name + '.png'), image); return createHash('sha256').update(image).digest('hex');
  };
  const mouseMove = async (x, y) => call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  const clickElement = async id => {
    const rect = await evaluate(`(()=>{const r=document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...rect, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...rect, button: 'left', clickCount: 1 });
  };
  const click = async (x, y, button = 'left') => {
    const rect = await evaluate('(()=>{const r=document.getElementById("unity-canvas").getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}})()');
    const point = { x: rect.x + x / 1280 * rect.w, y: rect.y + y / 720 * rect.h, button, clickCount: 1 };
    await mouseMove(point.x, point.y); await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...point }); await sleep(100);
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point }); await sleep(300);
  };
  const key = async letter => {
    const code = letter === ' ' ? 'Space' : letter === 'Escape' ? 'Escape' : 'Key' + letter.toUpperCase();
    const vk = letter === ' ' ? 32 : letter === 'Escape' ? 27 : letter.toUpperCase().charCodeAt(0);
    await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: letter, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }); await sleep(100);
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: letter, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }); await sleep(300);
  };
  await call('Runtime.enable'); await call('Page.enable'); await call('Network.enable');
  await call('Page.bringToFront'); await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await call('Page.navigate', { url });
  for (let attempt = 0; attempt < 180; attempt++) {
    const error = await evaluate('window.dodgeLineLoadError'); if (error) throw new Error(error);
    if (await evaluate('window.dodgeLineReady === true')) { report.loaded = true; break; }
    await sleep(500);
  }
  if (!report.loaded) throw new Error('Unity Web did not initialize within 90 seconds.');
  // The Unity startup promise resolves before its splash-screen fade finishes.
  await sleep(6000); await screenshot('01-menu'); report.steps.push('Unity initialized; main menu rendered after splash');
  const musicState = () => evaluate(`(() => {
    const a = document.getElementById('dodge-line-music');
    return a ? { count:document.querySelectorAll('#dodge-line-music').length, paused:a.paused,
      muted:a.muted, loop:a.loop, volume:a.volume, time:a.currentTime, duration:a.duration,
      readyState:a.readyState, error:a.error?.message ?? null } : null;
  })()`);
  let musicCheckpoint;
  if (checkMusic) {
    report.musicBeforeInteraction = await musicState();
    if (!report.musicBeforeInteraction) throw new Error('The Unity bootstrap did not create the music player.');
    // Use actual browser input to satisfy autoplay; do not bypass its policy by flags.
    await click(75, 70);
    for (let i = 0; i < 100; i++) {
      const state = await musicState();
      if (state?.error) throw new Error('Music decode failed: ' + state.error);
      if (state && !state.paused && state.time > .2 && state.readyState >= 3) break;
      await sleep(100);
    }
    report.musicStarted = await musicState();
    if (!report.musicStarted || report.musicStarted.paused || report.musicStarted.time <= .2 ||
        !report.musicStarted.loop || report.musicStarted.count !== 1 ||
        Math.abs(report.musicStarted.volume - .35) > .001 || report.musicStarted.duration < 1195)
      throw new Error('The real supplied track did not start correctly after interaction.');
    await evaluate('window.dodgeLineTestMusicElement=document.getElementById("dodge-line-music")');
    await click(1100, 78);
    if (!(await musicState()).muted) throw new Error('Menu Music: Off did not reach the HTML player.');
    await click(1100, 78);
    if ((await musicState()).muted) throw new Error('Menu Music: On did not reach the HTML player.');
    // Read decoded samples through the browser audio graph; this does not verify physical speakers.
    const graph = await call('Runtime.evaluate', { expression: `(() => {
      const context = new AudioContext(); const node = context.createMediaElementSource(window.dodgeLineTestMusicElement);
      const analyser = context.createAnalyser(); analyser.fftSize = 2048;
      node.connect(analyser); analyser.connect(context.destination);
      window.dodgeLineTestAudioGraph = {context,analyser}; return context.resume().then(()=>context.state);
    })()`, awaitPromise:true, returnByValue:true });
    if (graph.result.value !== 'running') throw new Error('Browser audio graph did not resume.');
    report.musicDecodedPeakRms = 0;
    for (let i = 0; i < 20; i++) {
      const rms = await evaluate(`(() => { const a=window.dodgeLineTestAudioGraph.analyser;
        const s=new Float32Array(a.fftSize); a.getFloatTimeDomainData(s);
        return Math.sqrt(s.reduce((n,x)=>n+x*x,0)/s.length); })()`);
      report.musicDecodedPeakRms = Math.max(report.musicDecodedPeakRms, rms); await sleep(100);
    }
    if (report.musicDecodedPeakRms < .00001) throw new Error('Decoded music samples remained silent.');
    musicCheckpoint = (await musicState()).time;
    report.steps.push('Real Ogg Vorbis decoded nonzero audio after trusted input; menu mute/unmute used Unity buttons');
  }
  report.browserControlsVersion = await evaluate('window.dodgeLineBrowserControlsVersion ?? "legacy"');
  // Exercise the actual Unity button -> IL2CPP -> .jslib -> HTML dialog bridge.
  await click(1000, 631);
  report.quitDialogOpened = await evaluate('document.getElementById("quit-dialog").open && window.dodgeLineQuitState === "confirming"');
  if (!report.quitDialogOpened) throw new Error('Unity Quit button did not open the browser confirmation dialog.');
  await screenshot('01a-quit-confirm');
  await clickElement('quit-cancel'); await sleep(300);
  report.quitCancelContinues = await evaluate('!document.getElementById("quit-dialog").open && window.dodgeLineReady && window.dodgeLineQuitState === "playing" && document.activeElement.id === "unity-canvas"');
  if (!report.quitCancelContinues) throw new Error('Cancel did not return focus to the running game.');
  await click(1000, 631); await key('Escape');
  report.quitEscapeContinues = await evaluate('!document.getElementById("quit-dialog").open && window.dodgeLineQuitState === "playing"');
  if (!report.quitEscapeContinues) throw new Error('Escape did not dismiss quit confirmation.');
  report.steps.push('Actual Unity Quit button opened HTML confirmation; No returned to the running menu');
  await click(635, 631); await sleep(12000); await mouseMove(5, 5);
  const before = await screenshot('02-leaderboard');
  await click(400, 205); await mouseMove(5, 5); await sleep(700);
  const after = await screenshot('03-overlay-input');
  report.overlayBlocksStageClick = before === after;
  if (!report.overlayBlocksStageClick) throw new Error('Clicking behind leaderboard changed the rendered scene; inspect overlay screenshots.');
  report.steps.push('Leaderboard opened; actual UGS HTTP responses recorded; underlying stage click blocked');
  await click(1145, 61); await click(400, 195); await sleep(1500); await screenshot('04-stage1');
  if (checkMusic) {
    report.musicAfterStageLoad = await musicState();
    if (!await evaluate('window.dodgeLineTestMusicElement === document.getElementById("dodge-line-music")') ||
        report.musicAfterStageLoad.count !== 1 || report.musicAfterStageLoad.time <= musicCheckpoint)
      throw new Error('Scene load restarted or duplicated the music.');
    await click(1130, 85);
    if (!(await musicState()).muted) throw new Error('HUD music toggle did not mute.');
    await key('r'); await sleep(500);
    if (!(await musicState()).muted) throw new Error('Retry lost the mute setting.');
    await click(1130, 85);
    if ((await musicState()).muted) throw new Error('HUD music toggle did not unmute.');
  }
  // Fullscreen has its own browser event path; a normal-window check is insufficient.
  await evaluate('window.dodgeLineFullscreenContext=[];window.addEventListener("contextmenu",e=>window.dodgeLineFullscreenContext.push({target:e.target.id,prevented:e.defaultPrevented}))');
  await clickElement('fullscreen');
  for (let i = 0; i < 30 && !await evaluate('!!document.fullscreenElement'); i++) await sleep(100);
  report.fullscreenEntered = await evaluate('!!document.fullscreenElement');
  report.fullscreenElement = await evaluate('document.fullscreenElement?.id');
  report.fullscreenCanvasParent = await evaluate('document.getElementById("unity-canvas").parentElement.id');
  if (!report.fullscreenEntered) throw new Error('Fullscreen button did not enter browser fullscreen.');
  await sleep(500); await click(125, 128);
  const fullscreenEnergy = await energySnapshot('03a-fullscreen-energy-before');
  await click(580, 270, 'right'); await click(940, 270);
  report.fullscreenRightClickDeselects = fullscreenEnergy === await energySnapshot('03b-fullscreen-energy-after');
  report.fullscreenContextMenuPrevented = await evaluate('window.dodgeLineFullscreenContext.some(e=>e.target === "unity-canvas" && e.prevented)');
  await screenshot('03c-fullscreen-deselected');
  if (!report.fullscreenRightClickDeselects || !report.fullscreenContextMenuPrevented)
    throw new Error('Fullscreen right-click opened a browser menu or failed to deselect.');
  await call('Runtime.evaluate', { expression: 'document.exitFullscreen()', awaitPromise: true });
  await sleep(500);
  // Reset the preparation clock so later energy comparisons cannot cross combat income.
  await key('r'); await sleep(500);
  report.steps.push('Entered actual browser fullscreen; right-click deselected without spending and contextmenu was prevented; returned to windowed play');
  report.captureSurvivesStoppedPropagation = await evaluate(`(() => {
    const canvas = document.getElementById('unity-canvas');
    const block = event => event.stopImmediatePropagation();
    canvas.addEventListener('contextmenu', block, {capture:true,once:true});
    const event = new MouseEvent('contextmenu', {bubbles:true,cancelable:true});
    canvas.dispatchEvent(event);
    return event.defaultPrevented;
  })()`);
  if (!report.captureSurvivesStoppedPropagation) throw new Error('A canvas handler stopped propagation before the context menu was cancelled.');
  // Use actual IMGUI buttons, browser mouse and keyboard; no injected game state.
  await click(125, 128);
  const startingEnergy = await energySnapshot('04a-before-placement-energy');
  await click(220, 240); await screenshot('04b-unmarked-ground-rejected');
  report.unmarkedGroundDidNotSpend = startingEnergy === await energySnapshot('04c-rejected-placement-energy');
  if (!report.unmarkedGroundDidNotSpend) throw new Error('Clicking unmarked ground changed energy.');
  await click(590, 270); await screenshot('04d-pad-placement');
  report.padPlacementSpentEnergy = startingEnergy !== await energySnapshot('04e-paid-pad-energy');
  if (!report.padPlacementSpentEnergy) throw new Error('Clicking inside a valid pad did not spend energy.');
  await evaluate('window.dodgeLineContextEvents=[];window.dodgeLineRightMouseEvents=[];document.addEventListener("contextmenu",e=>window.dodgeLineContextEvents.push({target:e.target.id,prevented:e.defaultPrevented}));for(const type of ["mousedown","mouseup"])document.addEventListener(type,e=>{if(e.button===2)window.dodgeLineRightMouseEvents.push({type:e.type,prevented:e.defaultPrevented})})');
  // Start a fresh preparation window for this independent scenario. Slow software
  // rendering/screenshot capture must not turn combat income into a false failure.
  await key('r'); await sleep(500); await click(125, 128); await click(580, 270);
  const paidEnergy = await energySnapshot('04f-before-deselect-energy');
  await click(580, 270, 'right');
  await click(940, 270); // Another empty, affordable gold pad: must inspect, never build.
  report.rightClickDeselects = paidEnergy === await energySnapshot('04g-after-deselect-energy');
  report.canvasContextMenuPrevented = await evaluate('window.dodgeLineContextEvents.some(e=>e.target === "unity-canvas" && e.prevented)');
  report.rightMouseDefaultsPrevented = await evaluate('["mousedown","mouseup"].every(type=>window.dodgeLineRightMouseEvents.some(e=>e.type === type && e.prevented))');
  report.outsideContextMenuAllowed = await evaluate('document.querySelector("header h1").dispatchEvent(new MouseEvent("contextmenu", {bubbles:true,cancelable:true}))');
  if (!report.rightClickDeselects || !report.canvasContextMenuPrevented || !report.outsideContextMenuAllowed)
    throw new Error('Right-click deselection or scoped context-menu handling failed.');
  if (report.browserControlsVersion >= '2026.11.11.1' && !report.rightMouseDefaultsPrevented)
    throw new Error('Right mouse down/up browser defaults were not prevented.');
  if (new URL(url).searchParams.get('inputDebug') === '1') {
    const text = await evaluate('document.querySelector("#input-diagnostics textarea").value');
    const inputReport = JSON.parse(text);
    writeFileSync(path.join(output, 'input-diagnostics.json'), JSON.stringify(inputReport, null, 2));
    report.inputDiagnosticsRecorded = ['mousedown','mouseup','contextmenu'].every(type => inputReport.events.some(e => e.type === type && e.inGame && e.trusted && e.preventedAfter));
    if (!report.inputDiagnosticsRecorded) throw new Error('Optional input diagnostic did not record trusted, prevented events.');
    // Copy report uses the native Clipboard API from an actual user click.
    await call('Runtime.evaluate', {expression:'document.querySelector("#input-diagnostics button").scrollIntoView({block:"center"})'});
    const point = await evaluate('(()=>{const r=document.querySelector("#input-diagnostics button").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
    await call('Input.dispatchMouseEvent', { type:'mousePressed',...point,button:'left',clickCount:1 });
    await call('Input.dispatchMouseEvent', { type:'mouseReleased',...point,button:'left',clickCount:1 }); await sleep(300);
    report.inputDiagnosticsCopyStatus = await evaluate('document.querySelector("#input-diagnostics [role=status]").textContent');
    if (!report.inputDiagnosticsCopyStatus) throw new Error('Diagnostic Copy report button did not respond.');
    await screenshot('04-input-diagnostic');
    await evaluate('window.scrollTo(0,0)'); await sleep(100);
  }
  // Selecting an existing tower and then right-clicking must also remove its range ring.
  await click(580, 270); await mouseMove(5, 5); await screenshot('04h-selected-tower');
  await click(580, 270, 'right'); await mouseMove(5, 5); await screenshot('04i-deselected-tower');
  await key(' '); await sleep(1800); await screenshot('05-combat');
  await key('p'); await screenshot('06-pause');
  if (checkMusic) {
    const beforePause = (await musicState()).time; await sleep(700);
    report.musicContinuesDuringPause = (await musicState()).time > beforePause;
    if (!report.musicContinuesDuringPause) throw new Error('Game pause stopped music playback.');
  }
  await key('r'); await screenshot('07-retry');
  if (checkMusic) {
    if (!await evaluate('window.dodgeLineTestMusicElement === document.getElementById("dodge-line-music")'))
      throw new Error('Retry replaced the music element.');
    await evaluate('window.dodgeLineTestMusicElement.currentTime=window.dodgeLineTestMusicElement.duration-.3');
    for (let i = 0; i < 80; i++) { if ((await musicState()).time < 5) break; await sleep(100); }
    report.musicLoops = (await musicState()).time < 5 && !(await musicState()).paused;
    if (!report.musicLoops) throw new Error('Track did not loop at its actual end.');
    report.steps.push('Music kept one player through stage/retry/pause; HUD mute worked; seek-to-end exercised actual loop');
  }
  report.steps.push('Entered stage1: unmarked ground rejected without spending; valid pad bought a tower; started wave, paused and retried using browser input');
  report.steps.push('Real canvas right-click prevented browser menu and cancelled building without spending on a second pad; outside context menu remained enabled');
  // Return through the real paused-game menu, then create normal-tab history so
  // Chrome must exercise its blocked-close path without stubbing window.close().
  await key('p'); await click(790, 455); await sleep(1000);
  if (checkMusic) {
    if (!await evaluate('window.dodgeLineTestMusicElement === document.getElementById("dodge-line-music")'))
      throw new Error('Return to menu replaced the music player.');
    await click(1100, 78); // Save Off, then verify it survives closing and reopening the application.
    if (!(await musicState()).muted) throw new Error('Could not save the muted preference.');
  }
  await evaluate('history.pushState({}, "", "#quit-check-1");history.pushState({}, "", "#quit-check-2")');
  await click(1000, 631);
  if (!await evaluate('document.getElementById("quit-dialog").open')) throw new Error('Quit dialog not available after returning to menu.');
  await clickElement('quit-confirm');
  for (let i = 0; i < 100 && !await evaluate('window.dodgeLineQuitState === "closed"'); i++) await sleep(200);
  report.blockedCloseStopsPlayer = await evaluate('window.dodgeLineQuitState === "closed" && !window.dodgeLineReady && window.dodgeLineInstance === null && !document.getElementById("closed").hidden');
  if (!report.blockedCloseStopsPlayer) throw new Error('Blocked tab close did not stop Unity and show the closed screen.');
  if (checkMusic) {
    report.musicStopsOnQuit = await evaluate('!document.getElementById("dodge-line-music") && window.dodgeLineTestMusicElement.paused');
    if (!report.musicStopsOnQuit) throw new Error('Music survived quitting the Web player.');
  }
  await screenshot('08-closed-fallback');
  await clickElement('reopen');
  for (let i = 0; i < 180 && !await evaluate('window.dodgeLineReady === true'); i++) await sleep(500);
  if (!await evaluate('window.dodgeLineReady === true')) throw new Error('Play again did not reload Unity.');
  await sleep(6000); await screenshot('09-reopened-menu');
  if (checkMusic) {
    report.musicMuteSurvivesReload = (await musicState())?.muted === true;
    if (!report.musicMuteSurvivesReload) throw new Error('Muted preference did not survive reload.');
    await click(1100, 78); // Restore On in this isolated browser profile.
    if ((await musicState()).muted) throw new Error('Could not restore music after reopening.');
  }
  report.reopenWorks = true;
  // A script-opened tab must really disappear after confirming Yes.
  await call('Runtime.evaluate', { expression: 'window.open(location.href, "dodge-line-quit-check")', userGesture: true });
  let popup;
  for (let i = 0; i < 50 && !popup; i++) {
    popup = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(item => item.type === 'page' && item.id !== tab.id && item.url.startsWith(url));
    if (!popup) await sleep(200);
  }
  if (!popup) throw new Error('Script-opened quit test tab was not created.');
  const popupSocket = new WebSocket(popup.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { popupSocket.addEventListener('open', resolve, { once: true }); popupSocket.addEventListener('error', reject, { once: true }); });
  popupSocket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) { const callback = pending.get(message.id); pending.delete(message.id); message.error ? callback.reject(new Error(JSON.stringify(message.error))) : callback.resolve(message.result); }
    if (message.method === 'Runtime.exceptionThrown') report.exceptions.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  });
  popupSocket.addEventListener('close', () => {
    for (const [id, callback] of pending) {
      if (callback.connection === popupSocket) { pending.delete(id); callback.reject(new Error('Game tab closed.')); }
    }
  });
  const popupCall = createCall(popupSocket);
  const popupEvaluate = async expression => (await popupCall('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  await popupCall('Runtime.enable'); await popupCall('Page.enable');
  await popupCall('Page.bringToFront'); await popupCall('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (let i = 0; i < 180 && !await popupEvaluate('window.dodgeLineReady === true'); i++) await sleep(500);
  if (!await popupEvaluate('window.dodgeLineReady === true')) throw new Error('Script-opened Unity tab did not initialize.');
  await sleep(6000);
  const quitPoint = await popupEvaluate('(()=>{const r=document.getElementById("unity-canvas").getBoundingClientRect();return {x:r.x+1000/1280*r.width,y:r.y+631/720*r.height}})()');
  await popupCall('Input.dispatchMouseEvent', { type:'mousePressed',...quitPoint,button:'left',clickCount:1 });
  await popupCall('Input.dispatchMouseEvent', { type:'mouseReleased',...quitPoint,button:'left',clickCount:1 }); await sleep(300);
  if (!await popupEvaluate('document.getElementById("quit-dialog").open')) throw new Error('Popup Unity button did not open confirmation.');
  const yesPoint = await popupEvaluate('(()=>{const r=document.getElementById("quit-confirm").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await popupCall('Input.dispatchMouseEvent', { type:'mousePressed',...yesPoint,button:'left',clickCount:1 });
  // The target can vanish before CDP returns mouseReleased, which is the success path.
  const release = popupCall('Input.dispatchMouseEvent', { type:'mouseReleased',...yesPoint,button:'left',clickCount:1 }).catch(() => {});
  await Promise.race([release, sleep(500)]);
  for (let i = 0; i < 50; i++) {
    if (!(await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).some(item=>item.id === popup.id)) { report.scriptOpenedTabClosed = true; break; }
    await sleep(200);
  }
  popupSocket.close();
  if (!report.scriptOpenedTabClosed) throw new Error('Confirming Yes did not close the script-opened game tab.');
  report.steps.push('Browser refused close in a history-bearing tab: Unity stopped; Play again reloaded; a script-opened game tab actually closed after Yes');
  if (report.exceptions.length) throw new Error('Browser reported uncaught JavaScript/WASM exceptions.');
  writeFileSync(path.join(output, 'browser-check.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  report.failure = String(error); writeFileSync(path.join(output, 'browser-check.json'), JSON.stringify(report, null, 2)); throw error;
} finally {
  if (call && socket?.readyState === WebSocket.OPEN) { try { await Promise.race([call('Browser.close'), sleep(2000)]); } catch { } }
  socket?.close();
  for (let i = 0; i < 30 && chrome.exitCode === null; i++) await sleep(100);
  if (chrome.exitCode === null) chrome.kill();
  await sleep(500);
  if (path.dirname(profile) === temporaryRoot && path.basename(profile).startsWith('dl-web-check-')) {
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* Browser may still be releasing profile files. */ }
  }
}
