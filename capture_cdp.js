const http = require('http');
const WebSocket = require('ws');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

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
  // Get the page target
  const targets = await httpRequest({ hostname: 'localhost', port: DEBUG_PORT, path: '/json/list/targets', method: 'GET' });
  const pageTarget = targets.find(t => t.type === 'page');
  
  if (!pageTarget) {
    console.log('No page target found');
    return;
  }
  
  console.log('Page target:', pageTarget.url);
  
  // Connect to the page via WebSocket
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
    
    // Enable Runtime and Log domains
    await send('Runtime.enable');
    await send('Log.enable');
    
    console.log('Waiting for console messages and runtime exceptions...');
    console.log('Navigate to the Returns page and interact with it.');
    console.log('Press Ctrl+C to exit.\n');
  });
  
  // Listen for console logs
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    
    if (msg.method === 'Log.entryAdded') {
      const entry = msg.params.entry;
      const level = entry.level || 'info';
      const text = entry.text;
      console.log(`[Console ${level}] ${text}`);
    }
    
    if (msg.method === 'Runtime.exceptionThrown') {
      const exception = msg.params.exceptionDetails;
      console.error('[RUNTIME ERROR]', exception.text || exception.exception?.description || exception);
      if (exception.stackTrace) {
        console.error('[STACK TRACE]');
        for (const frame of exception.stackTrace.callFrames) {
          console.error(`  at ${frame.functionName || '<anonymous>'} (${frame.url}:${frame.lineNumber}:${frame.columnNumber})`);
        }
      }
    }
  });
  
  ws.on('error', (err) => {
    console.error('WebSocket error:', err);
  });
  
  ws.on('close', () => {
    console.log('WebSocket closed');
    process.exit(0);
  });
  
  // Keep the process alive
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
