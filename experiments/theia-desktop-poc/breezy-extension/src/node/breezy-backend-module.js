import { ConnectionHandler,RpcConnectionHandler } from "@theia/core/lib/common/messaging";
import { ContainerModule,inject,injectable } from "@theia/core/shared/inversify";
import URI from "@theia/core/lib/common/uri";
import { WorkspaceServer } from "@theia/workspace/lib/common";
import { BreezyRunnerService,breezyRunnerPath } from "../common/breezy-runner-protocol.js";
import { createBreezyDesktopRuntime } from "./breezy-desktop-runtime.js";
import { fileURLToPath } from "node:url";
import { lstat } from "node:fs/promises";
class BreezyRunnerServiceImpl {
 constructor(workspaceServer){this.workspaceServer=workspaceServer;this.runtimes=new Map();}
 async execute(request,approved){
  const uriString=await this.workspaceServer.getMostRecentlyUsedWorkspace();
  if(!uriString)throw new Error("Open a local project folder before using Breezy workspace tools.");
  const uri=new URI(uriString);
  if(uri.scheme!=="file")throw new Error("Remote workspaces are not enabled for Breezy Runner yet.");
  const root=uri.path.fsPath();
  if(!(await lstat(root)).isDirectory())throw new Error("Breezy Runner currently requires one local folder, not a multi-root workspace file.");
  const runtime=await this.getRuntime(root);
  return runtime.execute({...request,approved:approved===true});
 }
 async getRuntime(root){
  const path=await import("node:path"),key=path.resolve(root);
  if(!this.runtimes.has(key)){const entry=fileURLToPath(new URL("../../src/node/runner.mjs",import.meta.url));this.runtimes.set(key,createBreezyDesktopRuntime(key,entry));}
  return this.runtimes.get(key);
 }
 async dispose(){const all=await Promise.all(this.runtimes.values());await Promise.all(all.map(x=>x.dispose()));this.runtimes.clear();}
}
inject(WorkspaceServer)(BreezyRunnerServiceImpl,undefined,0);
injectable()(BreezyRunnerServiceImpl);
export default new ContainerModule(bind=>{
 bind(BreezyRunnerService).to(BreezyRunnerServiceImpl).inSingletonScope();
 bind(ConnectionHandler).toDynamicValue(ctx=>new RpcConnectionHandler(breezyRunnerPath,()=>ctx.container.get(BreezyRunnerService))).inSingletonScope();
});
