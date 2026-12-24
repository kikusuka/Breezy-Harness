import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, realpath, lstat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { RunnerProcessHost, createRunnerEnvironment } from "../../experiments/runner-prototype/runner-process-host.mjs";
import { createPermissionEnforcedRunnerGateway, type RunnerRequest } from "./runner-gateway";
import { createRunnerProcessTransport } from "./runner-process-transport";
export async function createBreezyDesktopRuntime(workspacePath: string, runnerEntry: string) {
 if (typeof workspacePath!=="string"||!path.isAbsolute(workspacePath)) throw new Error("A trusted absolute workspace root is required.");
 const root=await realpath(workspacePath);if(!(await lstat(root)).isDirectory())throw new Error("Workspace root must be a directory.");
 const projectId=createHash("sha256").update(root).digest("hex");
 const auditDir=path.join(os.homedir(),".breezy-harness","audit");await mkdir(auditDir,{recursive:true,mode:0o700});
 const auditPath=path.join(auditDir,projectId+".jsonl");
 const journal={async append(type:string,payload:unknown){const h=await open(auditPath,"a",0o600);try{await h.writeFile(JSON.stringify({type,payload,at:new Date().toISOString()})+"\n","utf8");await h.sync();}finally{await h.close();}return {durable:true};}};
 const env={...createRunnerEnvironment(),...(process.versions.electron?{ELECTRON_RUN_AS_NODE:"1"}:{})};
 const host=new RunnerProcessHost({workspaceRoot:root,runnerEntry,timeoutMs:15000,env});
 const requestApprovalById=new Map<string,boolean>();
 const gateway=createPermissionEnforcedRunnerGateway({transport:createRunnerProcessTransport(host),journal,context:{projectId},
  getPolicies:()=>[
   {id:"workspace-read",capability:"workspace.read",resource:"*",effect:"allow",scope:"project",projectId},
   {id:"workspace-write-approval",capability:"workspace.write",resource:"*",effect:"require-approval",scope:"project",projectId},
   {id:"process-execute-approval",capability:"process.execute",resource:"*",effect:"require-approval",scope:"project",projectId}
  ],
  requestApproval:async request=>requestApprovalById.get(request.id)===true
 });
 return Object.freeze({
  async execute(input:{method:RunnerRequest["method"];path?:string;content?:string;command?:string;args?:string[];approved?:boolean}){
   const id=randomUUID();requestApprovalById.set(id,input.approved===true);
   try{return await gateway.execute({version:1,id,method:input.method,...(input.path!==undefined?{path:input.path}:{}),...(input.content!==undefined?{content:input.content}:{}),...(input.command!==undefined?{command:input.command}:{}),...(input.args!==undefined?{args:input.args}:{})});}
   finally{requestApprovalById.delete(id);}
  },
  async dispose(){await host.stop();}
 });
}
