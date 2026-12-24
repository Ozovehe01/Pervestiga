// Where each note goes when someone takes everything out of their account: Project/Note/, as the
// folders are in the app, each name used once. Pure.

/** A title as a folder's name: kept as written (any alphabet), without what Windows, Android or a zip can't hold. */
export function folderName(title: string): string {
  const name = title
    .normalize("NFC")
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|[. ]+$/g, "");
  return [...name].slice(0, 80).join("").trim() || "Untitled";
}

/** Each note's folder by its id. Two alike (whatever their capitals: some disks see one name) get " 2", " 3"… */
export function noteFolders(notes: readonly { id: string; title: string; project_id: string | null }[], projects: readonly { id: string; name: string }[]): Map<string, string> {
  const used = new Set<string>(["data"]);
  const once = (path: string) => {
    for (let n = 1; ; n++) {
      const p = n === 1 ? path : `${path} ${n}`;
      if (used.has(p.toLowerCase())) continue;
      used.add(p.toLowerCase());
      return p;
    }
  };
  const project = new Map(projects.map((p) => [p.id, once(folderName(p.name))]));
  return new Map(notes.map((n) => [n.id, once([n.project_id ? project.get(n.project_id) : undefined, folderName(n.title)].filter(Boolean).join("/"))]));
}
