#!/usr/bin/env python3
"""
Automated rigging, skinning, animation baking, and texture optimization
for the 10 custom 3D hero models of Life in Arena (Godot 4 / glTF 2.0).

Supports:
  - Humanoid models (13-bone skeleton with welded-mesh Laplacian-smoothed weights)
  - Humanoid with held weapon (Antokha's barbell rigidly bound to right forearm)
  - Vehicle / Tractor rig (Zakirov's tractor with spinning wheels + suspension)
  - Vehicle + Rider rig (Khalyapov's bus with spinning wheels + animated rider)

Outputs glTF 2.0 .glb files with:
  - True Skeleton3D skinning (JOINTS_0, WEIGHTS_0, skins, inverseBindMatrices)
  - 5 animation clips matching Motion.gd:
      Idle, Running_A, 1H_Melee_Attack_Chop, Spellcast_Shoot, Death_A
  - Optimized embedded textures (resized via macOS sips)
  - Normalized height, grounded at y=0, facing +Z
"""

import json
import math
import os
import struct
import subprocess
import sys
import tempfile
from collections import defaultdict


# ---------------------------------------------------------------------------
# Hero manifest: source filename -> target hero GLB & rig configuration
# ---------------------------------------------------------------------------
HEROES = [
    {"src": "agliev.glb",          "dst": "serzhant_agliev.glb",    "rig": "humanoid", "height": 1.78, "attack_style": "heavy"},
    {"src": "latfullin.glb",       "dst": "latfullin_nechisty.glb", "rig": "humanoid", "height": 1.72, "attack_style": "cast"},
    {"src": "sunhuilao.glb",       "dst": "sun_hui_liao.glb",       "rig": "humanoid", "height": 1.72, "attack_style": "fast"},
    {"src": "tanya.glb",           "dst": "tanya_zabraeva.glb",     "rig": "humanoid", "height": 1.70, "attack_style": "heavy"},
    {"src": "sibagat.glb",         "dst": "sibagat.glb",            "rig": "humanoid", "height": 1.74, "attack_style": "cast"},
    {"src": "jonny.glb",           "dst": "johnny_narkoman.glb",    "rig": "humanoid", "height": 1.70, "attack_style": "fast"},
    {"src": "ponosina.glb",        "dst": "pono_sina.glb",          "rig": "humanoid", "height": 1.74, "attack_style": "fast"},
    {"src": "antoha.glb",          "dst": "antokha_vasilevsky.glb", "rig": "humanoid", "height": 1.74, "attack_style": "barbell", "barbell": True},
    {"src": "zakirov.glb",         "dst": "traktor_zakirov.glb",    "rig": "tractor",  "height": 1.48},
    {"src": "khalyapov_clean.glb", "dst": "kapitan_khalyapov.glb",  "rig": "bus",      "height": 1.68},
]


# ---------------------------------------------------------------------------
# Math helpers
# ---------------------------------------------------------------------------
def euler_to_quat(rx, ry, rz):
    """XYZ intrinsic / ZYX extrinsic Euler (radians) -> unit quaternion [x, y, z, w]."""
    cx, sx = math.cos(rx * 0.5), math.sin(rx * 0.5)
    cy, sy = math.cos(ry * 0.5), math.sin(ry * 0.5)
    cz, sz = math.cos(rz * 0.5), math.sin(rz * 0.5)
    x = sx * cy * cz + cx * sy * sz
    y = cx * sy * cz - sx * cy * sz
    z = cx * cy * sz + sx * sy * cz
    w = cx * cy * cz - sx * sy * sz
    n = math.sqrt(x * x + y * y + z * z + w * w) or 1.0
    return [x / n, y / n, z / n, w / n]


def axis_angle_quat(ax, ay, az, angle):
    s = math.sin(angle * 0.5)
    c = math.cos(angle * 0.5)
    return [ax * s, ay * s, az * s, c]


def clamp(v, lo, hi):
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(edge0, edge1, x):
    if edge1 == edge0:
        return 1.0 if x >= edge1 else 0.0
    t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def dist_point_segment(px, py, pz, ax, ay, az, bx, by, bz):
    abx, aby, abz = bx - ax, by - ay, bz - az
    apx, apy, apz = px - ax, py - ay, pz - az
    ab2 = abx * abx + aby * aby + abz * abz
    if ab2 < 1e-12:
        return math.sqrt(apx * apx + apy * apy + apz * apz)
    t = clamp((apx * abx + apy * aby + apz * abz) / ab2, 0.0, 1.0)
    dx = px - (ax + abx * t)
    dy = py - (ay + aby * t)
    dz = pz - (az + abz * t)
    return math.sqrt(dx * dx + dy * dy + dz * dz)


def inv_bind_mat4(tx, ty, tz):
    """Column-major 4x4 inverse bind matrix for a pure translation rest pose."""
    return [
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        -tx, -ty, -tz, 1.0,
    ]


# ---------------------------------------------------------------------------
# GLB Reader
# ---------------------------------------------------------------------------
def read_glb(path):
    with open(path, "rb") as f:
        header = f.read(12)
        magic, version, total_len = struct.unpack("<4sII", header)
        assert magic == b"glTF" and version == 2, f"Not GLB 2.0: {path}"
        jlen, jtype = struct.unpack("<I4s", f.read(8))
        assert jtype == b"JSON"
        gltf = json.loads(f.read(jlen).decode("utf-8"))
        blen, btype = struct.unpack("<I4s", f.read(8))
        assert btype == b"BIN\x00"
        bin_data = f.read(blen)
    return gltf, bin_data


def extract_accessor(gltf, bin_data, acc_idx):
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    offset = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    count = acc["count"]
    ctype = acc["componentType"]
    atype = acc["type"]
    comps = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[atype]
    fmt_char = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}[ctype]
    elem_size = struct.calcsize(fmt_char)
    stride = bv.get("byteStride", comps * elem_size)
    out = []
    if stride == comps * elem_size:
        raw = struct.unpack_from(f"<{count * comps}{fmt_char}", bin_data, offset)
        if comps == 1:
            return list(raw)
        for i in range(0, len(raw), comps):
            out.append(raw[i:i + comps])
    else:
        for i in range(count):
            v = struct.unpack_from(f"<{comps}{fmt_char}", bin_data, offset + i * stride)
            out.append(v[0] if comps == 1 else v)
    return out


# ---------------------------------------------------------------------------
# Texture optimization using macOS sips
# ---------------------------------------------------------------------------
def optimize_image(img_bytes, mime_type, max_dim, as_jpeg=True, quality=85):
    ext = ".jpg" if "jpeg" in mime_type else ".png"
    with tempfile.TemporaryDirectory() as td:
        src = os.path.join(td, "in" + ext)
        dst_ext = ".jpg" if as_jpeg else ".png"
        dst = os.path.join(td, "out" + dst_ext)
        with open(src, "wb") as f:
            f.write(img_bytes)
        cmd = ["/usr/bin/sips", "-Z", str(max_dim)]
        if as_jpeg:
            cmd += ["-s", "format", "jpeg", "-s", "formatOptions", str(quality)]
        else:
            cmd += ["-s", "format", "png"]
        cmd += [src, "--out", dst]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with open(dst, "rb") as f:
            out_bytes = f.read()
        return out_bytes, ("image/jpeg" if as_jpeg else "image/png")


# ---------------------------------------------------------------------------
# Welded mesh graph & Laplacian weight smoothing
# ---------------------------------------------------------------------------
def build_welded_graph(positions, indices):
    """Weld coincident 3D positions so UV seams don't split the mesh graph."""
    pos_to_w = {}
    v_to_w = [0] * len(positions)
    w_positions = []
    for i, (x, y, z) in enumerate(positions):
        key = (round(x * 10000), round(y * 10000), round(z * 10000))
        w = pos_to_w.get(key)
        if w is None:
            w = len(w_positions)
            pos_to_w[key] = w
            w_positions.append((x, y, z))
        v_to_w[i] = w
    adj = [set() for _ in range(len(w_positions))]
    for i in range(0, len(indices), 3):
        a, b, c = v_to_w[indices[i]], v_to_w[indices[i + 1]], v_to_w[indices[i + 2]]
        if a != b:
            adj[a].add(b); adj[b].add(a)
        if b != c:
            adj[b].add(c); adj[c].add(b)
        if c != a:
            adj[c].add(a); adj[a].add(c)
    return w_positions, v_to_w, adj


def smooth_weights(weights_w, adj, locked_mask=None, iterations=4, alpha=0.55):
    """Laplacian smoothing of bone weight dictionaries across the welded mesh."""
    n = len(weights_w)
    cur = weights_w
    for _ in range(iterations):
        nxt = [None] * n
        for i in range(n):
            if (locked_mask and locked_mask[i]) or not adj[i]:
                nxt[i] = cur[i]
                continue
            acc = defaultdict(float)
            for b, w in cur[i].items():
                acc[b] += w * (1.0 - alpha)
            nb_scale = alpha / len(adj[i])
            for nb in adj[i]:
                if locked_mask and locked_mask[nb]:
                    # Don't bleed locked weapon/wheel weights into body
                    for b, w in cur[i].items():
                        acc[b] += w * nb_scale
                else:
                    for b, w in cur[nb].items():
                        acc[b] += w * nb_scale
            nxt[i] = dict(acc)
        cur = nxt
    return cur


def pack_top4_weights(weight_dict):
    """Keep top 4 bones, normalize to sum=1.0 -> (joints4, weights4)."""
    items = sorted(weight_dict.items(), key=lambda kv: kv[1], reverse=True)[:4]
    total = sum(w for _, w in items)
    if total <= 1e-9:
        return (0, 0, 0, 0), (1.0, 0.0, 0.0, 0.0)
    joints = [0, 0, 0, 0]
    weights = [0.0, 0.0, 0.0, 0.0]
    for idx, (b, w) in enumerate(items):
        joints[idx] = b
        weights[idx] = w / total
    # Exact normalization
    s = sum(weights)
    weights[0] += 1.0 - s
    return tuple(joints), tuple(weights)


# ---------------------------------------------------------------------------
# RIG 1: Humanoid (13 bones, matches Godot/Mixamo naming)
# ---------------------------------------------------------------------------
HUMANOID_BONES = [
    # (name, parent_index)
    ("hips",       -1),  # 0
    ("spine",       0),  # 1
    ("chest",       1),  # 2
    ("head",        2),  # 3
    ("upperarm.l",  2),  # 4
    ("lowerarm.l",  4),  # 5
    ("upperarm.r",  2),  # 6
    ("lowerarm.r",  6),  # 7
    ("upperleg.l",  0),  # 8
    ("lowerleg.l",  8),  # 9
    ("upperleg.r",  0),  # 10
    ("lowerleg.r", 10),  # 11
]


def rig_humanoid(positions, indices, H, is_barbell=False):
    w_pos, v_to_w, adj = build_welded_graph(positions, indices)

    # Measure actual anatomical widths from vertex cloud
    leg_xs = [abs(x) for (x, y, z) in w_pos if 0.06 * H < y < 0.34 * H and abs(z) < 0.16 * H]
    hip_x = clamp((sorted(leg_xs)[len(leg_xs) // 2] if leg_xs else 0.09 * H), 0.065 * H, 0.125 * H)

    sh_xs = [abs(x) for (x, y, z) in w_pos if 0.70 * H < y < 0.80 * H and abs(z) < 0.16 * H]
    max_sh_x = max(sh_xs) if sh_xs else 0.24 * H
    sh_x = clamp(max_sh_x * 0.62, 0.105 * H, 0.165 * H)

    el_xs = [abs(x) for (x, y, z) in w_pos if 0.56 * H < y < 0.66 * H and abs(z) < 0.16 * H]
    max_el_x = max(el_xs) if el_xs else 0.26 * H
    el_x = clamp(max_el_x * 0.76, sh_x * 1.05, 0.23 * H)

    hd_xs = [abs(x) for (x, y, z) in w_pos if 0.43 * H < y < 0.54 * H and abs(z) < 0.16 * H]
    max_hd_x = max(hd_xs) if hd_xs else 0.26 * H
    hd_x = clamp(max_hd_x * 0.80, el_x * 0.98, 0.26 * H)

    # World rest positions for the 12 bones
    joint_world = [
        (0.0,    0.48 * H, 0.0),  # 0: hips
        (0.0,    0.58 * H, 0.0),  # 1: spine
        (0.0,    0.72 * H, 0.0),  # 2: chest
        (0.0,    0.83 * H, 0.0),  # 3: head
        (+sh_x,  0.76 * H, 0.0),  # 4: upperarm.l
        (+el_x,  0.61 * H, 0.0),  # 5: lowerarm.l
        (-sh_x,  0.76 * H, 0.0),  # 6: upperarm.r
        (-el_x,  0.61 * H, 0.0),  # 7: lowerarm.r
        (+hip_x, 0.46 * H, 0.0),  # 8: upperleg.l
        (+hip_x, 0.24 * H, 0.0),  # 9: lowerleg.l
        (-hip_x, 0.46 * H, 0.0),  # 10: upperleg.r
        (-hip_x, 0.24 * H, 0.0),  # 11: lowerleg.r
    ]

    # Compute torso core half-width profile by height to cleanly separate arms from torso
    torso_half_w_waist = clamp(sh_x * 0.88, 0.095 * H, 0.145 * H)

    weights_w = []
    locked = [False] * len(w_pos)

    for i, (x, y, z) in enumerate(w_pos):
        yn = y / H

        # Special handling for Antokha's barbell protruding forward on right side (-X, +Z)
        if is_barbell and z > 0.135 * H and x < -0.04 * H and yn < 0.65:
            weights_w.append({7: 1.0})  # rigidly attached to lowerarm.r
            locked[i] = True
            continue

        w = defaultdict(float)

        # 1. Head region (yn >= 0.80)
        if yn >= 0.80:
            t_head = smoothstep(0.80, 0.86, yn)
            w[3] = t_head
            w[2] = 1.0 - t_head
            weights_w.append(dict(w))
            continue

        # 2. Legs region (yn < 0.47 and not far-out hands/arms)
        # Check if vertex could be a low-hanging hand (outside hip width and yn > 0.36)
        is_low_hand = (yn > 0.36 and abs(x) > hip_x * 1.75)
        if yn < 0.47 and not is_low_hand:
            side_l = smoothstep(-0.015 * H, 0.015 * H, x) if yn > 0.36 else (1.0 if x >= 0.0 else 0.0)
            side_r = 1.0 - side_l
            hip_blend = smoothstep(0.41, 0.48, yn)
            knee_blend = smoothstep(0.20, 0.28, yn)
            if hip_blend > 0.0:
                w[0] += hip_blend
            leg_amt = 1.0 - hip_blend
            if side_l > 0.0:
                w[8] += leg_amt * side_l * knee_blend
                w[9] += leg_amt * side_l * (1.0 - knee_blend)
            if side_r > 0.0:
                w[10] += leg_amt * side_r * knee_blend
                w[11] += leg_amt * side_r * (1.0 - knee_blend)
            weights_w.append(dict(w))
            continue

        # 3. Upper body (0.36 <= yn < 0.80): separate Arms vs Torso
        # Torso boundary tapers slightly from shoulder down to waist/hip
        arm_thresh = torso_half_w_waist * (0.95 + 0.15 * smoothstep(0.50, 0.76, yn))
        arm_blend = smoothstep(arm_thresh * 0.85, arm_thresh * 1.18, abs(x))
        # Above shoulder (yn > 0.785), fade arm back to chest
        arm_blend *= (1.0 - smoothstep(0.77, 0.82, yn))

        if arm_blend > 0.01:
            is_left = x >= 0.0
            b_up = 4 if is_left else 6
            b_lo = 5 if is_left else 7
            # Elbow transition around yn = 0.61
            t_up = smoothstep(0.57, 0.65, yn)
            w[b_up] += arm_blend * t_up
            w[b_lo] += arm_blend * (1.0 - t_up)

        torso_amt = 1.0 - arm_blend
        if torso_amt > 0.01:
            # Smooth vertical split across hips (0), spine (1), chest (2)
            t_spine = smoothstep(0.47, 0.56, yn)
            t_chest = smoothstep(0.62, 0.71, yn)
            w_hips = 1.0 - t_spine
            w_spine = t_spine * (1.0 - t_chest)
            w_chest = t_chest
            w[0] += torso_amt * w_hips
            w[1] += torso_amt * w_spine
            w[2] += torso_amt * w_chest

        weights_w.append(dict(w))

    # Smooth weights across welded mesh (keep legs strictly separated below crotch)
    # Build leg-safe adjacency: remove edges crossing x=0 below y=0.38*H
    safe_adj = []
    for i, nbs in enumerate(adj):
        if w_pos[i][1] < 0.38 * H:
            xi = w_pos[i][0]
            safe_adj.append({nb for nb in nbs if (w_pos[nb][0] >= 0) == (xi >= 0)})
        else:
            safe_adj.append(nbs)

    weights_w = smooth_weights(weights_w, safe_adj, locked_mask=locked, iterations=4, alpha=0.50)

    # Map back to original vertices
    joints_out = []
    weights_out = []
    for i in range(len(positions)):
        j4, w4 = pack_top4_weights(weights_w[v_to_w[i]])
        joints_out.append(j4)
        weights_out.append(w4)

    return HUMANOID_BONES, joint_world, joints_out, weights_out


def build_humanoid_animations(joint_world, joint_node_ids, H, attack_style="heavy"):
    """Build 5 clean looping/action animations for the 12-bone humanoid rig."""
    hip_y = joint_world[0][1]
    n = joint_node_ids  # map bone index 0..11 -> glTF node index

    def sample(bone_idx, path, dur, steps, fn):
        times = []
        vals = []
        prev_q = None
        for i in range(steps + 1):
            u = i / steps
            times.append(u * dur)
            v = fn(u)
            if path == "rotation":
                if prev_q is not None:
                    dot = sum(a * b for a, b in zip(prev_q, v))
                    if dot < 0.0:
                        v = [-c for c in v]
                prev_q = v
            vals.extend(v)
        return {"node": n[bone_idx], "path": path, "times": times, "values": vals}

    anims = []

    # 1. Idle (1.6s): natural breathing, subtle torso sway, arms relaxed close to body
    anims.append({
        "name": "Idle",
        "tracks": [
            sample(0, "translation", 1.6, 16, lambda u: [0.0, hip_y + math.sin(u * math.tau) * 0.018 * H, 0.0]),
            sample(1, "rotation",    1.6, 16, lambda u: euler_to_quat(0.02 + math.sin(u * math.tau) * 0.03, math.sin(u * math.tau) * 0.035, 0.0)),
            sample(2, "rotation",    1.6, 16, lambda u: euler_to_quat(math.sin(u * math.tau) * 0.035, math.cos(u * math.tau) * 0.025, 0.0)),
            sample(3, "rotation",    1.6, 16, lambda u: euler_to_quat(-math.sin(u * math.tau) * 0.03, math.sin(u * math.tau) * 0.07, 0.0)),
            # Negative Z on left arm (+X) and positive Z on right arm (-X) tucks arms INWARD toward torso
            sample(4, "rotation",    1.6, 16, lambda u: euler_to_quat(math.sin(u * math.tau) * 0.06, 0.0, -0.09 - math.sin(u * math.tau) * 0.02)),
            sample(6, "rotation",    1.6, 16, lambda u: euler_to_quat(-math.sin(u * math.tau) * 0.06, 0.0, 0.09 + math.sin(u * math.tau) * 0.02)),
            sample(5, "rotation",    1.6, 16, lambda u: euler_to_quat(-0.10 - math.sin(u * math.tau) * 0.04, 0.0, 0.0)),
            sample(7, "rotation",    1.6, 16, lambda u: euler_to_quat(-0.10 + math.sin(u * math.tau) * 0.04, 0.0, 0.0)),
        ],
    })

    # 2. Running_A (0.68s): calm, natural stride with compact arm & leg swing
    anims.append({
        "name": "Running_A",
        "tracks": [
            sample(0, "translation", 0.68, 16, lambda u: [0.0, hip_y + abs(math.sin(u * math.tau)) * 0.028 * H - 0.010 * H, 0.0]),
            sample(0, "rotation",    0.68, 16, lambda u: euler_to_quat(0.05, math.sin(u * math.tau) * 0.05, math.cos(u * math.tau) * 0.025)),
            sample(1, "rotation",    0.68, 16, lambda u: euler_to_quat(0.06, -math.sin(u * math.tau) * 0.06, 0.0)),
            sample(2, "rotation",    0.68, 16, lambda u: euler_to_quat(0.04, -math.sin(u * math.tau) * 0.07, 0.0)),
            sample(3, "rotation",    0.68, 16, lambda u: euler_to_quat(-0.08, math.sin(u * math.tau) * 0.05, 0.0)),
            # Left leg (8: thigh, 9: shin) — compact natural stride tucked toward centerline
            sample(8, "rotation",    0.68, 16, lambda u: euler_to_quat(math.sin(u * math.tau) * 0.28, 0.0, -0.11)),
            sample(9, "rotation",    0.68, 16, lambda u: euler_to_quat(max(0.0, math.sin(u * math.tau + 0.5)) * 0.32, 0.0, 0.03)),
            # Right leg (10: thigh, 11: shin) — compact natural stride tucked toward centerline
            sample(10, "rotation",   0.68, 16, lambda u: euler_to_quat(-math.sin(u * math.tau) * 0.28, 0.0, 0.11)),
            sample(11, "rotation",   0.68, 16, lambda u: euler_to_quat(max(0.0, -math.sin(u * math.tau + 0.5)) * 0.32, 0.0, -0.03)),
            # Arms tucked close to body with calm, moderate swing
            sample(4, "rotation",    0.68, 16, lambda u: euler_to_quat(-math.sin(u * math.tau) * 0.26, 0.0, -0.14)),
            sample(5, "rotation",    0.68, 16, lambda u: euler_to_quat(-0.26 - max(0.0, math.sin(u * math.tau)) * 0.14, 0.0, -0.04)),
            sample(6, "rotation",    0.68, 16, lambda u: euler_to_quat(math.sin(u * math.tau) * (0.18 if attack_style == "barbell" else 0.26), 0.0, 0.14)),
            sample(7, "rotation",    0.68, 16, lambda u: euler_to_quat(-0.16 if attack_style == "barbell" else (-0.26 - max(0.0, -math.sin(u * math.tau)) * 0.14), 0.0, 0.04)),
        ],
    })

    # 3. 1H_Melee_Attack_Chop (0.55s): wind-up + snappy strike + follow-through
    def strike_curve(u):
        if u < 0.35:
            t = u / 0.35
            return -1.30 * math.sin(t * math.pi * 0.5)
        elif u < 0.68:
            t = (u - 0.35) / 0.33
            return -1.30 + 2.35 * (t * t)
        else:
            t = (u - 0.68) / 0.32
            return 1.05 * (1.0 - t)

    anims.append({
        "name": "1H_Melee_Attack_Chop",
        "tracks": [
            sample(0, "translation", 0.55, 14, lambda u: [0.0, hip_y - math.sin(u * math.pi) * 0.03 * H, math.sin(u * math.pi) * 0.07 * H]),
            sample(1, "rotation",    0.55, 14, lambda u: euler_to_quat(math.sin(u * math.pi) * 0.22, (-0.35 if u < 0.35 else 0.35) * math.sin(u * math.pi), 0.0)),
            sample(2, "rotation",    0.55, 14, lambda u: euler_to_quat(math.sin(u * math.pi) * 0.18, (-0.30 if u < 0.35 else 0.35) * math.sin(u * math.pi), 0.0)),
            sample(6, "rotation",    0.55, 14, lambda u: euler_to_quat(strike_curve(u), 0.0, 0.08)),
            sample(7, "rotation",    0.55, 14, lambda u: euler_to_quat(-0.25 - 0.35 * math.sin(u * math.pi), 0.0, 0.0)),
            sample(4, "rotation",    0.55, 14, lambda u: euler_to_quat(-0.40 * math.sin(u * math.pi), 0.0, -0.10)),
            sample(5, "rotation",    0.55, 14, lambda u: euler_to_quat(-0.35 * math.sin(u * math.pi), 0.0, 0.0)),
        ],
    })

    # 4. Spellcast_Shoot (0.72s): dramatic double-arm raise + release
    anims.append({
        "name": "Spellcast_Shoot",
        "tracks": [
            sample(0, "translation", 0.72, 14, lambda u: [0.0, hip_y + math.sin(u * math.pi) * 0.055 * H, 0.0]),
            sample(1, "rotation",    0.72, 14, lambda u: euler_to_quat(-0.14 * math.sin(u * math.pi), 0.0, 0.0)),
            sample(2, "rotation",    0.72, 14, lambda u: euler_to_quat(-0.12 * math.sin(u * math.pi), 0.0, 0.0)),
            sample(3, "rotation",    0.72, 14, lambda u: euler_to_quat(-0.20 * math.sin(u * math.pi), 0.0, 0.0)),
            sample(4, "rotation",    0.72, 14, lambda u: euler_to_quat(-1.25 * math.sin(u * math.pi), 0.0, -0.10)),
            sample(5, "rotation",    0.72, 14, lambda u: euler_to_quat(-0.30 * math.sin(u * math.pi), 0.0, 0.0)),
            sample(6, "rotation",    0.72, 14, lambda u: euler_to_quat(-1.25 * math.sin(u * math.pi), 0.0, 0.10)),
            sample(7, "rotation",    0.72, 14, lambda u: euler_to_quat(-0.30 * math.sin(u * math.pi), 0.0, 0.0)),
        ],
    })

    # 5. Death_A (0.85s): dramatic collapse backward
    anims.append({
        "name": "Death_A",
        "tracks": [
            sample(0, "translation", 0.85, 14, lambda u: [0.0, hip_y * (1.0 - smoothstep(0.0, 1.0, u) * 0.84), -smoothstep(0.0, 1.0, u) * 0.28 * H]),
            sample(0, "rotation",    0.85, 14, lambda u: euler_to_quat(-smoothstep(0.0, 1.0, u) * 1.48, 0.0, smoothstep(0.0, 1.0, u) * 0.14)),
            sample(2, "rotation",    0.85, 14, lambda u: euler_to_quat(0.18 * smoothstep(0.0, 1.0, u), 0.0, 0.0)),
            sample(4, "rotation",    0.85, 14, lambda u: euler_to_quat(0.2 * u, 0.0, 0.78 * smoothstep(0.0, 1.0, u))),
            sample(6, "rotation",    0.85, 14, lambda u: euler_to_quat(0.2 * u, 0.0, -0.78 * smoothstep(0.0, 1.0, u))),
            sample(8, "rotation",    0.85, 14, lambda u: euler_to_quat(0.22 * u, 0.0, 0.15 * u)),
            sample(10, "rotation",   0.85, 14, lambda u: euler_to_quat(0.22 * u, 0.0, -0.15 * u)),
        ],
    })

    return anims


# ---------------------------------------------------------------------------
# RIG 2 & 3: Vehicle Rig (Tractor Zakirov / Bus + Rider Khalyapov)
# ---------------------------------------------------------------------------
VEHICLE_BONES = [
    ("chassis",  -1),  # 0: main vehicle body
    ("upper",     0),  # 1: cab / rider top
    ("wheel_fl",  0),  # 2: front-left wheel (+X, +Z)
    ("wheel_fr",  0),  # 3: front-right wheel (-X, +Z)
    ("wheel_rl",  0),  # 4: rear-left wheel (+X, -Z)
    ("wheel_rr",  0),  # 5: rear-right wheel (-X, -Z)
]


def rig_vehicle(positions, indices, H, mode="tractor"):
    w_pos, v_to_w, adj = build_welded_graph(positions, indices)
    xs = [p[0] for p in w_pos]
    zs = [p[2] for p in w_pos]
    W = max(xs) - min(xs)
    D = max(zs) - min(zs)
    min_z, max_z = min(zs), max(zs)
    mid_z = (min_z + max_z) * 0.5

    # Wheel positions derived from bounding box
    wx = W * 0.37
    if mode == "tractor":
        wy_f, wy_r = 0.21 * H, 0.25 * H
        wz_f, wz_r = mid_z + 0.28 * D, mid_z - 0.26 * D
        upper_y, upper_z = 0.72 * H, mid_z - 0.14 * D
        wheel_y_cut = 0.44 * H
    else:  # bus + rider (Khalyapov sits strictly above the bus roof at Y > 70%!)
        wy_f, wy_r = 0.16 * H, 0.16 * H
        wz_f, wz_r = mid_z + 0.30 * D, mid_z - 0.30 * D
        upper_y, upper_z = 0.74 * H, mid_z + 0.04 * D
        wheel_y_cut = 0.30 * H

    joint_world = [
        (0.0, 0.32 * H, mid_z),  # 0: chassis
        (0.0, upper_y, upper_z), # 1: upper (cab / rider)
        (+wx, wy_f, wz_f),       # 2: wheel_fl
        (-wx, wy_f, wz_f),       # 3: wheel_fr
        (+wx, wy_r, wz_r),       # 4: wheel_rl
        (-wx, wy_r, wz_r),       # 5: wheel_rr
    ]

    weights_w = []
    locked = [False] * len(w_pos)
    wheel_x_cut = W * 0.26

    for i, (x, y, z) in enumerate(w_pos):
        # 4 wheel pockets (outer bottom corners)
        if y < wheel_y_cut and abs(x) > wheel_x_cut:
            is_front = z >= mid_z
            is_left = x >= 0.0
            if is_front and is_left:
                b_idx = 2
            elif is_front and not is_left:
                b_idx = 3
            elif not is_front and is_left:
                b_idx = 4
            else:
                b_idx = 5
            cx, cy, cz = joint_world[b_idx]
            d = math.sqrt((y - cy) ** 2 + (z - cz) ** 2)
            rad = (0.26 * H if mode == "tractor" else 0.17 * H)
            if d < rad:
                weights_w.append({b_idx: 1.0})
                locked[i] = True
                continue

        # Upper rider (strictly above the bus/tractor roof so roof NEVER twists!)
        t_up = smoothstep(upper_y - 0.04 * H, upper_y + 0.05 * H, y)
        if mode == "bus":
            # Also gate by rider's narrower X footprint so roof edges stay 100% rigid on chassis
            t_up *= (1.0 - smoothstep(0.28 * W, 0.38 * W, abs(x)))
        if t_up > 0.01:
            weights_w.append({1: t_up, 0: 1.0 - t_up})
        else:
            weights_w.append({0: 1.0})

    weights_w = smooth_weights(weights_w, adj, locked_mask=locked, iterations=3, alpha=0.45)

    joints_out = []
    weights_out = []
    for i in range(len(positions)):
        j4, w4 = pack_top4_weights(weights_w[v_to_w[i]])
        joints_out.append(j4)
        weights_out.append(w4)

    return VEHICLE_BONES, joint_world, joints_out, weights_out


def build_vehicle_animations(joint_world, joint_node_ids, H, mode="tractor"):
    ch_x, ch_y, ch_z = joint_world[0]
    n = joint_node_ids

    def sample(bone_idx, path, dur, steps, fn):
        times = []
        vals = []
        prev_q = None
        for i in range(steps + 1):
            u = i / steps
            times.append(u * dur)
            v = fn(u)
            if path == "rotation":
                if prev_q is not None:
                    dot = sum(a * b for a, b in zip(prev_q, v))
                    if dot < 0.0:
                        v = [-c for c in v]
                prev_q = v
            vals.extend(v)
        return {"node": n[bone_idx], "path": path, "times": times, "values": vals}

    anims = []

    # 1. Idle (1.2s): diesel engine rumble + subtle rider bob (no twisting of roof!)
    anims.append({
        "name": "Idle",
        "tracks": [
            sample(0, "translation", 1.2, 16, lambda u: [ch_x, ch_y + math.sin(u * math.tau * 3) * 0.010 * H, ch_z]),
            sample(0, "rotation",    1.2, 16, lambda u: euler_to_quat(math.sin(u * math.tau * 2) * 0.020, 0.0, math.sin(u * math.tau) * 0.022)),
            sample(1, "rotation",    1.2, 16, lambda u: euler_to_quat(math.sin(u * math.tau) * 0.045, 0.0, math.cos(u * math.tau) * 0.03)),
        ],
    })

    # 2. Running_A (0.60s): continuous 360° wheel spin + suspension bounce
    run_tracks = [
        sample(0, "translation", 0.60, 16, lambda u: [ch_x, ch_y + abs(math.sin(u * math.tau * 2)) * 0.028 * H, ch_z]),
        sample(0, "rotation",    0.60, 16, lambda u: euler_to_quat(0.04 + math.sin(u * math.tau * 2) * 0.035, 0.0, math.sin(u * math.tau) * 0.04)),
        sample(1, "rotation",    0.60, 16, lambda u: euler_to_quat(0.06 + math.sin(u * math.tau * 2) * 0.04, 0.0, -math.sin(u * math.tau) * 0.03)),
    ]
    for w_idx in (2, 3, 4, 5):
        run_tracks.append(sample(w_idx, "rotation", 0.60, 16, lambda u: axis_angle_quat(1.0, 0.0, 0.0, u * math.tau)))
    anims.append({"name": "Running_A", "tracks": run_tracks})

    # 3. 1H_Melee_Attack_Chop (0.55s): rear up -> aggressive forward ram (+Z)!
    def ram_z(u):
        if u < 0.32:
            return ch_z - 0.14 * H * math.sin((u / 0.32) * math.pi * 0.5)
        elif u < 0.62:
            t = (u - 0.32) / 0.30
            return ch_z - 0.14 * H + 0.42 * H * math.sin(t * math.pi * 0.5)
        else:
            t = (u - 0.62) / 0.38
            return ch_z + 0.28 * H * (1.0 - t)

    def ram_pitch(u):
        if u < 0.32:
            return -0.22 * math.sin((u / 0.32) * math.pi * 0.5)  # nose up
        elif u < 0.62:
            t = (u - 0.32) / 0.30
            return -0.22 + 0.38 * t  # slam nose down
        else:
            t = (u - 0.62) / 0.38
            return 0.16 * (1.0 - t)

    atk_tracks = [
        sample(0, "translation", 0.55, 14, lambda u: [ch_x, ch_y + (0.05 * H if u < 0.35 else 0.0) * math.sin(u * math.pi), ram_z(u)]),
        sample(0, "rotation",    0.55, 14, lambda u: euler_to_quat(ram_pitch(u), 0.0, 0.0)),
        sample(1, "rotation",    0.55, 14, lambda u: euler_to_quat(ram_pitch(u) * 0.5, 0.0, 0.0)),
    ]
    for w_idx in (2, 3, 4, 5):
        atk_tracks.append(sample(w_idx, "rotation", 0.55, 14, lambda u: axis_angle_quat(1.0, 0.0, 0.0, u * math.tau * 1.5)))
    anims.append({"name": "1H_Melee_Attack_Chop", "tracks": atk_tracks})

    # 4. Spellcast_Shoot (0.72s): hydraulic wheelie jump + rider lean (no roof twist!)
    anims.append({
        "name": "Spellcast_Shoot",
        "tracks": [
            sample(0, "translation", 0.72, 14, lambda u: [ch_x, ch_y + math.sin(u * math.pi) * 0.15 * H, ch_z]),
            sample(0, "rotation",    0.72, 14, lambda u: euler_to_quat(-0.30 * math.sin(u * math.pi), 0.0, 0.0)),
            sample(1, "rotation",    0.72, 14, lambda u: euler_to_quat(-0.18 * math.sin(u * math.pi), 0.0, 0.0)),
        ],
    })

    # 5. Death_A (0.85s): tip over onto side & slump
    anims.append({
        "name": "Death_A",
        "tracks": [
            sample(0, "translation", 0.85, 14, lambda u: [ch_x, ch_y * (1.0 - smoothstep(0.0, 1.0, u) * 0.45), ch_z]),
            sample(0, "rotation",    0.85, 14, lambda u: euler_to_quat(0.18 * smoothstep(0.0, 1.0, u), 0.0, smoothstep(0.0, 1.0, u) * 1.38)),
            sample(1, "rotation",    0.85, 14, lambda u: euler_to_quat(0.25 * smoothstep(0.0, 1.0, u), 0.0, 0.22 * smoothstep(0.0, 1.0, u))),
        ],
    })

    return anims


# ---------------------------------------------------------------------------
# GLB Writer (clean glTF 2.0 with Skin + Animations + Optimized Images)
# ---------------------------------------------------------------------------
class GLBWriter:
    def __init__(self):
        self.bin_parts = []
        self.bin_len = 0
        self.bufferViews = []
        self.accessors = []
        self.images = []
        self.textures = []
        self.materials = []
        self.meshes = []
        self.nodes = []
        self.skins = []
        self.animations = []

    def push_bytes(self, data, target=None):
        pad = (4 - (self.bin_len % 4)) % 4
        if pad:
            self.bin_parts.append(b"\x00" * pad)
            self.bin_len += pad
        off = self.bin_len
        self.bin_parts.append(data)
        self.bin_len += len(data)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        idx = len(self.bufferViews)
        self.bufferViews.append(bv)
        return idx

    def add_accessor(self, data_bytes, count, comp_type, acc_type, target=None, min_v=None, max_v=None):
        bv = self.push_bytes(data_bytes, target=target)
        acc = {
            "bufferView": bv,
            "componentType": comp_type,
            "count": count,
            "type": acc_type,
        }
        if min_v is not None:
            acc["min"] = min_v
        if max_v is not None:
            acc["max"] = max_v
        idx = len(self.accessors)
        self.accessors.append(acc)
        return idx

    def add_image(self, data_bytes, mime_type):
        bv = self.push_bytes(data_bytes)
        img_idx = len(self.images)
        self.images.append({"bufferView": bv, "mimeType": mime_type})
        tex_idx = len(self.textures)
        self.textures.append({"source": img_idx, "sampler": 0})
        return tex_idx

    def save(self, out_path, root_nodes):
        pad = (4 - (self.bin_len % 4)) % 4
        if pad:
            self.bin_parts.append(b"\x00" * pad)
            self.bin_len += pad
        bin_blob = b"".join(self.bin_parts)

        gltf = {
            "asset": {"version": "2.0", "generator": "lia-auto-rig-v1"},
            "scene": 0,
            "scenes": [{"nodes": root_nodes}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "skins": self.skins,
            "materials": self.materials,
            "textures": self.textures,
            "images": self.images,
            "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
            "accessors": self.accessors,
            "bufferViews": self.bufferViews,
            "buffers": [{"byteLength": len(bin_blob)}],
            "animations": self.animations,
        }
        json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
        jpad = (4 - (len(json_bytes) % 4)) % 4
        if jpad:
            json_bytes += b" " * jpad

        total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_blob)
        with open(out_path, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, total_len))
            f.write(struct.pack("<I4s", len(json_bytes), b"JSON"))
            f.write(json_bytes)
            f.write(struct.pack("<I4s", len(bin_blob), b"BIN\x00"))
            f.write(bin_blob)


# ---------------------------------------------------------------------------
# Process one hero model end-to-end
# ---------------------------------------------------------------------------
def process_hero(spec, src_dir, dst_dir):
    src_path = os.path.join(src_dir, spec["src"])
    dst_path = os.path.join(dst_dir, spec["dst"])
    gltf, bin_data = read_glb(src_path)

    prim = gltf["meshes"][0]["primitives"][0]
    attrs = prim["attributes"]
    positions = extract_accessor(gltf, bin_data, attrs["POSITION"])
    normals = extract_accessor(gltf, bin_data, attrs["NORMAL"])
    uvs = extract_accessor(gltf, bin_data, attrs["TEXCOORD_0"])
    indices = extract_accessor(gltf, bin_data, prim["indices"])

    # Normalize: ground at y=0, center X on body, scale to target height
    min_y = min(p[1] for p in positions)
    max_y = max(p[1] for p in positions)
    raw_h = max_y - min_y
    scale = spec["height"] / raw_h

    # Center X using torso/core vertices (ignore asymmetric weapon like Antokha's barbell)
    core_xs = [p[0] for p in positions if (p[1] - min_y) > 0.55 * raw_h]
    cx = (min(core_xs) + max(core_xs)) * 0.5 if core_xs else 0.0
    # Center Z using core vertices (so body sits at z=0 and barbell/hood extends naturally)
    core_zs = [p[2] for p in positions if (p[1] - min_y) > 0.55 * raw_h] if spec["rig"] == "humanoid" else [p[2] for p in positions]
    cz = (min(core_zs) + max(core_zs)) * 0.5 if core_zs else 0.0

    norm_pos = [((x - cx) * scale, (y - min_y) * scale, (z - cz) * scale) for (x, y, z) in positions]
    H = spec["height"]

    # Build rig + weights
    if spec["rig"] == "humanoid":
        bones, joint_world, joints4, weights4 = rig_humanoid(
            norm_pos, indices, H, is_barbell=spec.get("barbell", False)
        )
    elif spec["rig"] == "tractor":
        bones, joint_world, joints4, weights4 = rig_vehicle(norm_pos, indices, H, mode="tractor")
    elif spec["rig"] == "bus":
        bones, joint_world, joints4, weights4 = rig_vehicle(norm_pos, indices, H, mode="bus")
    else:
        raise ValueError(f"Unknown rig: {spec['rig']}")

    # Assemble new GLB
    w = GLBWriter()

    # Optimize textures:
    #   image 0 = baseColor -> 1024px JPEG q=86
    #   image 1 = metallicRoughness -> 512px JPEG q=90
    #   image 2 = normal -> 1024px JPEG q=92
    tex_profiles = [(1024, True, 86), (512, True, 90), (1024, True, 92)]
    for idx, img in enumerate(gltf.get("images", [])):
        bv = gltf["bufferViews"][img["bufferView"]]
        raw_img = bin_data[bv["byteOffset"]:bv["byteOffset"] + bv["byteLength"]]
        max_dim, as_jpg, qual = tex_profiles[idx] if idx < len(tex_profiles) else (512, True, 85)
        opt_bytes, opt_mime = optimize_image(raw_img, img.get("mimeType", "image/png"), max_dim, as_jpg, qual)
        w.add_image(opt_bytes, opt_mime)

    # Preserve material definition
    w.materials = gltf.get("materials", [])

    # Pack mesh geometry + skinning attributes
    pos_flat = [c for p in norm_pos for c in p]
    nor_flat = [c for n in normals for c in n]
    uv_flat = [c for t in uvs for c in t]
    j_flat = [c for j in joints4 for c in j]
    w_flat = [c for wt in weights4 for c in wt]

    p_min = [min(p[k] for p in norm_pos) for k in range(3)]
    p_max = [max(p[k] for p in norm_pos) for k in range(3)]

    acc_pos = w.add_accessor(struct.pack(f"<{len(pos_flat)}f", *pos_flat), len(norm_pos), 5126, "VEC3", 34962, p_min, p_max)
    acc_nor = w.add_accessor(struct.pack(f"<{len(nor_flat)}f", *nor_flat), len(normals), 5126, "VEC3", 34962)
    acc_uv = w.add_accessor(struct.pack(f"<{len(uv_flat)}f", *uv_flat), len(uvs), 5126, "VEC2", 34962)
    acc_j = w.add_accessor(struct.pack(f"<{len(j_flat)}B", *j_flat), len(joints4), 5121, "VEC4", 34962)
    acc_w = w.add_accessor(struct.pack(f"<{len(w_flat)}f", *w_flat), len(weights4), 5126, "VEC4", 34962)
    acc_idx = w.add_accessor(struct.pack(f"<{len(indices)}I", *indices), len(indices), 5125, "SCALAR", 34963)

    w.meshes.append({
        "name": "HeroMesh",
        "primitives": [{
            "attributes": {
                "POSITION": acc_pos,
                "NORMAL": acc_nor,
                "TEXCOORD_0": acc_uv,
                "JOINTS_0": acc_j,
                "WEIGHTS_0": acc_w,
            },
            "indices": acc_idx,
            "material": 0,
        }],
    })

    # Build node hierarchy:
    #   node 0: HeroRoot (children: [1 (Mesh), 2 (SkeletonRoot)])
    #   node 1: HeroMeshNode (mesh: 0, skin: 0)
    #   nodes 2..2+B-1: bones
    joint_node_ids = [2 + i for i in range(len(bones))]
    children_map = defaultdict(list)
    for b_idx, (_, parent_idx) in enumerate(bones):
        if parent_idx >= 0:
            children_map[parent_idx].append(joint_node_ids[b_idx])

    w.nodes.append({"name": "HeroRoot", "children": [1, 2]})
    w.nodes.append({"name": "HeroMesh", "mesh": 0, "skin": 0})
    for b_idx, (b_name, parent_idx) in enumerate(bones):
        wx, wy, wz = joint_world[b_idx]
        if parent_idx >= 0:
            px, py, pz = joint_world[parent_idx]
            local_t = [wx - px, wy - py, wz - pz]
        else:
            local_t = [wx, wy, wz]
        node = {"name": b_name, "translation": local_t}
        if children_map[b_idx]:
            node["children"] = children_map[b_idx]
        w.nodes.append(node)

    # Inverse bind matrices
    ibm_flat = []
    for (wx, wy, wz) in joint_world:
        ibm_flat.extend(inv_bind_mat4(wx, wy, wz))
    acc_ibm = w.add_accessor(struct.pack(f"<{len(ibm_flat)}f", *ibm_flat), len(bones), 5126, "MAT4")
    w.skins.append({
        "name": "HeroRig",
        "inverseBindMatrices": acc_ibm,
        "joints": joint_node_ids,
        "skeleton": joint_node_ids[0],
    })

    # Animations
    if spec["rig"] == "humanoid":
        anim_defs = build_humanoid_animations(joint_world, joint_node_ids, H, spec.get("attack_style", "heavy"))
    else:
        anim_defs = build_vehicle_animations(joint_world, joint_node_ids, H, mode=spec["rig"])

    for ad in anim_defs:
        channels = []
        samplers = []
        for tr in ad["tracks"]:
            t_min = [min(tr["times"])]
            t_max = [max(tr["times"])]
            in_acc = w.add_accessor(struct.pack(f"<{len(tr['times'])}f", *tr["times"]), len(tr["times"]), 5126, "SCALAR", None, t_min, t_max)
            atype = "VEC4" if tr["path"] == "rotation" else "VEC3"
            comps = 4 if atype == "VEC4" else 3
            out_acc = w.add_accessor(struct.pack(f"<{len(tr['values'])}f", *tr["values"]), len(tr["values"]) // comps, 5126, atype)
            s_idx = len(samplers)
            samplers.append({"input": in_acc, "output": out_acc, "interpolation": "LINEAR"})
            channels.append({"sampler": s_idx, "target": {"node": tr["node"], "path": tr["path"]}})
        w.animations.append({"name": ad["name"], "channels": channels, "samplers": samplers})

    w.save(dst_path, [0])
    in_mb = os.path.getsize(src_path) / (1024 * 1024)
    out_mb = os.path.getsize(dst_path) / (1024 * 1024)
    print(f"OK {spec['dst']:26s} | rig={spec['rig']:8s} ({len(bones):2d} bones) | {in_mb:5.2f} MB -> {out_mb:4.2f} MB | anims={len(w.animations)}")


def main():
    src_dir = sys.argv[1] if len(sys.argv) > 1 else "/Users/ruslansabirov/.gemini/antigravity/brain/b780bd65-5cfb-47a5-a23d-08fb53599843/scratch/raw_models"
    repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
    dst_dir = sys.argv[2] if len(sys.argv) > 2 else os.path.join(repo_root, "client-godot/art/heroes")
    os.makedirs(dst_dir, exist_ok=True)
    for spec in HEROES:
        process_hero(spec, src_dir, dst_dir)


if __name__ == "__main__":
    main()
