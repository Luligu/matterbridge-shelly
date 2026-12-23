/**
 * @file src/lnmTypes.ts
 * @description This file contains the Shelly LNM types.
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

import type { ShellyData } from './shellyTypes.js';

/** Default Matterbridge IPv4 multicast group for Shelly LNM. */
export const LNM_MULTICAST_ADDRESS = '239.255.82.83';

/** Default Matterbridge UDP multicast port for Shelly LNM. */
export const LNM_MULTICAST_PORT = 8685;

/** Shelly LNM datagram payload types. */
export enum LnmPayloadType {
  /** Status and event JSON notification. */
  StatusEvent = 1,
  /** Fire-and-forget JSON-RPC call. */
  RpcCall = 2,
}

/** LNM transmit configuration. */
export interface LnmTxConfig {
  enable: boolean;
  components: string[];
}

/** LNM receive configuration. */
export interface LnmRxConfig {
  enable: boolean;
}

/** LNM component configuration returned by `LNM.GetConfig`. */
export interface LnmConfig {
  id: number;
  addr: string;
  rpc_enable: boolean;
  tx: LnmTxConfig;
  rx: LnmRxConfig;
}

/** Partial LNM configuration accepted by `LNM.SetConfig`. */
export interface LnmSetConfig {
  addr?: string;
  rpc_enable?: boolean;
  tx?: Partial<LnmTxConfig>;
  rx?: Partial<LnmRxConfig>;
}

/** Multicast address configuration for `LNM.Create`. */
export interface LnmCreateConfig {
  addr?: string;
}

/** Response returned by `LNM.SetConfig`. */
export interface LnmSetConfigResult {
  restart_required: boolean;
}

/** LNM messaging statistics. */
export interface LnmStats {
  tx_msgs: number;
  rx_msgs: number;
  since: number;
}

/** LNM component status returned by `LNM.GetStatus`. */
export interface LnmStatus {
  id: number;
  stats: LnmStats;
}

/** Response returned by `LNM.Create` and `LNM.Call`. */
export interface LnmIdResult {
  id: number;
}

/** Response returned by `LNM.Delete`. */
export type LnmDeleteResult = Record<string, never>;

/** Stateless event entry inside an LNM datagram payload. */
export interface LnmEvent extends ShellyData {
  component: string;
  id: number;
  event: string;
  ts: number;
}

/** Decoded JSON payload of an LNM status/event datagram (payload type 1). */
export interface LnmPayload {
  device: string;
  ts: number;
  status?: Record<string, ShellyData>;
  events?: LnmEvent[];
}

/** Decoded JSON payload of an LNM RPC call datagram (payload type 2). */
export interface LnmCallPayload {
  src: string;
  method: string;
  params?: ShellyData;
}

/** Events emitted by {@link LnmServer}. */
export interface LnmServerEvents {
  started: [];
  stopped: [];
  error: [error: Error];
  lnmupdate: [shellyId: string, status: Record<string, ShellyData>, timestamp: number];
  lnmevent: [shellyId: string, events: LnmEvent[], timestamp: number];
  lnmcall: [src: string, method: string, params?: ShellyData];
}
