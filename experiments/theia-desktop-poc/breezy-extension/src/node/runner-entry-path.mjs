import path from "node:path";

/** Resolve the child-process asset from app.asar.unpacked when running in Electron. */
export function resolveRunnerEntryPath(packageJsonPath) {
  if (typeof packageJsonPath !== "string" || !path.isAbsolute(packageJsonPath)) {
    throw new TypeError("An absolute extension package.json path is required.");
  }
  const asarSegment = `${path.sep}app.asar${path.sep}`;
  const unpackedPackageJsonPath = packageJsonPath.includes(asarSegment)
    ? packageJsonPath.replace(asarSegment, `${path.sep}app.asar.unpacked${path.sep}`)
    : packageJsonPath;
  return path.join(path.dirname(unpackedPackageJsonPath), "src", "node", "runner.mjs");
}
