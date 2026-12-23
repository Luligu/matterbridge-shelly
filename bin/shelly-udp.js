#!/usr/bin/env node
const { runUdpMonitor } = await import('../dist/udpMonitor.js');

runUdpMonitor(process.argv.slice(2));
