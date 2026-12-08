"use strict";
const fs = require("node:fs/promises"),
  fsSync = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { execFileSync } = require("node:child_process");
const { downloadArtifact } = require("@electron/get");
const root = path.resolve(__dirname, ".."),
  dist = path.join(root, "dist"),
  version = require("../node_modules/electron/package.json").version;
async function application(dest) {
  await fs.mkdir(dest, { recursive: true });
  for (const name of ["src", "assets"])
    await fs.cp(path.join(root, name), path.join(dest, name), {
      recursive: true,
      filter: (source) => source !== path.join(root, "assets/icons"),
    });
  await fs.writeFile(
    path.join(dest, "package.json"),
    JSON.stringify({
      name: "life-in-arena",
      productName: "Life in Arena",
      version: require("../package.json").version,
      main: "src/desktop.cjs",
    }),
  );
  const deps = path.join(dest, "node_modules");
  await fs.mkdir(deps, { recursive: true });
  await fs.cp(path.join(root, "node_modules/ws"), path.join(deps, "ws"), {
    recursive: true,
  });
  const three = path.join(deps, "three");
  for (const file of [
    "LICENSE",
    "package.json",
    "build/three.module.js",
    "build/three.core.js",
    "examples/jsm/loaders/GLTFLoader.js",
    "examples/jsm/utils/BufferGeometryUtils.js",
    "examples/jsm/utils/SkeletonUtils.js",
  ]) {
    await fs.mkdir(path.dirname(path.join(three, file)), { recursive: true });
    await fs.copyFile(
      path.join(root, "node_modules/three", file),
      path.join(three, file),
    );
  }
}
async function extras(dest) {
  await fs.cp(path.join(root, "mods"), path.join(dest, "mods"), {
    recursive: true,
  });
  for (const name of ["README.md", "CREDITS.md"])
    if (fsSync.existsSync(path.join(root, name)))
      await fs.copyFile(path.join(root, name), path.join(dest, name));
}
async function brandWindows(file) {
  const { NtExecutable, NtExecutableResource, Resource, Data } = await import(
    "resedit"
  );
  const binary = NtExecutable.from(await fs.readFile(file), {
    ignoreCert: true,
  });
  const resources = NtExecutableResource.from(binary);
  const icons = Data.IconFile.from(
    await fs.readFile(path.join(root, "assets/arena.ico")),
  ).icons.map((i) => i.data);
  for (const entry of Resource.IconGroupEntry.fromEntries(resources.entries))
    Resource.IconGroupEntry.replaceIconsForResource(
      resources.entries,
      entry.id,
      entry.lang,
      icons,
    );
  for (const info of Resource.VersionInfo.fromEntries(resources.entries)) {
    const locale = { lang: 1033, codepage: 1200 };
    info.setStringValues(locale, {
      FileDescription: "Life in Arena",
      ProductName: "Life in Arena",
      InternalName: "Life in Arena",
      OriginalFilename: "Life in Arena.exe",
    });
    info.setFileVersion(
      ...require("../package.json").version.split(".").map(Number),
      0,
      1033,
    );
    info.outputToResourceEntries(resources.entries);
  }
  resources.outputResource(binary);
  await fs.writeFile(file, Buffer.from(binary.generate()));
}
async function pack() {
  await fs.mkdir(dist, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "arena-release-"));
  try {
    const windows = path.join(tmp, "Life-in-Arena-Windows-x64");
    await fs.mkdir(windows);
    const zip = await downloadArtifact({
      version,
      artifactName: "electron",
      platform: "win32",
      arch: "x64",
    });
    execFileSync("/usr/bin/ditto", ["-x", "-k", zip, windows]);
    await fs.rename(
      path.join(windows, "electron.exe"),
      path.join(windows, "Life in Arena.exe"),
    );
    await brandWindows(path.join(windows, "Life in Arena.exe"));
    await fs.rm(path.join(windows, "resources/default_app.asar"), {
      force: true,
    });
    await application(path.join(windows, "resources/app"));
    await extras(windows);
    const archive = path.join(tmp, "Life-in-Arena-Windows-x64.zip");
    execFileSync("/usr/bin/ditto", [
      "-c",
      "-k",
      "--keepParent",
      "--norsrc",
      windows,
      archive,
    ]);
    await fs.rename(archive, path.join(dist, path.basename(archive)));
    console.log("Windows x64 ZIP готов");
    if (process.platform === "darwin") {
      const mac = "Life in Arena.app",
        appPath = path.join(tmp, mac);
      const executable = require("electron");
      const source = path.resolve(path.dirname(executable), "../..");
      execFileSync("/usr/bin/ditto", [source, appPath]);
      const contents = path.join(appPath, "Contents"),
        res = path.join(contents, "Resources");
      await fs.rm(path.join(res, "default_app.asar"), { force: true });
      await application(path.join(res, "app"));
      const plist = path.join(contents, "Info.plist");
      for (const [key, val] of [
        ["CFBundleName", "Life in Arena"],
        ["CFBundleDisplayName", "Жизнь на арене"],
        ["CFBundleIdentifier", "org.lifeinarena.standalone"],
        ["CFBundleShortVersionString", require("../package.json").version],
      ])
        execFileSync("/usr/bin/plutil", [
          "-replace",
          key,
          "-string",
          val,
          plist,
        ]);
      if (fsSync.existsSync(path.join(root, "assets/arena.icns")))
        await fs.copyFile(
          path.join(root, "assets/arena.icns"),
          path.join(res, "electron.icns"),
        );
      execFileSync(
        "/usr/bin/codesign",
        ["--force", "--deep", "--sign", "-", appPath],
        { stdio: "pipe" },
      );
      const target = path.join(dist, mac);
      await fs.rm(target, { recursive: true, force: true });
      await fs.rename(appPath, target);
      await extras(dist);
      console.log("macOS " + process.arch + " APP готово");
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
}
pack().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
