import { build } from "esbuild";
import { copyFile,mkdir } from "node:fs/promises";
import path from "node:path";
const root=path.resolve(process.cwd(),"../../..");
const outputs=[
 path.resolve(process.cwd(),"../breezy-extension/src/node"),
 path.resolve(process.cwd(),"node_modules/@breezy-harness/theia-extension/src/node")
];
for(const out of outputs){
 await mkdir(out,{recursive:true});
 await build({entryPoints:[path.join(root,"src/core/breezy-desktop-runtime.ts")],outfile:path.join(out,"breezy-desktop-runtime.js"),bundle:true,platform:"node",format:"esm",packages:"external",target:"node20"});
 await copyFile(path.join(root,"experiments/runner-prototype/runner.mjs"),path.join(out,"runner.mjs"));
}
