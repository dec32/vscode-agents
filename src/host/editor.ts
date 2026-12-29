import { ui } from '../shared/i18n'
import * as v from 'vscode'
import { linkKind } from '../shared/links'
import { fileTarget } from './links'
import type { HostEvent, WebviewMessage } from '../shared/protocol'
import type { Slot } from './types'

// Async editor operations always belong to the slot that initiated them.
export function editorActions(
  post: () => void,
  emit: (message: HostEvent) => void,
) {
  function attach(editor: v.TextEditor | undefined, slot: Slot) {
    if (!editor) return slot.session.note(ui.openFile)
    const doc = editor.document,
      sel = editor.selection
    const name =
      v.workspace.asRelativePath(doc.uri) +
      (sel.isEmpty
        ? ''
        : '#L' + (sel.start.line + 1) + '-' + (sel.end.line + 1))
    add(slot, name, doc.getText(sel.isEmpty ? undefined : sel))
  }
  function add(slot: Slot, name: string, text: string) {
    if (text.includes('\0') || text.length > 150000)
      return slot.session.note(ui.shorter)
    slot.attachments = slot.attachments
      .filter((a) => a.name !== name)
      .concat({ name, text })
    post()
  }
  return async (slot: Slot, m: WebviewMessage) => {
    const session = slot.session
    switch (m.action) {
      case 'attach':
        return attach(v.window.activeTextEditor, slot)
      case 'lookup': {
        const cwd = session.cwd
        if (!cwd) return
        const query = m.query.replace(/[^\p{L}\p{N}_.-]/gu, '').slice(0, 75)
        const files = await v.workspace.findFiles(
          new v.RelativePattern(cwd, query ? '**/*' + query + '*' : '**/*'),
          undefined,
          80,
        )
        if (session.cwd !== cwd) return
        slot.matches = files.filter((u) => u.scheme === 'file').slice(0, 10)
        emit({
          type: 'choices',
          query: m.query,
          key: slot.key,
          choices: slot.matches.map((u) => v.workspace.asRelativePath(u)),
        })
        return
      }
      case 'pick': {
        const uri = slot.matches.find(
          (u) => v.workspace.asRelativePath(u) === m.name,
        )
        if (!uri) return session.note(ui.reselect)
        slot.pending = slot.pending
          .then(async () => {
            if ((await v.workspace.fs.stat(uri)).size > 600000)
              return session.note(ui.largeFile)
            const doc = await v.workspace.openTextDocument(uri)
            add(slot, m.name, doc.getText())
          })
          .catch((err) => session.note(err.message))
        return slot.pending
      }
      case 'file': {
        const files = await v.window.showOpenDialog({
          canSelectMany: true,
          canSelectFiles: true,
          canSelectFolders: false,
          openLabel: ui.addToChat,
        })
        for (const uri of files || []) {
          if ((await v.workspace.fs.stat(uri)).size > 600000) {
            session.note(ui.largeFile)
            continue
          }
          add(
            slot,
            v.workspace.asRelativePath(uri),
            Buffer.from(await v.workspace.fs.readFile(uri)).toString('utf8'),
          )
        }
        return
      }
      case 'remove':
        slot.attachments.splice(m.index, 1)
        return post()
      case 'copy':
        await v.env.clipboard.writeText(m.text)
        return emit({ type: 'copied', copyId: m.copyId })
      case 'openLink': {
        try {
          if (linkKind(m.href) === 'external') {
            if (!(await v.env.openExternal(v.Uri.parse(m.href, true))))
              void v.window.showWarningMessage(ui.openLinkFailed)
            return
          }
          const file = fileTarget(m.href, session.cwd)
          if (!file) return
          const document = await v.workspace.openTextDocument(
            v.Uri.file(file.path),
          )
          const cursor = document.validatePosition(
            new v.Position(file.line, file.column),
          )
          await v.window.showTextDocument(document, {
            selection: new v.Range(cursor, cursor),
          })
        } catch (error) {
          void v.window.showWarningMessage(
            ui.openLinkFailed + ' · ' + String(error),
          )
        }
        return
      }
      case 'insert': {
        const editor = v.window.activeTextEditor
        if (!editor) return session.note(ui.openEditor)
        if (!(await editor.edit((b) => b.replace(editor.selection, m.text))))
          session.note(ui.writeFailed)
        return
      }
    }
  }
}
