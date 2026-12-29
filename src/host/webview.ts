import { locale } from '../shared/i18n'
import * as v from 'vscode'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { randomBytes } from 'node:crypto'

export function configureWebview(ctx: v.ExtensionContext, w: v.Webview) {
  const base = v.Uri.joinPath(ctx.extensionUri, 'media')
  w.options = { enableScripts: true, localResourceRoots: [base] }
  const nonce = randomBytes(18).toString('hex')
  w.html = fs
    .readFileSync(path.join(ctx.extensionPath, 'media', 'index.html'), 'utf8')
    .replaceAll('@lang', locale)
    .replaceAll('@base', w.asWebviewUri(base).toString())
    .replaceAll('@nonce', nonce)
    .replaceAll('@source', w.cspSource)
}
