"""Read object tables, localised profiles, terrain and skill overrides from a Warcraft III map."""

import argparse
import ctypes as ct
import gzip
import hashlib
import json
from pathlib import Path
import re
import struct


class Archive:
    def __init__(self, map_path, library):
        self.dll = ct.CDLL(library)
        self.handle = ct.c_void_p()
        if not self.dll.SFileOpenArchive(
            str(map_path).encode(), 0, 0, ct.byref(self.handle)
        ):
            raise OSError("Cannot open map")

    def read(self, name):
        handle = ct.c_void_p()
        if not self.dll.SFileOpenFileEx(
            self.handle, name.encode(), 0, ct.byref(handle)
        ):
            return b""
        size = self.dll.SFileGetFileSize(handle, None)
        buf = ct.create_string_buffer(size)
        out = ct.c_uint()
        try:
            if not self.dll.SFileReadFile(handle, buf, size, ct.byref(out), None):
                raise OSError(name)
            return buf.raw[: out.value]
        finally:
            self.dll.SFileCloseFile(handle)


def slk(blob):
    rows = {}
    fields = {}
    x = y = 1
    for line in blob.decode("utf-8-sig", "replace").splitlines():
        if not line.startswith("C;") or ";K" not in line:
            continue
        pos, value = line.split(";K", 1)
        for dim in pos.split(";")[1:]:
            if dim.startswith("X"):
                x = int(dim[1:])
            if dim.startswith("Y"):
                y = int(dim[1:])
        if value.startswith('"'):
            value = value[1:-1].replace('""', '"')
        else:
            try:
                value = (
                    float(value) if "." in value or "e" in value.lower() else int(value)
                )
            except ValueError:
                pass
        if y == 1:
            fields[x] = value
        elif x in fields:
            rows.setdefault(y, {})[fields[x]] = value
    return {str(row[fields[1]]): row for row in rows.values() if fields[1] in row}


def profiles(blob, objects):
    row = None
    for line in blob.decode("utf-8-sig", "replace").splitlines():
        if line.startswith("[") and line.endswith("]"):
            row = objects.setdefault(line[1:-1], {})
        elif row is not None and "=" in line:
            k, v = line.split("=", 1)
            row[k] = v.strip().strip('"')


def overrides(blob, ability):
    # The optimizer leaves extended / per-level fields in the binary object table.
    pos = 0

    def take(fmt):
        nonlocal pos
        result = struct.unpack_from("<" + fmt, blob, pos)
        pos += struct.calcsize("<" + fmt)
        return result[0] if len(result) == 1 else result

    version = take("i")
    fields = {
        "acdn": "Cool",
        "amcs": "Cost",
        "aare": "Area",
        "aran": "Rng",
        "adur": "Dur",
        "ahdu": "HeroDur",
        "acas": "Cast",
        "atar": "targs",
        "abuf": "BuffID",
        "alev": "levels",
        "arlv": "reqLevel",
    }
    for _ in range(2):
        for _ in range(take("i")):
            base, alias = take("4s4s")
            code = (base if alias == b"\0" * 4 else alias).decode("latin1")
            obj = ability.setdefault(code, {"code": base.decode("latin1")})
            for _ in range(take("i")):
                field, typ, lev, col = take("4siii")
                field = field.decode("latin1")
                if typ == 3:
                    end = blob.index(0, pos)
                    val = blob[pos:end].decode("utf-8", "replace")
                    pos = end + 1
                else:
                    val = take("i" if typ == 0 else "f")
                take("4s")
                basefield = fields.get(field) or (
                    "Data" + chr(64 + col) if 1 <= col <= 9 else field
                )
                obj[basefield + (str(lev) if lev else "")] = val


def scenery_objects(blob, extended=False):
    pos = 0

    def read(fmt):
        nonlocal pos
        values = struct.unpack_from("<" + fmt, blob, pos)
        pos += struct.calcsize("<" + fmt)
        return values[0] if len(values) == 1 else values

    read("i")
    result = {}
    for _ in range(2):
        for _ in range(read("i")):
            base, alias = read("4s4s")
            code = (base if alias == bytes(4) else alias).decode("ascii")
            obj = result[code] = {"base": base.decode("ascii")}
            for _ in range(read("i")):
                field, typ = read("4si")
                if extended:
                    read("ii")
                if typ == 3:
                    end = blob.index(0, pos)
                    value = blob[pos:end].decode("utf8", "replace")
                    pos = end + 1
                else:
                    value = read("i" if typ == 0 else "f")
                read("4s")
                obj[field.decode("ascii")] = value
    return result


def convert(arc, orders, out):
    data = {t: {} for t in ("units", "items", "abilities", "upgrades")}
    get = lambda file: arc.read("Units\\" + file)
    groups = {
        "units": ["UnitData", "UnitBalance", "UnitAbilities", "UnitWeapons", "UnitUI"],
        "items": ["ItemData"],
        "abilities": ["AbilityData"],
        "upgrades": ["UpgradeData"],
    }
    for table, names in groups.items():
        for n in names:
            for k, v in slk(get(n + ".slk")).items():
                data[table].setdefault(k, {}).update(v)
    for cat, part in [
        ("units", "Unit"),
        ("abilities", "Ability"),
        ("upgrades", "Upgrade"),
    ]:
        for race in [
            "Common",
            "Campaign",
            "Human",
            "Orc",
            "Undead",
            "NightElf",
            "Neutral",
        ] + (["Item"] if cat == "abilities" else []):
            for end in ["Func", "Strings"]:
                profiles(get(race + part + end + ".txt"), data[cat])
    for f in ["ItemFunc", "ItemStrings"]:
        profiles(get(f + ".txt"), data["items"])
    overrides(arc.read("war3map.w3a"), data["abilities"])
    jass = (
        arc.read("scripts\\war3map.j")
        .decode("utf-8-sig")
        .replace("\r\n", "\n")
        .replace("\r", "\n")
    )
    data["heroes"] = re.findall(r"^set Zi\[[^\]]+\]='(....)'", jass, re.M)
    data["waveNames"] = [
        x for x in re.findall(r'^set hv\[[^\]]+\]="([^"\n]+)"', jass, re.M)
    ]
    data["waveDescriptions"] = [
        s.replace('\\"', '"')
        for s in re.findall(r'^set OB\[[^\]]+\]="((?:\\.|[^"\\])*)"', jass, re.M)
    ]
    data["orders"] = {
        k: int(v)
        for k, v in re.findall(
            r"public static final int (\w+) = (?:[^;]*? : )?(\d+);", orders
        )
    }
    data["misc"] = {}
    data["buffs"] = scenery_objects(arc.read("war3map.w3h"))
    data["destructibles"] = scenery_objects(arc.read("war3map.w3b"))
    placements = arc.read("war3map.doo")
    magic, version, _, count = struct.unpack_from("<4siii", placements)
    if magic != b"W3do" or version != 7:
        raise ValueError("Unsupported doodad placement format")
    data["placedDestructibles"] = []
    record = struct.Struct("<4si7fBBi")
    for i in range(count):
        code, _, px, py, pz, angle, scale, sy, sz, flags, life, _ = record.unpack_from(
            placements, 16 + i * record.size
        )
        code = code.decode("ascii")
        if code in data["destructibles"] and data["destructibles"][code][
            "base"
        ] not in ("YTpc", "YTpb"):
            data["placedDestructibles"].append(
                [
                    code,
                    round(px, 2),
                    round(py, 2),
                    round(angle * 180 / 3.14159265359, 2),
                    round(scale, 3),
                    life,
                ]
            )
    profiles(arc.read("war3mapMisc.txt"), data["misc"])
    terrain = arc.read("war3map.w3e")
    pos = 13
    for _ in range(2):
        n = struct.unpack_from("<i", terrain, pos)[0]
        pos += 4 + n * 4
    width, height, x, y = struct.unpack_from("<iiff", terrain, pos)
    pos += 16
    data["terrain"] = {
        "width": width,
        "height": height,
        "x": x,
        "y": y,
        "tiles": [b & 15 for b in terrain[pos + 4 :: 7]],
        "heights": [
            struct.unpack_from("<H", terrain, pos + i * 7)[0]
            for i in range(width * height)
        ],
        "cliffs": [v & 15 for v in terrain[pos + 6 :: 7]],
    }
    pathing = arc.read("war3map.wpm")
    data["pathing"] = {
        "width": struct.unpack_from("<I", pathing, 8)[0],
        "height": struct.unpack_from("<I", pathing, 12)[0],
        "cells": pathing[16:].hex(),
    }
    out.mkdir(exist_ok=True, parents=True)
    (out / "objects.json.gz").write_bytes(
        gzip.compress(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )
    return jass, data


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("map", type=Path)
    p.add_argument("--storm", required=True)
    p.add_argument("--orders", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--script", type=Path)
    a = p.parse_args()
    j, data = convert(Archive(a.map, a.storm), a.orders.read_text(), a.out)
    if a.script:
        a.script.write_text(j)
    print({k: len(v) for k, v in data.items()})
    print("Map SHA-256", hashlib.sha256(a.map.read_bytes()).hexdigest())
