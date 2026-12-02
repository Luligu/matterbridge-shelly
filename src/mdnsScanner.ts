/**
 * @file src/mdnsScanner.ts
 * @description This file contains the class MdnsScanner.
 * @author Luca Liguori
 * @created 2024-05-01
 * @version 1.4.0
 * @license Apache-2.0
 *
 * Copyright 2024, 2025, 2026 Luca Liguori.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type { RemoteInfo, SocketType } from 'node:dgram';
import EventEmitter from 'node:events';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  DnsClass,
  DnsRecordType,
  Mdns,
  MDNS_MULTICAST_IPV4_ADDRESS,
  MDNS_MULTICAST_IPV6_ADDRESS,
  MDNS_MULTICAST_PORT,
  type MdnsMessage,
  type MdnsRecord,
} from 'matterbridge/dgram';
import { AnsiLogger, BLUE, CYAN, db, er, hk, idn, ign, LogLevel, nf, rs, TimestampFormat, zb } from 'matterbridge/logger';
import { getErrorMessage } from 'matterbridge/utils';

import type { ShellyDeviceId } from './shellyTypes.js';

export interface DiscoveredDevice {
  id: ShellyDeviceId;
  host: string;
  port: number;
  gen: number;
}

export type DiscoveredDeviceListener = (data: DiscoveredDevice) => void;

interface MdnsScannerEvents {
  discovered: [{ id: ShellyDeviceId; host: string; port: number; gen: number }];
  query: [{ type: string; name: string; class?: string }];
}

/**
 * The mDNS socket of the MdnsScanner: a Matterbridge Mdns socket that decodes the messages without logging them
 * and dispatches them to the onQuery() and onResponse() handlers.
 */
export class ShellyMdnsSocket extends Mdns {
  /**
   * Decodes a received datagram and dispatches it to onQuery() or onResponse().
   *
   * @param {Buffer} msg - The received datagram.
   * @param {RemoteInfo} rinfo - The sender address information.
   */
  override onMessage(msg: Buffer, rinfo: RemoteInfo): void {
    let message: MdnsMessage;
    try {
      message = this.decodeMdnsMessage(msg);
    } catch (error) {
      this.log.debug(`Error decoding mDNS message from ${BLUE}${rinfo.address}${db}: ${getErrorMessage(error)}`);
      return;
    }
    if (message.qr === 0) this.onQuery(rinfo, message);
    else this.onResponse(rinfo, message);
  }
}

/**
 * Creates an instance of MdnsScanner.
 *
 * @param {LogLevel} logLevel - The log level for the scanner. Defaults to LogLevel.INFO.
 */
export class MdnsScanner extends EventEmitter<MdnsScannerEvents> {
  private devices = new Map<string, string>();
  private discoveredDevices = new Map<string, DiscoveredDevice>();
  public readonly log;
  private scanner?: ShellyMdnsSocket;
  private _isScanning = false;
  private scannerTimeout?: NodeJS.Timeout;
  private queryTimeout?: NodeJS.Timeout;
  private queryInterval?: NodeJS.Timeout;
  private _dataPath = 'temp';
  private saveResponses = false;

  /** When false the scanner only listens and never sends the mDNS queries (default true). */
  public sendQueries = true;

  constructor(logLevel: LogLevel = LogLevel.INFO) {
    super();
    this.log = new AnsiLogger({ logName: 'ShellyMdnsScanner', logTimestampFormat: TimestampFormat.TIME_MILLIS, logLevel });
  }

  /**
   * Sets the data path.
   *
   * @param {string} path - The new data path.
   */
  set dataPath(path: string) {
    this._dataPath = path;
  }

  /**
   * Sets the log level of the scanner and of its mDNS socket.
   *
   * @param {LogLevel} level - The new log level.
   */
  set logLevel(level: LogLevel) {
    this.log.logLevel = level;
    if (this.scanner) this.scanner.log.logLevel = level;
  }

  /**
   * Gets a value indicating whether the MdnsScanner is currently scanning.
   *
   * @returns {boolean} A boolean value indicating whether the MdnsScanner is scanning.
   */
  get isScanning(): boolean {
    return this._isScanning;
  }

  /**
   * Sends an mDNS query for shelly devices.
   */
  sendQuery(): void {
    if (!this.sendQueries) return;
    this.scanner?.sendQuery([
      { name: '_http._tcp.local', type: DnsRecordType.PTR, class: DnsClass.IN },
      { name: '_shelly._tcp.local', type: DnsRecordType.PTR, class: DnsClass.IN },
      { name: '_services._dns-sd._udp.local', type: DnsRecordType.PTR, class: DnsClass.IN },
    ]);
    this.scanner?.sendQuery([{ name: '_shelly._tcp.local', type: DnsRecordType.PTR, class: DnsClass.IN }]);
    this.log.debug('Sent mDNS query for shelly devices.');
  }

  /**
   * Starts the mDNS query service for shelly devices.
   *
   * @param {number} scannerTimeout - The timeout value in milliseconds to stop the MdnsScanner (optional, if not provided the MdnsScanner will not stop).
   * @param {number} queryTimeout - The timeout value in milliseconds to stop the query service (optional, if not provided the query service will not stop).
   * @param {string} mdnsInterface - Explicitly specify a network interface name. Will use all interfaces when not specified.
   * @param {SocketType} type - Explicitly specify a socket type: "udp4" | "udp6". Default is "udp4".
   * @param {boolean} debug - Indicates whether to enable debug mode (default: false).
   * @param {boolean} save - Indicates whether to save the responses of the discovered devices in the data path (default: the debug value).
   */
  start(scannerTimeout?: number, queryTimeout?: number, mdnsInterface?: string, type?: SocketType, debug: boolean = false, save: boolean = debug): void {
    if (this._isScanning) return;
    this._isScanning = true;
    this.saveResponses = save;

    // Create and initialize the mDNS scanner socket. It binds to the wildcard address (like multicast-dns) and joins the mDNS group on the selected interface or on all interfaces.
    if (mdnsInterface && mdnsInterface !== '' && type && (type === 'udp4' || type === 'udp6')) {
      const ip = type === 'udp4' ? MDNS_MULTICAST_IPV4_ADDRESS : MDNS_MULTICAST_IPV6_ADDRESS;
      this.log.info(`Starting MdnsScanner for shelly devices (interface ${mdnsInterface} bind ${mdnsInterface} type ${type} ip ${ip}) for shelly devices...`);
      this.scanner = new ShellyMdnsSocket('ShellyMdnsSocket', ip, MDNS_MULTICAST_PORT, type, true, mdnsInterface, type === 'udp4' ? '0.0.0.0' : '::');
    } else {
      this.log.info('Starting MdnsScanner for shelly devices...');
      this.scanner = new ShellyMdnsSocket('ShellyMdnsSocket', MDNS_MULTICAST_IPV4_ADDRESS, MDNS_MULTICAST_PORT, 'udp4', true, undefined, '0.0.0.0', '0.0.0.0');
    }
    this.scanner.log.logLevel = this.log.logLevel;
    const socket = this.scanner;
    socket.onResponse = (rinfo: RemoteInfo, response: MdnsMessage): void => this.onResponse(socket, rinfo, response, debug);
    socket.onQuery = (rinfo: RemoteInfo, query: MdnsMessage): void => this.onQuery(socket, rinfo, query, debug);

    this.scanner.on('error', (error) => {
      this.log.error(`Error in mDNS query service: ${error.message}`);
    });

    this.scanner.on('ready', () => {
      this.log.debug(`The mDNS socket is bound`);
      this.log.info(`MdnsScanner for shelly devices is listening on port 5353...`);
      // Send the first query once the socket has joined the mDNS group
      this.sendQuery();
    });

    this.scanner.start();

    // Set the interval to send the query again every 60 seconds
    this.queryInterval = setInterval(() => {
      this.sendQuery();
    }, 60 * 1000);

    // Set the timeout to stop the scanner if it is defined
    if (scannerTimeout && scannerTimeout > 0) {
      this.scannerTimeout = setTimeout(() => {
        this.stop();
      }, scannerTimeout);
    }

    // Set the timeout to stop the query if it is defined
    if (queryTimeout && queryTimeout > 0) {
      this.queryTimeout = setTimeout(() => {
        clearInterval(this.queryInterval);
        this.queryInterval = undefined;
        this.log.info('Stopped MdnsScanner query service for shelly devices.');
      }, queryTimeout);
    }
    this.log.info('Started MdnsScanner for shelly devices.');
  }

  /**
   * Scans the SRV and TXT records of a section for the port and the generation of a shelly device.
   *
   * @param {MdnsRecord[]} records - The records of the section.
   * @param {{ port: number; gen: number }} info - The port and generation to update.
   */
  private scanPortAndGen(records: MdnsRecord[], info: { port: number; gen: number }): void {
    for (const a of records) {
      if (a.type === DnsRecordType.SRV && (a.name.startsWith('shelly') || a.name.startsWith('Shelly'))) {
        info.port = a.data.port;
      }
      if (a.type === DnsRecordType.TXT && (a.name.startsWith('shelly') || a.name.startsWith('Shelly'))) {
        const txt = a.data.join(',');
        if (txt.includes('gen=2')) info.gen = 2;
        if (txt.includes('gen=3')) info.gen = 3;
        if (txt.includes('gen=4')) info.gen = 4;
      }
    }
  }

  /**
   * Discovers the shelly devices from the A records of a section.
   *
   * @param {MdnsRecord[]} records - The records of the section.
   * @param {{ port: number; gen: number }} info - The port and generation of the device.
   * @param {MdnsMessage} response - The whole response, saved when saveResponses is enabled.
   */
  private discoverRecords(records: MdnsRecord[], info: { port: number; gen: number }, response: MdnsMessage): void {
    for (const a of records) {
      if (a.type === DnsRecordType.A && (a.name.startsWith('shelly') || a.name.startsWith('Shelly'))) {
        const deviceId = this.normalizeShellyId(a.name);
        if (deviceId && (!this.discoveredDevices.has(deviceId) || this.discoveredDevices.get(deviceId)?.host !== a.data)) {
          const { port, gen } = info;
          this.log.debug(`MdnsScanner discovered shelly gen: ${CYAN}${gen}${nf} device id: ${hk}${deviceId}${nf} host: ${zb}${a.data}${nf} port: ${zb}${port}${nf}`);
          this.discoveredDevices.set(deviceId, { id: deviceId, host: a.data, port, gen });
          this.emit('discovered', { id: deviceId, host: a.data, port, gen });
          if (this.saveResponses) void this.saveResponse(deviceId, response); // No await
        }
      }
    }
  }

  /**
   * Handles a mDNS response received by the scanner socket. In debug mode the response is logged with the Matterbridge mDNS logger.
   *
   * @param {ShellyMdnsSocket} socket - The mDNS socket that received the response.
   * @param {RemoteInfo} rinfo - The sender address information.
   * @param {MdnsMessage} response - The decoded response.
   * @param {boolean} debug - Indicates whether debug mode is enabled.
   */
  onResponse(socket: ShellyMdnsSocket, rinfo: RemoteInfo, response: MdnsMessage, debug: boolean): void {
    const info = { port: 80, gen: 1 }; // shellymotionsensor, shellymotion2 send A record before SRV
    const answers = response.answers ?? [];
    const additionals = response.additionals ?? [];
    this.devices.set(rinfo.address, rinfo.address);
    const isShelly = [...answers, ...additionals].some((r) => r.name.toLowerCase().startsWith('shelly'));
    if (debug && isShelly) socket.logMdnsMessage(response, this.log, `Mdns response from ${ign} ${rinfo.address} family ${rinfo.family} port ${rinfo.port} ${rs}${db}`);
    this.scanPortAndGen(answers, info);
    this.discoverRecords(answers, info, response);
    this.scanPortAndGen(additionals, info);
    this.discoverRecords(additionals, info, response);
  }

  /**
   * Handles a mDNS query received by the scanner socket and emits a 'query' event for each question. In debug mode the query is logged with the Matterbridge mDNS logger.
   *
   * @param {ShellyMdnsSocket} socket - The mDNS socket that received the query.
   * @param {RemoteInfo} rinfo - The sender address information.
   * @param {MdnsMessage} query - The decoded query.
   * @param {boolean} debug - Indicates whether debug mode is enabled.
   */
  onQuery(socket: ShellyMdnsSocket, rinfo: RemoteInfo, query: MdnsMessage, debug: boolean): void {
    if (debug && (query.questions ?? []).some((q) => q.name.toLowerCase().includes('shelly')))
      socket.logMdnsMessage(query, this.log, `Mdns query from ${idn} ${rinfo.address} family ${rinfo.family} port ${rinfo.port} ${rs}${db}`);
    for (const q of query.questions ?? []) {
      this.emit('query', { type: socket.dnsTypeToString(q.type), name: q.name, class: socket.dnsQuestionClassToString(q.class) });
    }
  }

  /**
   * Stops the MdnsScanner query service.
   *
   * @param {boolean} keepAlive - If true, the scanner will not be destroyed and can be restarted later. Defaults to false.
   * @returns {void}
   */
  stop(keepAlive: boolean = false): void {
    this.log.info('Stopping MdnsScanner for shelly devices...');
    if (this.scannerTimeout) clearTimeout(this.scannerTimeout);
    this.scannerTimeout = undefined;
    if (this.queryTimeout) clearTimeout(this.queryTimeout);
    this.queryTimeout = undefined;
    if (this.queryInterval) clearTimeout(this.queryInterval);
    this.queryInterval = undefined;
    this._isScanning = false;
    if (keepAlive) return;
    this.scanner?.removeAllListeners();
    this.scanner?.stop();
    this.scanner = undefined;
    this.removeAllListeners();
    this.logPeripheral();
    this.log.info('Stopped MdnsScanner for shelly devices.');
  }

  /**
   * Normalizes a Shelly device ID by converting it to a standard format.
   *
   * @param {string} shellyId - The Shelly device ID to normalize.
   * @returns {string | undefined} The normalized Shelly device ID, or undefined if the ID is invalid.
   * @example
   * // Normalize a Shelly device ID
   * const normalizedId = mdnsScanner.normalizeShellyId('ShellyPlug-S-c38345.local');
   * console.log(normalizedId); // Output: 'shellyplug-s-C38345'
   */
  normalizeShellyId(shellyId: string): string | undefined {
    const parts = shellyId.replace('.local', '').split('-');
    if (parts.length < 2) return undefined;
    const mac = parts.pop(); // Extract the MAC address (last part)
    if (!mac) return undefined;
    const name = parts.join('-'); // Join the remaining parts to form the device name
    return name.toLowerCase() + '-' + mac.toUpperCase();
  }

  /**
   * Logs information about discovered shelly devices and sort them.
   *
   * @returns {number} The number of discovered devices.
   */
  logPeripheral(): number {
    this.log.debug(`Discovered ${this.devices.size} devices:`);
    // Convert the Map to an array and sort by host
    const sortedDevices = Array.from(this.devices).toSorted((a, b) => {
      const hostA = a[1].toLowerCase();
      const hostB = b[1].toLowerCase();
      if (hostA >= hostB) return 1;
      else return -1;
    });
    // oxlint-disable-next-line eslint/no-unused-vars
    for (const [name, host] of sortedDevices) {
      this.log.debug(`- host: ${zb}${host}${nf}`);
    }

    this.log.info(`Discovered ${this.discoveredDevices.size} shelly devices:`);
    // Convert the Map to an array and sort by id
    const sortedDiscoveredDevices = Array.from(this.discoveredDevices).toSorted((a, b) => {
      const idA = a[1].id;
      const idB = b[1].id;
      if (idA >= idB) return 1;
      else return -1;
    });
    // oxlint-disable-next-line eslint/no-unused-vars
    for (const [name, { id, host, port, gen }] of sortedDiscoveredDevices) {
      this.log.info(`- id: ${hk}${name}${nf} host: ${zb}${host}${nf} port: ${zb}${port}${nf} gen: ${CYAN}${gen}${nf}`);
    }
    return this.discoveredDevices.size;
  }

  /**
   * Saves the response packet to a file.
   *
   * @param {shellyId} shellyId - The ID of the Shelly device.
   * @param {MdnsMessage} response - The decoded response to be saved.
   * @returns {Promise<void>} A promise that resolves when the response is successfully saved, or rejects with an error.
   */
  async saveResponse(shellyId: string, response: MdnsMessage): Promise<void> {
    const responseFile = path.join(this._dataPath, `${shellyId}.mdns.json`);
    try {
      await fs.mkdir(this._dataPath, { recursive: true });
      this.log.debug(`Successfully created directory ${this._dataPath}`);

      await fs.writeFile(responseFile, JSON.stringify(response, null, 2), 'utf8');
      this.log.debug(`Saved shellyId ${hk}${shellyId}${db} response file ${CYAN}${responseFile}${db}`);
      return Promise.resolve();
    } catch (error: unknown) {
      this.log.error(`Error saving shellyId ${hk}${shellyId}${er} response file ${CYAN}${responseFile}${er}: ${getErrorMessage(error)}`);
      return Promise.reject(error);
    }
  }
}
