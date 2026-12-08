"""Export only the icons supplied by the scenario itself. Stock icons have local fallbacks."""

import argparse, gzip, hashlib, io, json, pathlib
from PIL import Image
from objects import Archive

p = argparse.ArgumentParser()
p.add_argument("map", type=pathlib.Path)
p.add_argument("--storm", required=True)
p.add_argument("--out", type=pathlib.Path, required=True)
args = p.parse_args()
arc = Archive(args.map, args.storm)
data = json.loads(
    gzip.decompress(pathlib.Path("src/content/objects.json.gz").read_bytes())
)
paths = {
    str(v).split(",")[0].lower()
    for k in ["units", "abilities", "items", "upgrades"]
    for o in data[k].values()
    for field, v in o.items()
    if field.lower() in ["art", "researchart", "scorescreenicon"] and v
}
index = {}
args.out.mkdir(parents=True, exist_ok=True)
for path in sorted(paths):
    blob = arc.read(path)
    if not blob:
        continue
    try:
        icon = Image.open(io.BytesIO(blob)).convert("RGBA")
        icon.thumbnail((80, 80))
        name = hashlib.sha1(path.encode()).hexdigest()[:14] + ".png"
        icon.save(args.out / name, optimize=True)
        index[path] = name
    except (OSError, ValueError, NotImplementedError):
        pass
(args.out / "index.json").write_text(json.dumps(index, separators=(",", ":")))
print(len(index), "custom icons")
