#!/usr/bin/env node
const { runLnmMonitor } = await import('../dist/lnmMonitor.js');

runLnmMonitor(process.argv.slice(2));
