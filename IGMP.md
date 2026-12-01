# IGMP & Multicast Diagnostics for Shelly LNM

## Overview

**IGMP (Internet Group Management Protocol)** is how hosts tell switches and Wi-Fi access points which IPv4 multicast groups they want to receive.

**IGMP snooping** is a Layer 2 switch and Wi-Fi AP feature that passively inspects ("snoops" on) IGMP Join, Leave, and Query packets passing through it to build a per-port/per-station multicast forwarding table. Without snooping, switches flood multicast to every port like broadcast; with snooping enabled, multicast frames are forwarded only to ports/clients with an active membership (saving bandwidth, but silently dropping packets if a join is missed or expires).

- **Local Network Control (`224.0.0.0/24`, RFC 5771):** Addresses like mDNS (`224.0.0.251:5353`) are **always flooded** by switches and APs regardless of IGMP membership.
- **Administratively Scoped / Local Scope (`239.255.0.0/16`, RFC 2365):** Shelly LNM uses `239.255.82.83:8685` (Matterbridge default) or `239.255.0.1:3333` (Shelly docs default). IGMP-snooping switches and Wi-Fi APs **do not flood** these — they forward packets **only** to ports/stations with an active IGMP membership entry.

### Common Failure Modes

1. **Silent drops with zero errors:** `socket.bind()` and `addMembership()` succeed locally even when switches/APs drop every packet.
2. **Missing IGMP Querier (~260 s aging):** Without an active IGMP Querier on the LAN/VLAN sending General Queries (`224.0.0.1`), snooping tables expire group memberships after ~4–5 minutes.
3. **IGMPv3 vs IGMPv2:** Modern OSes default to IGMPv3 (sending reports to `224.0.0.22`). Some consumer routers, switches, and mesh APs only handle IGMPv2 snooping reliably.
4. **Wi-Fi (802.11) M2U & power-save:** APs may drop multicast frames for sleeping/roaming stations or when Multicast-to-Unicast (M2U) / IGMP snooping state is stale.

---

## Parallels Desktop multicast bug on macOS

Reproduced on a Wi-Fi MacBook running macOS 27.2.1 and Parallels Desktop 27.1.0 (58756), with every VM stopped. Unsolicited CoIoT (`224.0.1.187:5683`) and LNM (`239.255.82.83:8685`) could stop arriving even while macOS listed both groups on `en0`. Unicast and mDNS-group probes still arrived. Both Shelly feeds worked after the Parallels service and its virtual bridges stopped. Restarting Parallels reproduced the loss of both feeds.

Starting both monitors with `--interface en0` before opening Parallels kept both feeds working for about four minutes after the service started. Both then went silent with the same sockets and group memberships still present. During the outage, a Wi-Fi Raspberry Pi on the same LAN received 19 CoIoT and 165 LNM packets in 28 seconds.

At 16:49:43, a non-promiscuous capture on `en0` and a passive capture on the Pi both saw the router's IGMPv3 General Query. The MacBook's IGMP receive and report counters stayed flat across the query, and the `en0` capture contained no membership report from the MacBook in the response window. This points to the MacBook's receive path before IGMP processing. The delay is consistent with the Wi-Fi forwarding entries expiring without a membership refresh. The component dropping the query remains unidentified.

On a wired Mac mini, LNM resumed when the Parallels NAT helper exited and `bridge100` and `bridge101` detached. LNM was still arriving during the 21-second capture after restarting Parallels. CoIoT was absent in all phases of that wired comparison.

### Restore multicast on the affected Mac

1. Shut down any running Parallels VMs, then stop the Parallels service.

   ```bash
   /usr/local/bin/prlsrvctl shutdown
   ```

2. Confirm `prl_naptd` has exited with `pgrep -x prl_naptd` and the Parallels bridges have disappeared from `ifconfig -l`. On the wired Mac mini, the NAT helper and both bridges stayed active after the dispatcher stopped, so these checks matter.
3. Restart the CoIoT and LNM listeners so they rejoin their multicast groups. Keep Parallels stopped on the affected Mac, or run the multicast listeners on a separate LAN host while you use Parallels. A Raspberry Pi on the same LAN received both feeds in the live comparison.

The working MacBook recovery used the standard [Parallels service shutdown command](https://download.parallels.com/desktop/v17/docs/en_US/Parallels%20Desktop%20Command-Line%20Reference.pdf#page=13). The [related Parallels forum report](https://forum.parallels.com/threads/udp-multicast-on-host-only-lan-blocked-on-host.356565/) describes multicast loss on a host-only network.

---

## Multicast Reference

| Protocol / Role        | Address & Port       | Ethernet MAC        | Flooding / Notes                                 |
| ---------------------- | -------------------- | ------------------- | ------------------------------------------------ |
| Matterbridge LNM       | `239.255.82.83:8685` | `01:00:5e:7f:52:53` | Requires IGMP membership when snooping is active |
| Shelly Docs LNM        | `239.255.0.1:3333`   | `01:00:5e:7f:00:01` | Requires IGMP membership when snooping is active |
| Shelly CoIoT (Gen 1)   | `224.0.1.187:5683`   | `01:00:5e:00:01:bb` | Internetwork Control Block                       |
| mDNS                   | `224.0.0.251:5353`   | `01:00:5e:00:00:fb` | Always flooded (`224.0.0.0/24`)                  |
| IGMP General Query     | `224.0.0.1`          | `01:00:5e:00:00:01` | Sent periodically by the IGMP Querier            |
| IGMPv3 Membership Rpt. | `224.0.0.22`         | `01:00:5e:00:00:16` | Destination for IGMPv3 join/leave reports        |

---

## Diagnostic Commands

### macOS

```bash
# 1. Check joined multicast groups and L2 MAC filters
netstat -g -n | grep -E "239\.255\.82\.83|239\.255\.0\.1|1:0:5e:7f"

# 2. Check IGMP kernel settings (default_version is 3)
sysctl net.inet.igmp

# 3. Temporarily force IGMPv2 (resets on reboot)
sudo sysctl -w net.inet.igmp.default_version=2

# 4. Capture LNM UDP traffic and IGMP reports (replace en0 if needed)
sudo tcpdump -i en0 -n "(host 239.255.82.83 and udp port 8685) or igmp"

# 5. Capture only IGMP packets (-v decodes group records; add -p to avoid promiscuous mode)
sudo tcpdump -i en0 -n -v igmp
sudo tcpdump -i en0 -p -n -v igmp
```

### Linux

```bash
# 1. Check joined multicast groups per interface
ip maddr show | grep -E "239\.255\.82\.83|239\.255\.0\.1|01:00:5e:7f"

# 2. Inspect kernel IGMP memberships and querier state
cat /proc/net/igmp

# 3. Check or temporarily force IGMPv2 (0 = auto, 2 = IGMPv2, 3 = IGMPv3)
sysctl net.ipv4.conf.all.force_igmp_version
sudo sysctl -w net.ipv4.conf.all.force_igmp_version=2

# 4. Capture LNM UDP traffic and IGMP reports (replace eth0 if needed)
sudo tcpdump -i eth0 -n "(host 239.255.82.83 and udp port 8685) or igmp"

# 5. Capture only IGMP packets (-v decodes group records; add -p to avoid promiscuous mode)
sudo tcpdump -i eth0 -n -v igmp
sudo tcpdump -i eth0 -p -n -v igmp
```

### Windows (PowerShell / Admin CMD)

```powershell
# 1. Check joined IPv4 multicast groups per interface
netsh interface ipv4 show joins

# 2. Check multicast routes
route print 239.*

# 3. List IPv4 interfaces and indices
Get-NetIPInterface -AddressFamily IPv4

# 4. Check IGMP registry overrides (if set: IGMPLevel 0=none, 1=send, 2=send+recv; IGMPVersion 2/3/4)
Get-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Services\Tcpip\Parameters" -Name IGMPLevel,IGMPVersion -ErrorAction SilentlyContinue

# 5. Capture packets with built-in pktmon (Admin) or use Wireshark with filter:
#    (ip.addr == 239.255.82.83 && udp.port == 8685) || igmp
pktmon filter add -p 8685
pktmon start --etw -m real-time

# 6. Capture only IGMP packets (IP protocol 2) with pktmon, or Wireshark filter: igmp
pktmon filter remove
pktmon filter add -t 2
pktmon start --etw -m real-time
```

---

## Quick Troubleshooting Checklist

1. **Verify the Shelly device is transmitting:**

   ```bash
   curl -sS "http://<shelly-ip>/rpc/LNM.GetConfig?id=200"
   curl -sS "http://<shelly-ip>/rpc/LNM.GetStatus?id=200"
   ```

   Confirm `addr` matches `239.255.82.83:8685`, `tx.enable` is `true`, `tx.components` is non-empty, and `tx_msgs` increments.

2. **Test with `tcpdump` / Wireshark:** If packets only start arriving while `tcpdump` is running in promiscuous mode, the issue is **IGMP snooping / AP multicast filtering / NIC multicast filter**, not Node.js or `LnmServer`.
   - **What promiscuous mode means:** Normally, a NIC's hardware RX filter drops frames not addressed to its own unicast MAC or joined multicast MACs (`01:00:5e:...`). Promiscuous mode (enabled by default in `tcpdump`) disables that hardware filter so the NIC passes _every_ frame on the wire to the OS, which can mask or unstick a stale NIC multicast filter; pass `-p` to `tcpdump` to keep promiscuous mode off while debugging.
   - **What promiscuous mode means:** Normally, a NIC's hardware RX filter drops frames not addressed to its own unicast MAC or joined multicast MACs (`01:00:5e:...`). Promiscuous mode (enabled by default in `tcpdump`) disables that hardware filter so the NIC passes _every_ frame on the wire to the OS, which can mask or unstick a stale NIC multicast filter; pass `-p` to `tcpdump` to keep promiscuous mode off while debugging.
3. **Use wired Ethernet** for the Matterbridge host when possible (avoids Wi-Fi M2U and power-save drops).
4. **Check router / switch / AP settings:** Ensure one **IGMP Querier** is active if IGMP snooping is enabled (or disable IGMP snooping on small flat LANs), and check AP settings like UniFi _Multicast Enhancement_ / _IGMPv3_ or client isolation.
5. **Docker:** Use `--network=host`; IPv4 multicast (`TTL 1`) does not cross Docker's default bridge network.
6. **Multi-NIC / VPN / Tailscale / VLAN hosts:** Joining on the wrong interface or across VLANs (where `239.255.x.y` with `TTL 1` is not routed) silently yields `0` packets — pass `--interface <name>` (e.g. `shelly-lnm --interface en0`) to bind explicitly to the LAN interface.
