"""Cross-check packed data directly against the 3.9c MPQ and its recipe registrations."""

import argparse
import collections
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import struct
import subprocess
from objects import Archive

ROOT = Path(__file__).resolve().parents[2]
SHA = "02a7901230963386347df738e292e4a0bc6dbfd47d062d502986ec88f0bbea34"


def spreadsheet(raw):
    rows = collections.defaultdict(dict)
    col = row = 1
    for line in raw.decode("utf-8-sig").splitlines():
        if line.startswith("C;") and ";K" in line:
            address, _, cell = line.partition(";K")
            for axis, pos in re.findall(r";([XY])(\d+)", address):
                if axis == "X":
                    col = int(pos)
                else:
                    row = int(pos)
            if cell.startswith('"'):
                cell = cell[1:-1].replace('""', '"')
            elif re.fullmatch(r"-?\d+", cell):
                cell = int(cell)
            else:
                try:
                    cell = float(cell)
                except ValueError:
                    pass
            rows[row][col] = cell
    labels = rows.pop(1)
    return {
        str(row[1]): {labels[i]: value for i, value in row.items() if i in labels}
        for row in rows.values()
        if 1 in row
    }


def profile(raw):
    records = {}
    current = None
    for line in raw.decode("utf-8-sig").splitlines():
        if line.startswith("[") and line.endswith("]"):
            current = records.setdefault(line[1:-1], {})
        elif current is not None and "=" in line:
            key, value = line.split("=", 1)
            current[key] = value.strip().strip('"')
    return records


def object_file(raw, ability=False):
    stream = io.BytesIO(raw)

    def take(fmt):
        return struct.unpack("<" + fmt, stream.read(struct.calcsize("<" + fmt)))

    take("i")
    for group in range(2):
        for _ in range(take("i")[0]):
            original, alias, count = take("4s4si")
            ident = (alias if any(alias) else original).decode("ascii")
            record = {}
            for _ in range(count):
                key, kind = take("4si")
                key = key.decode("ascii")
                if ability:
                    level, column = take("ii")
                if kind == 3:
                    value = b"".join(iter(lambda: stream.read(1), b"\x00")).decode(
                        "utf8"
                    )
                else:
                    value = take("i" if kind == 0 else "f")[0]
                take("4s")
                if ability:
                    fields = {
                        "amcs": "Cost",
                        "acdn": "Cool",
                        "adur": "Dur",
                        "abuf": "BuffID",
                        "ahdu": "HeroDur",
                        "aare": "Area",
                        "aran": "Rng",
                        "atar": "targs",
                    }
                    key = fields.get(
                        key, "Data" + chr(64 + column) if column else key
                    ) + (str(level) if level else "")
                record[key] = value
            yield ident, original.decode("ascii"), record
    assert stream.tell() == len(raw)


def literal(value):
    if value.startswith("'"):
        return int.from_bytes(value[1:-1].encode("latin1"), "big")
    return int(value.replace("$", "0x"), 0)


def audit(arc, packed):
    sections = {
        "items": (["ItemData"], ["Item"]),
        "abilities": (
            ["AbilityData"],
            [
                r + "Ability"
                for r in [
                    "Common",
                    "Campaign",
                    "Human",
                    "Orc",
                    "Undead",
                    "NightElf",
                    "Neutral",
                    "Item",
                ]
            ],
        ),
        "units": (
            ["UnitData", "UnitBalance", "UnitAbilities", "UnitWeapons", "UnitUI"],
            [
                r + "Unit"
                for r in [
                    "Common",
                    "Campaign",
                    "Human",
                    "Orc",
                    "Undead",
                    "NightElf",
                    "Neutral",
                ]
            ],
        ),
        "upgrades": (
            ["UpgradeData"],
            [
                r + "Upgrade"
                for r in [
                    "Common",
                    "Campaign",
                    "Human",
                    "Orc",
                    "Undead",
                    "NightElf",
                    "Neutral",
                ]
            ],
        ),
    }
    counts = {}
    for cat, (tables, profiles) in sections.items():
        expected = {}

        def merge(rows):
            for key, fields in rows.items():
                expected.setdefault(key, {}).update(fields)

        for t in tables:
            merge(spreadsheet(arc.read("Units\\" + t + ".slk")))
        for t in profiles:
            for ending in ["Func", "Strings"]:
                merge(profile(arc.read("Units\\" + t + ending + ".txt")))
        if cat == "abilities":
            for ident, base, fields in object_file(arc.read("war3map.w3a"), True):
                expected.setdefault(ident, {"code": base}).update(fields)
        actual = packed[cat]
        assert expected.keys() == actual.keys(), (cat, expected.keys() ^ actual.keys())
        for ident, fields in expected.items():
            assert fields == actual[ident], (
                cat,
                ident,
                [
                    (k, v, actual[ident].get(k))
                    for k, v in fields.items()
                    if v != actual[ident].get(k)
                ][:5],
            )
        counts[cat] = {
            "records": len(expected),
            "fields": sum(map(len, expected.values())),
        }
    buffs = {
        key: {"base": base, **fields}
        for key, base, fields in object_file(arc.read("war3map.w3h"))
    }
    assert packed["buffs"] == buffs
    assert packed["misc"] == profile(arc.read("war3mapMisc.txt"))
    jass = "\n".join(arc.read("scripts\\war3map.j").decode("utf-8-sig").splitlines())
    registrations = {}
    for fn in ["WL", "oM", "zm"]:
        entries = [
            list(map(literal, args.split(",")))
            for args in re.findall(r"^call " + fn + r"\(([^)]+)\)", jass, re.M)
        ]
        registrations[fn] = entries
    result = subprocess.run(
        ["node", str(Path(__file__).with_name("audit-recipes.cjs"))],
        input=json.dumps(registrations),
        text=True,
        capture_output=True,
    )
    if result.returncode:
        raise RuntimeError(result.stderr)
    counts["buffs"] = len(buffs)
    counts["miscFields"] = sum(map(len, packed["misc"].values()))
    counts["recipes"] = json.loads(result.stdout)
    assert packed["heroes"] == re.findall(r"^set Zi\[[^]]+\]='(....)'", jass, re.M)
    assert packed["waveNames"] == re.findall(
        r'^set hv\[[^]]+\]="([^"\r\n]+)"', jass, re.M
    )
    return counts


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--storm", required=True)
    args = cli.parse_args()
    path = ROOT / "reference/Life_in_Arena_v3_9_c.w3x"
    assert hashlib.sha256(path.read_bytes()).hexdigest() == SHA
    print(
        json.dumps(
            audit(
                Archive(path, args.storm),
                json.loads(
                    gzip.decompress((ROOT / "src/content/objects.json.gz").read_bytes())
                ),
            ),
            indent=2,
        )
    )
