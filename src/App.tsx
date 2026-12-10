import { useMemo, useState } from 'react';
import {
  Activity, ArrowDown, ArrowRight, Bot, Check, ChevronDown, ChevronRight,
  CircleHelp, Code2, Command, File, FileCode2, FileJson, FileText, Folder,
  FolderOpen, GitBranch, Globe2, GripVertical, LayoutPanelLeft, ListTodo,
  Maximize2, MessageSquare, MoreHorizontal, PanelRightClose, Play, Plus,
  Search, Send, Settings2, ShieldCheck, Sparkles, Square, Terminal,
  X, Zap
} from 'lucide-react';

type FileItem = { name: string; kind: 'folder' | 'ts' | 'tsx' | 'json' | 'md'; children?: FileItem[] };

const tree: FileItem[] = [
  { name: 'src', kind: 'folder', children: [
    { name: 'components', kind: 'folder', children: [{ name: 'AgentPanel.tsx', kind: 'tsx' }, { name: 'Workspace.tsx', kind: 'tsx' }] },
    { name: 'App.tsx', kind: 'tsx' },
    { name: 'main.tsx', kind: 'tsx' },
    { name: 'styles.css', kind: 'ts' },
  ]},
  { name: 'public', kind: 'folder', children: [{ name: 'breezy-mark.svg', kind: 'json' }] },
  { name: 'package.json', kind: 'json' },
  { name: 'README.md', kind: 'md' },
];

const initialMessages = [
  { role: 'assistant', text: 'Hey. I’m ready when you are. Tell me what you want to build, investigate, or fix.' },
];

function FileGlyph({ kind }: { kind: FileItem['kind'] }) {
  if (kind === 'folder') return <Folder size={14} />;
  if (kind === 'json') return <FileJson size={14} />;
  if (kind === 'md') return <FileText size={14} />;
  return <FileCode2 size={14} />;
}

function TreeNode({ item, depth = 0, selected, onSelect }: {
  item: FileItem; depth?: number; selected: string; onSelect: (name: string) => void;
}) {
  const [open, setOpen] = useState(depth === 0);
  const active = selected === item.name;
  return (
    <>
      <button className={`tree-row ${active ? 'selected' : ''}`} style={{ paddingLeft: 10 + depth * 15 }} onClick={() => item.kind === 'folder' ? setOpen(!open) : onSelect(item.name)}>
        {item.kind === 'folder' ? (open ? <ChevronDown size={13} /> : <ChevronRight size={13} />) : <span className="tree-spacer" />}
        <FileGlyph kind={item.kind} />
        <span>{item.name}</span>
      </button>
      {item.kind === 'folder' && open && item.children?.map(child => <TreeNode key={child.name} item={child} depth={depth + 1} selected={selected} onSelect={onSelect} />)}
    </>
  );
}

export default function App() {
  const [mode, setMode] = useState<'Chat' | 'IDE'>('IDE');
  const [selectedFile, setSelectedFile] = useState('App.tsx');
  const [openTabs, setOpenTabs] = useState(['App.tsx', 'README.md']);
  const [explorerOpen, setExplorerOpen] = useState(true);
  const [agentOpen, setAgentOpen] = useState(true);
  const [terminalOpen, setTerminalOpen] = useState(true);
  const [terminalInput, setTerminalInput] = useState('');
  const [terminalLines, setTerminalLines] = useState(['breezy@workspace  ~/breezy-harness', 'This is a preview terminal. No commands are executed yet.']);
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState(initialMessages);
  const [nav, setNav] = useState('Workspace');
  const [agentState, setAgentState] = useState<'Ready' | 'Paused'>('Ready');
  const [showMission, setShowMission] = useState(false);

  const fileContent = useMemo(() => {
    if (selectedFile === 'README.md') return ['# Breezy Harness', '', 'An open-source development harness by Breezy.', '', 'The developer owns the workspace; agents become capable collaborators inside it.', '', '## Project status', '', 'Early development. The workspace shell is taking shape.'];
    if (selectedFile === 'package.json') return ['{', '  "name": "breezy-harness",', '  "private": true,', '  "version": "0.1.0",', '  "scripts": {', '    "dev": "vite",', '    "build": "tsc -b && vite build"', '  }', '}'];
    return [
      "import { useState } from 'react';",
      '',
      'export default function App() {',
      "  const [workspace, setWorkspace] = useState('IDE');",
      '',
      '  return (',
      '    <main className="workspace">',
      '      <WorkspaceMode value={workspace} onChange={setWorkspace} />',
      '      <ProjectExplorer />',
      '      <Editor />',
      '      <AgentPanel />',
      '    </main>',
      '  );',
      '}',
    ];
  }, [selectedFile]);

  function selectFile(name: string) {
    setSelectedFile(name);
    setOpenTabs(current => current.includes(name) ? current : [...current, name]);
  }

  function sendPrompt() {
    const clean = prompt.trim();
    if (!clean) return;
    setMessages(current => [...current, { role: 'user', text: clean }, { role: 'assistant', text: 'This prototype is not connected to an agent runtime yet. The workspace interaction is ready for the real Harness Core integration.' }]);
    setPrompt('');
    setMode('Chat');
  }

  function runTerminalLine() {
    const clean = terminalInput.trim();
    if (!clean) return;
    setTerminalLines(lines => [...lines, `$ ${clean}`, 'Preview only — command execution is not connected.']);
    setTerminalInput('');
  }

  return (
    <div className="app-shell">
      <aside className="global-rail">
        <div className="brand-mark"><span className="brand-glyph">b</span></div>
        <div className="rail-group">
          {[
            { name: 'Home', icon: LayoutPanelLeft },
            { name: 'Projects', icon: FolderOpen },
            { name: 'Workspace', icon: Code2 },
            { name: 'Missions', icon: ListTodo },
            { name: 'Activity', icon: Activity },
          ].map(item => {
            const Icon = item.icon;
            return <button key={item.name} title={item.name} className={`rail-button ${nav === item.name ? 'active' : ''}`} onClick={() => setNav(item.name)}><Icon size={18} /></button>;
          })}
        </div>
        <div className="rail-bottom">
          <button className="rail-button" title="Help"><CircleHelp size={18} /></button>
          <button className="rail-button" title="Settings" onClick={() => setNav('Settings')}><Settings2 size={18} /></button>
          <div className="avatar">K</div>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs"><span className="crumb-muted">Projects</span><ChevronRight size={13} /><span className="project-name">breezy-harness</span><ChevronDown size={13} /><span className="branch"><GitBranch size={13} /> main</span></div>
          <div className="topbar-center"><span className="status-dot" /> Local workspace <span className="topbar-divider" /> <span className="prototype-label">EARLY PREVIEW</span></div>
          <div className="topbar-actions"><button className="icon-button" title="Search"><Search size={16} /></button><button className="icon-button" title="More"><MoreHorizontal size={18} /></button><div className="topbar-separator" /><button className="icon-button" title="Help"><CircleHelp size={16} /></button></div>
        </header>

        <div className="workspace-toolbar">
          <div className="toolbar-left">
            <button className={`subtle-icon ${explorerOpen ? 'is-on' : ''}`} onClick={() => setExplorerOpen(!explorerOpen)} title="Toggle explorer"><PanelRightClose size={16} /></button>
            <div className="mode-switch">
              <button className={mode === 'IDE' ? 'chosen' : ''} onClick={() => setMode('IDE')}><Code2 size={14} /> IDE</button>
              <button className={mode === 'Chat' ? 'chosen' : ''} onClick={() => setMode('Chat')}><MessageSquare size={14} /> Chat</button>
            </div>
          </div>
          <div className="toolbar-right">
            <button className="toolbar-action" onClick={() => setShowMission(!showMission)}><ListTodo size={14} /> Mission</button>
            <button className={`subtle-icon ${agentOpen ? 'is-on' : ''}`} onClick={() => setAgentOpen(!agentOpen)} title="Toggle agent panel"><Bot size={16} /></button>
          </div>
        </div>

        {showMission && <div className="mission-banner"><div className="mission-icon"><Zap size={16} /></div><div><strong>No active mission</strong><span>Start a task from chat to create a mission with a plan, state and evidence.</span></div><button onClick={() => { setMode('Chat'); setShowMission(false); }} className="mission-start">Start a task <ArrowRight size={14} /></button><button className="icon-button" onClick={() => setShowMission(false)}><X size={15} /></button></div>}

        <div className="workspace-body">
          {explorerOpen && mode === 'IDE' && <aside className="explorer-panel">
            <div className="panel-heading"><span>EXPLORER</span><div><button className="tiny-icon" title="New file"><Plus size={14} /></button><button className="tiny-icon" title="More"><MoreHorizontal size={15} /></button></div></div>
            <div className="project-root"><ChevronDown size={13} /><span>BREEZY-HARNESS</span><MoreHorizontal size={14} /></div>
            <div className="tree-list">{tree.map(item => <TreeNode key={item.name} item={item} selected={selectedFile} onSelect={selectFile} />)}</div>
            <div className="explorer-bottom"><ShieldCheck size={14} /><span>Workspace boundaries</span><ChevronRight size={13} /></div>
          </aside>}

          <main className="work-surface">
            {mode === 'IDE' ? <>
              <div className="editor-tabs">
                {openTabs.map(tab => <button key={tab} className={`editor-tab ${selectedFile === tab ? 'current' : ''}`} onClick={() => setSelectedFile(tab)}><FileGlyph kind={tab.endsWith('.md') ? 'md' : tab.endsWith('.json') ? 'json' : 'tsx'} />{tab}<span className="tab-close" onClick={e => { e.stopPropagation(); setOpenTabs(tabs => tabs.filter(t => t !== tab)); if (selectedFile === tab) setSelectedFile(openTabs.find(t => t !== tab) || 'App.tsx'); }}><X size={12} /></span></button>)}
                <button className="tiny-icon add-tab" title="Open file"><Plus size={14} /></button>
                <div className="editor-tab-spacer" />
                <button className="tiny-icon" title="Editor actions"><MoreHorizontal size={15} /></button>
              </div>
              <div className="editor-content">
                <div className="editor-breadcrumb"><span>src</span><ChevronRight size={12} /><strong>{selectedFile}</strong></div>
                <div className="code-area">
                  <div className="line-numbers">{fileContent.map((_, i) => <span key={i}>{i + 1}</span>)}</div>
                  <pre>{fileContent.map((line, i) => <div key={i} className={line.trim().startsWith('//') || line.trim().startsWith('#') ? 'code-comment' : ''}>{line || ' '}</div>)}</pre>
                </div>
                <div className="editor-empty-hint"><span className="hint-key">⌘</span><span className="hint-key">P</span><span> to open a file</span><span className="hint-divider" /><span className="hint-key">⌘</span><span className="hint-key">J</span><span> to toggle terminal</span></div>
              </div>
            </> : <div className="chat-view">
              <div className="chat-heading"><div className="chat-orb"><Sparkles size={21} /></div><div><h1>What are we working on?</h1><p>Give your agent a task. You stay in control of the workspace.</p></div></div>
              <div className="chat-messages">{messages.map((message, i) => <div key={i} className={`chat-message ${message.role}`}><div className="message-avatar">{message.role === 'assistant' ? <Sparkles size={15} /> : 'K'}</div><div className="message-content"><span className="message-author">{message.role === 'assistant' ? 'Breezy' : 'You'}</span><p>{message.text}</p></div></div>)}</div>
              <div className="chat-composer"><textarea value={prompt} onChange={e => setPrompt(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendPrompt(); } }} placeholder="Ask Breezy to build, investigate, or fix something..." /><div className="composer-footer"><div className="composer-context"><span className="context-pill"><Folder size={12} /> breezy-harness</span><span className="context-pill"><Zap size={12} /> Agent runtime not connected</span></div><button className="send-button" onClick={sendPrompt} disabled={!prompt.trim()}><Send size={15} /></button></div></div>
            </div>}
            {terminalOpen && <section className="terminal-panel">
              <div className="terminal-header"><div className="terminal-tabs"><span className="terminal-tab-active"><Terminal size={13} /> TERMINAL</span><span>OUTPUT</span><span>PROBLEMS</span></div><div className="terminal-controls"><span className="terminal-note">Preview shell</span><button className="tiny-icon" onClick={() => setTerminalOpen(false)} title="Close terminal"><X size={14} /></button></div></div>
              <div className="terminal-content">{terminalLines.map((line, i) => <div key={i} className={line.startsWith('$') ? 'terminal-command' : 'terminal-output'}>{line}</div>)}<div className="terminal-input-row"><span>$</span><input value={terminalInput} onChange={e => setTerminalInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && runTerminalLine()} placeholder="Terminal interaction preview — commands are not executed" /><button onClick={runTerminalLine} title="Submit"><ArrowRight size={13} /></button></div></div>
            </section>}
            {!terminalOpen && <button className="terminal-reopen" onClick={() => setTerminalOpen(true)}><Terminal size={13} /> Show terminal</button>}
          </main>

          {agentOpen && <aside className="agent-panel">
            <div className="agent-panel-head"><div><span className="eyebrow">COLLABORATOR</span><h3>Agent workspace</h3></div><button className="tiny-icon" onClick={() => setAgentOpen(false)} title="Close panel"><X size={15} /></button></div>
            <div className="agent-status-card"><div className="agent-identity"><div className="agent-avatar"><Sparkles size={17} /></div><div><strong>Breezy Agent</strong><span><i className={agentState === 'Ready' ? 'ready-dot' : 'paused-dot'} /> {agentState === 'Ready' ? 'Ready for a task' : 'Paused'}</span></div></div><button className="tiny-icon"><MoreHorizontal size={16} /></button></div>
            <div className="agent-section"><div className="section-label">CURRENT MISSION <span className="muted-count">0</span></div><div className="empty-mission"><div className="empty-icon"><ListTodo size={17} /></div><strong>No mission running</strong><p>When you give the agent a task, its plan and progress will appear here.</p><button onClick={() => setMode('Chat')}>Create a mission <ArrowRight size={13} /></button></div></div>
            <div className="agent-section activity-section"><div className="section-label">LIVE ACTIVITY <span className="live-indicator">IDLE</span></div><div className="activity-empty"><Activity size={16} /><span>Activity will appear when an agent run starts.</span></div></div>
            <div className="agent-bottom"><div className="agent-boundary"><ShieldCheck size={15} /><div><strong>Human control</strong><span>Execution and permissions are not connected in this preview.</span></div></div><button className="agent-pause" onClick={() => setAgentState(s => s === 'Ready' ? 'Paused' : 'Ready')}>{agentState === 'Ready' ? <Square size={12} /> : <Play size={12} />}{agentState === 'Ready' ? 'Pause controls' : 'Resume controls'}</button></div>
          </aside>}
        </div>

        <footer className="statusbar"><div className="status-left"><span><GitBranch size={12} /> main</span><span><Check size={12} /> No problems detected</span><span className="status-dim">Preview UI only</span></div><div className="status-right"><span><ShieldCheck size={12} /> Local-first design</span><span>UTF-8</span><span>TypeScript</span><span><Maximize2 size={12} /></span></div></footer>
      </div>
    </div>
  );
}