// Run after npm run build. Exercise the production renderer with isolated IPC
// fixtures. Assert structural bounds, report timings without machine-specific limits.
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

if (!process.versions.electron) {
  const profile = mkdtempSync(join(tmpdir(), 'hexllama-ui-'))
  try {
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const result = spawnSync(require('electron'), [__filename, '--user-data-dir=' + profile], {
      env, stdio: 'inherit', windowsHide: true, timeout: 60000
    })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
} else {
  const { app, BrowserWindow, ipcMain, session } = require('electron')
  const out = join(__dirname, '..', 'out')
  const templates = Array.from({ length: 113 }, (_, i) => ({
    id: String(i), name: 'Test ' + i, args: {}, serverPort: 8000 + i,
    modelPath: 'C:/Models/Folder' + (i % 12) + '/test' + i + '.gguf'
  }))
  // One moved file must be repaired even while its card is unmounted.
  const saved = []
  ipcMain.handle('save-template', (_, template) => {
    saved.push(template)
    return { success: true, id: template.id }
  })
  const fixtures = {
    'get-paths': { templates: 'templates', models: 'models', backend: 'backend' },
    'list-templates': [{ ...templates[0], modelPath: 'C:/Old/Folder0/test0.gguf' }, ...templates.slice(1)],
    'list-models': templates.map(t => ({ path: t.modelPath, name: 'test.gguf', folder: 'test', size: 1 })),
    'list-model-downloads': [], 'list-backends': [], 'get-active-backend-name': null,
    'get-commands': require('../resources/commands/b9202.json'), 'list-running-models': [],
    'get-template-usage': [], 'get-live-sessions': [], 'check-updates': null,
    'update:get-state': { status: 'idle' }, 'update:get-preferences': {}
  }
  for (const [channel, value] of Object.entries(fixtures)) ipcMain.handle(channel, () => value)

  async function run() {
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://*/*'] }, (_, done) => done({ cancel: true }))
    const win = new BrowserWindow({
      show: false, width: 1280, height: 800,
      webPreferences: { preload: join(out, 'preload/index.js'), backgroundThrottling: false }
    })
    const page = win.webContents
    const evaluate = script => page.executeJavaScript(script)
    async function until(condition) {
      const deadline = Date.now() + 10000
      while (Date.now() < deadline) {
        if (await evaluate(condition)) return
        await delay(20)
      }
      throw new Error('Timed out waiting for ' + condition)
    }

    await win.loadFile(join(out, 'renderer/index.html'))
    await evaluate(`
      window.count = selector => document.querySelectorAll(selector).length
      window.click = selector => document.querySelector(selector).click()
      window.nav = text => Array.from(document.querySelectorAll('.nav-item'))
        .find(el => el.innerText.trim() === text).click()
      window.slow = []
      new PerformanceObserver(list => slow.push(...list.getEntries().map(e => e.duration)))
        .observe({ type: 'longtask' })
      void 0
    `)
    const ready = "count('.template-group-header') === 12"
    await until(ready)
    await evaluate("nav('Live View')")
    await until("document.body.innerText.includes('No live output')")
    await evaluate("window.start = performance.now(); nav('My Templates')")
    await until(ready)
    console.log(await evaluate(`({
      navigationMs: performance.now() - start, elements: count('*'),
      heapMB: Math.round(performance.memory.usedJSHeapSize / 1048576), longTasksMs: slow
    })`))
    assert.equal(saved[0]?.modelPath, templates[0].modelPath)
    assert.equal(await evaluate("count('.model-card')"), 0)
    await evaluate("click('.template-group-header')")
    await until("count('.model-card') > 0")
    assert.equal(await evaluate("count('.params-scroll-area')"), 0)
    await evaluate("click('.card-expand-btn')")
    await until("count('.params-scroll-area') === 1")
    await evaluate("click('.card-expand-btn')")
    await until("count('.params-scroll-area') === 0")
    await evaluate(`
      const input = document.querySelector('.template-search-input')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Test 112')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    `)
    await until("count('.model-card') === 1")
    await evaluate("nav('Live View')")
    await until("document.body.innerText.includes('No live output')")

    function sendLines(start, count) {
      for (let i = start; i < start + count; i++) {
        page.send('model-output', { id: '0', stream: 'stdout', text: 'line ' + i, timestamp: new Date().toISOString() })
      }
    }
    sendLines(0, 400)
    await until("count('.live-output-line') === 400")
    await evaluate(`
      window.retained = document.querySelectorAll('.live-output-line')[10]
      window.viewport = document.querySelector('.live-output-viewport')
      void 0
    `)
    sendLines(400, 5)
    await until("viewport.innerText.includes('line 404') && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 2")
    assert.ok(await evaluate("retained === document.querySelectorAll('.live-output-line')[5]"))
    await evaluate("viewport.scrollTop = 1000; viewport.dispatchEvent(new Event('scroll'))")
    sendLines(405, 3)
    await until("document.querySelector('.live-output-jump-bottom')?.innerText.includes('3 new chunks')")
    await evaluate("click('.live-output-jump-bottom')")
    await until("count('.live-output-jump-bottom') === 0")
    console.log('Template and Live Output checks passed')
  }

  app.whenReady().then(run).then(() => app.exit(0), error => {
    console.error(error)
    app.exit(1)
  })
}
