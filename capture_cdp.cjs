const http = require('http');
const WebSocket = require('ws');
const { spawn } = require('child_process');
const fs = require('fs');

const DEBUG_PORT = 9222;
const userDataDir = 'C:\\Users\\a\\AppData\\Local\\Temp\\chrome-debug-capture';

function checkServer() {
  return new Promise((resolve) => {
    const req = http.get(`http://localhost:${DEBUG_PORT}/json/version`, (res) => {
      resolve(true);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(2000, () => { req.destroy(); resolve(false); });
  });
}

function httpRequest(options) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          resolve(data);
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => { req.destroy(); reject(new Error('timeout')); });
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function startChrome() {
  if (!fs.existsSync(userDataDir)) {
    fs.mkdirSync(userDataDir, { recursive: true });
  }

  console.log('Starting Chrome headless...');
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${userDataDir}`,
    'http://localhost:5173'
  ], {
    stdio: 'pipe'
  });

  chrome.stdout.on('data', (data) => {
    const text = data.toString().trim();
    if (text) console.log('[Chrome stdout]', text);
  });

  chrome.stderr.on('data', (data) => {
    const text = data.toString().trim();
    if (text.includes('ERROR') || text.includes('error') || text.includes('Error')) {
      console.error('[Chrome stderr]', text);
    }
  });

  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 1000));
    if (await checkServer()) {
      console.log('Chrome started successfully!');
      return chrome;
    }
  }
  
  throw new Error('Chrome failed to start');
}

async function capturePage() {
  const targets = await httpRequest({ hostname: 'localhost', port: DEBUG_PORT, path: '/json/list/targets', method: 'GET' });
  const pageTarget = targets.find(t => t.type === 'page');
  
  if (!pageTarget) {
    console.log('No page target found');
    return;
  }
  
  console.log('Page target:', pageTarget.url);
  
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  let msgId = 1;
  const pending = new Map();
  
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = msgId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  
  ws.on('open', async () => {
    console.log('Connected to page via CDP');
    await send('Runtime.enable');
    await send('Log.enable');
    
    // Wait for page to load
    await new Promise(r => setTimeout(r, 3000));
    
    // Check app state
    const appState = await send('Runtime.evaluate', {
      expression: `
        (function() {
          const root = document.querySelector('#root');
          if (!root) return 'No root element';
          return {
            rootHTML: root.innerHTML.substring(0, 500),
            bodyLength: document.body.innerHTML.length
          };
        })()
      `
    });
    console.log('App state:', appState.result?.value || appState.result?.substring(0, 200));
    
    // Try to find Returns button and click it
    const clickResult = await send('Runtime.evaluate', {
      expression: `
        (function() {
          // Try to find the Returns tab button
          const buttons = Array.from(document.querySelectorAll('button'));
          const returnsBtn = buttons.find(b => b.textContent.includes('Returns') || b.textContent.includes('Return'));
          if (returnsBtn) {
            returnsBtn.click();
            return 'Clicked Returns button: ' + returnsBtn.textContent.trim();
          }
          return 'Returns button not found. Buttons: ' + buttons.map(b => b.textContent.trim()).filter(t => t.length > 0 && t.length < 50).slice(0, 10).join(' | ');
        })()
      `
    });
    console.log('Click result:', clickResult.result?.value || clickResult.result);
    
    // Wait for navigation
    await new Promise(r => setTimeout(r, 2000));
    
    // Check for errors
    const errors = await send('Runtime.evaluate', {
      expression: `window.__errors || 'no errors'`
    });
    console.log('Errors:', errors.result?.value || errors.result);
    
    console.log('\nWaiting for console messages and runtime exceptions...\n');
  });
  
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    
    if (msg.method === 'Log.entryAdded') {
      const entry = msg.params.entry;
      const level = entry.level || 'info';
      const text = entry.text;
      console.log(`[Console ${level}] ${text}`);
    }
    
    if (msg.method === 'Runtime.exceptionThrown') {
      const details = msg.params.exceptionDetails;
      console.error('[RUNTIME ERROR]');
      console.error(`Text: ${details.text || 'N/A'}`);
      if (details.exception) {
        console.error(`Exception: ${JSON.stringify(details.exception)}`);
      }
      if (details.stackTrace) {
        console.error('Stack trace:');
        for (const frame of details.stackTrace.callFrames) {
          console.error(`  at ${frame.functionName || '<anonymous>'} (${frame.url}:${frame.lineNumber}:${frame.columnNumber})`);
        }
      }
      if (details.outerException) {
        console.error('Outer exception:', JSON.stringify(details.outerException, null, 2));
      }
      console.error('---');
    }
  });
  
  ws.on('error', (err) => {
    console.error('WebSocket error:', err);
  });
  
  ws.on('close', () => {
    console.log('WebSocket closed');
    process.exit(0);
  });
  
  await new Promise(() => {});
}

async function main() {
  let chrome;
  
  if (!(await checkServer())) {
    chrome = await startChrome();
  }
  
  await capturePage();
}

main().catch(console.error);
