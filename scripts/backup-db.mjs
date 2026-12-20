// Sauvegarde à chaud de la base SQLite : node scripts/backup-db.mjs [dossier] [nombre à conserver]
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const source = process.env.DATABASE_FILE ?? path.join(process.cwd(), 'data', 'lifys.sqlite');
const dir = path.resolve(process.argv[2] ?? path.join(path.dirname(source), 'backups'));
const keep = Number(process.argv[3] ?? 14);

fs.mkdirSync(dir, { recursive: true });
const target = path.join(dir, `lifys-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
const db = new Database(source, { readonly: true, fileMustExist: true });
await db.backup(target);
db.close();

const old = fs.readdirSync(dir).filter((name) => /^lifys-.*\.sqlite$/.test(name)).sort().reverse().slice(keep);
for (const name of old) fs.rmSync(path.join(dir, name), { force: true });
console.log(`Sauvegarde : ${target} (${old.length} ancienne(s) supprimée(s))`);
