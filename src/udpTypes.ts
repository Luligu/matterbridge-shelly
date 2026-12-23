/**
 * @file src/udpTypes.ts
 * @description This file contains the Shelly UDP RPC types.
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

import type { AuthParams } from './auth.js';
import type { ShellyData } from './shellyTypes.js';

/** Default UDP RPC port for Shelly devices. */
export const UDP_RPC_PORT = 8585;

/** RPC notification, response, or error frame received from a Shelly device over UDP. */
export interface UdpMessage {
  /** Request ID present on RPC responses and errors. */
  id?: number;
  /** Shelly device ID that sent the frame. */
  src: string;
  /** Destination identifier or wildcard. */
  dst: string;
  /** Notification method, such as `NotifyStatus` or `NotifyEvent`. */
  method?: string;
  /** Notification parameters. */
  params?: ShellyData;
  /** Successful RPC response payload. */
  result?: ShellyData;
  /** Failed RPC response payload. */
  error?: {
    /** Shelly RPC error code. */
    code: number;
    /** Human-readable error or serialized authentication challenge. */
    message: string;
  };
}

/** RPC request frame sent to a Shelly device over UDP. */
export interface UdpRequestFrame {
  /** Request ID assigned by the server when omitted. */
  id?: number;
  /** Source identifier used to address the response. */
  src: string;
  /** Shelly RPC method to invoke. */
  method: string;
  /** Parameters passed to the RPC method. */
  params: ShellyData;
  /** Digest authentication data included after an authentication challenge. */
  auth?: AuthParams;
}

/** Digest authentication challenge returned by a password-protected Shelly device. */
export interface UdpAuthChallenge {
  /** Server-generated nonce. */
  nonce: number | string;
  /** Authentication realm, normally the Shelly device ID. */
  realm: string;
  /** Optional nonce count used by legacy firmware. */
  nc?: number;
}

/** RPC request retained while awaiting a response or authentication challenge. */
export interface PendingRequest {
  /** Original RPC request frame. */
  request: UdpRequestFrame;
  /** Destination IPv4 address. */
  address: string;
  /** Destination UDP port. */
  port: number;
  /** Optional password used to answer an authentication challenge. */
  password?: string;
}

/** Events emitted by {@link UdpServer}. */
export interface UdpServerEvents {
  /** Emitted when the UDP listener is ready. */
  started: [];
  /** Emitted when the UDP server is stopped. */
  stopped: [];
  /** Emitted when the UDP listener encounters an error. */
  error: [Error];
  /** Emitted for a successful client-initiated RPC response. */
  udpresponse: [shellyId: string, result: ShellyData];
  /** Emitted for `NotifyStatus` and `NotifyFullStatus` notifications. */
  udpupdate: [shellyId: string, params: ShellyData];
  /** Emitted for `NotifyEvent` notifications. */
  udpevent: [shellyId: string, params: ShellyData];
}

/** Shelly `Sys.rpc_udp` configuration returned by `Sys.GetConfig`. */
export interface UdpRpcConfig {
  dst_addr: string | null;
  listen_port: number | null;
}

/** Partial Shelly `Sys.rpc_udp` configuration accepted by `Sys.SetConfig`. */
export interface UdpSetRpcConfig {
  dst_addr?: string | null;
  listen_port?: number | null;
}

/** Response returned by `Sys.SetConfig`. */
export interface UdpSetConfigResult {
  restart_required: boolean;
}
