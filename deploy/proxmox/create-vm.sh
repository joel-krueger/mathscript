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
qm set "$VMID" --ide2 "$STORAGE:cloudinit" --boot order=scsi0
qm set "$VMID" --ciuser "$CI_USER" --sshkeys "$SSH_KEY" \
  --ipconfig0 "ip=$IP,gw=$GW" --ciupgrade 1
qm start "$VMID"
echo "==> started; reachable as $CI_USER@${IP%/*} in a minute or two"
