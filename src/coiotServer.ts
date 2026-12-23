/**
 * @file src/coiotServer.ts
 * @description This file contains the class CoiotServer.
 * @author Luca Liguori
 * @created 2024-05-01
 * @version 4.0.0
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

/* oxlint-disable no-use-before-define */
/* oxlint-disable complexity */

import type { RemoteInfo } from 'node:dgram';
import EventEmitter from 'node:events';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  Coap,
  type CoapMessage,
  type CoapResponse,
  COAP_MULTICAST_IPV4_ADDRESS,
  COAP_MULTICAST_PORT,
  COAP_OPTION_URI_PATH,
  COAP_OPTION_URI_QUERY,
  COIOT_OPTION_DEVID,
  COIOT_OPTION_SERIAL,
  COIOT_OPTION_VALIDITY,
} from 'matterbridge/dgram';
import { AnsiLogger, BLUE, CYAN, db, debugStringify, er, hk, LogLevel, MAGENTA, nf, RESET, TimestampFormat, wr, zb } from 'matterbridge/logger';
import { getErrorMessage } from 'matterbridge/utils';

import type { Shelly } from './shelly.js';
import { shellyFetch } from './shellyFetch.js';
import type { ShellyData, ShellyDataType } from './shellyTypes.js';
import { normalizeId } from './shellyUtils.js';

const COIOT_STATUS_PUBLISH = 30; // CoAP code 0.30

/**
 * Builds the URL from the URI options carried by a CoAP packet.
 *
 * @param {CoapMessage} message - The decoded CoAP packet.
 * @returns {string} The resource path and any query string.
 */
function getCoapUrl(message: CoapMessage): string {
  const paths: string[] = [];
  const queries: string[] = [];
  for (const { number, value } of message.options) {
    if (number === COAP_OPTION_URI_PATH) paths.push(value.toString());
    if (number === COAP_OPTION_URI_QUERY) queries.push(value.toString());
  }
  const query = queries.join('&');
  return `/${paths.join('/')}${query ? `?${query}` : ''}`;
}

/**
 * Checks whether a CoAP request rejected because no response arrived within its timeout.
 *
 * @param {unknown} error - The rejection reason.
 * @returns {boolean} True for a timeout.
 */
function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.message.includes('timed out');
}

interface CoIoTMessage {
  code: string;
  url: string;
  rsinfo: RemoteInfo;
  headers: {
    [COIOT_OPTION_DEVID]?: string;
    [COIOT_OPTION_VALIDITY]?: number;
    [COIOT_OPTION_SERIAL]?: number;
  };
  payload: Buffer;
}

interface CoapParameters {
  ackTimeout?: number;
  ackRandomFactor?: number;
  maxRetransmit?: number;
  maxLatency?: number;
  coapPort?: number;
}

interface CoIoTBlkComponent {
  I: number;
  D: string;
}

interface CoIoTSenProperty {
  I: number;
  T: string;
  D: string;
  U: string;
  R: string | string[];
  L: number;
}

interface CoIoTGValue {
  channel: number;
  id: number;
  value: number | string;
}

interface CoIoTDescription {
  id: number;
  component: string;
  property: string;
  range: string | string[];
}

interface CoiotServerEvents {
  started: [];
  stopped: [error?: Error];
  agent_stopped: [error?: Error];
  update: [host: string, component: string, property: string, value: ShellyDataType];
  coapupdate: [host: string, status: ShellyData];
}

/** Receives Shelly Gen 1 status updates and queries devices using CoIoT. */
export class CoiotServer extends EventEmitter<CoiotServerEvents> {
  public readonly log;
  private readonly shelly: Shelly;
  private readonly parameters: CoapParameters;
  private readonly pendingRequests = new Set<Promise<CoIoTMessage | null>>();
  private coapServer: Coap | undefined;
  private _isListening = false;
  private _isReady = false;
  private readonly deviceDescription = new Map<string, CoIoTDescription[]>(); // host, descriptions
  private readonly deviceSerial = new Map<string, number>(); // host, serial
  private readonly deviceValidityTimeout = new Map<string, NodeJS.Timeout | undefined>(); // host, validity timeout
  private readonly deviceId = new Map<string, string>(); // host, deviceId
  private _dataPath = 'temp';

  /**
   * Creates a Shelly CoIoT server.
   *
   * @param {Shelly} shelly - Shelly manager used for the HTTP fallback.
   * @param {LogLevel} [logLevel] - Logger level.
   * @param {CoapParameters} [parameters] - CoAP request destination port and timing overrides in seconds.
   */
  constructor(shelly: Shelly, logLevel: LogLevel = LogLevel.INFO, parameters: CoapParameters = {}) {
    super();
    this.shelly = shelly;
    this.log = new AnsiLogger({ logName: 'ShellyCoiotServer', logTimestampFormat: TimestampFormat.TIME_MILLIS, logLevel });
    this.parameters = parameters;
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
   * Indicates whether the CoAP server is currently listening for incoming requests.
   *
   * @returns {boolean} A boolean value indicating whether the CoAP is listening.
   */
  get isListening(): boolean {
    return this._isListening;
  }

  /**
   * Indicates whether the CoAP server is ready.
   *
   * @returns {boolean} A boolean value indicating whether the CoAP is ready.
   */
  get isReady(): boolean {
    return this._isReady;
  }

  /**
   * Retrieves the device description from the specified host.
   * The request is sent from the CoIoT server socket: the server must be ready.
   *
   * @param {string} host - The host to query.
   * @param {string} id - The Shelly device ID.
   * @returns {Promise<CoIoTMessage | null>} The response, or null if the server is not ready or the request fails or times out.
   */
  async getDeviceDescription(host: string, id: string): Promise<CoIoTMessage | null> {
    return this.requestDevice('/cit/d', host, id);
  }

  /**
   * Retrieves the device status from the specified host.
   * The request is sent from the CoIoT server socket: the server must be ready.
   *
   * @param {string} host - The host to query.
   * @param {string} id - The Shelly device ID.
   * @returns {Promise<CoIoTMessage | null>} The response, or null if the server is not ready or the request fails or times out.
   */
  async getDeviceStatus(host: string, id: string): Promise<CoIoTMessage | null> {
    return this.requestDevice('/cit/s', host, id);
  }

  /**
   * Queries the CoIoT multicast group for device description and parses the responses of the registered devices received within the timeout.
   * Responses from devices not registered with {@link CoiotServer.registerDevice} are not parsed.
   * The request is sent from the CoIoT server socket: the server must be ready.
   *
   * @param {number} timeout - Time in seconds to collect responses.
   * @returns {Promise<CoIoTMessage | null>} The first response, or null if the server is not ready, the request fails or no device responds.
   */
  async getMulticastDeviceDescription(timeout: number = 60): Promise<CoIoTMessage | null> {
    return this.requestDevice('/cit/d', COAP_MULTICAST_IPV4_ADDRESS, undefined, timeout);
  }

  /**
   * Queries the CoIoT multicast group for device status and parses the responses of the registered devices received within the timeout.
   * Responses from devices not registered with {@link CoiotServer.registerDevice} are not parsed.
   * The request is sent from the CoIoT server socket: the server must be ready.
   *
   * @param {number} timeout - Time in seconds to collect responses.
   * @returns {Promise<CoIoTMessage | null>} The first response, or null if the server is not ready, the request fails or no device responds.
   */
  async getMulticastDeviceStatus(timeout: number = 60): Promise<CoIoTMessage | null> {
    return this.requestDevice('/cit/s', COAP_MULTICAST_IPV4_ADDRESS, undefined, timeout);
  }

  /**
   * Applies the server log level to the CoAP socket logger: the socket logs every packet at info level, so it only logs at debug level.
   *
   * @param {Coap} socket - The CoAP socket.
   */
  private syncSocketLogLevel(socket: Coap): void {
    socket.log.logLevel = this.log.logLevel === LogLevel.DEBUG ? LogLevel.DEBUG : LogLevel.WARN;
  }

  /**
   * Sends a CoIoT GET with {@link Coap.request} from the server socket and parses the responses.
   *
   * @param {'/cit/d' | '/cit/s'} url - CoIoT resource path.
   * @param {string} host - Device address or multicast group.
   * @param {string} [id] - Shelly device ID for logging.
   * @param {number} [multicastTimeout] - Multicast collection time in seconds. Omit for a unicast GET.
   * @returns {Promise<CoIoTMessage | null>} The first response, or null if the server is not ready or the request fails or times out.
   */
  private async requestDevice(url: '/cit/d' | '/cit/s', host: string, id?: string, multicastTimeout?: number): Promise<CoIoTMessage | null> {
    const target = multicastTimeout === undefined ? `${hk}${id}${db} host ${zb}${host}${db}` : 'multicast';
    const socket = this.coapServer;
    if (!socket || !this._isReady) {
      this.log.warn(`CoIoT (coap) server not ready requesting "${url}" from ${target}`);
      return null;
    }
    const request = this.sendRequest(socket, url, host, target, multicastTimeout);
    this.pendingRequests.add(request);
    try {
      return await request;
    } finally {
      this.pendingRequests.delete(request);
    }
  }

  /**
   * Sends the CoIoT GET and converts the responses. A unicast GET is retried with an exponential backoff until the exchange lifetime expires.
   *
   * @param {Coap} socket - The CoIoT server socket.
   * @param {'/cit/d' | '/cit/s'} url - CoIoT resource path.
   * @param {string} host - Device address or multicast group.
   * @param {string} target - The target description for logging.
   * @param {number} [multicastTimeout] - Multicast collection time in seconds. Omit for a unicast GET.
   * @returns {Promise<CoIoTMessage | null>} The first response, or null if the request fails or times out.
   */
  private async sendRequest(socket: Coap, url: '/cit/d' | '/cit/s', host: string, target: string, multicastTimeout?: number): Promise<CoIoTMessage | null> {
    const { ackTimeout = 2, ackRandomFactor = 1.5, maxRetransmit = 3, maxLatency = 100, coapPort = COAP_MULTICAST_PORT } = this.parameters;
    const requestPath = url.slice(1).split('/');
    this.log.debug(`Requesting CoIoT (coap) "${url}" from ${target}...`);
    try {
      let responses: CoapResponse[] = [];
      if (multicastTimeout === undefined) {
        const retries = url === '/cit/d' ? 0 : maxRetransmit;
        const deadline = Date.now() + (ackTimeout * (2 ** maxRetransmit - 1) * ackRandomFactor + 2 * maxLatency + ackTimeout) * 1000;
        let delay = 1000 * ackTimeout * (1 + (ackRandomFactor - 1) * Math.random());
        for (let attempt = 0; attempt <= retries && responses.length === 0; attempt++, delay *= 2) {
          if (this.coapServer !== socket) return null;
          const timeout = attempt === retries ? Math.max(deadline - Date.now(), 1) : delay;
          try {
            responses = await socket.request({ path: requestPath, address: host, port: coapPort, timeout });
          } catch (error) {
            if (!isTimeout(error)) throw error;
          }
        }
      } else {
        responses = await socket.request({ path: requestPath, port: coapPort, timeout: multicastTimeout * 1000 });
      }
      if (responses.length === 0) {
        this.log.warn(`CoIoT (coap) timeout requesting "${url}" from ${target}`);
        return null;
      }
      const responders = new Set<string>();
      const messages: CoIoTMessage[] = [];
      for (const { message, rinfo } of responses) {
        if (responders.has(rinfo.address)) continue;
        responders.add(rinfo.address);
        const response = this.toCoIoTMessage(socket, message, rinfo, url === '/cit/d' ? url : getCoapUrl(message));
        this.log.debug(`CoIoT (coap) received response for "${url}" from ${target} code ${BLUE}${response.code}${db} rsinfo ${debugStringify(rinfo)}`);
        this.parseShellyMessage(response);
        messages.push(response);
      }
      return messages[0];
    } catch (error) {
      if (this.coapServer === socket) this.log.warn(`CoIoT (coap) error requesting "${url}" from ${target}: ${getErrorMessage(error)}`);
      return null;
    }
  }

  /**
   * Converts Matterbridge CoAP options into the values consumed by the Shelly parser.
   *
   * @param {Coap} transport - CoAP transport used to format the response code.
   * @param {CoapMessage} message - Decoded CoAP packet.
   * @param {RemoteInfo} remote - Packet source.
   * @param {string} url - CoIoT resource path.
   * @returns {CoIoTMessage} The message and decoded CoIoT headers.
   */
  private toCoIoTMessage(transport: Coap, message: CoapMessage, remote: RemoteInfo, url: string): CoIoTMessage {
    const headers: CoIoTMessage['headers'] = {};
    for (const { number, value } of message.options) {
      if (number === COIOT_OPTION_DEVID) headers[number] = value.toString();
      else if ((number === COIOT_OPTION_VALIDITY || number === COIOT_OPTION_SERIAL) && value.length === 2) {
        // Shelly Gen 1 firmware sends both numeric CoIoT options in little-endian byte order.
        headers[number] = value.readUInt16LE();
      }
    }
    return { code: transport.coapCodeToString(message.code), url, rsinfo: remote, headers, payload: message.payload ?? Buffer.alloc(0) };
  }

  /**
   * Parses the Shelly message received from the CoIoT (coap) response.
   *
   * @param {CoIoTMessage} msg - The incoming message object.
   * @returns {ShellyData | CoIoTDescription[] | undefined} The parsed Shelly data or CoIoT description, or undefined if the device ID is not found.
   */
  private parseShellyMessage(msg: CoIoTMessage): ShellyData | CoIoTDescription[] | undefined {
    if (!this.deviceId.get(msg.rsinfo.address)) return undefined;
    this.log.debug(`Parsing CoIoT (coap) response from device ${hk}${this.deviceId.get(msg.rsinfo.address)}${db} host ${zb}${msg.rsinfo.address}${db}...`);

    const host = msg.rsinfo.address;
    const { headers } = msg;

    const code = msg.code;
    const url = msg.url;
    let deviceModel = '';
    let deviceMac = '';
    let protocolRevision = '';
    let validity = 0;
    let validFor = 0;
    let serial = 0;
    let payload;

    // v8 ignore else
    if (headers[COIOT_OPTION_DEVID]) {
      const parts = headers[COIOT_OPTION_DEVID].split('#');
      deviceModel = parts[0];
      deviceMac = parts[1];
      protocolRevision = parts[2];
    }

    // v8 ignore else
    if (headers[COIOT_OPTION_VALIDITY]) {
      validity = headers[COIOT_OPTION_VALIDITY];
      // oxlint-disable-next-line no-bitwise
      if ((validity & 1) === 0) {
        validFor = Math.floor(validity / 10);
      } else {
        validFor = validity * 4;
      }
    }

    // v8 ignore else
    if (headers[COIOT_OPTION_SERIAL]) {
      serial = headers[COIOT_OPTION_SERIAL];
    }

    if (url === '/cit/s' && this.deviceSerial.get(host) === serial && !['SHDW-1', 'SHDW-2'].includes(deviceModel)) {
      this.log.debug(`No updates (serial not changed) for device ${hk}${this.deviceId.get(host)}${db} host ${zb}${host}${db}`);
      return undefined;
    }

    try {
      payload = JSON.parse(msg.payload.toString());
    } catch {
      payload = msg.payload.toString();
    }

    this.log.debug(`url: ${CYAN}${url}${db}`);
    this.log.debug(`code: ${CYAN}${code}${db}`);
    this.log.debug(`host: ${CYAN}${host}${db}`);
    this.log.debug(`deviceId: ${CYAN}${this.deviceId.get(host)}${db}`);
    this.log.debug(`deviceModel: ${CYAN}${deviceModel}${db}`);
    this.log.debug(`deviceMac: ${CYAN}${deviceMac}${db}`);
    this.log.debug(`protocolRevision: ${CYAN}${protocolRevision}${db}`);
    this.log.debug(`validFor (${validity}): ${CYAN}${validFor}${db} seconds`);
    this.log.debug(`serial (${this.deviceSerial.get(host) === serial ? 'not changed' : 'updated'}): ${CYAN}${serial}${db}`);
    this.log.debug(`payload:${RESET}\n`, payload);

    // v8 ignore else
    if (msg.url === '/cit/d') {
      // v8 ignore else
      if (this.log.logLevel === LogLevel.DEBUG) void this.saveResponse(deviceModel + '-' + deviceMac + '.coap.citd.json', payload);
      const desc = this.parseDescription(payload);
      this.deviceDescription.set(host, desc);
      return desc;
    }

    // v8 ignore else
    if (msg.url === '/cit/s') {
      // v8 ignore else
      if (this.log.logLevel === LogLevel.DEBUG) void this.saveResponse(this.deviceId.get(host) + '.coap.cits.json', payload);
      this.deviceSerial.set(host, serial);
      let descriptions: CoIoTDescription[] = this.deviceDescription.get(host) ?? [];
      // For sleep mode devices we don't have the device description at the first message
      if (!descriptions || descriptions.length === 0) {
        // SHMOS-01, SHMOS-02, SHTRV-01 and first Gen1 don't answer to cit/d and cit/s on CoIot (they answer to fetch http://host/cit/d)
        if (deviceModel === 'SHDW-1' || deviceModel === 'SHDW-2') {
          this.log.debug(`*Set coap descriptions for host ${zb}${host}${db} deviceType ${CYAN}${deviceModel}${db}`);
          descriptions = this.parseDescription(SHDW_CITD);
          this.deviceDescription.set(host, descriptions);
        } else if (deviceModel === 'SHTRV-01') {
          this.log.debug(`*Set coap descriptions for host ${zb}${host}${db} deviceType ${CYAN}${deviceModel}${db}`);
          descriptions = this.parseDescription(SHTRV01_CITD, deviceModel);
          this.deviceDescription.set(host, descriptions);
        } else if (deviceModel === 'SHBTN-1' || deviceModel === 'SHBTN-2') {
          this.log.debug(`*Set coap descriptions for host ${zb}${host}${db} deviceType ${CYAN}${deviceModel}${db}`);
          descriptions = this.parseDescription(SHBTN_CITD);
          this.deviceDescription.set(host, descriptions);
        } else if (deviceModel === 'SHMOS-01') {
          this.log.debug(`*Set coap descriptions for host ${zb}${host}${db} deviceType ${CYAN}${deviceModel}${db}`);
          descriptions = this.parseDescription(SHMOS01_CITD);
          this.deviceDescription.set(host, descriptions);
        } else if (deviceModel === 'SHMOS-02') {
          this.log.debug(`*Set coap descriptions for host ${zb}${host}${db} deviceType ${CYAN}${deviceModel}${db}`);
          descriptions = this.parseDescription(SHMOS02_CITD);
          this.deviceDescription.set(host, descriptions);
        } else if (deviceModel === 'SHWT-1') {
          this.log.debug(`*Set coap descriptions for host ${zb}${host}${db} deviceType ${CYAN}${deviceModel}${db}`);
          descriptions = this.parseDescription(SHWT1_CITD);
          this.deviceDescription.set(host, descriptions);
        } else if (deviceModel === 'SHHT-1') {
          this.log.debug(`*Set coap descriptions for host ${zb}${host}${db} deviceType ${CYAN}${deviceModel}${db}`);
          descriptions = this.parseDescription(SHHT1_CITD);
          this.deviceDescription.set(host, descriptions);
        } else if (deviceModel === 'SHSM-01') {
          this.log.debug(`*Set coap descriptions for host ${zb}${host}${db} deviceType ${CYAN}${deviceModel}${db}`);
          descriptions = this.parseDescription(SHSM1_CITD);
          this.deviceDescription.set(host, descriptions);
        } else {
          this.log.info(`No coap description found for ${hk}${deviceModel}${nf} id ${hk}${this.deviceId.get(host)}${nf} host ${zb}${host}${nf} fetching it...`);
          const id = this.deviceId.get(host);
          // v8 ignore else
          if (id) void this.registerDevice(host, id, false); // No await
        }
      }
      try {
        const status: ShellyData = this.parseStatus(descriptions, payload);
        this.log.debug(`***Update status for device ${hk}${this.deviceId.get(host)}${db} host ${zb}${host}${db} payload:\n`, status);
        this.emit('coapupdate', host, status);
        return status;
      } catch {
        /* v8 ignore next */
        this.log.warn(`Error parsing values for host ${zb}${host}${wr}`);
      }
    }
    return undefined;
  }

  /**
   * Parse the status of the device
   *
   * @param {CoIoTDescription[]} descriptions - The descriptions of the device
   * @param {any} payload - The payload of the message
   * @returns {ShellyData} The parsed status of the device
   */
  // oxlint-disable-next-line typescript/no-explicit-any typescript/explicit-module-boundary-types
  parseStatus(descriptions: CoIoTDescription[], payload: any): ShellyData {
    const status: ShellyData = {};
    const values: CoIoTGValue[] =
      // oxlint-disable-next-line typescript/no-explicit-any
      payload.G?.map((v: any[]) => ({
        channel: v[0],
        id: v[1],
        value: v[2],
      })) ?? [];
    this.log.debug(`Parsing ${MAGENTA}values${db} (${values.length}):`);
    values.forEach((v) => {
      const desc = descriptions.find((d) => d.id === v.id);
      if (desc) {
        this.log.debug(
          `- channel ${CYAN}${v.channel}${db} id ${CYAN}${v.id}${db} value ${CYAN}${v.value}${db} => component ${CYAN}${desc.component}${db} property ${CYAN}${desc.property}${db} value ${CYAN}${desc.range === '0/1' ? v.value === 1 : v.value}${db}`,
        );
        if (!desc.property.startsWith('input') && typeof desc.range === 'string' && desc.range === '0/1') {
          // this.log.debug(`sending update for component ${CYAN}${desc.component}${db} property ${CYAN}${desc.property}${db} value ${CYAN}${v.value === 1}${db}`);
          // this.emit('update', host, desc.component, desc.property, v.value === 1);
          status[desc.component] ??= {};
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          (status[desc.component] as ShellyData)[desc.property] = v.value === 1;
        } else if (!desc.property.startsWith('input') && Array.isArray(desc.range) && desc.range[0] === '0/1' && desc.range[1] === '-1') {
          // this.log.debug(`sending update for component ${CYAN}${desc.component}${db} property ${CYAN}${desc.property}${db} value ${CYAN}${v.value === -1 ? null : v.value === 1}${db}`);
          // this.emit('update', host, desc.component, desc.property, v.value === -1 ? null : v.value === 1);
          status[desc.component] ??= {};
          /* v8 ignore start */
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          (status[desc.component] as ShellyData)[desc.property] = v.value === -1 ? null : v.value === 1;
          /* v8 ignore stop */
        } else {
          // this.log.debug(`sending update for component ${CYAN}${desc.component}${db} property ${CYAN}${desc.property}${db} value ${CYAN}${v.value}${db}`);
          if (desc.property.includes('.')) {
            const [property, subproperty] = desc.property.split('.');
            // this.emit('update', host, desc.component, property, { [subproperty]: v.value });
            status[desc.component] ??= {};
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            (status[desc.component] as ShellyData)[property] = { [subproperty]: v.value };
          } else {
            // this.emit('update', host, desc.component, desc.property, v.value);
            status[desc.component] ??= {};
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            (status[desc.component] as ShellyData)[desc.property] = v.value;
          }
        }
      } else this.log.debug(`No coap description found for id ${v.id}`);
    });
    return status;
  }

  /**
   * Parse the description of the device
   *
   * @param {Record<string, unknown>} payload - The payload of the message
   * @param {string} [model] - The model of the device
   * @returns {CoIoTDescription[]} The parsed description of the device
   */
  parseDescription(payload: Record<string, unknown>, model?: string): CoIoTDescription[] {
    this.log.debug(`Parsing ${MAGENTA}blocks${db}:`);
    const desc: CoIoTDescription[] = [];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const blk = payload.blk as CoIoTBlkComponent[];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const sen = payload.sen as CoIoTSenProperty[];
    if (!blk || blk.length === 0 || !sen || sen.length === 0) {
      return desc;
    }
    blk.forEach((b) => {
      this.log.debug(`- block: ${CYAN}${b.I}${db} description ${CYAN}${b.D}${db}`);
      sen
        .filter((s) => s.L === b.I)
        .forEach((s) => {
          this.log.debug(
            // oxlint-disable-next-line typescript/restrict-template-expressions
            `  - id: ${CYAN}${s.I}${db} type ${CYAN}${s.T}${db} description ${CYAN}${s.D}${db} unit ${CYAN}${s.U}${db} range ${CYAN}${s.R}${db} block ${CYAN}${s.L}${db}`,
          );

          // sys component
          if (s.D === 'mode' && b.D === 'device') desc.push({ id: s.I, component: 'sys', property: 'profile', range: s.R }); // colorbulb has light
          if (s.D === 'deviceTemp' && s.U !== 'F' && b.D === 'device') desc.push({ id: s.I, component: 'sys', property: 'temperature', range: s.R }); // SHSW-25
          if (s.D === 'overtemp' && b.D === 'device') desc.push({ id: s.I, component: 'sys', property: 'overtemperature', range: s.R }); // SHSW-25
          if (s.D === 'voltage' && b.D === 'device') desc.push({ id: s.I, component: 'sys', property: 'voltage', range: s.R }); // SHSW-25
          if (s.D === 'cfgChanged' && b.D === 'device') desc.push({ id: s.I, component: 'sys', property: 'cfg_rev', range: s.R });
          if (s.D === 'wakeupEvent' && b.D === 'device') desc.push({ id: s.I, component: 'sys', property: 'act_reasons', range: s.R });

          // output component
          if (s.D === 'overpower') desc.push({ id: s.I, component: b.D.replace('_', ':').replace('device', 'sys'), property: 'overpower', range: s.R });

          // input component
          if (s.D === 'input' && !b.D.startsWith('sensor'))
            desc.push({ id: s.I, component: b.D.replace('relay', 'input').replace('_', ':').replace('device', 'input:0'), property: 'input', range: s.R });
          if (s.D === 'inputEvent' && !b.D.startsWith('sensor'))
            desc.push({ id: s.I, component: b.D.replace('relay', 'input').replace('_', ':').replace('device', 'input:0'), property: 'event', range: s.R });
          if (s.D === 'inputEventCnt' && !b.D.startsWith('sensor'))
            desc.push({ id: s.I, component: b.D.replace('relay', 'input').replace('_', ':').replace('device', 'input:0'), property: 'event_cnt', range: s.R });

          // sensor/input component
          if (s.D === 'inputEvent' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: b.D.replace('_', ':').replace('sensor', 'input'), property: 'event', range: s.R }); // SHBTN-2
          if (s.D === 'inputEventCnt' && b.D.startsWith('sensor'))
            desc.push({ id: s.I, component: b.D.replace('_', ':').replace('sensor', 'input'), property: 'event_cnt', range: s.R }); // SHBTN-2

          // light component
          if (s.D === 'output') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'state', range: s.R });
          if (s.D === 'brightness') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'brightness', range: s.R }); // Used by white channels
          if (s.D === 'gain') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'gain', range: s.R }); // Used by color channels
          if (s.D === 'mode' && b.D !== 'device') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'mode', range: s.R }); // Used by colorbulb
          if (s.D === 'red') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'red', range: s.R });
          if (s.D === 'green') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'green', range: s.R });
          if (s.D === 'blue') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'blue', range: s.R });
          if (s.D === 'white') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'white', range: s.R });
          if (s.D === 'whiteLevel') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'white', range: s.R });
          if (s.D === 'colorTemp') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'temp', range: s.R });
          if (s.D === 'effect') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'effect', range: s.R });
          if (s.D === 'power' && b.D.startsWith('light')) desc.push({ id: s.I, component: b.D.replace('_', ':').replace('light', 'meter'), property: 'power', range: s.R });
          if (s.D === 'energy' && b.D.startsWith('light')) desc.push({ id: s.I, component: b.D.replace('_', ':').replace('light', 'meter'), property: 'total', range: s.R });

          // relay component
          if (s.D === 'power' && b.D.startsWith('relay')) desc.push({ id: s.I, component: b.D.replace('_', ':').replace('relay', 'meter'), property: 'power', range: s.R });
          if (s.D === 'energy' && b.D.startsWith('relay')) desc.push({ id: s.I, component: b.D.replace('_', ':').replace('relay', 'meter'), property: 'total', range: s.R });

          // roller component
          if (s.D === 'roller') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'state', range: s.R });
          if (s.D === 'rollerPos') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'current_pos', range: s.R });
          if (s.D === 'rollerStopReason') desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'stop_reason', range: s.R });
          if (s.D === 'rollerPower') desc.push({ id: s.I, component: 'meter:0', property: 'power', range: s.R });
          if (s.D === 'rollerEnergy') desc.push({ id: s.I, component: 'meter:0', property: 'total', range: s.R });

          // emeter component
          if (s.D === 'voltage' && b.D.startsWith('emeter')) desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'voltage', range: s.R }); // SHEM
          if (s.D === 'power' && b.D.startsWith('emeter')) desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'power', range: s.R });
          if (s.D === 'energy' && b.D.startsWith('emeter')) desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'total', range: s.R });
          if (s.D === 'current' && b.D.startsWith('emeter')) desc.push({ id: s.I, component: b.D.replace('_', ':'), property: 'current', range: s.R });

          // motion component
          if (s.D === 'motion' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'sensor', property: 'motion', range: s.R }); // SHMOS-01 and SHMOS-02

          // dw component
          if (s.D === 'dwIsOpened' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'sensor', property: 'contact_open', range: s.R }); // SHDW-1 and SHDW-2
          if (s.D === 'vibration' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'vibration', property: 'vibration', range: s.R }); // SHDW-1 and SHDW-2
          if (s.D === 'tilt' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'vibration', property: 'tilt', range: s.R }); // SHDW-1 and SHDW-2
          if (s.D === 'luminosity' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'lux', property: 'value', range: s.R }); // SHDW-1 and SHDW-2
          if (s.D === 'luminosityLevel' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'lux', property: 'illumination', range: s.R }); // SHDW-1 and SHDW-2

          // flood component
          if (s.D === 'flood' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'flood', property: 'flood', range: s.R }); // SHWT-1

          // smoke component
          if (s.D === 'smoke' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'smoke', property: 'smoke', range: s.R }); // SHSM-01

          // temperature component
          if (s.D === 'extTemp' && s.U === 'C' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'temperature', property: 'tC', range: s.R }); // SHHT-1
          if (s.D === 'extTemp' && s.U === 'F' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'temperature', property: 'tF', range: s.R }); // SHHT-1
          if (s.D === 'temp' && s.U === 'C' && b.D.startsWith('sensor') && model !== 'SHTRV-01') desc.push({ id: s.I, component: 'temperature', property: 'tC', range: s.R }); // SHHT-1
          if (s.D === 'temp' && s.U === 'F' && b.D.startsWith('sensor') && model !== 'SHTRV-01') desc.push({ id: s.I, component: 'temperature', property: 'tF', range: s.R }); // SHHT-1

          // termostat component
          if (s.D === 'temp' && s.U === 'C' && b.D.startsWith('sensor') && model === 'SHTRV-01')
            desc.push({ id: s.I, component: 'thermostat:0', property: 'tmp.value', range: s.R }); // SHHT-1
          if (s.D === 'targetTemp' && s.U === 'C' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'thermostat:0', property: 'target_t.value', range: s.R }); // SHTRV-1

          // humidity component
          if (s.D === 'humidity' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'humidity', property: 'value', range: s.R }); // SHHT-1

          // gas_sensor component
          if (s.D === 'sensorOp' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'gas', property: 'sensor_state', range: s.R }); // SHGS-1
          if (s.D === 'gas' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'gas', property: 'alarm_state', range: s.R }); // SHGS-1
          if (s.D === 'concentration' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'gas', property: 'ppm', range: s.R }); // SHGS-1

          // generic sensor error
          if (s.D === 'sensorError' && b.D.startsWith('sensor')) desc.push({ id: s.I, component: 'sys', property: 'sensor_error', range: s.R });

          // battery component
          if (s.D === 'battery' && b.D === 'device') desc.push({ id: s.I, component: 'battery', property: 'level', range: s.R }); // SHBTN-2
          if (s.D === 'charger' && b.D === 'device') desc.push({ id: s.I, component: 'battery', property: 'charging', range: s.R }); // SHBTN-2
        });
    });
    this.log.debug(`Parsing ${MAGENTA}decoding${db}:`);
    desc.forEach((d) => {
      // oxlint-disable-next-line typescript/restrict-template-expressions
      this.log.debug(`- id ${CYAN}${d.id}${db} component ${CYAN}${d.component}${db} property ${CYAN}${d.property}${db} range ${CYAN}${d.range}${db}`);
    });
    return desc;
  }

  /**
   * Listens for status updates from the CoAP server.
   * The same socket sends the CoIoT requests: {@link Coap.request} matches their responses by token.
   */
  private listenForStatusUpdates(): void {
    const server = new Coap('ShellyCoiotSocket', COAP_MULTICAST_IPV4_ADDRESS, COAP_MULTICAST_PORT, 'udp4', true, undefined, '0.0.0.0', '0.0.0.0');
    this.syncSocketLogLevel(server);
    server.logCoapMessage = (): void => {
      // The server logs the CoIoT messages it handles.
    };
    server.onCoapMessage = (message, remote): void => {
      this.syncSocketLogLevel(server);
      const url = getCoapUrl(message);
      const code = server.coapCodeToString(message.code);
      this.log.debug(`CoIoT (coap) server received message code ${BLUE}${code}${db} url ${BLUE}${url}${db} rsinfo ${debugStringify(remote)}`);
      if (message.code === COIOT_STATUS_PUBLISH && url === '/cit/s') {
        this.parseShellyMessage(this.toCoIoTMessage(server, message, remote, url));
      } else {
        this.log.debug(`CoIoT (coap) server ignored message code ${BLUE}${code}${db} url ${BLUE}${url}${db}`);
      }
    };
    this.coapServer = server;

    server.on('error', (error) => {
      this.log.error(`CoIoT (coap) server error: ${getErrorMessage(error)}`);
      if (this.coapServer === server && !this._isReady) {
        this.coapServer = undefined;
        this._isListening = false;
        server.stop();
      }
    });

    server.once('ready', ({ port }) => {
      if (this.coapServer !== server) return;
      this._isReady = true;
      this.log.info(`CoIoT (coap) server is listening on port ${port}...`);
      this.emit('started');
    });
    server.start();
  }

  /**
   * Registers a device with the specified host.
   *
   * @param {string} host - The host of the device to register.
   * @param {string} id - The id of the device to register.
   * @param {boolean} registerOnly - Whether the device has sleep mode and needs to be only registered.
   * @returns {Promise<void>} - A promise that resolves when the device is registered.
   */
  // oxlint-disable-next-line typescript/require-await
  async registerDevice(host: string, id: string, registerOnly: boolean): Promise<void> {
    this.deviceId.set(host, id);
    if (registerOnly) return;
    // SHMOS-01, SHMOS-02, SHTRV-01 and SHRGBWW-01 don't answer to the /cit/d and /cit/s requests
    this.log.debug(`*Registering device ${hk}${id}${db} host ${zb}${host}${db} with fetch...`);
    shellyFetch(this.shelly, this.log, host, 80, 'cit/d')
      .then((msg) => {
        /* v8 ignore next else */
        if (msg?.blk && msg.sen) {
          // Simulate a CoAP message to use the same code
          const payload = Buffer.from(JSON.stringify(msg));
          const coapMessage: CoIoTMessage = {
            rsinfo: { address: host, port: COAP_MULTICAST_PORT, family: 'IPv4', size: payload.length },
            headers: {
              [COIOT_OPTION_DEVID]: `${normalizeId(id).type}#${normalizeId(id).mac}#2`,
              [COIOT_OPTION_VALIDITY]: 0,
              [COIOT_OPTION_SERIAL]: 0,
            },
            url: '/cit/d',
            payload,
            code: '2.05',
          };
          this.parseShellyMessage(coapMessage);
          this.log.debug(`***Registered CoIoT (coap) ${CYAN}/cit/d${db} for device ${hk}${id}${db} host ${zb}${host}${db} with fetch`);
        } else {
          this.log.debug(`****Invalid response registering device ${hk}${id}${db} host ${zb}${host}${db} with fetch`);
        }
        return;
      })
      .catch(
        /* v8 ignore next */ (error: unknown) => {
          this.log.debug(`****Error registering device ${hk}${id}${db} host ${zb}${host}${db} with fetch: ${getErrorMessage(error)}`);
        },
      );
  }

  /**
   * Starts the CoIoT (coap) server for shelly devices.
   * If the server is already listening, this method does nothing.
   */
  start(): void {
    if (this._isListening) return;
    this.log.info('Starting CoIoT (coap) server for shelly devices...');
    this._isListening = true;
    this.listenForStatusUpdates();
    this.log.info('Started CoIoT (coap) server for shelly devices.');
  }

  /** Stops the CoIoT listener and cancels pending CoAP queries. */
  stop(): void {
    this.log.info('Stopping CoIoT (coap) server for shelly devices...');
    const server = this.coapServer;
    this.coapServer = undefined;
    this._isListening = false;
    this._isReady = false;
    const serverClosed =
      server &&
      new Promise<void>((resolve) => {
        server.once('close', () => {
          this.log.debug('CoIoT (coap) server closed.');
          this.emit('stopped');
          resolve();
        });
        // Stopping the socket rejects its pending requests.
        server.stop();
      });
    const requestsClosed = Promise.allSettled(this.pendingRequests).then(() => {
      this.log.debug('CoIoT (coap) agent closed.');
      return this.emit('agent_stopped');
    });
    void Promise.all([serverClosed, requestsClosed]).then(() => {
      if (!this._isListening) this.removeAllListeners();
      return;
    });
    this.deviceDescription.clear();
    this.deviceId.clear();
    this.deviceSerial.clear();
    this.deviceValidityTimeout.clear();
    this.log.info('Stopped CoIoT (coap) server for shelly devices.');
  }

  /**
   * Saves the response packet to a file.
   *
   * @param {string} fileName - The ID of the Shelly device.
   * @param {object} payload - The response payload to be saved.
   * @returns {Promise<void>} A promise that resolves when the response is successfully saved, or rejects with an error.
   */
  private async saveResponse(fileName: string, payload: object): Promise<void> {
    const responseFile = path.join(this._dataPath, fileName);
    try {
      await fs.writeFile(responseFile, JSON.stringify(payload, null, 2), 'utf8');
      this.log.debug(`*Saved shellyId ${hk}${fileName}${db} coap response file ${CYAN}${responseFile}${db}`);
      return Promise.resolve();
    } catch (error: unknown) {
      this.log.error(`Error saving shellyId ${hk}${fileName}${er} coap response file ${CYAN}${responseFile}${er}: ${getErrorMessage(error)}`);
      return Promise.reject(error);
    }
  }
}

const SHDW_CITD = {
  blk: [
    { I: 1, D: 'sensor_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
    { I: 3108, T: 'S', D: 'dwIsOpened', R: ['0/1', '-1'], L: 1 },
    { I: 3119, T: 'S', D: 'dwStateChanged', R: ['0/1', '-1'], L: 1 },
    { I: 3109, T: 'S', D: 'tilt', U: 'deg', R: ['0/180', '-1'], L: 1 },
    { I: 6110, T: 'A', D: 'vibration', R: ['0/1', '-1'], L: 1 },
    { I: 3106, T: 'L', D: 'luminosity', U: 'lux', R: ['U32', '-1'], L: 1 },
    { I: 3110, T: 'S', D: 'luminosityLevel', R: ['dark/twilight/bright', 'unknown'], L: 1 },
    { I: 3101, T: 'T', D: 'extTemp', U: 'C', R: ['-55/125', '999'], L: 1 },
    { I: 3102, T: 'T', D: 'extTemp', U: 'F', R: ['-67/257', '999'], L: 1 },
    { I: 3115, T: 'S', D: 'sensorError', R: '0/1', L: 1 },
    { I: 3111, T: 'B', D: 'battery', R: ['0/100', '-1'], L: 2 },
    { I: 9102, T: 'EV', D: 'wakeupEvent', R: ['battery/button/periodic/poweron/sensor/alarm', 'unknown'], L: 2 },
  ],
};

const SHBTN_CITD = {
  blk: [
    { I: 1, D: 'sensor_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
    { I: 2102, T: 'EV', D: 'inputEvent', R: ['S/L/SS/SSS', ''], L: 1 },
    { I: 2103, T: 'EVC', D: 'inputEventCnt', R: 'U16', L: 1 },
    { I: 3115, T: 'S', D: 'sensorError', R: '0/1', L: 1 },
    { I: 3112, T: 'S', D: 'charger', R: ['0/1', '-1'], L: 2 },
    { I: 3111, T: 'B', D: 'battery', R: ['0/100', '-1'], L: 2 },
    { I: 9102, T: 'EV', D: 'wakeupEvent', R: ['battery/button/periodic/poweron/sensor/ext_power', 'unknown'], L: 2 },
  ],
};

const SHMOS01_CITD = {
  blk: [
    { I: 1, D: 'sensor_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 6107, T: 'A', D: 'motion', R: ['0/1', '-1'], L: 1 },
    { I: 3119, T: 'S', D: 'timestamp', U: 's', R: ['U32', '-1'], L: 1 },
    { I: 3120, T: 'S', D: 'motionActive', R: ['0/1', '-1'], L: 1 },
    { I: 6110, T: 'A', D: 'vibration', R: ['0/1', '-1'], L: 1 },
    { I: 3106, T: 'L', D: 'luminosity', R: ['U32', '-1'], L: 1 },
    { I: 3111, T: 'B', D: 'battery', R: ['0/100', '-1'], L: 2 },
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
  ],
};

const SHMOS02_CITD = {
  blk: [
    { I: 1, D: 'sensor_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 3101, T: 'T', D: 'temp', U: 'C', R: ['-55/125', '999'], L: 1 },
    { I: 3102, T: 'T', D: 'temp', U: 'F', R: ['-67/257', '999'], L: 1 },
    { I: 6107, T: 'A', D: 'motion', R: ['0/1', '-1'], L: 1 },
    { I: 3119, T: 'S', D: 'timestamp', U: 's', R: ['U32', '-1'], L: 1 },
    { I: 3120, T: 'A', D: 'motionActive', R: ['0/1', '-1'], L: 1 },
    { I: 6110, T: 'A', D: 'vibration', R: ['0/1', '-1'], L: 1 },
    { I: 3106, T: 'L', D: 'luminosity', R: ['U32', '-1'], L: 1 },
    { I: 3111, T: 'B', D: 'battery', R: ['0/100', '-1'], L: 2 },
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
  ],
};

const SHWT1_CITD = {
  blk: [
    { I: 1, D: 'sensor_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
    { I: 3101, T: 'T', D: 'extTemp', U: 'C', R: ['-55/125', '999'], L: 1 },
    { I: 3102, T: 'T', D: 'extTemp', U: 'F', R: ['-67/257', '999'], L: 1 },
    { I: 6106, T: 'A', D: 'flood', R: ['0/1', '-1'], L: 1 },
    { I: 3115, T: 'S', D: 'sensorError', R: '0/1', L: 1 },
    { I: 3111, T: 'B', D: 'battery', R: ['0/100', '-1'], L: 2 },
    { I: 9102, T: 'EV', D: 'wakeupEvent', R: ['battery/button/periodic/poweron/sensor/alarm', 'unknown'], L: 2 },
  ],
};

// oxlint-disable-next-line eslint/no-unused-vars
const SHRGBWW01 = {
  blk: [
    { I: 1, D: 'light_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
    { I: 1101, T: 'S', D: 'output', R: '0/1', L: 1 },
    { I: 5105, T: 'S', D: 'red', R: '0/255', L: 1 },
    { I: 5106, T: 'S', D: 'green', R: '0/255', L: 1 },
    { I: 5107, T: 'S', D: 'blue', R: '0/255', L: 1 },
    { I: 5108, T: 'S', D: 'white', R: '0/255', L: 1 },
    { I: 5102, T: 'S', D: 'gain', R: '0/100', L: 1 },
    { I: 5109, T: 'S', D: 'effect', R: '0/3', L: 1 },
    { I: 4101, T: 'P', D: 'power', U: 'W', R: ['0/288', '-1'], L: 1 },
    { I: 4103, T: 'E', D: 'energy', U: 'Wmin', R: ['U32', '-1'], L: 1 },
    { I: 6102, T: 'A', D: 'overpower', R: ['0/1', '-1'], L: 1 },
    { I: 2101, T: 'S', D: 'input', R: '0/1', L: 2 },
    { I: 2102, T: 'EV', D: 'inputEvent', R: ['S/L', ''], L: 2 },
    { I: 2103, T: 'EVC', D: 'inputEventCnt', R: 'U16', L: 2 },
    { I: 9101, T: 'S', D: 'mode', R: 'color/white', L: 2 },
  ],
};

const SHTRV01_CITD = {
  blk: [
    { I: 1, D: 'sensor_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 3101, T: 'T', D: 'temp', U: 'C', R: ['-55/125', '999'], L: 1 },
    { I: 3102, T: 'T', D: 'temp', U: 'F', R: ['-67/257', '999'], L: 1 },
    { I: 3103, T: 'T', D: 'targetTemp', U: 'C', R: ['4/31', '999'], L: 1 },
    { I: 3104, T: 'T', D: 'targetTemp', U: 'F', R: ['39/88', '999'], L: 1 },
    { I: 3115, T: 'S', D: 'sensorError', R: '0/1', L: 2 },
    { I: 3116, T: 'S', D: 'valveError', R: '0/1', L: 2 },
    { I: 3117, T: 'S', D: 'mode', R: '0/5', L: 2 },
    { I: 3118, T: 'S', D: 'status', R: '0/1', L: 2 },
    { I: 3111, T: 'B', D: 'battery', R: ['0/100', '-1'], L: 2 },
    { I: 3121, T: 'S', D: 'valvePos', U: '%', R: ['0/100', '-1'], L: 2 },
    { I: 3122, T: 'S', D: 'boostMinutes', U: '%', R: ['0/1440', '-1'], L: 2 },
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
  ],
};

// oxlint-disable-next-line eslint/no-unused-vars
const SHRGBW2 = {
  blk: [
    { I: 1, D: 'light_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
    { I: 1101, T: 'S', D: 'output', R: '0/1', L: 1 },
    { I: 5105, T: 'S', D: 'red', R: '0/255', L: 1 },
    { I: 5106, T: 'S', D: 'green', R: '0/255', L: 1 },
    { I: 5107, T: 'S', D: 'blue', R: '0/255', L: 1 },
    { I: 5108, T: 'S', D: 'white', R: '0/255', L: 1 },
    { I: 5102, T: 'S', D: 'gain', R: '0/100', L: 1 },
    { I: 5109, T: 'S', D: 'effect', R: '0/3', L: 1 },
    { I: 4101, T: 'P', D: 'power', U: 'W', R: ['0/288', '-1'], L: 1 },
    { I: 4103, T: 'E', D: 'energy', U: 'Wmin', R: ['U32', '-1'], L: 1 },
    { I: 6102, T: 'A', D: 'overpower', R: ['0/1', '-1'], L: 1 },
    { I: 2101, T: 'S', D: 'input', R: '0/1', L: 2 },
    { I: 2102, T: 'EV', D: 'inputEvent', R: ['S/L', ''], L: 2 },
    { I: 2103, T: 'EVC', D: 'inputEventCnt', R: 'U16', L: 2 },
    { I: 9101, T: 'S', D: 'mode', R: 'color/white', L: 2 },
  ],
};

const SHHT1_CITD = {
  blk: [
    { I: 1, D: 'sensor_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
    { I: 3101, T: 'T', D: 'extTemp', U: 'C', R: ['-55/125', '999'], L: 1 },
    { I: 3102, T: 'T', D: 'extTemp', U: 'F', R: ['-67/257', '999'], L: 1 },
    { I: 3103, T: 'H', D: 'humidity', R: ['0/100', '999'], L: 1 },
    { I: 3115, T: 'S', D: 'sensorError', R: '0/1', L: 1 },
    { I: 3111, T: 'B', D: 'battery', R: ['0/100', '-1'], L: 2 },
    { I: 9102, T: 'EV', D: 'wakeupEvent', R: ['battery/button/periodic/poweron/sensor/alarm', 'unknown'], L: 2 },
  ],
};

// oxlint-disable-next-line eslint/no-unused-vars
const SHSM1_CITS = {
  G: [
    [0, 9103, 0],
    [0, 3101, 999],
    [0, 3102, 999],
    [0, 6105, -1],
    [0, 3115, 0],
    [0, 3111, -1],
    [0, 9102, ['unknown']],
  ],
};

const SHSM1_CITD = {
  blk: [
    { I: 1, D: 'sensor_0' },
    { I: 2, D: 'device' },
  ],
  sen: [
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 2 },
    { I: 3101, T: 'T', D: 'extTemp', U: 'C', R: ['-55/125', '999'], L: 1 },
    { I: 3102, T: 'T', D: 'extTemp', U: 'F', R: ['-67/257', '999'], L: 1 },
    { I: 6105, T: 'A', D: 'smoke', R: ['0/1', '-1'], L: 1 },
    { I: 3115, T: 'S', D: 'sensorError', R: '0/1', L: 1 },
    { I: 3111, T: 'B', D: 'battery', R: ['0/100', '-1'], L: 2 },
    { I: 9102, T: 'EV', D: 'wakeupEvent', R: ['battery/button/periodic/poweron/sensor/alarm', 'unknown'], L: 2 },
  ],
};

// oxlint-disable-next-line eslint/no-unused-vars
const SHGS1_CITS = {
  G: [
    [0, 9103, 0],
    [0, 3113, 'normal'],
    [0, 3114, 'not_completed'],
    [0, 6108, 'none'],
    [0, 3107, 0],
    [0, 1105, 'closed'],
  ],
};

// oxlint-disable-next-line eslint/no-unused-vars
const SHGS1_CITD = {
  blk: [
    { I: 1, D: 'sensor_0' },
    { I: 2, D: 'valve_0' },
    { I: 3, D: 'device' },
  ],
  sen: [
    { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 3 },
    { I: 3113, T: 'S', D: 'sensorOp', R: ['warmup/normal/fault', 'unknown'], L: 1 },
    { I: 3114, T: 'S', D: 'selfTest', R: 'not_completed/completed/running/pending', L: 1 },
    { I: 6108, T: 'A', D: 'gas', R: ['none/mild/heavy/test', 'unknown'], L: 1 },
    { I: 3107, T: 'C', D: 'concentration', U: 'ppm', R: ['U16', '-1'], L: 1 },
    { I: 1105, T: 'S', D: 'valve', R: ['closed/opened/not_connected/failure/closing/opening/checking', 'unknown'], L: 2 },
  ],
};
