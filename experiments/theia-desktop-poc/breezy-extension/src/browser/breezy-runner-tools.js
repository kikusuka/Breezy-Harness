import { inject,injectable } from "@theia/core/shared/inversify";
import { ToolProvider,bindToolProvider } from "@theia/ai-core/lib/common";
import { WorkspaceService } from "@theia/workspace/lib/browser";
import { PreferenceService } from "@theia/core/lib/common/preferences";
import { BreezyRunnerService } from "../common/breezy-runner-protocol.js";
function parse(raw){const v=JSON.parse(raw);if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("Tool arguments must be a JSON object.");return v;}
class BreezyToolProvider {
 constructor(workspace,runner,preferences){this.workspace=workspace;this.runner=runner;this.preferences=preferences;}
 availableRoots(){const roots=this.workspace.tryGetRoots().filter(root=>root.resource.scheme==="file");return this.preferences.get("breezy.workspace.repositoryMode","multiple")==="multiple"?roots:roots.slice(0,1);}
 async invoke(method,raw,context){
  if(context?.cancellationToken?.isCancellationRequested)throw new Error("Breezy tool call was cancelled because its chat request is no longer active.");
  const args=parse(raw),allRoots=this.workspace.tryGetRoots(),roots=this.availableRoots();
  if(!allRoots.length||allRoots.some(root=>root.resource.scheme!=="file"))throw new Error("Breezy execution requires local workspace folders only. Remote roots are not enabled yet.");
  const selectedRoot=typeof args.rootUri==="string" ? roots.find(root=>root.resource.toString()===args.rootUri) : roots.length===1 ? roots[0] : undefined;
  if(!selectedRoot)throw new Error(roots.length>1 ? "Choose a project by passing its exact rootUri from the active workspace." : "The selected project folder is unavailable.");
  const rootUri=selectedRoot.resource.toString();
  const request={method};
  if(method!=="list"&&typeof args.path!=="string")throw new Error("A project-relative path is required.");
  if(typeof args.path==="string")request.path=args.path;
  if(method==="write"){
   if(typeof args.content!=="string")throw new Error("File content must be a string.");
   request.content=args.content;
  }
  if(context?.cancellationToken?.isCancellationRequested)throw new Error("Breezy tool call was cancelled before dispatch.");
  const result=await this.runner.execute(request,rootUri);
  if(!result.ok)throw new Error(result.error?.message||"Runner operation failed.");
  return JSON.stringify(result.result);
 }
}
export class BreezyListProjectsTool extends BreezyToolProvider {
 getTool() {
  return {
   id: "breezy_list_projects",
   name: "breezy_list_projects",
   description: "List the local project folders configured in the active multi-root workspace. Call this first when you need to choose which project to inspect or edit.",
   providerName: "Breezy",
   parameters: { type: "object", properties: {} },
   handler: async (raw, context) => {
    if (context?.cancellationToken?.isCancellationRequested) throw new Error("Breezy project listing was cancelled.");
    parse(raw);
    const projects = this.availableRoots().map(root => ({
     name: root.name || root.resource.path.base || root.resource.toString(),
     rootUri: root.resource.toString(),
     local: root.resource.scheme === "file"
    }));
    if (!projects.length) throw new Error("No project folders are open in the active workspace.");
    if (projects.some(project => !project.local)) throw new Error("Breezy Runner currently supports local project folders only.");
    return JSON.stringify(projects);
   }
  };
 }
}
export class BreezyListFilesTool extends BreezyToolProvider {getTool(){return {id:"breezy_list_files",name:"breezy_list_files",description:"List files in a selected project folder in the active Breezy multi-root workspace. Call breezy_list_projects first to discover rootUri values, then pass the selected rootUri.",providerName:"Breezy",parameters:{type:"object",properties:{rootUri:{type:"string",description:"Exact URI of the project root shown in the active workspace."},path:{type:"string",description:"Project-relative directory; use . for the root."}}},handler:(raw,context)=>this.invoke("list",raw,context)};}}
export class BreezyReadFileTool extends BreezyToolProvider {getTool(){return {id:"breezy_read_file",name:"breezy_read_file",description:"Read a UTF-8 file from a selected project folder in the active Breezy multi-root workspace. If multiple projects are open, pass rootUri from the workspace root list.",providerName:"Breezy",parameters:{type:"object",properties:{rootUri:{type:"string",description:"Exact URI of the project root shown in the active workspace."},path:{type:"string"}},required:["path"]},handler:(raw,context)=>this.invoke("read",raw,context)};}}
export class BreezyWriteFileTool extends BreezyToolProvider {getTool(){return {id:"breezy_write_file",name:"breezy_write_file",description:"Write a UTF-8 file in a selected project folder in the active Breezy multi-root workspace. If multiple projects are open, pass rootUri from the workspace root list. Requires explicit one-operation approval.",providerName:"Breezy",confirmAlwaysAllow:"Workspace writes must be reviewed and approved individually.",parameters:{type:"object",properties:{rootUri:{type:"string",description:"Exact URI of the project root shown in the active workspace."},path:{type:"string"},content:{type:"string"}},required:["path","content"]},handler:(raw,context)=>this.invoke("write",raw,context)};}}
for(const C of [BreezyListProjectsTool,BreezyListFilesTool,BreezyReadFileTool,BreezyWriteFileTool]){injectable()(C);inject(WorkspaceService)(C,undefined,0);inject(BreezyRunnerService)(C,undefined,1);inject(PreferenceService)(C,undefined,2);}
export {ToolProvider,bindToolProvider};
