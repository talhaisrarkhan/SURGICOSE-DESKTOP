import { useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import type { CategoryInfo } from "@shared/api";
import { Modal } from "../../components/Modal";
import { toast } from "../../components/Toaster";
import { useApi, useSave } from "../../lib/query";

type Row = { id?: string; name: string; products: number; key: string };

/** Rename, add and delete categories (brief §6.5). */
export function CategoryModal({ onClose }: { onClose: () => void }) {
  const q = useApi(["inventory", "categories"], () => window.api.inventory.categories());
  // The editor copies the list once when it opens, so it waits for a refetch still running after
  // a save rather than edit an old copy. Later refetches (after a delete in here) keep the edits.
  const opened = useRef(false);
  if (!opened.current && (!q.data || q.isFetching)) {
    return (
      <Modal title="Categories" onClose={onClose}>
        <p className="note">{q.error ? q.error.message : "Loading…"}</p>
      </Modal>
    );
  }
  opened.current = true;
  return <Editor initial={q.data!} onClose={onClose} />;
}

function Editor({ initial, onClose }: { initial: CategoryInfo[]; onClose: () => void }) {
  const [rows, setRows] = useState<Row[]>(initial.map((c) => ({ ...c, key: c.id })));
  const [nw, setNw] = useState("");
  const [del, setDel] = useState<{ row: Row; moveTo: string } | null>(null);
  const saved = rows.filter((r) => r.id);

  const save = useSave(
    () => window.api.inventory.saveCategories(rows.map((x) => ({ id: x.id, name: x.name.trim() }))),
    (r) => {
      toast(r.message);
      onClose();
    },
  );
  const remove = useSave(
    () => window.api.inventory.deleteCategory({ id: del!.row.id!, moveToId: del!.row.products ? del!.moveTo : null }),
    (r) => {
      toast(r.message);
      const d = del!;
      setRows((rs) => rs.filter((x) => x.key !== d.row.key).map((x) => (x.id === d.moveTo ? { ...x, products: x.products + d.row.products } : x)));
      setDel(null);
    },
  );

  function add() {
    const n = nw.trim();
    if (!n) return;
    if (rows.some((r) => r.name.trim().toLowerCase() === n.toLowerCase())) return toast("That category already exists", true);
    setRows([...rows, { name: n, products: 0, key: `new${Date.now()}` }]);
    setNw("");
  }

  function askDelete(r: Row) {
    if (!r.id) return setRows(rows.filter((x) => x.key !== r.key));
    const other = saved.find((x) => x.id !== r.id);
    setDel({ row: r, moveTo: other?.id ?? "" });
  }

  if (del) {
    const others = saved.filter((x) => x.id !== del.row.id);
    return (
      <Modal
        title={`Delete ${del.row.name}?`}
        onClose={onClose}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setDel(null)}>
              Back
            </button>
            <button type="button" className="btn btn-accent" disabled={remove.isPending || (del.row.products > 0 && !del.moveTo)} onClick={() => remove.mutate(undefined)}>
              {remove.isPending ? "Deleting…" : "Delete"}
            </button>
          </>
        }
      >
        {del.row.products ? (
          <label className="field">
            <span>
              {del.row.products} product{del.row.products === 1 ? " is" : "s are"} in this category. Move {del.row.products === 1 ? "it" : "them"} to:
            </span>
            <select className="input" value={del.moveTo} onChange={(e) => setDel({ ...del, moveTo: e.target.value })}>
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="note">No products use this category.</p>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      title="Categories"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-accent" disabled={save.isPending} onClick={() => save.mutate(undefined)}>
            {save.isPending ? "Saving…" : "Save categories"}
          </button>
        </>
      }
    >
      <div className="grid gap-2.5">
        {rows.map((r, i) => (
          <div key={r.key} className="grid grid-cols-[1fr_110px_44px] items-end gap-2.5">
            <label className="field">
              {i === 0 ? <span>Name</span> : null}
              <input className="input" value={r.name} aria-label="Category name" onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)))} />
            </label>
            <span className="flex h-12 items-center text-[13px] text-muted">{r.id ? `${r.products} product${r.products === 1 ? "" : "s"}` : "New"}</span>
            <button type="button" className="icon-btn !h-12 text-bad" onClick={() => askDelete(r)} aria-label={`Delete ${r.name}`} disabled={saved.length < 2 && !!r.id}>
              <X size={16} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-[1fr_auto] items-end gap-2.5 border-t border-line pt-4">
        <label className="field">
          <span>New category</span>
          <input
            className="input"
            value={nw}
            placeholder="e.g. Sutures"
            onChange={(e) => setNw(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
          />
        </label>
        <button type="button" className="btn btn-outline !h-12" onClick={add} disabled={!nw.trim()}>
          <Plus size={16} strokeWidth={1.5} aria-hidden /> Add
        </button>
      </div>
      <p className="note">Renames and new categories are saved when you press Save. Deleting happens straight away.</p>
    </Modal>
  );
}
