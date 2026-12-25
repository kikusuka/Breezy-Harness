import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Resolve a requested project root only when it is explicitly listed by the
 * active Theia multi-root workspace file. A renderer-provided path is never
 * trusted on its own.
 */
export function resolveConfiguredWorkspaceRoot(workspaceFilePath, requestedRootPath, folders) {
    if (typeof workspaceFilePath !== "string" || !workspaceFilePath.trim()
        || typeof requestedRootPath !== "string" || !requestedRootPath.trim()
        || !Array.isArray(folders)) {
        throw new Error("A valid workspace file, project root, and configured folder list are required.");
    }

    const requested = path.resolve(requestedRootPath);
    const configured = new Set();
    for (const folder of folders) {
        if (!folder || typeof folder.path !== "string" || !folder.path.trim()) continue;
        let candidate;
        if (folder.path.startsWith("file://")) {
            try {
                candidate = fileURLToPath(new URL(folder.path));
            } catch {
                continue;
            }
        } else {
            candidate = path.resolve(path.dirname(workspaceFilePath), folder.path);
        }
        configured.add(path.resolve(candidate));
    }

    if (!configured.has(requested)) {
        throw new Error("The requested project folder is not part of the active multi-root workspace.");
    }
    return requested;
}
