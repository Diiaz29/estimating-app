// For test builds only: puts the site built from this checkout (dist/) inside the
// app, in place of opening spotonbid.com. Don't commit what it changes.
import { readFileSync, writeFileSync } from 'node:fs'

const config = JSON.parse(readFileSync('capacitor.config.json', 'utf8'))
delete config.server
config.webDir = 'dist'
writeFileSync('capacitor.config.json', JSON.stringify(config, null, 2) + '\n')
