#!/usr/bin/env node
const { runCoiotMonitor } = await import('../dist/coiotMonitor.js');

runCoiotMonitor(process.argv.slice(2));
