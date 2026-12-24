import { ConnectionHandler, RpcConnectionHandler } from "@theia/core/lib/common/messaging";
import { ContainerModule } from "@theia/core/shared/inversify";
import { BreezyRunnerService,breezyRunnerPath } from "../common/breezy-runner-protocol.js";
import { createBreezyDesktopRuntime } from "./breezy-desktop-runtime.js";
import { fileURLToPath } from "node:url";
class BreezyRunnerServiceImpl {
 runtimes=new Map();
 async execute(workspaceRoot,request,approved){
  const runtime=await this.getRuntime(workspaceRoot);
  return runtime.execute({...request,approved:approved===true});
 }
 async getRuntime(workspaceRoot){
  const path=await import("node:path");
  if(typeof workspaceRoot!=="string"||!path.isAbsolute(workspaceRoot))throw new Error("Workspace root must be an absolute local path.");
  const key=path.resolve(workspaceRoot);
  if(!this.runtimes.has(key)){const entry=fileURLToPath(new URL("../../src/node/runner.mjs",import.meta.url));this.runtimes.set(key,createBreezyDesktopRuntime(key,entry));}
  return this.runtimes.get(key);
 }
 async dispose(){const all=await Promise.all(this.runtimes.values());await Promise.all(all.map(x=>x.dispose()));this.runtimes.clear();}
}
export default new ContainerModule(bind=>{
 bind(BreezyRunnerService).to(BreezyRunnerServiceImpl).inSingletonScope();
 bind(ConnectionHandler).toDynamicValue(ctx=>new RpcConnectionHandler(breezyRunnerPath,()=>ctx.container.get(BreezyRunnerService))).inSingletonScope();
});
