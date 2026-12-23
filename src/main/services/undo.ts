/**
 * Undo for the last change (the toast after each save).
 *
 * While a change runs, temporary triggers write down the statement that reverses each row
 * change. Undo runs those statements backwards in one transaction, so it puts the data back
 * exactly as it was, whatever the change was. Only the newest change can be undone, only for
 * a short while, and never the audit log: it records the change and that it was undone.
 */
import type Database from "better-sqlite3";
import { UserError } from "@shared/errors";
import type { Db } from "../db/client";
import { audit } from "./audit";

/** Not covered: the log itself, support messages, backups, licence and seed bookkeeping, and photo bytes. */
const SKIP = new Set(["audit_log", "support_tickets", "support_messages", "backups", "catalog_images", "product_images", "app_lock"]);
const KEEP_MS = 60_000;

export class UndoLog {
  private last: { token: number; label: string; statements: string[]; at: number } | null = null;
  private counter = 0;

  constructor(
    private sqlite: Database.Database,
    private db: Db,
  ) {
    sqlite.exec("create temp table undo_log (seq integer primary key autoincrement, stmt text not null); create temp table undo_on (on_ integer not null); insert into undo_on values (0);");
    const tables = (sqlite.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '\\_\\_%' escape '\\'").all() as { name: string }[]).map((x) => x.name);
    const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
    for (const name of tables) {
      if (SKIP.has(name)) continue;
      const cols = (sqlite.prepare(`pragma table_info("${name}")`).all() as { name: string }[]).map((c) => c.name);
      const values = cols.map((c) => `quote(old."${c}")`).join(" || ',' || ");
      // Only the columns that changed, so undoing one change never reverts another made since.
      const sets = cols.map((c) => `case when old."${c}" is new."${c}" then '' else ${lit(`,"${c}"=`)} || quote(old."${c}") end`).join(" || ");
      const when = "when (select on_ from undo_on) = 1";
      sqlite.exec(`
        create temp trigger "undo_i_${name}" after insert on main."${name}" ${when} begin
          insert into undo_log (stmt) values ('delete from "${name}" where rowid = ' || new.rowid); end;
        create temp trigger "undo_u_${name}" after update on main."${name}" ${when} begin
          insert into undo_log (stmt) values ('update "${name}" set rowid=' || old.rowid || ${sets} || ' where rowid = ' || old.rowid); end;
        create temp trigger "undo_d_${name}" before delete on main."${name}" ${when} begin
          insert into undo_log (stmt) values ('insert into "${name}" (rowid,${cols.map((c) => `"${c}"`).join(",")}) values (' || old.rowid || ',' || ${values} || ')'); end;`);
    }
  }

  /** Runs a change and remembers how to reverse it. The token is null when nothing changed. */
  record<T>(fn: () => T): { out: T; token: number | null } {
    const setOn = (v: 0 | 1) => this.sqlite.exec(`update undo_on set on_ = ${v}`);
    this.sqlite.exec("delete from undo_log");
    setOn(1);
    let out: T;
    try {
      out = fn();
    } finally {
      setOn(0);
    }
    const statements = (this.sqlite.prepare("select stmt from undo_log order by seq desc").all() as { stmt: string }[]).map((x) => x.stmt);
    if (!statements.length) return { out, token: null };
    const label = (out as { message?: string } | null)?.message ?? "Change";
    this.last = { token: ++this.counter, label, statements, at: Date.now() };
    return { out, token: this.last.token };
  }

  undo(token: number): { message: string } {
    const l = this.last;
    if (!l || l.token !== token) throw new UserError("Something else was changed since, so this can't be undone. Change it back by hand, or use Deleted items.");
    if (Date.now() - l.at > KEEP_MS) throw new UserError("That was too long ago to undo. Change it back by hand, or use Deleted items.");
    this.db.transaction((tx) => {
      this.sqlite.pragma("defer_foreign_keys = ON");
      for (const s of l.statements) this.sqlite.exec(s);
      audit(tx, { action: "undo", entity: "undo", before: { message: l.label } });
    });
    this.last = null;
    return { message: "Undone" };
  }
}
