#!/usr/bin/env python3
"""
Reproducible GLB post-processor for Life in Arena v0.2.6 custom hero models.
Operates on copies of the existing tracked GLB files in client-godot/art/heroes/
without requiring external private source folders:

  1. kapitan_khalyapov.glb:
     Splits the single skinned HeroMesh by dominant bone weight into:
       - BusRoot -> BusMesh (chassis + 4 wheels)
       - RiderRoot -> RiderMesh (upper / driver)
     Preserves skeleton, weights, materials, embedded textures, and all 5 animations.
     Idempotent: if BusRoot & RiderRoot already exist, leaves the file valid.

  2. tanya_zabraeva.glb:
     Adds a local smooth torso morph target ("belly") for TZ02 (belly 1.0 / 1.2 / 1.4),
     renaming the skinned mesh node to "maternity" while preserving face, limbs,
     clothes, skeleton, weights, materials, hitbox, and all 5 animations.
     Idempotent: updates/replaces the morph target cleanly on repeated runs.
"""

import json
import math
import os
import shutil
import struct
import sys
import tempfile


def read_glb(path):
    with open(path, "rb") as f:
        header = f.read(12)
        magic, version, _ = struct.unpack("<4sII", header)
        if magic != b"glTF" or version != 2:
            raise ValueError(f"Not a valid GLB 2.0 file: {path}")
        jlen, jtype = struct.unpack("<I4s", f.read(8))
        if jtype != b"JSON":
            raise ValueError(f"Missing JSON chunk: {path}")
        gltf = json.loads(f.read(jlen).decode("utf-8"))
        blen, btype = struct.unpack("<I4s", f.read(8))
        if btype != b"BIN\x00":
            raise ValueError(f"Missing BIN chunk: {path}")
        bin_data = bytearray(f.read(blen))
    return gltf, bin_data


def write_glb(path, gltf, bin_data):
    while len(bin_data) % 4 != 0:
        bin_data.append(0)
    gltf["buffers"][0]["byteLength"] = len(bin_data)
    jbytes = json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    while len(jbytes) % 4 != 0:
        jbytes += b" "
    total = 12 + 8 + len(jbytes) + 8 + len(bin_data)
    tmp_dir = os.path.dirname(os.path.abspath(path))
    fd, tmp_path = tempfile.mkstemp(prefix=".glb-patch-", suffix=".glb", dir=tmp_dir)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, total))
            f.write(struct.pack("<I4s", len(jbytes), b"JSON"))
            f.write(jbytes)
            f.write(struct.pack("<I4s", len(bin_data), b"BIN\x00"))
            f.write(bin_data)
        shutil.move(tmp_path, path)
    finally:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)


def read_accessor(gltf, bin_data, acc_idx):
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    offset = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    count = acc["count"]
    comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[acc["type"]]
    fmt = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}[acc["componentType"]]
    esize = struct.calcsize(fmt)
    stride = bv.get("byteStride", comps * esize)
    if stride == comps * esize:
        raw = struct.unpack_from(f"<{count * comps}{fmt}", bin_data, offset)
        if comps == 1:
            return list(raw)
        return [raw[i:i + comps] for i in range(0, len(raw), comps)]
    out = []
    for i in range(count):
        v = struct.unpack_from(f"<{comps}{fmt}", bin_data, offset + i * stride)
        out.append(v[0] if comps == 1 else v)
    return out


def append_accessor(gltf, bin_data, raw_bytes, count, comp_type, acc_type, target=None, min_v=None, max_v=None):
    while len(bin_data) % 4 != 0:
        bin_data.append(0)
    offset = len(bin_data)
    bin_data.extend(raw_bytes)
    bv = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw_bytes)}
    if target is not None:
        bv["target"] = target
    bv_idx = len(gltf["bufferViews"])
    gltf["bufferViews"].append(bv)
    acc = {
        "bufferView": bv_idx,
        "componentType": comp_type,
        "count": count,
        "type": acc_type,
    }
    if min_v is not None:
        acc["min"] = min_v
    if max_v is not None:
        acc["max"] = max_v
    acc_idx = len(gltf["accessors"])
    gltf["accessors"].append(acc)
    return acc_idx


def patch_khalyapov(path):
    gltf, bin_data = read_glb(path)
    node_names = {n.get("name"): i for i, n in enumerate(gltf.get("nodes", []))}
    if "BusRoot" in node_names and "RiderRoot" in node_names:
        print("OK kapitan_khalyapov.glb already has BusRoot and RiderRoot")
        return

    mesh_node_idx = next(i for i, n in enumerate(gltf["nodes"]) if "mesh" in n)
    mesh_node = gltf["nodes"][mesh_node_idx]
    orig_mesh_idx = mesh_node["mesh"]
    skin_idx = mesh_node["skin"]
    orig_mesh = gltf["meshes"][orig_mesh_idx]
    prim = orig_mesh["primitives"][0]

    joint_nodes = gltf["skins"][skin_idx]["joints"]
    joint_names = [gltf["nodes"][j].get("name", "") for j in joint_nodes]
    upper_joint = joint_names.index("upper")

    indices = read_accessor(gltf, bin_data, prim["indices"])
    joints = read_accessor(gltf, bin_data, prim["attributes"]["JOINTS_0"])
    weights = read_accessor(gltf, bin_data, prim["attributes"]["WEIGHTS_0"])

    def upper_weight(v):
        total = 0.0
        for j, w in zip(joints[v], weights[v]):
            if j == upper_joint:
                total += w
        return total

    bus_tris = []
    rider_tris = []
    for t in range(0, len(indices), 3):
        a, b, c = indices[t], indices[t + 1], indices[t + 2]
        avg_upper = (upper_weight(a) + upper_weight(b) + upper_weight(c)) / 3.0
        if avg_upper >= 0.5:
            rider_tris.extend((a, b, c))
        else:
            bus_tris.extend((a, b, c))

    if not bus_tris or not rider_tris:
        raise RuntimeError(f"Unexpected split counts: bus={len(bus_tris)//3}, rider={len(rider_tris)//3}")

    idx_comp = gltf["accessors"][prim["indices"]]["componentType"]
    idx_fmt = {5123: "H", 5125: "I"}[idx_comp]

    bus_idx_acc = append_accessor(
        gltf, bin_data,
        struct.pack(f"<{len(bus_tris)}{idx_fmt}", *bus_tris),
        len(bus_tris), idx_comp, "SCALAR", target=34963,
        min_v=[min(bus_tris)], max_v=[max(bus_tris)],
    )
    rider_idx_acc = append_accessor(
        gltf, bin_data,
        struct.pack(f"<{len(rider_tris)}{idx_fmt}", *rider_tris),
        len(rider_tris), idx_comp, "SCALAR", target=34963,
        min_v=[min(rider_tris)], max_v=[max(rider_tris)],
    )

    bus_prim = dict(prim)
    bus_prim["indices"] = bus_idx_acc
    rider_prim = dict(prim)
    rider_prim["indices"] = rider_idx_acc

    gltf["meshes"][orig_mesh_idx] = {"name": "BusMesh", "primitives": [bus_prim]}
    rider_mesh_idx = len(gltf["meshes"])
    gltf["meshes"].append({"name": "RiderMesh", "primitives": [rider_prim]})

    # Create BusRoot -> BusMesh and RiderRoot -> RiderMesh as children of HeroRoot
    bus_mesh_node_idx = mesh_node_idx
    gltf["nodes"][bus_mesh_node_idx] = {"name": "BusMesh", "mesh": orig_mesh_idx, "skin": skin_idx}

    rider_mesh_node_idx = len(gltf["nodes"])
    gltf["nodes"].append({"name": "RiderMesh", "mesh": rider_mesh_idx, "skin": skin_idx})

    bus_root_idx = len(gltf["nodes"])
    gltf["nodes"].append({"name": "BusRoot", "children": [bus_mesh_node_idx]})

    rider_root_idx = len(gltf["nodes"])
    gltf["nodes"].append({"name": "RiderRoot", "children": [rider_mesh_node_idx]})

    # Replace old mesh_node_idx in parent's children with BusRoot and RiderRoot
    replaced = False
    for n in gltf["nodes"]:
        if "children" in n and bus_mesh_node_idx in n["children"] and n.get("name") != "BusRoot":
            idx_pos = n["children"].index(bus_mesh_node_idx)
            n["children"][idx_pos:idx_pos + 1] = [bus_root_idx, rider_root_idx]
            replaced = True
            break
    if not replaced:
        root_nodes = gltf["scenes"][gltf.get("scene", 0)]["nodes"]
        if bus_mesh_node_idx in root_nodes:
            idx_pos = root_nodes.index(bus_mesh_node_idx)
            root_nodes[idx_pos:idx_pos + 1] = [bus_root_idx, rider_root_idx]

    write_glb(path, gltf, bin_data)
    print(f"OK kapitan_khalyapov.glb split: BusRoot ({len(bus_tris)//3} tris) + RiderRoot ({len(rider_tris)//3} tris)")


def patch_tanya(path):
    gltf, bin_data = read_glb(path)
    mesh_node_idx = next(i for i, n in enumerate(gltf["nodes"]) if "mesh" in n)
    mesh_node = gltf["nodes"][mesh_node_idx]
    mesh_idx = mesh_node["mesh"]
    skin_idx = mesh_node["skin"]
    mesh = gltf["meshes"][mesh_idx]
    prim = mesh["primitives"][0]

    if prim.get("targets") and len(prim["targets"]) == 1 and mesh_node.get("name") == "maternity":
        print("OK tanya_zabraeva.glb already has maternity morph target")
        return

    joint_nodes = gltf["skins"][skin_idx]["joints"]
    joint_names = [gltf["nodes"][j].get("name", "") for j in joint_nodes]
    torso_joints = {
        joint_names.index(n) for n in ("hips", "spine", "chest") if n in joint_names
    }
    limb_or_head_joints = {
        joint_names.index(n)
        for n in ("head", "upperarm.l", "lowerarm.l", "upperarm.r", "lowerarm.r", "upperleg.l", "lowerleg.l", "upperleg.r", "lowerleg.r")
        if n in joint_names
    }

    pos = read_accessor(gltf, bin_data, prim["attributes"]["POSITION"])
    joints = read_accessor(gltf, bin_data, prim["attributes"]["JOINTS_0"])
    weights = read_accessor(gltf, bin_data, prim["attributes"]["WEIGHTS_0"])

    # Smooth local front-belly deformation centered on lower torso (y ~ 0.97, z > -0.02, |x| < 0.28)
    cy = 0.97
    ry = 0.25
    rx = 0.26
    deltas = []
    affected = 0
    for (x, y, z), jj, ww in zip(pos, joints, weights):
        torso_w = sum(w for j, w in zip(jj, ww) if j in torso_joints)
        excl_w = sum(w for j, w in zip(jj, ww) if j in limb_or_head_joints)
        if torso_w < 0.35 or excl_w > 0.35 or z <= -0.02:
            deltas.append((0.0, 0.0, 0.0))
            continue
        dy = (y - cy) / ry
        dx = x / rx
        r2 = dx * dx + dy * dy
        if r2 >= 1.0:
            deltas.append((0.0, 0.0, 0.0))
            continue
        # Smooth cosine^2 bell * front ramp * torso weight mask
        bell = 0.5 * (1.0 + math.cos(math.pi * math.sqrt(r2)))
        bell = bell * bell
        front_ramp = min(1.0, max(0.0, (z + 0.02) / 0.14))
        mask = bell * front_ramp * min(1.0, max(0.0, (torso_w - 0.35) / 0.45)) * (1.0 - min(1.0, excl_w / 0.35))
        if mask <= 1e-5:
            deltas.append((0.0, 0.0, 0.0))
            continue
        affected += 1
        dz = 0.18 * mask
        dx_out = 0.045 * (x / rx) * mask
        dy_drop = -0.025 * mask * (1.0 - max(0.0, dy))
        deltas.append((dx_out, dy_drop, dz))

    if affected < 50:
        raise RuntimeError(f"Expected >=50 belly vertices on Tanya, got {affected}")

    flat = []
    min_v = [1e9, 1e9, 1e9]
    max_v = [-1e9, -1e9, -1e9]
    for dx, dy, dz in deltas:
        flat.extend((dx, dy, dz))
        for k, val in enumerate((dx, dy, dz)):
            if val < min_v[k]:
                min_v[k] = val
            if val > max_v[k]:
                max_v[k] = val

    delta_acc = append_accessor(
        gltf, bin_data,
        struct.pack(f"<{len(flat)}f", *flat),
        len(deltas), 5126, "VEC3", target=34962,
        min_v=min_v, max_v=max_v,
    )

    prim["targets"] = [{"POSITION": delta_acc}]
    mesh["weights"] = [0.0]
    mesh["extras"] = {"targetNames": ["belly"]}
    mesh_node["name"] = "maternity"

    write_glb(path, gltf, bin_data)
    print(f"OK tanya_zabraeva.glb maternity morph added: {affected}/{len(deltas)} torso verts, max_dz={max_v[2]:.3f}")


def main():
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
    heroes_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(repo_root, "client-godot/art/heroes")
    patch_khalyapov(os.path.join(heroes_dir, "kapitan_khalyapov.glb"))
    patch_tanya(os.path.join(heroes_dir, "tanya_zabraeva.glb"))


if __name__ == "__main__":
    main()
