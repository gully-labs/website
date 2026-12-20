// Loads an import file (listings, approved texts, share-kit items) into the portal as the owner. Run inside the
// container:  docker exec -i gully-team node team/server/import-cli.mjs < file.json
// The same rules as the import screen apply: duplicates are skipped, texts go through the banned-phrase check.
import path from 'node:path'
import { addAssets, addListings, addTexts } from './core.mjs'
import { one, openDb } from './db.mjs'

let raw = ''
for await (const chunk of process.stdin) raw += chunk
const body = JSON.parse(raw)
const db = openDb(path.join(process.env.DATA_DIR || '.', 'team.sqlite'))
const owner = one(db, "select * from members where role = 'owner' and status = 'active'")
if (!owner) throw new Error('no owner yet: the owner signs in once first')
const now = Date.now()
const out = { listings: addListings(db, now, owner, body.listings ?? []), texts: addTexts(db, now, owner, body.texts ?? []), assets: addAssets(db, now, owner, body.assets ?? []) }
console.log(JSON.stringify({ listings: { added: out.listings.added, skipped: out.listings.skipped.length }, texts: { added: out.texts.added, refused: out.texts.refused }, assets: out.assets }, null, 1))
