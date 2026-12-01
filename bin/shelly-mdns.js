#!/usr/bin/env node
const { runMdnsMonitor } = await import('../dist/mdnsMonitor.js');

runMdnsMonitor(process.argv.slice(2));
