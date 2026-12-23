import Link from "next/link";
import {excerpt} from "@/lib/excerpt";
import { showcase, type Project } from "@/server/community/contributions";
import { Action } from "./member-controls";
import s from "./network.module.css";

function EditProject({ owner, slot, project }: { owner: string; slot: string; project?: Project }) {
  return (
    <details className={s.toggle}>
      <summary>{project ? "Edit project" : "Add a project"}</summary>
      <Action op="project" owner={owner} data={{ slot }} label="Save project">
        <label>
          Project name
          <input name="title" defaultValue={project?.title} maxLength={90} required />
        </label>
        <label>
          Description
          <textarea name="description" maxLength={500} defaultValue={project?.description} required />
        </label>
        <label>
          Skills
          <input name="skills" defaultValue={project?.skills} maxLength={200} />
        </label>
        <label>
          Dates
          <input
            name="dates"
            defaultValue={project?.dates}
            maxLength={60}
            placeholder="Sep 2025 to May 2026"
          />
        </label>
        <label>
          Collaborators (with permission)
          <input name="collaborators" defaultValue={project?.collaborators} maxLength={180} />
        </label>
        <label>
          GitHub repository
          <input name="repository" type="url" maxLength={500} defaultValue={project?.repository} />
        </label>
        <label>
          Project website
          <input name="url" type="url" maxLength={500} defaultValue={project?.url} />
        </label>
        <small>These details are public. External links can reveal your identity.</small>
      </Action>
      {project && <Action owner={owner} op="remove-project" data={{ slot }} label="Remove project" />}
    </details>
  );
}
export async function Showcase({ person, self }: { person: string; self: boolean }) {
  const data = await showcase(person);
  if (!data) return null;
  const { pins, projects, recognition } = data;
  const slot = ["1", "2", "3", "4", "5"].find((n) => !projects.some((p) => p.slot === n));
  return (
    <>
      {pins.length > 0 && (
        <section className={s.section}>
          <h2>Pinned</h2>
          {pins.map((pin, i) => (
            <div key={pin.id} className={s.row}>
              <Link href={"/posts/" + pin.id}>
                <strong>{excerpt(pin.title)}</strong>
              </Link>
              {self && (
                <>
                  {i > 0 && (
                    <Action
                      owner={person}
                      label="Move up"
                      op="move"
                      data={{ id: pin.id, slot: String(pins[i - 1].slot) }}
                    />
                  )}
                  <Action owner={person} label="Unpin" op="unpin" data={{ id: pin.id }} />
                </>
              )}
            </div>
          ))}
        </section>
      )}
      {(projects.length > 0 || self) && (
        <section className={s.section}>
          <h2>Projects</h2>
          {projects.map((p) => (
            <article key={p.slot}>
              <h3>{p.title}</h3>
              <p>{p.description}</p>
              <p className={s.meta}>{[p.dates, p.skills, p.collaborators].filter(Boolean).join(" · ")}</p>
              <div className={s.row}>
                {p.repository?.startsWith("https://github.com/") && (
                  <a href={p.repository} rel="ugc nofollow noreferrer">
                    Repository ↗
                  </a>
                )}
                {p.url?.startsWith("https://") && (
                  <a href={p.url} rel="ugc nofollow noreferrer">
                    Project site ↗
                  </a>
                )}
              </div>
              {self && <EditProject owner={person} slot={p.slot} project={p} />}
            </article>
          ))}
          {self && slot && <EditProject owner={person} slot={slot} />}
        </section>
      )}
      {recognition.length > 0 && (
        <section className={s.section}>
          <h2>Earned on Unlink</h2>
          <p>{recognition.join(" · ")}</p>
        </section>
      )}
    </>
  );
}
export async function PinControl({ owner, id }: { owner: string; id: string }) {
  const pins = (await showcase(owner))?.pins ?? [];
  const pinned = pins.some((x) => x.id === id);
  if (!pinned && pins.length >= 3) return <small>Unpin a contribution on your profile to make room.</small>;
  return (
    <Action
      owner={owner}
      data={{ id }}
      label={pinned ? "Unpin from profile" : "Pin to profile"}
      op={pinned ? "unpin" : "pin"}
    />
  );
}
