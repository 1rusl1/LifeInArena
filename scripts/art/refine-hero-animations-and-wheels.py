#!/usr/bin/env python3
"""
Refine animations and Khalyapov bus wheel skinning directly on the 10 hero GLBs
in client-godot/art/heroes/ without touching textures, morph targets, or Bus/Rider splits:
  1. kapitan_khalyapov.glb: isolate the 4 wheel bones strictly to the 4 tight wheel tire
     cylinders around exact measured axles (y=0.13, z=+0.34/-0.35, |x|>0.27, r=0.135)
     with ZERO chassis bleed so only the 4 wheels spin (like Traktor Zakirov).
  2. All 8 humanoid hero GLBs:
     - Running_A: compact, grounded stride (thigh +-0.18 rad, natural knee bend on lift,
       zero awkward wide leg swinging).
     - 1H_Melee_Attack_Chop: bold, readable melee strike (clear wind-up, torso twist,
       forward lunge, and snappy follow-through).
"""

import json
import math
import os
import struct

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERO_DIR = os.path.join(ROOT, "client-godot", "art", "heroes")

HUMANOIDS = [
    ("serzhant_agliev.glb",    1.78, "heavy"),
    ("latfullin_nechisty.glb", 1.72, "cast"),
    ("sun_hui_liao.glb",       1.72, "fast"),
    ("tanya_zabraeva.glb",     1.70, "heavy"),
    ("sibagat.glb",            1.74, "cast"),
    ("johnny_narkoman.glb",    1.70, "fast"),
    ("pono_sina.glb",          1.74, "fast"),
    ("antokha_vasilevsky.glb", 1.74, "barbell"),
]


def euler_to_quat(rx, ry, rz):
    cx, sx = math.cos(rx * 0.5), math.sin(rx * 0.5)
    cy, sy = math.cos(ry * 0.5), math.sin(ry * 0.5)
    cz, sz = math.cos(rz * 0.5), math.sin(rz * 0.5)
    x = sx * cy * cz + cx * sy * sz
    y = cx * sy * cz - sx * cy * sz
    z = cx * cy * sz + sx * sy * cz
    w = cx * cy * cz - sx * sy * sz
    n = math.sqrt(x * x + y * y + z * z + w * w) or 1.0
    return [x / n, y / n, z / n, w / n]


def read_glb(path):
    with open(path, "rb") as f:
        magic, ver, length = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF"
        jlen, jtype = struct.unpack("<II", f.read(8))
        gltf = json.loads(f.read(jlen).decode("utf-8"))
        blen, btype = struct.unpack("<II", f.read(8))
        blob = bytearray(f.read(blen))
    return gltf, blob


def write_glb(path, gltf, blob):
    jbytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(jbytes) % 4:
        jbytes += b" "
    while len(blob) % 4:
        blob.append(0)
    gltf["buffers"][0]["byteLength"] = len(blob)
    # re-encode with updated byteLength
    jbytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(jbytes) % 4:
        jbytes += b" "
    total = 12 + 8 + len(jbytes) + 8 + len(blob)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<II", len(jbytes), 0x4E4F534A))
        f.write(jbytes)
        f.write(struct.pack("<II", len(blob), 0x004E4942))
        f.write(blob)


def read_accessor(gltf, blob, acc_idx):
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    cnt = acc["count"]
    ctype = acc["componentType"]
    atype = acc["type"]
    fmt_c = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}[ctype]
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[atype]
    stride = bv.get("byteStride", struct.calcsize(fmt_c) * ncomp)
    out = []
    for i in range(cnt):
        vals = struct.unpack_from("<" + fmt_c * ncomp, blob, off + i * stride)
        out.append(vals[0] if ncomp == 1 else vals)
    return out


def overwrite_accessor_floats(gltf, blob, acc_idx, flat_values):
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[acc["type"]]
    assert len(flat_values) == acc["count"] * ncomp, (len(flat_values), acc["count"] * ncomp)
    for i, v in enumerate(flat_values):
        struct.pack_into("<f", blob, off + i * 4, float(v))


def overwrite_accessor_joints_vec4(gltf, blob, acc_idx, rows):
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    assert acc["type"] == "VEC4" and len(rows) == acc["count"]
    if acc["componentType"] == 5121:
        for i, (a, b, c, d) in enumerate(rows):
            struct.pack_into("<BBBB", blob, off + i * 4, a, b, c, d)
    elif acc["componentType"] == 5123:
        for i, (a, b, c, d) in enumerate(rows):
            struct.pack_into("<HHHH", blob, off + i * 8, a, b, c, d)
    else:
        raise AssertionError(f"Unsupported JOINTS_0 componentType: {acc['componentType']}")


def sample_track(times, path, fn):
    vals = []
    prev_q = None
    dur = times[-1] or 1.0
    for t in times:
        u = t / dur
        v = fn(u)
        if path == "rotation":
            if prev_q is not None:
                if sum(a * b for a, b in zip(prev_q, v)) < 0.0:
                    v = [-c for c in v]
            prev_q = v
        vals.extend(v)
    return vals


def patch_humanoid(filename, H, attack_style):
    path = os.path.join(HERO_DIR, filename)
    gltf, blob = read_glb(path)
    joints = gltf["skins"][0]["joints"]
    node_to_bone = {nid: idx for idx, nid in enumerate(joints)}
    hip_node = gltf["nodes"][joints[0]]
    hip_y = hip_node.get("translation", [0.0, 0.48 * H, 0.0])[1]

    # Compact, grounded stride for Running_A (tight leg swing +-0.18 rad, natural knee bend on lift)
    run_fns = {
        (0, "translation"): lambda u: [0.0, hip_y + abs(math.sin(u * math.tau)) * 0.032 * H - 0.012 * H, 0.0],
        (0, "rotation"):    lambda u: euler_to_quat(0.06, math.sin(u * math.tau) * 0.06, math.cos(u * math.tau) * 0.025),
        (1, "rotation"):    lambda u: euler_to_quat(0.07, -math.sin(u * math.tau) * 0.07, 0.0),
        (2, "rotation"):    lambda u: euler_to_quat(0.05, -math.sin(u * math.tau) * 0.08, 0.0),
        (3, "rotation"):    lambda u: euler_to_quat(-0.08, math.sin(u * math.tau) * 0.05, 0.0),
        # Left leg (8: thigh, 9: shin)
        (8, "rotation"):    lambda u: euler_to_quat(math.sin(u * math.tau) * 0.18, 0.0, -0.06),
        (9, "rotation"):    lambda u: euler_to_quat(max(0.0, math.sin(u * math.tau + 0.55)) * 0.26, 0.0, 0.02),
        # Right leg (10: thigh, 11: shin)
        (10, "rotation"):   lambda u: euler_to_quat(-math.sin(u * math.tau) * 0.18, 0.0, 0.06),
        (11, "rotation"):   lambda u: euler_to_quat(max(0.0, -math.sin(u * math.tau + 0.55)) * 0.26, 0.0, -0.02),
        # Arms compact and rhythmic
        (4, "rotation"):    lambda u: euler_to_quat(-math.sin(u * math.tau) * 0.22, 0.0, -0.14),
        (5, "rotation"):    lambda u: euler_to_quat(-0.24 - max(0.0, math.sin(u * math.tau)) * 0.12, 0.0, -0.04),
        (6, "rotation"):    lambda u: euler_to_quat(math.sin(u * math.tau) * (0.14 if attack_style == "barbell" else 0.22), 0.0, 0.14),
        (7, "rotation"):    lambda u: euler_to_quat(-0.14 if attack_style == "barbell" else (-0.24 - max(0.0, -math.sin(u * math.tau)) * 0.12), 0.0, 0.04),
    }

    # Bold, unmistakable melee strike for 1H_Melee_Attack_Chop
    def strike_arm(u):
        if u < 0.30:
            t = u / 0.30
            return -1.65 * math.sin(t * math.pi * 0.5)
        elif u < 0.62:
            t = (u - 0.30) / 0.32
            return -1.65 + 3.00 * (t * t)
        else:
            t = (u - 0.62) / 0.38
            return 1.35 * (1.0 - t)

    def torso_yaw(u):
        if u < 0.30:
            return -0.48 * math.sin((u / 0.30) * math.pi * 0.5)
        elif u < 0.65:
            t = (u - 0.30) / 0.35
            return -0.48 + 1.00 * t
        else:
            t = (u - 0.65) / 0.35
            return 0.52 * (1.0 - t)

    def lunge_z(u):
        if u < 0.30:
            return -0.04 * H * math.sin((u / 0.30) * math.pi * 0.5)
        elif u < 0.62:
            t = (u - 0.30) / 0.32
            return -0.04 * H + 0.17 * H * math.sin(t * math.pi * 0.5)
        else:
            t = (u - 0.62) / 0.38
            return 0.13 * H * (1.0 - t)

    atk_fns = {
        (0, "translation"): lambda u: [0.0, hip_y - math.sin(u * math.pi) * 0.045 * H, lunge_z(u)],
        (1, "rotation"):    lambda u: euler_to_quat(0.28 * math.sin(u * math.pi), torso_yaw(u), 0.0),
        (2, "rotation"):    lambda u: euler_to_quat(0.24 * math.sin(u * math.pi), torso_yaw(u) * 0.9, 0.0),
        (6, "rotation"):    lambda u: euler_to_quat(strike_arm(u), -0.18 * math.sin(u * math.pi), 0.14),
        (7, "rotation"):    lambda u: euler_to_quat(-0.18 - 0.55 * math.sin(u * math.pi), 0.0, 0.0),
        (4, "rotation"):    lambda u: euler_to_quat(-0.55 * math.sin(u * math.pi), 0.0, -0.18),
        (5, "rotation"):    lambda u: euler_to_quat(-0.45 * math.sin(u * math.pi), 0.0, 0.0),
    }

    updated_tracks = 0
    for anim in gltf.get("animations", []):
        table = run_fns if anim["name"] == "Running_A" else (atk_fns if anim["name"] == "1H_Melee_Attack_Chop" else None)
        if not table:
            continue
        for ch in anim["channels"]:
            nid = ch["target"]["node"]
            tpath = ch["target"]["path"]
            b_idx = node_to_bone.get(nid)
            fn = table.get((b_idx, tpath))
            if not fn:
                continue
            smp = anim["samplers"][ch["sampler"]]
            times = read_accessor(gltf, blob, smp["input"])
            vals = sample_track(times, tpath, fn)
            overwrite_accessor_floats(gltf, blob, smp["output"], vals)
            updated_tracks += 1

    # Clean arm <-> leg/hip weight contamination (prevents finger/hand stretching during walk)
    prim = gltf["meshes"][0]["primitives"][0]
    pos_acc = prim["attributes"]["POSITION"]
    j_acc = prim["attributes"]["JOINTS_0"]
    w_acc = prim["attributes"]["WEIGHTS_0"]
    positions = read_accessor(gltf, blob, pos_acc)
    j_rows = read_accessor(gltf, blob, j_acc)
    w_rows = read_accessor(gltf, blob, w_acc)
    ARM_BONES = {4, 5, 6, 7}
    FOREARM_BONES = {5, 7}
    LEG_HIP_BONES = {0, 8, 9, 10, 11}
    fixed_verts = 0
    new_j = []
    new_w = []
    for (x, y, z), jr, wr in zip(positions, j_rows, w_rows):
        arm_w = sum(w for j, w in zip(jr, wr) if j in ARM_BONES and w > 1e-4)
        fore_w = sum(w for j, w in zip(jr, wr) if j in FOREARM_BONES and w > 1e-4)
        leg_w = sum(w for j, w in zip(jr, wr) if j in LEG_HIP_BONES and w > 1e-4)
        if fore_w > 1e-4 and leg_w > 1e-4:
            fixed_verts += 1
            if arm_w >= leg_w:
                # Hand/forearm vertex: strip leg & hip weights so legs never pull fingers
                pairs = [(j, w) for j, w in zip(jr, wr) if j not in LEG_HIP_BONES and w > 1e-4]
                if not pairs:
                    pairs = [(5 if x >= 0 else 7, 1.0)]
            else:
                # Leg/hip vertex: strip forearm/hand weights so arms never pull thighs/hips
                pairs = [(j, w) for j, w in zip(jr, wr) if j not in FOREARM_BONES and not (j in (4, 6) and y < 0.55 * H) and w > 1e-4]
                if not pairs:
                    pairs = [(0, 1.0)]
            tot = sum(w for _, w in pairs) or 1.0
            pairs = sorted([(j, w / tot) for j, w in pairs], key=lambda t: -t[1])[:4]
            while len(pairs) < 4:
                pairs.append((0, 0.0))
            new_j.append(tuple(p[0] for p in pairs))
            new_w.extend(p[1] for p in pairs)
        else:
            new_j.append(jr)
            new_w.extend(wr)
    if fixed_verts:
        overwrite_accessor_joints_vec4(gltf, blob, j_acc, new_j)
        overwrite_accessor_floats(gltf, blob, w_acc, new_w)

    # Straighten outward-splayed ("duck") feet smoothly around each ankle pivot (idempotent)
    norm_acc = prim["attributes"].get("NORMAL")
    normals = read_accessor(gltf, blob, norm_acc) if norm_acc is not None else None
    y_min = min(p[1] for p in positions)
    y_max = max(p[1] for p in positions)
    H_mesh = max(0.01, y_max - y_min)
    new_pos = [list(p) for p in positions]
    new_norm = [list(n) for n in normals] if normals is not None else None
    foot_log = []
    for side_sign, target_deg in ((+1, 3.0), (-1, -3.0)):
        fpts = [p for p in positions if (p[1] - y_min) < 0.11 * H_mesh and p[0] * side_sign > 0.02]
        if len(fpts) < 12:
            continue
        mx = sum(p[0] for p in fpts) / len(fpts)
        mz = sum(p[2] for p in fpts) / len(fpts)
        sxx = sum((p[0] - mx) ** 2 for p in fpts)
        szz = sum((p[2] - mz) ** 2 for p in fpts)
        sxz = sum((p[0] - mx) * (p[2] - mz) for p in fpts)
        cur_ang = 0.5 * math.atan2(2.0 * sxz, szz - sxx)
        cur_deg = math.degrees(cur_ang)
        # Only straighten when splayed outward beyond target
        if cur_deg * side_sign <= abs(target_deg) + 1.5:
            continue
        corr = math.radians(target_deg) - cur_ang
        # Pivot at ankle center (y in 0.09..0.16 H)
        apts = [p for p in positions if 0.09 * H_mesh <= (p[1] - y_min) <= 0.16 * H_mesh and p[0] * side_sign > 0.02]
        px = (sum(p[0] for p in apts) / len(apts)) if apts else mx
        pz = (sum(p[2] for p in apts) / len(apts)) if apts else mz
        for i, (x, y, z) in enumerate(positions):
            if x * side_sign <= 0.015:
                continue
            yn = (y - y_min) / H_mesh
            if yn >= 0.18:
                continue
            if yn <= 0.08:
                w = 1.0
            else:
                t = (yn - 0.08) / 0.10
                w = 1.0 - (t * t * (3.0 - 2.0 * t))
            ang = corr * w
            ca, sa = math.cos(ang), math.sin(ang)
            dx, dz = x - px, z - pz
            # Rotate around +Y so positive angle rotates +Z toward +X (matching atan2(x, z))
            new_pos[i][0] = px + dx * ca + dz * sa
            new_pos[i][2] = pz - dx * sa + dz * ca
            if new_norm is not None:
                nx, ny, nz = new_norm[i]
                new_norm[i][0] = nx * ca + nz * sa
                new_norm[i][2] = -nx * sa + nz * ca
        foot_log.append(f"{'L' if side_sign > 0 else 'R'}:{cur_deg:+.1f}->{target_deg:+.1f}")

    if foot_log:
        flat_p = [c for p in new_pos for c in p]
        overwrite_accessor_floats(gltf, blob, pos_acc, flat_p)
        gltf["accessors"][pos_acc]["min"] = [min(p[k] for p in new_pos) for k in range(3)]
        gltf["accessors"][pos_acc]["max"] = [max(p[k] for p in new_pos) for k in range(3)]
        if new_norm is not None:
            flat_n = [c for n in new_norm for c in n]
            overwrite_accessor_floats(gltf, blob, norm_acc, flat_n)

    write_glb(path, gltf, blob)
    print(f"OK humanoid {filename}: updated {updated_tracks} tracks, separated {fixed_verts} arm/leg verts, feet={foot_log}")


def patch_khalyapov_wheels():
    path = os.path.join(HERO_DIR, "kapitan_khalyapov.glb")
    gltf, blob = read_glb(path)
    joints = gltf["skins"][0]["joints"]
    assert len(joints) == 6, f"Expected 6 vehicle joints, got {len(joints)}"

    # Exact wheel axle positions measured from BusMesh geometry (H=1.68, z_front=+0.34, z_rear=-0.35, y=0.13)
    ch_node = gltf["nodes"][joints[0]]
    ch_pos = ch_node.get("translation", [0.0, 0.5376, 0.0])
    wheel_world = {
        2: (+0.34, 0.13, +0.34),  # wheel_fl
        3: (-0.34, 0.13, +0.34),  # wheel_fr
        4: (+0.34, 0.13, -0.35),  # wheel_rl
        5: (-0.34, 0.13, -0.35),  # wheel_rr
    }
    # Update wheel joint local translations (relative to chassis joint 0)
    for b_idx, (wx, wy, wz) in wheel_world.items():
        gltf["nodes"][joints[b_idx]]["translation"] = [
            wx - ch_pos[0],
            wy - ch_pos[1],
            wz - ch_pos[2],
        ]

    # Update inverseBindMatrices for the 4 wheel bones (column-major 4x4 translation(-world))
    ibm_acc = gltf["skins"][0]["inverseBindMatrices"]
    ibms = read_accessor(gltf, blob, ibm_acc)
    flat_ibms = []
    for b_idx, mat in enumerate(ibms):
        m = list(mat)
        if b_idx in wheel_world:
            wx, wy, wz = wheel_world[b_idx]
            m = [
                1.0, 0.0, 0.0, 0.0,
                0.0, 1.0, 0.0, 0.0,
                0.0, 0.0, 1.0, 0.0,
                -wx, -wy, -wz, 1.0,
            ]
        flat_ibms.extend(m)
    overwrite_accessor_floats(gltf, blob, ibm_acc, flat_ibms)

    # Re-skin BusMesh (mesh 0) strictly: ONLY tight tire cylinders get wheel bone weight=1.0,
    # 100% of bus hull gets chassis bone 0 weight=1.0 (ZERO Laplacian bleed!)
    bus_prim = gltf["meshes"][0]["primitives"][0]
    pos_acc = bus_prim["attributes"]["POSITION"]
    j_acc = bus_prim["attributes"]["JOINTS_0"]
    w_acc = bus_prim["attributes"]["WEIGHTS_0"]
    positions = read_accessor(gltf, blob, pos_acc)

    new_joints = []
    new_weights = []
    wheel_counts = {2: 0, 3: 0, 4: 0, 5: 0}
    WHEEL_RAD = 0.135
    for x, y, z in positions:
        assigned = 0
        if y < 0.255 and abs(x) > 0.27:
            is_front = z >= 0.0
            is_left = x >= 0.0
            cand = 2 if (is_front and is_left) else 3 if (is_front and not is_left) else 4 if (not is_front and is_left) else 5
            _, cy, cz = wheel_world[cand]
            if math.hypot(y - cy, z - cz) < WHEEL_RAD:
                assigned = cand
                wheel_counts[cand] += 1
        new_joints.append((assigned, 0, 0, 0))
        new_weights.extend([1.0, 0.0, 0.0, 0.0])

    overwrite_accessor_joints_vec4(gltf, blob, j_acc, new_joints)
    overwrite_accessor_floats(gltf, blob, w_acc, new_weights)

    write_glb(path, gltf, blob)
    print(f"OK kapitan_khalyapov.glb: isolated 4 wheel cylinders {wheel_counts} out of {len(positions)} BusMesh verts (zero chassis bleed)")


if __name__ == "__main__":
    for fname, h, style in HUMANOIDS:
        patch_humanoid(fname, h, style)
    patch_khalyapov_wheels()
