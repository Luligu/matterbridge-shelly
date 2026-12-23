/**
 * @file src/lnmServer.ts
 * @description This file contains the class LnmServer.
 * @author Luca Liguori
 * @created 2026-12-01
 * @version 1.0.0
 * @license Apache-2.0
 *
 * Copyright 2026 Luca Liguori.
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

/*
 * Shelly LNM 12-byte little-endian binary header:
 *
 * | Offset | Size     | Value             | Meaning                                                     |
 * | ------ | -------- | ----------------- | ----------------------------------------------------------- |
 * | 0..1   | 2 bytes  | 0x53, 0x4c ("SL") | Magic bytes (Shelly LNM)                                    |
 * | 2      | 1 byte   | 0                 | Protocol version (0)                                        |
 * | 3      | 1 byte   | 1 or 2            | Payload type (1 = status/event JSON, 2 = RPC call JSON)     |
 * | 4..5   | uint16le | payloadLength     | Length in bytes of the UTF-8 JSON payload starting at 12    |
 * | 6..7   | uint16le | metaLength        | Length in bytes of optional trailing metadata after payload |
 * | 8..11  | 4 bytes  | reserved          | Reserved                                                    |
 */

import EventEmitter from 'node:events';

import { Multicast } from 'matterbridge/dgram';
import { AnsiLogger, debugStringify, LogLevel, TimestampFormat } from 'matterbridge/logger';
import { getErrorMessage } from 'matterbridge/utils';

import {
  LNM_MULTICAST_ADDRESS,
  LNM_MULTICAST_PORT,
  type LnmCallPayload,
  type LnmConfig,
  type LnmCreateConfig,
  type LnmDeleteResult,
  type LnmEvent,
  type LnmIdResult,
  type LnmPayload,
  LnmPayloadType,
  type LnmServerEvents,
  type LnmSetConfig,
  type LnmSetConfigResult,
  type LnmStatus,
} from './lnmTypes.js';
import type { Shelly } from './shelly.js';
import { shellyFetch } from './shellyFetch.js';
import type { ShellyData } from './shellyTypes.js';
import { normalizeId } from './shellyUtils.js';

function isShellyData(value: unknown): value is ShellyData {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (item: unknown) => item === null || item === undefined || typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean' || typeof item === 'object',
    )
  );
}

function isLnmStatusMap(value: unknown): value is Record<string, ShellyData> {
  return isShellyData(value) && Object.values(value).every(isShellyData);
}

function isLnmEvent(value: unknown): value is LnmEvent {
  return (
    isShellyData(value) &&
    typeof value.component === 'string' &&
    value.component.length > 0 &&
    typeof value.id === 'number' &&
    typeof value.event === 'string' &&
    value.event.length > 0 &&
    typeof value.ts === 'number' &&
    Number.isFinite(value.ts)
  );
}

function isLnmEventArray(value: unknown): value is LnmEvent[] {
  return Array.isArray(value) && value.every(isLnmEvent);
}

function isLnmPayload(value: unknown): value is LnmPayload {
  return (
    isShellyData(value) &&
    typeof value.device === 'string' &&
    value.device.length > 0 &&
    typeof value.ts === 'number' &&
    Number.isFinite(value.ts) &&
    (value.status === undefined || isLnmStatusMap(value.status)) &&
    (value.events === undefined || isLnmEventArray(value.events))
  );
}

function isLnmCallPayload(value: unknown): value is LnmCallPayload {
  return (
    isShellyData(value) &&
    typeof value.src === 'string' &&
    value.src.length > 0 &&
    typeof value.method === 'string' &&
    value.method.length > 0 &&
    (value.params === undefined || isShellyData(value.params))
  );
}

function isLnmConfig(value: unknown): value is LnmConfig {
  return (
    isShellyData(value) &&
    typeof value.id === 'number' &&
    typeof value.addr === 'string' &&
    typeof value.rpc_enable === 'boolean' &&
    isShellyData(value.tx) &&
    typeof value.tx.enable === 'boolean' &&
    Array.isArray(value.tx.components) &&
    value.tx.components.every((component: unknown) => typeof component === 'string') &&
    isShellyData(value.rx) &&
    typeof value.rx.enable === 'boolean'
  );
}

function isLnmStatus(value: unknown): value is LnmStatus {
  return (
    isShellyData(value) &&
    typeof value.id === 'number' &&
    isShellyData(value.stats) &&
    typeof value.stats.tx_msgs === 'number' &&
    typeof value.stats.rx_msgs === 'number' &&
    typeof value.stats.since === 'number'
  );
}

function isLnmSetConfigResult(value: unknown): value is LnmSetConfigResult {
  return isShellyData(value) && typeof value.restart_required === 'boolean';
}

function isLnmIdResult(value: unknown): value is LnmIdResult {
  return isShellyData(value) && typeof value.id === 'number';
}

/**
 * Receives Shelly Local Network Messaging status, event and RPC call datagrams, and sends multicast RPC calls.
 *
 * Configure a device's LNM instance with the same multicast address and port and enable
 * TX for the desired components. LNM is a preview protocol; this class supports version 0
 * and receives payload types 1 (status and events) and 2 (RPC calls). Use
 * {@link LnmServer.sendCall} to send a payload type 2 RPC call to the multicast group.
 *
 * @see https://shelly-api-docs.shelly.cloud/gen2/DynamicComponents/LNM/
 */
export class LnmServer extends EventEmitter<LnmServerEvents> {
  /** Logger used by the LNM server. */
  public readonly log: AnsiLogger;
  private multicast: Multicast | undefined;
  private filter: string[] = [];
  #isListening = false;
  #isStopping = false;

  /**
   * Creates an LNM multicast listener.
   *
   * @param {string} address - IPv4 multicast group, defaulting to 239.255.82.83.
   * @param {number} port - Multicast port, defaulting to 8685.
   * @param {LogLevel} logLevel - Logger level.
   * @param {string} [interfaceName] - Network interface on which to join the group.
   */
  constructor(
    private readonly address: string = LNM_MULTICAST_ADDRESS,
    private readonly port: number = LNM_MULTICAST_PORT,
    logLevel: LogLevel = LogLevel.INFO,
    private readonly interfaceName?: string,
  ) {
    super();
    this.log = new AnsiLogger({ logName: 'ShellyLnmServer', logTimestampFormat: TimestampFormat.TIME_MILLIS, logLevel });
  }

  /**
   * Whether the multicast listener is ready.
   *
   * @returns {boolean} True if the multicast group was joined.
   */
  get isListening(): boolean {
    return this.#isListening;
  }

  /**
   * Whether the multicast listener is stopping.
   *
   * @returns {boolean} True while the server is stopping.
   */
  get isStopping(): boolean {
    return this.#isStopping;
  }

  /**
   * Sets raw Shelly device IDs to forward; an empty array accepts all devices.
   *
   * @param {string[]} filter - Sender device IDs.
   */
  setFilter(filter: string[]): void {
    this.filter = [...filter];
    this.log.info(`LNM server filter set to: ${this.filter.length ? this.filter.join(', ') : 'none'}`);
  }

  /** Starts the LNM multicast listener. */
  start(): void {
    if (this.multicast) {
      this.log.debug('LNM server is already started');
      return;
    }

    this.log.info(`Starting LNM server on ${this.address}:${this.port}...`);
    const multicast = new Multicast('ShellyLnmServer', this.address, this.port, 'udp4', true, this.interfaceName, '0.0.0.0');
    this.multicast = multicast;
    this.#isStopping = false;

    multicast.on('message', (data, remoteInfo) => {
      if (this.#isStopping) return;
      let payloadType: LnmPayloadType;
      let payload: unknown;
      try {
        const rawType = data[3];
        if (data.length < 12 || data[0] !== 0x53 || data[1] !== 0x4c || data[2] !== 0 || (rawType !== 1 && rawType !== 2)) {
          throw new Error('Invalid or unsupported LNM header');
        }
        payloadType = rawType === 1 ? LnmPayloadType.StatusEvent : LnmPayloadType.RpcCall;
        const payloadLength = data.readUInt16LE(4);
        const metaLength = data.readUInt16LE(6);
        if (data.length !== 12 + payloadLength + metaLength) throw new Error('Invalid LNM datagram length');
        payload = JSON.parse(data.subarray(12, 12 + payloadLength).toString('utf8')) as unknown;
      } catch (error) {
        this.log.error(`Invalid LNM datagram from ${remoteInfo.address}:${remoteInfo.port}: ${getErrorMessage(error)}`);
        return;
      }

      if (payloadType === LnmPayloadType.RpcCall) {
        if (!isLnmCallPayload(payload)) {
          this.log.error(`Invalid LNM call payload from ${remoteInfo.address}:${remoteInfo.port}`);
          return;
        }
        if (this.filter.length && !this.filter.includes(payload.src)) {
          this.log.debug(`Filtered LNM call from ${payload.src}`);
          return;
        }
        this.log.debug(`Received LNM call from ${payload.src} at ${remoteInfo.address}:${remoteInfo.port}: ${debugStringify(payload)}`);
        this.emit('lnmcall', payload.src, payload.method, payload.params);
        return;
      }

      if (!isLnmPayload(payload)) {
        this.log.error(`Invalid LNM payload from ${remoteInfo.address}:${remoteInfo.port}`);
        return;
      }
      if (this.filter.length && !this.filter.includes(payload.device)) {
        this.log.debug(`Filtered LNM message from ${payload.device}`);
        return;
      }

      this.log.debug(`Received LNM message from ${payload.device} at ${remoteInfo.address}:${remoteInfo.port}: ${debugStringify(payload)}`);
      const shellyId = normalizeId(payload.device).id;
      if (payload.status !== undefined) this.emit('lnmupdate', shellyId, payload.status, payload.ts);
      if (payload.events !== undefined) this.emit('lnmevent', shellyId, payload.events, payload.ts);
    });

    multicast.on('ready', () => {
      if (this.multicast !== multicast || this.#isStopping) return;
      if (multicast.joinedInterfacesAddress.length === 0) {
        this.#isListening = false;
        const error = new Error(`Unable to join LNM multicast group ${this.address}`);
        this.log.error(error.message);
        this.emit('error', error);
        return;
      }
      this.#isListening = true;
      this.log.info(`LNM server listening on ${this.address}:${this.port}`);
      this.emit('started');
    });

    multicast.on('error', (error) => {
      this.#isListening = false;
      this.log.error(`LNM server error: ${getErrorMessage(error)}`);
      this.emit('error', error);
    });

    multicast.on('close', () => {
      if (this.multicast === multicast) {
        this.multicast = undefined;
        this.#isListening = false;
        this.#isStopping = false;
      }
    });

    multicast.start();
  }

  /** Stops the LNM multicast listener. */
  stop(): void {
    if (!this.multicast || this.#isStopping) return;
    this.log.info('Stopping LNM server...');
    this.#isStopping = true;
    this.multicast.stop();
    this.#isListening = false;
    this.emit('stopped');
  }

  /**
   * Sends a fire-and-forget RPC notification directly to the LNM multicast group.
   *
   * @param {string} method - The RPC method name to invoke on remote devices.
   * @param {ShellyData} [params] - Optional parameters for the RPC method (default: `{}`).
   * @param {string} [src] - Sender identifier included in the payload (default: `'Matterbridge'`).
   * @returns {boolean} True if the datagram was queued for transmission, false if the server is not listening.
   */
  sendCall(method: string, params: ShellyData = {}, src = 'Matterbridge'): boolean {
    if (!this.multicast || !this.#isListening) {
      this.log.error('LNM server is not listening');
      return false;
    }

    const body = Buffer.from(JSON.stringify({ src, method, params }), 'utf8');
    const header = Buffer.alloc(12);
    header[0] = 0x53;
    header[1] = 0x4c;
    header[2] = 0;
    header[3] = LnmPayloadType.RpcCall;
    header.writeUInt16LE(body.length, 4);
    header.writeUInt16LE(0, 6);
    const frame = Buffer.concat([header, body]);
    const targetPort = this.port || this.multicast.socket.address().port;
    this.multicast.send(frame, this.address, targetPort);
    return true;
  }

  /**
   * Fetches the configuration of an LNM component via `LNM.GetConfig`.
   *
   * @param {Shelly} shelly - The Shelly manager instance.
   * @param {string} host - The device IP address or hostname.
   * @param {number} [port] - The device HTTP port (default: 80).
   * @param {number} [id] - The LNM component ID (default: 200).
   * @returns {Promise<LnmConfig | null>} The LNM configuration, or null on error.
   */
  async GetConfig(shelly: Shelly, host: string, port = 80, id = 200): Promise<LnmConfig | null> {
    const result = await shellyFetch(shelly, this.log, host, port, 'LNM.GetConfig', { id });
    return isLnmConfig(result) ? result : null;
  }

  /**
   * Updates the configuration of an LNM component via `LNM.SetConfig`.
   *
   * @param {Shelly} shelly - The Shelly manager instance.
   * @param {string} host - The device IP address or hostname.
   * @param {number} [port] - The device HTTP port (default: 80).
   * @param {number} id - The LNM component ID.
   * @param {LnmSetConfig} config - The partial configuration to apply.
   * @returns {Promise<LnmSetConfigResult | null>} Whether a restart is required, or null on error.
   */
  async SetConfig(shelly: Shelly, host: string, port = 80, id: number, config: LnmSetConfig): Promise<LnmSetConfigResult | null> {
    const result = await shellyFetch(shelly, this.log, host, port, 'LNM.SetConfig', { id, config });
    return isLnmSetConfigResult(result) ? result : null;
  }

  /**
   * Fetches the status and counters of an LNM component via `LNM.GetStatus`.
   *
   * @param {Shelly} shelly - The Shelly manager instance.
   * @param {string} host - The device IP address or hostname.
   * @param {number} [port] - The device HTTP port (default: 80).
   * @param {number} [id] - The LNM component ID (default: 200).
   * @returns {Promise<LnmStatus | null>} The LNM status, or null on error.
   */
  async GetStatus(shelly: Shelly, host: string, port = 80, id = 200): Promise<LnmStatus | null> {
    const result = await shellyFetch(shelly, this.log, host, port, 'LNM.GetStatus', { id });
    return isLnmStatus(result) ? result : null;
  }

  /**
   * Creates a new LNM component via `LNM.Create`.
   *
   * @param {Shelly} shelly - The Shelly manager instance.
   * @param {string} host - The device IP address or hostname.
   * @param {number} [port] - The device HTTP port (default: 80).
   * @param {LnmCreateConfig} [config] - Multicast address for the new component (`addr` defaults to `${this.address}:${this.port}`).
   * @param {number} [id] - Optional component ID in range 200..299.
   * @returns {Promise<LnmIdResult | null>} The created component ID, or null on error.
   *
   * @remarks
   * Apply `rpc_enable`, `tx`, and `rx` via {@link LnmServer.SetConfig} after creating the component.
   */
  async Create(shelly: Shelly, host: string, port = 80, config: LnmCreateConfig = {}, id?: number): Promise<LnmIdResult | null> {
    const createConfig = { addr: config.addr ?? `${this.address}:${this.port}` };
    const result = await shellyFetch(shelly, this.log, host, port, 'LNM.Create', id === undefined ? { config: createConfig } : { id, config: createConfig });
    return isLnmIdResult(result) ? result : null;
  }

  /**
   * Deletes an existing LNM component via `LNM.Delete`.
   *
   * @param {Shelly} shelly - The Shelly manager instance.
   * @param {string} host - The device IP address or hostname.
   * @param {number} [port] - The device HTTP port (default: 80).
   * @param {number} id - The LNM component ID to delete.
   * @returns {Promise<LnmDeleteResult | null>} An empty object on success, or null on error.
   *
   * @remarks
   * On Gen4 firmware `2.2.0`, deleting an actively transmitting LNM instance can persist the deletion
   * but crash and reboot the device (`reset_reason: 4`) before the HTTP response completes.
   * Disable `tx.enable` and `rx.enable` via {@link LnmServer.SetConfig} before calling `Delete`.
   */
  async Delete(shelly: Shelly, host: string, port = 80, id: number): Promise<LnmDeleteResult | null> {
    const result = await shellyFetch(shelly, this.log, host, port, 'LNM.Delete', { id });
    return isShellyData(result) && Object.keys(result).length === 0 ? {} : null;
  }

  /**
   * Sends a fire-and-forget RPC notification to the multicast group via `LNM.Call`.
   *
   * @param {Shelly} shelly - The Shelly manager instance.
   * @param {string} host - The device IP address or hostname.
   * @param {number} [port] - The device HTTP port (default: 80).
   * @param {number} id - The LNM component ID.
   * @param {string} method - The RPC method name to invoke on remote devices.
   * @param {ShellyData} [params] - Optional parameters for the RPC method.
   * @returns {Promise<LnmIdResult | null>} The LNM component ID that sent the notification, or null on error.
   */
  async Call(shelly: Shelly, host: string, port = 80, id: number, method: string, params?: ShellyData): Promise<LnmIdResult | null> {
    const result = await shellyFetch(shelly, this.log, host, port, 'LNM.Call', params === undefined ? { id, method } : { id, method, params });
    return isLnmIdResult(result) ? result : null;
  }
}
