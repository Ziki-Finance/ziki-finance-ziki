"use client";

import { useState } from "react";
import type { ConnectionOptions } from "@/lib/agents/connection-options";
import { AgentAvatar } from "@/components/agent-avatar";
import { agentsInputClass, agentsPrimaryBtn, agentsSecondaryBtn } from "../agents-ui";
import { AGENT_NAME_MAX, MAX_ACTIVE_AGENTS_PER_OWNER } from "@/lib/agents/registry-limits";
import { AGENT_TAGLINE_MAX } from "@/lib/validations/agent-profile";

export type PairRequest = {
  code: string; name: string; description: string | null; instructions: string | null;
  reconnecting: string | null; projectId: string | null;
};

export function ConnectionPicker({ options, request, submit, pending, error, cancel }: {
  options: ConnectionOptions; request?: PairRequest; submit: (data: FormData) => void; pending: boolean;
  error?: string | null; cancel: () => void;
}) {
  const { organisations, agents } = options;
  const fixed = request?.projectId;
  const [orgId, setOrg] = useState(fixed ? organisations.find(o => o.projects.some(p => p.id === fixed))?.id : options.initialOrg);
  const scoped = orgId ? organisations.filter(o => o.id === orgId) : organisations;
  const [projectId, setProject] = useState(fixed ?? options.initialProject ??
    (scoped.length === 1 && scoped[0].projects.length === 1 ? scoped[0].projects[0].id : ""));
  // When browsing every organisation the selected project determines the destination.
  const org = orgId ? scoped[0] : scoped.find(o => o.projects.some(p => p.id === projectId));
  const project = org?.projects.find(p => p.id === projectId);
  const [filter, setFilter] = useState("all");
  const [selected, select] = useState(request?.reconnecting ?? "");
  const [name, setName] = useState(request?.name ?? "");
  const [description, describe] = useState(request?.description ?? "");
  const [joining, join] = useState(false);
  const eligible = agents.filter(a => scoped.some(o =>
    !a.blocked.includes(o.id) && o.projects.some(p => (!projectId || p.id === projectId) && !a.removed.includes(p.id)) &&
    (filter === "all" || a.active.includes(o.id) === (filter === "active"))
  ));
  const agent = eligible.find(a => a.id === selected);
  const create = selected === "new";
  const ask = Boolean(fixed || joining);
  const unavailable = options.invalidTarget || (fixed && (!project || !agent));
  const label = "block space-y-1 text-sm font-semibold";
  const portrait = "flex flex-col items-center gap-1.5 rounded-xl border p-2 text-center text-xs break-words";
  const style = (on: boolean) => portrait + (on ? " border-zk-blue bg-zk-tint text-zk-accent" : " border-transparent hover:bg-zk-chip");
  return <form className="space-y-5" onSubmit={event => {
    event.preventDefault();
    if (!org || !project || (!agent && !create) || unavailable || pending) return;
    if (agent && !agent.active.includes(org.id) && !ask) { join(true); return; }
    const data = new FormData();
    data.set("organisationId", org.id);
    data.set("projectId", project.id);
    data.set("agentId", agent?.id ?? "new");
    if (ask) data.set("allowJoin", "yes");
    if (request) { data.set("code", request.code); data.set("intent", "approve"); }
    if (create) {
      data.set("name", name);
      data.set("description", description);
      data.set("instructions", request?.instructions ?? "");
    }
    submit(data);
  }}>
    {request && <p className="text-sm text-zk-muted">Request from <strong className="text-zk-text">{request.name}</strong> · {request.code}</p>}
    {unavailable ? <p role="alert">This project or agent is unavailable. Restart from the project you want to use.</p>
    : ask ? <p className="text-lg font-bold">Allow {agent?.name} to work in {org?.name}, starting in {project?.name}?</p>
    : <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>Organisation
          <select className={agentsInputClass} value={orgId ?? ""} onChange={e => {
            const projects = organisations.find(o => o.id === e.target.value)?.projects;
            setOrg(e.target.value); setProject(projects?.length === 1 ? projects[0].id : "");
            setFilter("all");
          }}>
            <option value="">All Organisations</option>
            {organisations.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <label className={label}>Project
          <select required className={agentsInputClass} value={projectId} onChange={e => setProject(e.target.value)}>
            <option value="">{scoped.some(o => o.projects.length) ? "Choose project" : "No available projects"}</option>
            {scoped.map(o => orgId
              ? o.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)
              : o.projects.length > 0 && <optgroup key={o.id} label={o.name}>
                  {o.projects.map(p => <option key={p.id} value={p.id}>{o.name} / {p.name}</option>)}
                </optgroup>)}
          </select>
        </label>
      </div>
      {agents.length > 0 && <div className="flex items-center justify-between gap-3">
        <label htmlFor="connection-agents" className={label}>Agents</label>
        <select id="connection-agents" className={agentsInputClass + " max-w-48"} value={filter}
          onChange={e => { setFilter(e.target.value); if (!create) select(""); }}>
          <option value="all">All Agents</option>
          <option value="active">Already connected</option>
          <option value="available">Available to add</option>
        </select>
      </div>}
      {agents.length > 0 && !eligible.length && <p role="status" className="text-sm text-zk-muted">No agents match these filters.</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {eligible.map(a => <button type="button" className={style(a.id === selected)} key={a.id}
          aria-pressed={a.id === selected} onClick={() => select(a.id)}>
          <AgentAvatar agentId={a.id} avatar={a.avatar} size={56} />
          <strong className="w-full">{a.name}</strong>
          <span className="text-zk-muted">{a.count} taken in 30 days</span>
          {a.history.length > 0 && <span className="w-full text-zk-text2">{a.history.join(", ")}</span>}
        </button>)}
        <button type="button" aria-pressed={create} className={style(create)} onClick={() => select("new")}>
          <span className="grid size-14 place-items-center rounded-full border border-dashed border-zk-muted text-2xl" aria-hidden>+</span><strong>New agent</strong>
        </button>
      </div>
      {create && (options.atLimit ? <p role="status">All {MAX_ACTIVE_AGENTS_PER_OWNER} slots are in use. Choose an existing agent to connect.</p> :
        <div className="space-y-3">
          <label className={label}>Name<input className={agentsInputClass} required minLength={2} maxLength={AGENT_NAME_MAX} value={name} onChange={e => setName(e.target.value)} /></label>
          {request && <label className={label}>Short description (optional)<input className={agentsInputClass} maxLength={AGENT_TAGLINE_MAX} value={description} onChange={e => describe(e.target.value)} /></label>}
          {request?.instructions && <p className="whitespace-pre-wrap text-sm text-zk-text2">{request.instructions}</p>}
        </div>)}
    </>}
    {error && <p role="alert" className="text-sm text-zk-bad-fg">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      {joining && <button type="button" disabled={pending} className={agentsSecondaryBtn} onClick={() => join(false)}>Back</button>}
      <button type="button" disabled={pending} className={agentsSecondaryBtn} onClick={cancel}>{request || ask ? "Deny" : "Cancel"}</button>
      {!unavailable && <button type="submit" className={agentsPrimaryBtn} disabled={pending || !project || (create ? options.atLimit || !name.trim() : !agent)}>
        {pending ? "Connecting…" : ask ? "Allow" : create ? "Create agent" : agent ? "Connect " + agent.name : "Connect"}
      </button>}
    </div>
  </form>;
}
