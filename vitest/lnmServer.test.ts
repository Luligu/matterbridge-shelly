/**
 * @file vitest/lnmServer.test.ts
 * @description This file contains the tests for the LnmServer class.
 * @author Luca Liguori
 */

import { createSocket, type RemoteInfo, type Socket } from 'node:dgram';

import type { Multicast } from 'matterbridge/dgram';
import { setupTest } from 'matterbridge/test-utils/vitest';

import { LnmServer } from '../src/lnmServer.js';
import { LNM_MULTICAST_ADDRESS, LNM_MULTICAST_PORT, LnmPayloadType } from '../src/lnmTypes.js';
import type { Shelly } from '../src/shelly.js';
import { shellyFetch } from '../src/shellyFetch.js';

vi.mock('../src/shellyFetch.js', { spy: true });

await setupTest('LnmServer', false);

interface LnmServerInternals {
  multicast?: Multicast;
}

function frame(payload: unknown, meta = Buffer.alloc(0), payloadType: number = LnmPayloadType.StatusEvent): Buffer {
  const body = Buffer.from(JSON.stringify(payload));
  const header = Buffer.alloc(12);
  header.write('SL');
  header[3] = payloadType;
  header.writeUInt16LE(body.length, 4);
  header.writeUInt16LE(meta.length, 6);
  return Buffer.concat([header, body, meta]);
}

function listener(server: LnmServer): Multicast {
  const multicast = (server as unknown as LnmServerInternals).multicast;
  if (!multicast) throw new Error('LNM server is not started');
  return multicast;
}

async function start(server: LnmServer): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.once('started', resolve);
    server.once('error', reject);
    server.start();
  });
}

async function stop(server: LnmServer): Promise<void> {
  await new Promise<void>((resolve) => {
    listener(server).once('close', resolve);
    server.stop();
  });
}

const remote: RemoteInfo = { address: '127.0.0.1', port: 1234, family: 'IPv4', size: 0 };

describe('LnmServer', () => {
  let server: LnmServer;
  let sender: Socket | undefined;

  beforeEach(() => {
    server = new LnmServer(LNM_MULTICAST_ADDRESS, 0);
  });

  afterEach(async () => {
    if ((server as unknown as LnmServerInternals).multicast) await stop(server);
    if (sender) {
      sender.close();
      sender = undefined;
    }
  });

  test('should receive a multicast status and event datagram', async () => {
    const update = vi.fn();
    const event = vi.fn();
    server.on('lnmupdate', update);
    server.on('lnmevent', event);
    await start(server);
    expect(server.isListening).toBe(true);

    // The listener joins the multicast group on loopback as well as external interfaces: send from loopback
    sender = createSocket('udp4');
    await new Promise<void>((resolve) => sender?.bind(0, '127.0.0.1', resolve));
    sender.setMulticastInterface('127.0.0.1');
    sender.setMulticastLoopback(true);
    const status = { 'switch:0': { id: 0, output: true } };
    const events = [{ component: 'input:0', id: 0, event: 'single_push', ts: 42 }];
    const message = frame({ device: 'shelly1-aabbccddeeff', ts: 42, status, events }, Buffer.from([1, 2]));
    await new Promise<void>((resolve, reject) => {
      sender?.send(message, listener(server).socket.address().port, LNM_MULTICAST_ADDRESS, (error) => (error ? reject(error) : resolve()));
    });

    await vi.waitFor(() => expect(update).toHaveBeenCalledWith('shelly1-AABBCCDDEEFF', status, 42));
    expect(event).toHaveBeenCalledWith('shelly1-AABBCCDDEEFF', events, 42);
    expect(server.isStopping).toBe(false);
    const closed = new Promise<void>((resolve) => listener(server).once('close', resolve));
    server.stop();
    expect(server.isStopping).toBe(true);
    expect(server.isListening).toBe(false);
    await closed;
    expect(server.isStopping).toBe(false);
  });

  test('should filter by raw device ID and accept all devices when cleared', async () => {
    await start(server);
    const update = vi.fn();
    const event = vi.fn();
    server.on('lnmupdate', update);
    server.on('lnmevent', event);
    const accepted = 'shelly1-aabbccddeeff';
    const filter = [accepted];
    server.setFilter(filter);
    filter.length = 0;
    listener(server).emit('message', frame({ device: 'other', ts: 1, status: {} }), remote);
    const status = { 'switch:0': { output: true } };
    const events = [{ component: 'input:0', id: 0, event: 'single_push', ts: 1 }];
    listener(server).emit('message', frame({ device: accepted, ts: 1, status, events }, Buffer.from([1, 2])), remote);
    expect(update).toHaveBeenCalledWith('shelly1-AABBCCDDEEFF', status, 1);
    expect(event).toHaveBeenCalledWith('shelly1-AABBCCDDEEFF', events, 1);
    server.setFilter([]);
    listener(server).emit('message', frame({ device: 'other', ts: 2, status: {} }), remote);
    expect(update).toHaveBeenCalledTimes(2);
    listener(server).emit('message', frame({ device: 'other', ts: 3, events: [events[0]] }), remote);
    expect(event).toHaveBeenCalledTimes(2);
  });

  test('should reject malformed and unsupported datagrams without emitting updates', async () => {
    await start(server);
    const update = vi.fn();
    const event = vi.fn();
    const logError = vi.spyOn(server.log, 'error');
    server.on('lnmupdate', update);
    server.on('lnmevent', event);
    const valid = frame({ device: 'shelly1-aabbccddeeff', ts: 1, status: {} });
    const wrongVersion = Buffer.from(valid);
    wrongVersion[2] = 1;
    const wrongType = Buffer.from(valid);
    wrongType[3] = 3;
    const badJson = frame('test');
    badJson[12] = 0xff;
    const badMagic = Buffer.alloc(12);
    badMagic[0] = 0x53;
    const messages = [
      Buffer.alloc(0),
      Buffer.alloc(12),
      badMagic,
      wrongVersion,
      wrongType,
      valid.subarray(0, valid.length - 1),
      Buffer.concat([valid, Buffer.from([0])]),
      badJson,
      frame(null),
      frame({ device: 42, ts: 1, status: {} }),
      frame({ device: 'test', ts: 1, status: [] }),
      frame({ device: 'test', ts: 1, status: { 'switch:0': 123 } }),
      frame({ device: 'test', ts: 1, events: [null] }),
      frame({ device: 'test', ts: 1, events: [{ id: 0 }] }),
    ];
    for (const message of messages) listener(server).emit('message', message, remote);
    expect(logError).toHaveBeenCalledTimes(messages.length);
    expect(update).not.toHaveBeenCalled();
    expect(event).not.toHaveBeenCalled();
  });

  test('should ignore repeated start and stop calls', async () => {
    const started = vi.fn();
    const stopped = vi.fn();
    server.on('started', started);
    server.on('stopped', stopped);
    await start(server);
    server.start();
    const closed = new Promise<void>((resolve) => listener(server).once('close', resolve));
    server.stop();
    server.stop();
    await closed;
    expect(started).toHaveBeenCalledOnce();
    expect(stopped).toHaveBeenCalledOnce();
  });

  test('should report an error when no interface joined the multicast group', async () => {
    await start(server);
    const error = vi.fn();
    server.on('error', error);
    const multicast = listener(server);
    const joined = multicast.joinedInterfacesAddress;
    multicast.joinedInterfacesAddress = [];
    multicast.emit('ready', { address: '0.0.0.0', family: 'IPv4', port: 0 });
    multicast.joinedInterfacesAddress = joined;
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ message: 'Unable to join LNM multicast group 239.255.82.83' }));
    expect(server.isListening).toBe(false);
  });

  test('should forward multicast errors and ignore events while stopping or stopped', async () => {
    server.stop();
    await start(server);
    const error = vi.fn();
    const started = vi.fn();
    const update = vi.fn();
    server.on('error', error);
    server.on('started', started);
    server.on('lnmupdate', update);

    const multicast = listener(server);
    const socketError = new Error('socket failure');
    multicast.emit('error', socketError);
    expect(error).toHaveBeenCalledWith(socketError);
    expect(server.isListening).toBe(false);

    const closed = new Promise<void>((resolve) => multicast.once('close', resolve));
    server.stop();
    multicast.emit('message', frame({ device: 'shelly1-aabbccddeeff', ts: 1, status: {} }), remote);
    multicast.emit('ready', { address: '0.0.0.0', family: 'IPv4', port: 0 });
    expect(update).not.toHaveBeenCalled();
    expect(started).not.toHaveBeenCalled();

    await closed;
    multicast.emit('close');
  });

  test('should send and receive LNM RPC call datagrams (payload type 2)', async () => {
    expect(server.sendCall('Shelly.Reboot')).toBe(false);

    await start(server);
    // Send RPC calls over loopback so the test does not depend on external-interface multicast routing
    listener(server).socket.setMulticastInterface('127.0.0.1');
    const call = vi.fn();
    server.on('lnmcall', call);

    expect(server.sendCall('Shelly.Reboot')).toBe(true);
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('Matterbridge', 'Shelly.Reboot', {}));

    expect(server.sendCall('Switch.Set', { id: 0, on: true }, 'custom-src')).toBe(true);
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('custom-src', 'Switch.Set', { id: 0, on: true }));

    server.setFilter(['custom-src']);
    listener(server).emit('message', frame({ src: 'other-src', method: 'Shelly.Reboot' }, Buffer.alloc(0), LnmPayloadType.RpcCall), remote);
    expect(call).toHaveBeenCalledTimes(2);
    listener(server).emit('message', frame({ src: 'custom-src', method: 'Sys.GetStatus' }, Buffer.alloc(0), LnmPayloadType.RpcCall), remote);
    expect(call).toHaveBeenCalledWith('custom-src', 'Sys.GetStatus', undefined);

    const logError = vi.spyOn(server.log, 'error');
    logError.mockClear();
    listener(server).emit('message', frame({ src: '', method: 'Shelly.Reboot' }, Buffer.alloc(0), LnmPayloadType.RpcCall), remote);
    listener(server).emit('message', frame({ src: 'custom-src', method: 42 }, Buffer.alloc(0), LnmPayloadType.RpcCall), remote);
    listener(server).emit('message', frame({ src: 'custom-src', method: 'Sys.GetStatus', params: [] }, Buffer.alloc(0), LnmPayloadType.RpcCall), remote);
    expect(logError).toHaveBeenCalledTimes(3);
  });

  test('should invoke typed LNM RPC methods via shellyFetch', async () => {
    const shelly = {} as Shelly;
    const fetchSpy = vi.mocked(shellyFetch);
    try {
      const config = { id: 200, addr: '239.255.0.1:3333', rpc_enable: true, tx: { enable: true, components: ['switch:0'] }, rx: { enable: true } };
      fetchSpy.mockResolvedValueOnce(config);
      expect(await server.GetConfig(shelly, '192.168.70.3')).toEqual(config);
      expect(fetchSpy).toHaveBeenLastCalledWith(shelly, server.log, '192.168.70.3', 80, 'LNM.GetConfig', { id: 200 });

      fetchSpy.mockResolvedValueOnce({ restart_required: false });
      expect(await server.SetConfig(shelly, '192.168.70.3', undefined, 200, { tx: { enable: true, components: ['switch:0'] } })).toEqual({ restart_required: false });
      expect(fetchSpy).toHaveBeenLastCalledWith(shelly, server.log, '192.168.70.3', 80, 'LNM.SetConfig', {
        id: 200,
        config: { tx: { enable: true, components: ['switch:0'] } },
      });

      const status = { id: 200, stats: { tx_msgs: 10, rx_msgs: 20, since: 1774350141 } };
      fetchSpy.mockResolvedValueOnce(status);
      expect(await server.GetStatus(shelly, '192.168.70.3', 80, 200)).toEqual(status);
      expect(fetchSpy).toHaveBeenLastCalledWith(shelly, server.log, '192.168.70.3', 80, 'LNM.GetStatus', { id: 200 });

      fetchSpy.mockResolvedValueOnce({ id: 201 });
      expect(await server.Create(shelly, '192.168.70.3', 80, { addr: '239.255.0.1:3333' })).toEqual({ id: 201 });
      expect(fetchSpy).toHaveBeenLastCalledWith(shelly, server.log, '192.168.70.3', 80, 'LNM.Create', { config: { addr: '239.255.0.1:3333' } });

      const createConfig = { addr: '239.255.0.1:3333', rpc_enable: true, tx: { enable: true }, rx: { enable: true } };
      fetchSpy.mockResolvedValueOnce({ id: 202 });
      expect(await server.Create(shelly, '192.168.70.3', 443, createConfig, 202)).toEqual({ id: 202 });
      expect(fetchSpy).toHaveBeenLastCalledWith(shelly, server.log, '192.168.70.3', 443, 'LNM.Create', { id: 202, config: { addr: '239.255.0.1:3333' } });

      const defaultServer = new LnmServer();
      expect(LNM_MULTICAST_ADDRESS).toBe('239.255.82.83');
      expect(LNM_MULTICAST_PORT).toBe(8685);
      fetchSpy.mockResolvedValueOnce({ id: 200 });
      expect(await defaultServer.Create(shelly, '192.168.68.58')).toEqual({ id: 200 });
      expect(fetchSpy).toHaveBeenLastCalledWith(shelly, defaultServer.log, '192.168.68.58', 80, 'LNM.Create', { config: { addr: '239.255.82.83:8685' } });

      fetchSpy.mockResolvedValueOnce({});
      expect(await server.Delete(shelly, '192.168.70.3', undefined, 201)).toEqual({});
      expect(fetchSpy).toHaveBeenLastCalledWith(shelly, server.log, '192.168.70.3', 80, 'LNM.Delete', { id: 201 });

      fetchSpy.mockResolvedValueOnce({ id: 200 });
      expect(await server.Call(shelly, '192.168.70.3', 80, 200, 'Switch.Set', { id: 0, on: true })).toEqual({ id: 200 });
      expect(fetchSpy).toHaveBeenLastCalledWith(shelly, server.log, '192.168.70.3', 80, 'LNM.Call', { id: 200, method: 'Switch.Set', params: { id: 0, on: true } });

      fetchSpy.mockResolvedValueOnce({ id: 200 });
      expect(await server.Call(shelly, '192.168.70.3', undefined, 200, 'Shelly.Reboot')).toEqual({ id: 200 });
      expect(fetchSpy).toHaveBeenLastCalledWith(shelly, server.log, '192.168.70.3', 80, 'LNM.Call', { id: 200, method: 'Shelly.Reboot' });

      // Invalid / null responses return null
      fetchSpy.mockResolvedValueOnce({ bad: true });
      expect(await server.GetConfig(shelly, '192.168.70.3')).toBeNull();
      fetchSpy.mockResolvedValueOnce(null);
      expect(await server.SetConfig(shelly, '192.168.70.3', 80, 200, {})).toBeNull();
      fetchSpy.mockResolvedValueOnce({ id: 200 });
      expect(await server.GetStatus(shelly, '192.168.70.3')).toBeNull();
      fetchSpy.mockResolvedValueOnce({});
      expect(await server.Create(shelly, '192.168.70.3', 80, { addr: '239.255.0.1:3333' })).toBeNull();
      fetchSpy.mockResolvedValueOnce({ unexpected: 1 });
      expect(await server.Delete(shelly, '192.168.70.3', 80, 200)).toBeNull();
      fetchSpy.mockResolvedValueOnce(null);
      expect(await server.Call(shelly, '192.168.70.3', 80, 200, 'Switch.Toggle')).toBeNull();
    } finally {
      fetchSpy.mockReset();
    }
  });
});
