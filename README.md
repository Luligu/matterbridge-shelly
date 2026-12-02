# <img src="https://matterbridge.io/assets/matterbridge.svg" alt="Matterbridge Logo" width="64px" height="64px">&nbsp;&nbsp;&nbsp;Matterbridge shelly plugin &nbsp;&nbsp; <img src="https://matterbridge.io/assets/Shelly.svg" alt="Shelly logo" width="200" />

[![npm version](https://img.shields.io/npm/v/matterbridge-shelly.svg)](https://www.npmjs.com/package/matterbridge-shelly)
[![npm downloads](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/Luligu/b21088ab9c9f2b119b42c33f0fef218d/raw/npm-matterbridge-shelly.json)](https://www.npmjs.com/package/matterbridge-shelly)
[![Docker Version](https://img.shields.io/docker/v/luligu/matterbridge/latest?label=docker%20version)](https://hub.docker.com/r/luligu/matterbridge)
[![Docker Pulls](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/Luligu/b21088ab9c9f2b119b42c33f0fef218d/raw/docker.json)](https://hub.docker.com/r/luligu/matterbridge)
![Node.js CI](https://github.com/Luligu/matterbridge-shelly/actions/workflows/build.yml/badge.svg)
![CodeQL](https://github.com/Luligu/matterbridge-shelly/actions/workflows/codeql.yml/badge.svg)
[![codecov](https://codecov.io/gh/Luligu/matterbridge-shelly/branch/main/graph/badge.svg)](https://codecov.io/gh/Luligu/matterbridge-shelly)
[![tested with Vitest](https://img.shields.io/badge/tested_with-Vitest-6E9F18.svg?logo=vitest&logoColor=white)](https://vitest.dev)
[![styled with Oxc](https://img.shields.io/badge/styled_with-Oxc-9BE4E0.svg?logo=oxc&logoColor=white)](https://oxc.rs/docs/guide/usage/formatter.html)
[![linted with Oxc](https://img.shields.io/badge/linted_with-Oxc-9BE4E0.svg?logo=oxc&logoColor=white)](https://oxc.rs/docs/guide/usage/linter.html)
[![TypeScript Native](https://img.shields.io/badge/TypeScript_Native-3178C6?logo=typescript&logoColor=white)](https://github.com/microsoft/typescript-go)
[![ESM](https://img.shields.io/badge/ESM-Node.js-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![matterbridge.io](https://img.shields.io/badge/matterbridge.io-online-brightgreen)](https://matterbridge.io)

[![powered by](https://img.shields.io/badge/powered%20by-matterbridge-blue)](https://www.npmjs.com/package/matterbridge)
[![powered by](https://img.shields.io/badge/powered%20by-node--ansi--logger-blue)](https://www.npmjs.com/package/node-ansi-logger)
[![powered by](https://img.shields.io/badge/powered%20by-node--persist--manager-blue)](https://www.npmjs.com/package/node-persist-manager)

---

This plugin allows you to expose all Shelly Gen 1, Gen 2, Gen 3, Gen 4 and BLU devices to Matter.

Features:

- Shellies are automatically discovered using mDNS.
- Shelly wifi battery-powered devices are supported.
- Shelly wifi battery-powered devices with sleep_mode are supported. If they don't report in the last 24h, they are considered offline.
- Shelly BLU devices are supported through local devices configured as ble gateway.
- Discovered shellies are stored in local storage and cached for fast loading on startup.
- The components exposed are Light (with brightness and RGB color), Switch, Relay, Roller, Cover, PowerMeter, Temperature, Humidity, Illuminance, Thermostat, Button and Input.
- Gen 2+ covers with slat control enabled (e.g. venetian blinds on a Shelly 2PM Gen3) also expose the tilt position. Enable and calibrate the slat control in the Shelly app or web page first, then restart Matterbridge.
- PowerMeters expose electrical measurements with the electricalSensor device type, supported by Home Assistant and partially by SmartThings and Apple Home. Available readings depend on the controller and its software version.
- Shelly devices report Matter test vendor ID `0xfff1` and product ID `0x8000`, allowing Home Assistant to use `ha_entitylabel` endpoint labels when provided.
- Devices expose Grid/Battery semantic tags for their own power supply. These tags do not classify the circuits measured by power meters.
- Shellies are controlled locally, eliminating the need for cloud or MQTT (which can both be disabled).
- Shelly Gen 1 devices send CoIoT updates to Matterbridge's built-in CoAP listener (see the note below).
- Shelly Gen 2, Gen 3 and Gen 4 devices are controlled using WebSocket. Starting with release 2.6.0, it is possible to use [RPC over UDP](README.md#how-to-configure-rpc-over-udp) instead of websocket.
- The Matter device takes the name configured in the Shelly device's web page (each Shelly device must have a different name).
- Each device can be excluded or included using its name, id or mac address. Refer to the [COMPONENTS.md documentation.](https://github.com/Luligu/matterbridge-shelly/blob/main/COMPONENTS.md)
- Device components can be blacklisted globally or on a per-device basis. Refer to the [COMPONENTS.md documentation.](https://github.com/Luligu/matterbridge-shelly/blob/main/COMPONENTS.md)
- Devices ids can be selected from a list in the config editor or in the Devices panel on the Home page.
- If the device has a firmware update available, a message is displayed in the log.
- If the device's CoIoT protocol is not correctly configured for the gen 1 devices, a message is displayed.
- If the device's Outbound websocket settings is not correctly configured for the gen 2+ battery powered devices, a message is displayed.
- If the device cover/roller component is not calibrated, a message is displayed.
- If a device changes its ip address on the network, a message is displayed and the new address is stored.
- A 1 hour timer checks if the device has reported within that time frame, fetch an update and save the cache file.
- Support for [RPC over UDP](README.md#how-to-configure-rpc-over-udp) update protocol (alternative to websocket) for Gen2+ devices.
- If the device's RPC over UDP settings is not correctly configured for the gen 2+ devices, a message is displayed.
- Support for [Secure Connection](https://shelly-api-docs.shelly.cloud/gen2/General/CustomHTTPSCertificates) with `https://` and `wss://` for Gen2+ devices. Use [`caBundlePath`](README.md#cabundlepath) and [`rejectUnauthorized`](README.md#rejectunauthorized).
- Support for [Range Extender](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/WiFi#rangeextender) for Gen2+ devices. It is also possible to manually add a device in the config.

If you like this project and find it useful, please consider giving it a star on GitHub at https://github.com/Luligu/matterbridge-shelly and sponsoring it.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="120">
</a>

## Sponsors

This project was proudly sponsored by:

<a href="https://www.shelly.com/en">
  <img src="https://matterbridge.io/assets/Shelly.svg" alt="Shelly logo" width="100" />
</a>

## Acknowledgements

I would like to express my appreciation to [Tamer Salah](https://github.com/tammeryousef1006) for his invaluable contribution to this project. His expertise and assistance have been instrumental in its success. You can sponsor Tamer here https://buymeacoffee.com/6sjde6vkzl.

## Prerequisites

### Matterbridge

See the complete guidelines on [Matterbridge](https://matterbridge.io) for more information.

### Any shelly device

A shelly device gen. 1 or 2 or 3 or 4 or BLU.

## How to add a device

Verify that enableMdnsDiscover and enableStorageDiscover are selected in the plugin configuration. Restart matterbridge in case these options were not flagged and the devices will be discovered.

Follow these guidelines for specific devices.

### Add Gen. 1 devices

- CoIoT: the CoIoT (coap) service must be enabled in the settings of the device and the CoIoT peer must be mcast. If mcast is not working on your network put in the peer field `<matterbridge-ipv4>:5683` (where `<matterbridge-ipv4>` is the ipv4 address of Matterbridge e.g. 192.168.1.100:5683). You can find the matterbridge ipv4Address address in the frontend or in the log. Multicast may not work for all networks due to router or access point configuration or network topology (I cannot help you on this, just check your router or access point configuration). If CoIoT is not configured correctly you will not receive any update from the device.

### Add Gen. 1 battery-powered devices

- First check that enableMdnsDiscover and enableStorageDiscover are flagged in the plugin configuration. If they are not, enable them and restart matterbridge. Then awake the device you want to register pressing the device button. It is also possible, when CoIoT is correctly configured, to just wait for the device to awake and it will be registered automatically.

### Add Gen. 2 or 3 or 4 battery-powered devices

- First check that enableMdnsDiscover and enableStorageDiscover are flagged in the plugin configuration. If they are not, enable them and restart matterbridge. Then awake the device you want to register pressing the device button and in the device web page go to `Settings`, then `Outbound websocket` and enable it, select "TLS no validation" and put in the server field `ws://<matterbridge-ipv4>:8485` (where `<matterbridge-ipv4>` is the ipv4 address of Matterbridge e.g. ws://192.168.1.100:8485). You can find the matterbridge ipv4Address address in the frontend or in the log. It is also possible, when "Outbound websocket" is configured correctly, to just wait for the device to awake and it will be registered automatically.
  Starting with release 2.6.0, it is possible to use [RPC over UDP](README.md#how-to-configure-rpc-over-udp) instead of "Outbound websocket".

### Add Gen. 4 devices

- Matter: the integrated Matter component should be disabled to save network bandwidth and device resources (memory and energy consumption). Gen 4 devices are supported like any other Shelly device. The Matter component serves no purpose when you add them to Matterbridge.

### Add BLU devices

- BLU devices are supported through a local Shelly device acting as a ble gateway. To enable this feature, choose one or more devices that have the ble component and support the ble gateway (e.g. PRO, Gen 3 and Gen 4 devices). In the gateway device web page, enable both "Enable Bluetooth" and "Enable Bluetooth gateway" or "Enable RPC". Then, go to the "Components" section and add your BLU devices in "Bluetooth (BTHome) devices". Give a meaningful name to your device if desired and restart Matterbridge. See the full guide here: https://github.com/Luligu/matterbridge-shelly/blob/dev/BLU.md

## How to configure RPC over UDP

In the Shelly device web UI go to "Settings", then "RPC over UDP", enable it and set the destination address to `<matterbridge-ipv4>:8585` (where `<matterbridge-ipv4>` is the ipv4 address of Matterbridge, e.g. 192.168.1.100:8585). Set the listening port to `8585`. You can find the Matterbridge ipv4Address in the frontend or in the log. When RPC over UDP is configured correctly, Matterbridge receives device updates and events directly over UDP and the WebSocket client is not connected for that device.

### Monitor prerequisites

The `shelly-udp`, `shelly-lnm`, `shelly-coiot`, and `shelly-mdns` monitors load the `matterbridge` package at startup.

- For a global installation, install `matterbridge` and `matterbridge-shelly` in the same global npm prefix.
- For a source checkout or a linked plugin, install Matterbridge globally first. In the plugin checkout, run `npm run link` to make Matterbridge available to the monitors, then run `npm run build`.

Run `node ./bin/shelly-udp.js` from the checkout or `shelly-udp` if the plugin is installed globally or linked. Press Ctrl-C to stop the listener. Run `shelly-udp --help` (or `node ./bin/shelly-udp.js --help`) to see all options.

On the Matterbridge host, stop Matterbridge before starting the monitor on port `8585`. The running Shelly plugin already listens on that port. To keep Matterbridge running, start the monitor on a free port, for example `shelly-udp --port 8586`, and temporarily set the Shelly device's RPC over UDP destination to `<monitor-ipv4>:8586`. Restore the original destination after monitoring.

## Shelly Gen 1 CoIoT monitor

The `shelly-coiot` command listens for CoIoT messages on UDP port `5683` and joins multicast group `224.0.1.187`. It shows the device identifier, CoAP code, decoded Shelly options (model, MAC, protocol revision, validity, and serial), and decoded payload. With `--request [seconds]` it also sends multicast `/cit/s` and `/cit/d` requests on start and then every `seconds` (10 by default, `0` sends them once), so the devices that are awake answer with their status and description. For unicast monitoring on the Matterbridge host, stop Matterbridge before starting the monitor so it receives the packets sent to port `5683`.

Follow the [monitor prerequisites](#monitor-prerequisites), then run `node ./bin/shelly-coiot.js` from the checkout or `shelly-coiot` if the plugin is installed globally or linked. Press Ctrl-C to stop the listener. Run `shelly-coiot --help` to see all options.

## Shelly mDNS monitor

The `shelly-mdns` command queries the network for Shelly devices with mDNS (`_http._tcp` and `_shelly._tcp`) on start and then every 60 seconds, joining multicast group `224.0.0.251:5353` on all interfaces or on `--interface`. It logs each discovered device with its generation, host, and port, and on shutdown the list of all discovered devices. Battery-powered devices answer only while awake. Use `--filter` to log only some devices, and `--verbose` to also log every mDNS query and response. It can run while Matterbridge is running.

Follow the [monitor prerequisites](#monitor-prerequisites), then run `node ./bin/shelly-mdns.js` from the checkout or `shelly-mdns` if the plugin is installed globally or linked. Press Ctrl-C to stop the listener. Run `shelly-mdns --help` to see all options.

## Local Network Messaging

The standalone `LnmServer` developer utility listens for Shelly LNM status and event messages on multicast group `239.255.82.83:8685` by default. Configure a Shelly LNM instance with the same address and enable TX for the desired components. LNM is a preview protocol; the utility accepts version 0 status/event (`payload_type = 1`) and RPC call (`payload_type = 2`) frames. It is not integrated into the plugin's device update flow. See the [Shelly LNM documentation](https://shelly-api-docs.shelly.cloud/gen2/DynamicComponents/LNM/).

Follow the [monitor prerequisites](#monitor-prerequisites), then run `node ./bin/shelly-lnm.js` from the checkout or `shelly-lnm` if the plugin is installed globally or linked. Press Ctrl-C to stop the listener. Run `shelly-lnm --help` (or `node ./bin/shelly-lnm.js --help`) to see all options.

Configure an LNM component programmatically with two `LnmServer` calls.

1. Call `Create` with `addr` as the only configuration field. If you omit `addr`, `Create` uses the listener's multicast address and port. On success, read the new component ID from the result's `id` field.
2. Pass that ID to `SetConfig` to apply `rpc_enable`, `tx`, or `rx`. For example, use `{ tx: { enable: true, components: ['switch:0'] } }` to transmit updates and events from `switch:0`.

## How to make the device IP address stable

There are two ways to have the wifi device IP stable:

1. In your router configuration find, in the DHCP settings, the option to reserve an ip address for all your shelly wifi devices.
2. In the device web UI (or Shelly app) go to Settings / WiFi and set a static IP for Wi-Fi 1 settings.

A stable IP address is mandatory for battery powered devices. I suggest to set it for all the other devices too.

## How to install the plugin

### With the frontend (preferred method)

Just open the frontend, select the matterbridge-shelly plugin and click on install.

### Without the frontend

On windows:

```shell
cd $HOME\Matterbridge
npm install -g matterbridge-shelly --omit=dev
matterbridge -add matterbridge-shelly
```

On linux:

```shell
cd ~/Matterbridge
sudo npm install -g matterbridge-shelly --omit=dev
matterbridge -add matterbridge-shelly
```

Then start Matterbridge from a terminal

```shell
matterbridge
```

## How to use it

You may need to set some config values in the frontend.

Changing configuration after the controller is already paired may cause the controller to see the device as new devices and reset their configuration. You may need to wait a few minutes that the controller reads again all endpoints.

Wait that the plugin has been configured before changing the config.

### username

If your devices are password protected put here the username. It must be unique for all the devices.

It is only used for gen 1 devices. Gen 2+ devices have always admin.

### password

If your devices are password protected put here the password. It must be unique for all the devices.

### caBundlePath

Optional path to a PEM file containing the CA certificates used to verify your devices' server certificates. The file must be accessible to the Matterbridge process. Defaults to an empty string, which uses the runtime's default trusted CAs when verification is enabled. It must be unique for all the devices.

Use this when your devices use certificates issued by a private CA and `rejectUnauthorized` is `true`. This is a CA certificate bundle, not a client certificate or private key; it does not enable mutual TLS.

### rejectUnauthorized

Controls server certificate verification for HTTPS and WSS connections to devices on port 443. Defaults to `false`, allowing connections without verifying the server certificate, including self-signed certificates. Connections remain encrypted, but the server's identity is not verified. It must be unique for all the devices.

Set to `true` to verify the certificate's hostname, validity, and trust chain. If your devices use a private CA, also set `caBundlePath` to its PEM bundle. These settings apply to the plugin's device connections with `https` and `wss` only; HTTP and WS connections on other ports are unaffected.

### switchList

The devices in the list will be exposed as switches (don't use it for Alexa).

### lightList

The devices in the list will be exposed as lights.

### inputContactList

The devices in the list will expose the Input component as a contact sensor.

### inputMomentaryList

The devices in the list will expose the Input component as a momentary switch.

In Matter a momentary switch is button that can be pressed or released.

### inputLatchingList

The devices in the list will expose the Input component as a latching switch (latching switches are not supported by all controllers).

In Matter a latching switch is a switch that keeps its position open or closed.

### blackList

If the blackList is defined the devices included in the list will not be exposed to Matter.

For shelly wifi devices use the device name (i.e. the name defined in the device web UI), the device id (i.e. shellyplus2pm-5443B23D81F8) or the device mac (i.e. 5443B23D81F8).

For shelly BLU devices use the device name (i.e. the name defined in the device gateway web UI) or the device mac addr (i.e. 7c:c6:b6:65:2d:87).

### whiteList

If the whiteList is defined only the devices included in the list are exposed to Matter.

For shelly wifi devices use the device name (i.e. the name defined in the device web UI), the device id (i.e. shellyplus2pm-5443B23D81F8) or the device mac (i.e. 5443B23D81F8).

For shelly BLU devices use the device name (i.e. the name defined in the device gateway web UI) or the device mac addr (i.e. 7c:c6:b6:65:2d:87).

### entityBlackList

The components in the list will not be exposed for all devices. Use the component name (i.e. Temperature).

The WebSocket component name is `Ws` (previously `WS`); update any manually configured `WS` blacklist entries to `Ws`. Its component ID remains `ws`.

For detailed examples, refer to the [COMPONENTS.md documentation.](https://github.com/Luligu/matterbridge-shelly/blob/main/COMPONENTS.md)

### deviceEntityBlackList

The deviceEntityBlackList is a list of components that should not be exposed for a specific device.

In the first field, enter the device ID (e.g., shellyplus2pm-5443B23D81F8 for Wi-Fi Shelly devices or 7c:c6:b6:65:2d:87 for BLU Shelly devices).
In the second field, list all the component names (e.g., Temperature) or component IDs (e.g., temperature:0) you want to exclude for that device.

For detailed examples, refer to the [COMPONENTS.md documentation.](https://github.com/Luligu/matterbridge-shelly/blob/main/COMPONENTS.md)

### nocacheList

The devices in the list will not be loaded from the cache. Use the device id (e.g. shellyplus2pm-5443B23D81F8). This is only usefull if you change the device configuration from the device web ui or from the Shelly app (e.g. changing from color to white or from switch to cover or adding other BLU devices to a ble gateway) and don't want to wait the plugin to detect the change. In this case put the device id in the list and restart.

### Manually add a device

If mDNS does not discover a device, use the plugin configuration’s Add device action. Enter the device IP address, or a full URL such as `https://192.168.1.221:443` when a protocol or port is needed. Keep its IP address stable.

### enableMdnsDiscover

Should always be enabled to discover new devices.

Once a device is discovered, it is added to the shelly storage.

Once all the devices are loaded and stored, it is possible to disable this setting to reduce the network traffic.

### enableStorageDiscover

Should always be enabled to automatically add all the devices previously discovered.

### resetStorageDiscover

Reset the storage on the next restart (it will clear the storage and the cache files).

### enableBleDiscover

Should be enabled to discover the shelly BLU devices (it will register the BLU devices paired in each ble gateway, see https://github.com/Luligu/matterbridge-shelly/blob/dev/BLU.md for more informations).

### failsafeCount

Enable the failsafe count of the devices registered. If the plugin registers less devices then the configured number, the plugin will go in error mode. This is to avoid to lose the controller configuration in case of network issues (default 0 = disabled).

### postfix

Add this unique postfix (3 characters max) to each device serial to avoid collision with other instances (you may loose the configuration of the devices in your controller when changing this value or you may need to pair again the controller). Unless you have a complex setup with more then one controller and different instances of Matterbridge, don't use it.

### debug

Should be enabled only if you want to debug some issue using the log. Only for development.

### debugMdns

Should be enabled only if you want to debug some issue with mdns using the log. Only for development.

### debugCoap

Should be enabled only if you want to debug some issue with CoIoT using the log. Only for development.

### debugWs

Should be enabled only if you want to debug some issue with the WebSocket client or server using the log. Only for development.

### debugUdp

Should be enabled only if you want to debug some issue with the RPC over UDP server using the log. Only for development.

### unregisterOnShutdown

Should be enabled only if you want to remove the devices from the controllers on shutdown. Only for development.

### Config file

These are the config values:

```json
{
  "name": "matterbridge-shelly",
  "type": "DynamicPlatform",
  "username": "<USERNAME>",
  "password": "<PASSWORD>",
  "switchList": [],
  "lightList": [],
  "inputContactList": [],
  "inputMomentaryList": [],
  "inputLatchingList": [],
  "blackList": [],
  "whiteList": [],
  "entityBlackList": [],
  "deviceEntityBlackList": {},
  "nocacheList": [],
  "enableMdnsDiscover": true,
  "enableStorageDiscover": true,
  "resetStorageDiscover": false,
  "enableBleDiscover": true,
  "failsafeCount": 0,
  "postfix": "",
  "debug": false,
  "debugMdns": false,
  "debugCoap": false,
  "debugWs": false,
  "debugUdp": false,
  "unregisterOnShutdown": false
}
```

You can edit the config file from the frontend (best option) or

On windows:

```shell
cd $HOME\.matterbridge
notepad matterbridge-shelly.config.json
```

On linux:

```shell
cd ~/.matterbridge
nano matterbridge-shelly.config.json
```

Restart Matterbridge for the changes to take effect.

## Development guide

Refer to the Matterbridge [Development guide](https://matterbridge.io/README-DEV.html) for other guidelines.

## Repository toolchain

See [TOOLCHAIN.md](./TOOLCHAIN.md) for compilers, linting, formatting, testing, and editor support.

## Shared agent instructions

See [SHARED-AGENTS.md](./SHARED-AGENTS.md) for shared guidance, rules, skills, and configuration for coding agents.

See [.agents/README.md](./.agents/README.md) for the shared instructions layout and versioning.

## Shared dev container support

See [.devcontainer/README.md](./.devcontainer/README.md) for the shared development container setup and usage.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for contribution guidelines.

## Style guide

See [STYLEGUIDE.md](./STYLEGUIDE.md) for code style, naming, documentation, and testing conventions.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for release history and notable changes.

## Issues and feature requests

Report bugs and suggest improvements on [GitHub Issues](https://github.com/Luligu/matterbridge-shelly/issues).

## License

Licensed under the [Apache License 2.0](./LICENSE).

## Support the project

If you find this project useful, please consider giving it a star on [GitHub](https://github.com/Luligu/matterbridge-shelly) and sponsoring it. Your support helps maintain and improve the project.

[!["Buy Me A Coffee"](https://www.buymeacoffee.com/assets/img/custom_images/yellow_img.png)](https://www.buymeacoffee.com/luligugithub)
