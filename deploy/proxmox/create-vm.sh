#!/usr/bin/env bash
# Creates a Debian 12 VM for MathScript on a Proxmox VE node, from Debian's cloud image, with
# cloud-init (your SSH key, a static address). Run on the Proxmox host as root.
#
#   ./create-vm.sh <vmid> <name> <ip/cidr> <gateway> <cores> <memory MB> <disk GB> [storage] [bridge]
#
#   ./create-vm.sh 210 ms-monitor 10.0.20.10/24 10.0.20.1 2 4096 60
#   ./create-vm.sh 211 ms-staging 10.0.20.11/24 10.0.20.1 2 4096 40
#   ./create-vm.sh 212 ms-prod    10.0.20.12/24 10.0.20.1 4 8192 80
#
# The addresses above are placeholders. Use free addresses on the bridge's network, with the same
# prefix length the bridge has (`ip -br addr show vmbr0`): if the host is 192.168.0.3/16, give the
# VM 192.168.20.10/16, not /24, or the gateway falls outside the VM's network and it is unreachable.
# The script refuses a gateway outside the address's network, and an address already in use.
#
# Sizes above: production 4 cores (two API processes plus Postgres), 8 GB, 80 GB; staging can be
# smaller. Then point ansible at the VMs (user "deploy", your key) and run site.yml.
#
# Why VMs and not LXC: Docker in an unprivileged container needs nesting and keyctl, and its
# overlay storage and firewall rules are less predictable there. A VM also gives the app its own
# kernel. (LXC works with features nesting=1,keyctl=1 if you must.)
set -euo pipefail

VMID="${1:?vmid}"; NAME="${2:?name}"; IP="${3:?ip/cidr}"; GW="${4:?gateway}"
CORES="${5:?cores}"; MEM="${6:?memory MB}"; DISK="${7:?disk GB}"
STORAGE="${8:-local-lvm}"; BRIDGE="${9:-vmbr0}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/authorized_keys}"
CI_USER="${CI_USER:-deploy}"
IMAGE_URL="https://cloud.debian.org/images/cloud/bookworm/latest/debian-12-genericcloud-amd64.qcow2"
IMAGE="/var/lib/vz/template/iso/debian-12-genericcloud-amd64.qcow2"

[[ -f "$SSH_KEY" ]] || { echo "set SSH_KEY to a public key file" >&2; exit 1; }

# The gateway must be inside the VM's network, or the VM comes up with no working route.
ip2int() { local IFS=.; read -r a b c d <<<"$1"; echo $(( (a << 24) | (b << 16) | (c << 8) | d )); }
ADDR="${IP%/*}"; PREFIX="${IP#*/}"
[[ "$IP" == */* && "$PREFIX" =~ ^[0-9]+$ && "$PREFIX" -ge 8 && "$PREFIX" -le 30 ]] \
  || { echo "give the address with its prefix, e.g. 10.0.20.11/24" >&2; exit 1; }
MASK=$(( (0xFFFFFFFF << (32 - PREFIX)) & 0xFFFFFFFF ))
if (( ($(ip2int "$ADDR") & MASK) != ($(ip2int "$GW") & MASK) )); then
  echo "gateway $GW is not inside $IP. Use the bridge's prefix length:" >&2
  ip -br addr show "$BRIDGE" >&2 || true
  exit 1
fi
if ping -c 1 -W 1 "$ADDR" >/dev/null 2>&1; then
  echo "$ADDR already answers ping; pick a free address" >&2; exit 1
fi
if [[ ! -f "$IMAGE" ]] || [[ -n "$(find "$IMAGE" -mtime +30)" ]]; then
  echo "==> downloading Debian 12 cloud image"
  wget -q -O "$IMAGE.part" "$IMAGE_URL" && mv "$IMAGE.part" "$IMAGE"
fi

echo "==> creating VM $VMID ($NAME)"
qm create "$VMID" --name "$NAME" --ostype l26 --machine q35 --cpu host \
  --cores "$CORES" --memory "$MEM" --balloon 0 \
  --net0 "virtio,bridge=$BRIDGE" --scsihw virtio-scsi-single \
  --agent enabled=1 --serial0 socket --vga serial0 --onboot 1
qm set "$VMID" --scsi0 "$STORAGE:0,import-from=$IMAGE,discard=on,iothread=1,ssd=1"
qm resize "$VMID" scsi0 "${DISK}G"
# The cloud-init drive goes on the virtio-scsi bus, not ide2: on a q35 machine ide2 is a SATA (AHCI)
# CD-ROM, and Debian's cloud kernel has no AHCI driver, so cloud-init would never see its settings
# (no address, no SSH key, no SSH host keys).
qm set "$VMID" --scsi1 "$STORAGE:cloudinit" --boot order=scsi0
qm set "$VMID" --ciuser "$CI_USER" --sshkeys "$SSH_KEY" \
  --ipconfig0 "ip=$IP,gw=$GW" --ciupgrade 1
qm start "$VMID"
echo "==> started; reachable as $CI_USER@$ADDR in a minute or two"
echo "    if not: qm terminal $VMID shows the boot log (cloud-init prints the address it set)"
